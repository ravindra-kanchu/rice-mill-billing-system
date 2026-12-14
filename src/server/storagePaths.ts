import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Resolve a writable data directory for mill JSON, auth hash, and workbook cache.
 * - On Vercel serverless (where process.cwd() is read-only), uses os.tmpdir()/chittamma-rice-mill-data.
 * - On local machines / AI Studio / Cloud Run, uses ./data inside the project directory.
 */
export function resolveWritableDataDir(): string {
  const custom = process.env.MILL_DATA_DIR?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.resolve(os.tmpdir(), 'chittamma-rice-mill-data');
  }
  const localDir = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    return path.resolve(os.tmpdir(), 'chittamma-rice-mill-data');
  }
}
