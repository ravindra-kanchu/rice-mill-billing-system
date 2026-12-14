import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { resolveWritableDataDir } from './storagePaths.ts';

const DATA_DIR = resolveWritableDataDir();
const AUTH_FILE = path.resolve(DATA_DIR, 'admin_auth.json');

interface StoredAdminHash {
  salt: string;
  hash: string;
  updatedAt: string;
}

interface SignedSessionPayload {
  role: 'admin';
  iat: number;
  exp: number;
  jti: string;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_ATTEMPTS = 10;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const revokedTokens = new Map<string, number>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
let fallbackEphemeralSecret: string | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readStoredHash(): StoredAdminHash | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredAdminHash;
    if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredHash(record: StoredAdminHash): void {
  ensureDataDir();
  const resolved = path.resolve(AUTH_FILE);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid auth storage path');
  }
  fs.writeFileSync(resolved, JSON.stringify(record, null, 2), { mode: 0o600 });
}

function getSigningSecret(): string {
  const explicit = process.env.ADMIN_SESSION_SECRET?.trim();
  if (explicit) return explicit;

  const envPwd = process.env.ADMIN_PASSWORD?.trim();
  if (envPwd) {
    return crypto.createHash('sha256').update(`chittamma-session:${envPwd}`).digest('hex');
  }

  const stored = readStoredHash();
  if (stored?.hash) {
    return crypto.createHash('sha256').update(`chittamma-session:${stored.hash}`).digest('hex');
  }

  if (!fallbackEphemeralSecret) {
    fallbackEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return fallbackEphemeralSecret;
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function safeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function isEnvAdminPasswordActive(): boolean {
  const envPwd = process.env.ADMIN_PASSWORD;
  return typeof envPwd === 'string' && envPwd.trim().length > 0;
}

export function hasAdminPasswordConfigured(): boolean {
  return isEnvAdminPasswordActive() || readStoredHash() !== null;
}

export function setupInitialAdminPassword(password: string): { ok: true } | { ok: false; error: string } {
  if (isEnvAdminPasswordActive()) {
    return { ok: false, error: 'Owner password is already managed by server configuration.' };
  }
  if (readStoredHash() !== null) {
    return { ok: false, error: 'Owner password has already been set up. Please sign in.' };
  }
  if (typeof password !== 'string' || password.trim().length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters long.' };
  }
  const { salt, hash } = hashPassword(password);
  writeStoredHash({ salt, hash, updatedAt: new Date().toISOString() });
  return { ok: true };
}

export function updateClaimedAdminPassword(
  currentPassword: string,
  newPassword: string
): { ok: true } | { ok: false; error: string } {
  if (isEnvAdminPasswordActive()) {
    return {
      ok: false,
      error: 'Owner password is set via server secrets (ADMIN_PASSWORD). Update it there to change.',
    };
  }
  if (!verifyAdminPassword(currentPassword)) {
    return { ok: false, error: 'Current password is incorrect.' };
  }
  if (typeof newPassword !== 'string' || newPassword.trim().length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters long.' };
  }
  const { salt, hash } = hashPassword(newPassword);
  writeStoredHash({ salt, hash, updatedAt: new Date().toISOString() });
  return { ok: true };
}

export function verifyAdminPassword(password: string): boolean {
  if (typeof password !== 'string' || password.length === 0) return false;

  if (isEnvAdminPasswordActive()) {
    return safeCompareStrings(password, process.env.ADMIN_PASSWORD!.trim());
  }

  const stored = readStoredHash();
  if (!stored) return false;

  const { hash } = hashPassword(password, stored.salt);
  const expectedBuf = Buffer.from(stored.hash, 'hex');
  const actualBuf = Buffer.from(hash, 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOCKOUT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogins(ip: string): void {
  loginAttempts.delete(ip);
}

/**
 * Stateless HMAC-SHA256 signed Owner session token so auth stays valid
 * across both long-running Node servers and Vercel serverless instances.
 */
export function createAdminSession(): string {
  const now = Date.now();
  const payload: SignedSessionPayload = {
    role: 'admin',
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function revokeSession(token: string | null): void {
  if (!token) return;
  const now = Date.now();
  for (const [tok, exp] of revokedTokens.entries()) {
    if (exp <= now) revokedTokens.delete(tok);
  }
  revokedTokens.set(token, now + SESSION_TTL_MS);
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function isRequestAdmin(req: Request): boolean {
  const token = extractBearerToken(req);
  if (!token) return false;
  if (revokedTokens.has(token)) return false;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return false;

  const encoded = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');

  if (!safeCompareStrings(providedSig, expectedSig)) {
    return false;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SignedSessionPayload;
    if (parsed.role !== 'admin') return false;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!isRequestAdmin(req)) {
    res.status(401).json({ error: 'Owner login required for this action.' });
    return;
  }
  next();
}
