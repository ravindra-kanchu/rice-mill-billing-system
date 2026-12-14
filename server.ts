import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  checkLoginRateLimit,
  clearFailedLogins,
  createAdminSession,
  extractBearerToken,
  hasAdminPasswordConfigured,
  isEnvAdminPasswordActive,
  isRequestAdmin,
  recordFailedLogin,
  requireAdmin,
  revokeSession,
  setupInitialAdminPassword,
  updateClaimedAdminPassword,
  verifyAdminPassword,
} from './src/server/auth.ts';
import { createMillRepository } from './src/server/repository.ts';
import type {
  CreateBillPayload,
  CreatePaddyEntryPayload,
  CreateSettlementPayload,
  MillSettings,
} from './src/types/mill.ts';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const repo = createMillRepository();

  // ---- Auth & Bootstrap Routes ----
  app.get('/api/bootstrap', async (req, res) => {
    try {
      const settings = await repo.getSettings();
      const storage = repo.getStorageInfo();
      res.json({
        settings,
        auth: {
          isAdmin: isRequestAdmin(req),
          hasAdminPasswordConfigured: hasAdminPasswordConfigured(),
          envPasswordActive: isEnvAdminPasswordActive(),
          storageMode: storage.storageMode,
          spreadsheetUrl: storage.spreadsheetUrl,
          serverExportDir: storage.serverExportDir,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load mill data.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/auth/setup', (req, res) => {
    const password = String(req.body?.password ?? '');
    const result = setupInitialAdminPassword(password);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const token = createAdminSession();
    res.json({ token, isAdmin: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    const rate = checkLoginRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many login attempts. Please wait ${rate.retryAfterSec} seconds and try again.`,
      });
      return;
    }

    if (!hasAdminPasswordConfigured()) {
      res.status(400).json({ error: 'Owner password has not been set up yet.' });
      return;
    }

    const password = String(req.body?.password ?? '');
    if (!verifyAdminPassword(password)) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Incorrect Owner password.' });
      return;
    }

    clearFailedLogins(ip);
    const token = createAdminSession();
    res.json({ token, isAdmin: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    revokeSession(extractBearerToken(req));
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAdmin, (req, res) => {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    const result = updateClaimedAdminPassword(currentPassword, newPassword);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Paddy Entry Routes ----
  app.get('/api/paddy', async (_req, res) => {
    try {
      const entries = await repo.listPaddyEntries();
      res.json({ entries });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load paddy entries.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/paddy', async (req, res) => {
    try {
      const payload = req.body as CreatePaddyEntryPayload;
      const actor = isRequestAdmin(req) ? 'Owner' : 'Operator';
      const entry = await repo.createPaddyEntry({ ...payload, createdBy: actor });
      res.status(201).json({ entry });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save paddy entry.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/paddy/:entryId/cancel', requireAdmin, async (req, res) => {
    try {
      const entryId = String(req.params.entryId ?? '').trim();
      const reason = String(req.body?.reason ?? '');
      const entry = await repo.cancelPaddyEntry(entryId, reason, 'Owner');
      res.json({ entry });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not cancel paddy entry.';
      res.status(400).json({ error: message });
    }
  });

  // ---- Sales Bills Routes ----
  app.get('/api/bills', async (_req, res) => {
    try {
      const bills = await repo.listBills();
      res.json({ bills });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load bills.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/bills', async (req, res) => {
    try {
      const payload = req.body as CreateBillPayload;
      const actor = isRequestAdmin(req) ? 'Owner' : 'Operator';
      const bill = await repo.createBill({ ...payload, createdBy: actor });
      res.status(201).json({ bill });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save bill.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/bills/:billId/cancel', requireAdmin, async (req, res) => {
    try {
      const billId = String(req.params.billId ?? '').trim();
      const reason = String(req.body?.reason ?? '');
      const bill = await repo.cancelBill(billId, reason, 'Owner');
      res.json({ bill });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not cancel bill.';
      res.status(400).json({ error: message });
    }
  });

  // ---- Baaki Ledger Settlements Routes ----
  app.get('/api/settlements', async (_req, res) => {
    try {
      const settlements = await repo.listSettlements();
      res.json({ settlements });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load settlements.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/settlements', requireAdmin, async (req, res) => {
    try {
      const payload = req.body as CreateSettlementPayload;
      const settlement = await repo.createSettlement(payload, 'Owner');
      res.status(201).json({ settlement });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not record settlement.';
      res.status(400).json({ error: message });
    }
  });

  // ---- Customers Routes ----
  app.get('/api/customers', async (_req, res) => {
    try {
      const customers = await repo.listCustomersWithStats();
      res.json({ customers });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load customers.';
      res.status(500).json({ error: message });
    }
  });

  // ---- Owner Dashboard & Settings Routes (Admin Only) ----
  app.get('/api/dashboard', requireAdmin, async (req, res) => {
    try {
      const from = typeof req.query.from === 'string' && req.query.from ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' && req.query.to ? req.query.to : undefined;
      const [summary, activity, dailyFiles] = await Promise.all([
        repo.getDashboardSummary(from, to),
        repo.listActivity(),
        repo.listDailyCsvFiles(),
      ]);
      res.json({ summary, activity, dailyFiles });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load summary.';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/settings', requireAdmin, async (req, res) => {
    try {
      const nextSettings = req.body as MillSettings;
      const updated = await repo.updateSettings(nextSettings, 'Owner');
      res.json({ settings: updated });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save settings.';
      res.status(400).json({ error: message });
    }
  });

  // ---- Daily Folder CSV & Full Excel Export Routes ----
  app.get('/api/export/daily-files', async (_req, res) => {
    try {
      const files = await repo.listDailyCsvFiles();
      res.json({ files });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to list daily CSV files.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/export/daily-csv/:isoDate', async (req, res) => {
    try {
      const isoDate = String(req.params.isoDate ?? '').trim();
      const { fileName, content } = await repo.getDailyCsv(isoDate);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(content);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to export daily CSV.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/export/xlsx', requireAdmin, async (_req, res) => {
    try {
      const buffer = await repo.exportExcelBuffer();
      const dateStr = new Date().toISOString().slice(0, 10);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="chittamma-rice-industries-${dateStr}.xlsx"`
      );
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to export Excel workbook.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/export/csv/:tab', requireAdmin, async (req, res) => {
    try {
      const tabParam = String(req.params.tab ?? '');
      if (
        tabParam !== 'paddy' &&
        tabParam !== 'bills' &&
        tabParam !== 'bill-items' &&
        tabParam !== 'settlements' &&
        tabParam !== 'customers' &&
        tabParam !== 'activity'
      ) {
        res.status(400).json({ error: 'Invalid export sheet selected.' });
        return;
      }
      const csv = await repo.exportCsv(tabParam);
      const dateStr = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="chittamma-${tabParam}-${dateStr}.csv"`
      );
      res.send(csv);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to export CSV.';
      res.status(500).json({ error: message });
    }
  });

  // ---- Frontend Serving ----
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Chittamma Rice Industries server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
