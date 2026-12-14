import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Bill, DailyCsvFileInfo, PaddyEntry, Settlement } from '../types/mill.ts';
import {
  formatQty,
  getFolderPartsForIsoDate,
  roundMoney,
  sanitizeSpreadsheetText,
} from '../utils/formatters.ts';
import { resolveWritableDataDir } from './storagePaths.ts';

const ROOT_FOLDER_NAME = 'chittamma ricemill';

/**
 * Resolve the base directory for automatic server-side daily CSV folders.
 * - If EXPORT_BASE_DIR is explicitly configured, uses <EXPORT_BASE_DIR>/chittamma ricemill.
 * - Else if running on a local desktop with ~/Desktop present (and not Vercel), uses ~/Desktop/chittamma ricemill.
 * - Otherwise uses the writable app data directory (/tmp on Vercel, ./data locally).
 */
export function resolveServerExportRoot(): string {
  const envDir = process.env.EXPORT_BASE_DIR?.trim();
  if (envDir) {
    return path.resolve(envDir, ROOT_FOLDER_NAME);
  }
  if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
    try {
      const desktopDir = path.join(os.homedir(), 'Desktop');
      if (fs.existsSync(desktopDir) && fs.statSync(desktopDir).isDirectory()) {
        return path.resolve(desktopDir, ROOT_FOLDER_NAME);
      }
    } catch {
      // Fallback to writable data directory
    }
  }
  return path.resolve(resolveWritableDataDir(), ROOT_FOLDER_NAME);
}

function escapeCsvCell(value: string | number): string {
  const safe = typeof value === 'string' ? sanitizeSpreadsheetText(value) : String(value);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Build a unified daily CSV containing all Paddy Entries, Sales, and Settlements for a single date,
 * plus an automatically recalculated DAILY SUMMARY section (excluding Cancelled bills/entries).
 * Includes UTF-8 BOM so Telugu characters render cleanly when opened directly in Microsoft Excel.
 */
export function buildDailyCsvContent(
  isoDate: string,
  paddyEntries: PaddyEntry[],
  bills: Bill[],
  settlements: Settlement[]
): string {
  const dayPaddy = paddyEntries.filter((e) => e.isoDate === isoDate);
  const daySales = bills.filter((b) => b.isoDate === isoDate);
  const daySettlements = settlements.filter((s) => s.isoDate === isoDate);

  const rows: Array<Array<string | number>> = [
    [
      'Record Type',
      'Ref Number',
      'Date & Time',
      'Customer Name',
      'Phone',
      'Items / Details',
      'Rice / Total Kgs',
      'Gross Amount (₹)',
      'By-Product Deduction (₹)',
      'Net / Bill Total (₹)',
      'Paid / Received (₹)',
      'Pending / Baaki (₹)',
      'Payment Status',
      'Record Status',
      'Notes / Cancel Reason',
    ],
  ];

  let activePaddyCount = 0;
  let activeRiceKg = 0;
  let activePaddyNet = 0;
  let activePaddyPaid = 0;
  let activePaddyBaaki = 0;
  let cancelledCount = 0;

  for (const e of dayPaddy) {
    if (e.status === 'Cancelled') {
      cancelledCount += 1;
    } else {
      activePaddyCount += 1;
      activeRiceKg = roundMoney(activeRiceKg + e.riceKg);
      activePaddyNet = roundMoney(activePaddyNet + e.netAmount);
      activePaddyPaid = roundMoney(activePaddyPaid + e.amountPaid);
      activePaddyBaaki = roundMoney(activePaddyBaaki + e.balance);
    }

    const bpDetails = e.byProducts
      .filter((bp) => bp.kg > 0)
      .map(
        (bp) =>
          `${bp.nameEn}(${formatQty(bp.kg)}kg@${bp.rate} ${
            bp.takenByCustomer ? 'Taken' : 'Sold to Mill'
          })`
      )
      .join('; ');
    const details = `Rice ${formatQty(e.riceKg)}kg @ ₹${e.riceRate}${bpDetails ? ' | ' + bpDetails : ''}`;

    rows.push([
      'PADDY ENTRY',
      e.entryNumber,
      e.dateTime,
      e.customerName,
      e.customerPhone,
      details,
      e.riceKg,
      e.riceAmount,
      e.totalByProductDeduction,
      e.netAmount,
      e.amountPaid,
      e.balance,
      e.paymentStatus,
      e.status,
      e.cancelReason ?? '',
    ]);
  }

  let activeSaleCount = 0;
  let activeSaleKg = 0;
  let activeSalesTotal = 0;
  let activeSalesReceived = 0;
  let activeSalesBaaki = 0;

  for (const b of daySales) {
    const totalKg = roundMoney(b.items.reduce((sum, i) => sum + i.quantityKg, 0));
    if (b.billStatus === 'Cancelled') {
      cancelledCount += 1;
    } else {
      activeSaleCount += 1;
      activeSaleKg = roundMoney(activeSaleKg + totalKg);
      activeSalesTotal = roundMoney(activeSalesTotal + b.totalAmount);
      activeSalesReceived = roundMoney(activeSalesReceived + b.amountReceived);
      activeSalesBaaki = roundMoney(activeSalesBaaki + b.balance);
    }

    const details = b.items
      .map((i) => `${i.productNameEn} ${formatQty(i.quantityKg)}kg @ ₹${i.ratePerKg}`)
      .join('; ');

    rows.push([
      'SALE BILL',
      b.billNumber,
      b.dateTime,
      b.customerName,
      b.customerPhone,
      details,
      totalKg,
      b.totalAmount,
      0,
      b.totalAmount,
      b.amountReceived,
      b.balance,
      b.paymentStatus,
      b.billStatus,
      b.cancelReason ?? '',
    ]);
  }

  let settledPaidOut = 0;
  let settledReceivedIn = 0;

  for (const s of daySettlements) {
    if (s.direction === 'out') settledPaidOut = roundMoney(settledPaidOut + s.amount);
    else settledReceivedIn = roundMoney(settledReceivedIn + s.amount);

    rows.push([
      s.direction === 'out' ? 'BAAKI PAID TO FARMER' : 'BAAKI RECEIVED',
      s.settlementId,
      s.dateTime,
      s.customerName,
      s.customerPhone,
      s.direction === 'out'
        ? 'Paid pending balance to farmer (ఇచ్చాం)'
        : 'Received pending balance (తీసుకున్నాం)',
      0,
      0,
      0,
      0,
      s.amount,
      0,
      'Settled',
      'Active',
      s.note,
    ]);
  }

  // Blank separator + recalculated Active Daily Report Summary (excludes Cancelled entries)
  rows.push([]);
  rows.push(['DAILY REPORT SUMMARY (Active Records Only — Cancelled Excluded)']);
  rows.push(['Metric', 'Value']);
  rows.push(['Date', isoDate]);
  rows.push(['Active Paddy Entries', activePaddyCount]);
  rows.push(['Active Rice from Paddy (kg)', activeRiceKg]);
  rows.push(['Active Farmers Payout Net (₹)', activePaddyNet]);
  rows.push(['Active Farmers Paid Now (₹)', activePaddyPaid]);
  rows.push(['Active Farmers Pending Baaki (₹)', activePaddyBaaki]);
  rows.push(['Active Sale Bills', activeSaleCount]);
  rows.push(['Active Total Sold (kg)', activeSaleKg]);
  rows.push(['Active Sales Total (₹)', activeSalesTotal]);
  rows.push(['Active Sales Received (₹)', activeSalesReceived]);
  rows.push(['Active Sales Pending Baaki (₹)', activeSalesBaaki]);
  rows.push(['Day Balance (Sales - Farmers Payout) (₹)', roundMoney(activeSalesTotal - activePaddyNet)]);
  rows.push(['Baaki Paid to Farmers Today (₹)', settledPaidOut]);
  rows.push(['Baaki Received from Customers Today (₹)', settledReceivedIn]);
  rows.push(['Cancelled Bills / Entries (Excluded from Totals)', cancelledCount]);

  return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}

/**
 * Write a specific date's CSV file strictly inside:
 * <exportRoot>/<YYYY>/<MonthName>/<YYYY-MM-DD_DayName>.csv
 */
export function writeDailyCsvFileToDisk(
  isoDate: string,
  paddyEntries: PaddyEntry[],
  bills: Bill[],
  settlements: Settlement[]
): { relativePath: string; absolutePath: string } {
  const rootDir = resolveServerExportRoot();
  const { year, month, fileName, relativePath } = getFolderPartsForIsoDate(isoDate);

  const monthDir = path.resolve(rootDir, year, month);
  const filePath = path.resolve(monthDir, fileName);

  // Strict path confinement verification
  if (
    !monthDir.startsWith(rootDir + path.sep) ||
    !filePath.startsWith(monthDir + path.sep)
  ) {
    throw new Error('Blocked unsafe export path.');
  }

  fs.mkdirSync(monthDir, { recursive: true });
  const csv = buildDailyCsvContent(isoDate, paddyEntries, bills, settlements);
  fs.writeFileSync(filePath, csv, 'utf8');

  return { relativePath, absolutePath: filePath };
}

/**
 * List all dates that have records, formatted into the exact folder hierarchy:
 * chittamma ricemill/<YYYY>/<MonthName>/<YYYY-MM-DD_DayName>.csv
 */
export function listDailyCsvFilesFromState(
  paddyEntries: PaddyEntry[],
  bills: Bill[],
  settlements: Settlement[]
): DailyCsvFileInfo[] {
  const dateMap = new Map<
    string,
    { paddyCount: number; saleCount: number; settlementCount: number }
  >();

  const ensure = (iso: string) => {
    let entry = dateMap.get(iso);
    if (!entry) {
      entry = { paddyCount: 0, saleCount: 0, settlementCount: 0 };
      dateMap.set(iso, entry);
    }
    return entry;
  };

  for (const e of paddyEntries) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(e.isoDate)) ensure(e.isoDate).paddyCount += 1;
  }
  for (const b of bills) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(b.isoDate)) ensure(b.isoDate).saleCount += 1;
  }
  for (const s of settlements) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(s.isoDate)) ensure(s.isoDate).settlementCount += 1;
  }

  return Array.from(dateMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([isoDate, counts]) => {
      const parts = getFolderPartsForIsoDate(isoDate);
      return {
        year: parts.year,
        month: parts.month,
        fileName: parts.fileName,
        relativePath: parts.relativePath,
        isoDate,
        ...counts,
      };
    });
}
