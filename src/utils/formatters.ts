import type { Bill, MillSettings, PaddyEntry, PaymentStatus } from '../types/mill.ts';

/**
 * Round to 2 decimal places accurately to avoid floating-point errors.
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Format a number in Indian Rupee grouping (e.g. ₹9,000 or ₹1,23,456).
 */
export function formatINR(amount: number): string {
  const safe = roundMoney(amount);
  const sign = safe < 0 ? '−' : '';
  const abs = Math.abs(safe);
  const isWhole = Math.abs(abs - Math.round(abs)) < 0.001;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${sign}₹${formatted}`;
}

/**
 * Format quantity in kg cleanly without unnecessary trailing zeros.
 */
export function formatQty(qty: number): string {
  const safe = roundMoney(qty);
  if (Math.abs(safe - Math.round(safe)) < 0.001) {
    return String(Math.round(safe));
  }
  return safe.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Normalize phone numbers to trimmed digits/plus for consistent search.
 */
export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '').trim();
}

/**
 * Compute automatic payment status strictly from total and received/paid amounts.
 */
export function computePaymentStatus(totalAmount: number, amountPaidOrReceived: number): PaymentStatus {
  const total = roundMoney(totalAmount);
  const paid = roundMoney(amountPaidOrReceived);
  const balance = roundMoney(total - paid);

  if (total <= 0 || balance <= 0) {
    return 'Paid';
  }
  if (paid > 0 && balance > 0) {
    return 'Partly Paid';
  }
  return 'Not Paid';
}

export function getPaymentStatusLabel(status: PaymentStatus): { en: string; te: string } {
  switch (status) {
    case 'Paid':
      return { en: 'Paid', te: 'చెల్లించారు' };
    case 'Partly Paid':
      return { en: 'Partly Paid', te: 'కొంత చెల్లించారు' };
    case 'Not Paid':
    default:
      return { en: 'Not Paid', te: 'చెల్లించలేదు' };
  }
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/**
 * Generate current India Standard Time (Asia/Kolkata) timestamp in the exact bill format:
 * YYYY-MM-DD h:mm am/pm (e.g., 2026-12-14 10:52 pm)
 */
export function getISTDateTimeNow(date: Date = new Date()): {
  display: string;
  isoDate: string;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour');
  const minute = get('minute');
  const dayPeriod = get('dayPeriod').toLowerCase();

  const isoDate = `${year}-${month}-${day}`;
  const display = `${isoDate} ${hour}:${minute} ${dayPeriod}`;
  return { display, isoDate };
}

/**
 * Derive safe folder hierarchy parts from an ISO date (YYYY-MM-DD):
 * chittamma ricemill / <YYYY> / <MonthName> / <YYYY-MM-DD_DayName>.csv
 */
export function getFolderPartsForIsoDate(isoDate: string): {
  year: string;
  month: string;
  dayName: string;
  fileName: string;
  relativePath: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    throw new Error('Invalid date format. Expected YYYY-MM-DD.');
  }
  const yearNum = Number(match[1]);
  const monthNum = Number(match[2]);
  const dayNum = Number(match[3]);
  if (monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) {
    throw new Error('Invalid calendar date.');
  }
  // Use UTC noon to avoid timezone date-boundary shifts
  const utcDate = new Date(Date.UTC(yearNum, monthNum - 1, dayNum, 12, 0, 0));
  const year = String(yearNum);
  const month = MONTH_NAMES[monthNum - 1];
  const dayName = DAY_NAMES[utcDate.getUTCDay()];
  const fileName = `${isoDate}_${dayName}.csv`;
  const relativePath = `chittamma ricemill/${year}/${month}/${fileName}`;
  return { year, month, dayName, fileName, relativePath };
}

/**
 * Compute YYYY-MM-DD date string shifted by N days in India time.
 */
export function getISTDateOffset(daysAgo: number): string {
  const target = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return getISTDateTimeNow(target).isoDate;
}

/**
 * Build the exact Sale Bill receipt text for preview, Copy Bill, and WhatsApp Share.
 */
export function formatBillReceiptText(
  bill: Pick<
    Bill,
    | 'billNumber'
    | 'dateTime'
    | 'customerName'
    | 'customerPhone'
    | 'totalAmount'
    | 'amountReceived'
    | 'balance'
    | 'billStatus'
    | 'items'
  >,
  settings: Pick<MillSettings, 'millName' | 'millLocation' | 'millPhone'>
): string {
  const lines: string[] = [];

  lines.push((settings.millName || 'CHITTAMMA RICE INDUSTRIES').toUpperCase());
  lines.push(settings.millLocation || 'Chintada');
  if (settings.millPhone && settings.millPhone.trim()) {
    lines.push(`Phone: ${settings.millPhone.trim()}`);
  }

  lines.push('');
  lines.push(
    bill.billStatus === 'Cancelled'
      ? '❌ రైస్ మిల్ బిల్లు (రద్దు చేయబడింది / CANCELLED)'
      : '🛒 రైస్ మిల్ బిల్లు'
  );
  lines.push('');

  if (bill.billNumber) {
    lines.push(`బిల్లు నం: ${bill.billNumber}`);
  }
  lines.push(`తేదీ: ${bill.dateTime}`);
  lines.push(`పేరు: ${bill.customerName || '-'}`);
  if (bill.customerPhone && bill.customerPhone.trim()) {
    lines.push(`ఫోన్: ${bill.customerPhone.trim()}`);
  }

  lines.push('');
  for (const item of bill.items) {
    const label = item.productNameTe || item.productNameEn;
    lines.push(
      `${label}: ${formatQty(item.quantityKg)} kg × ${formatINR(item.ratePerKg)} = ${formatINR(item.lineTotal)}`
    );
  }

  lines.push('');
  lines.push(`మొత్తం: ${formatINR(bill.totalAmount)}`);
  lines.push(`ఇచ్చింది: ${formatINR(bill.amountReceived)}`);
  lines.push(`బాకీ: ${formatINR(bill.balance)}`);
  lines.push('');
  lines.push('ధన్యవాదాలు!');

  return lines.join('\n');
}

/**
 * Build the exact Paddy Entry receipt text for preview, Copy, and WhatsApp Share.
 */
export function formatPaddyReceiptText(
  entry: Pick<
    PaddyEntry,
    | 'entryNumber'
    | 'dateTime'
    | 'customerName'
    | 'customerPhone'
    | 'riceKg'
    | 'riceRate'
    | 'riceAmount'
    | 'byProducts'
    | 'totalByProductDeduction'
    | 'netAmount'
    | 'amountPaid'
    | 'balance'
    | 'status'
  >,
  settings: Pick<MillSettings, 'millName' | 'millLocation' | 'millPhone'>
): string {
  const lines: string[] = [];

  lines.push((settings.millName || 'CHITTAMMA RICE INDUSTRIES').toUpperCase());
  lines.push(settings.millLocation || 'Chintada');
  if (settings.millPhone && settings.millPhone.trim()) {
    lines.push(`Phone: ${settings.millPhone.trim()}`);
  }

  lines.push('');
  lines.push(
    entry.status === 'Cancelled'
      ? '❌ రైస్ మిల్ రసీదు (రద్దు చేయబడింది / CANCELLED)'
      : '🌾 రైస్ మిల్ రసీదు (Paddy Entry)'
  );
  lines.push('');

  if (entry.entryNumber) {
    lines.push(`రసీదు నం: ${entry.entryNumber}`);
  }
  lines.push(`తేదీ: ${entry.dateTime}`);
  lines.push(`పేరు: ${entry.customerName || '-'}`);
  if (entry.customerPhone && entry.customerPhone.trim()) {
    lines.push(`ఫోన్: ${entry.customerPhone.trim()}`);
  }

  lines.push('');
  lines.push(
    `బియ్యం: ${formatQty(entry.riceKg)} kg × ${formatINR(entry.riceRate)} = ${formatINR(entry.riceAmount)}`
  );

  for (const bp of entry.byProducts) {
    if (bp.kg <= 0) continue;
    const label = bp.nameTe || bp.nameEn;
    if (bp.takenByCustomer) {
      lines.push(`${label}: ${formatQty(bp.kg)} kg — కస్టమర్ తీసుకున్నారు (₹0)`);
    } else {
      lines.push(
        `${label}: ${formatQty(bp.kg)} kg × ${formatINR(bp.rate)} = −${formatINR(bp.deductionAmount)} (అమ్మారు)`
      );
    }
  }

  lines.push('');
  lines.push(`నికర మొత్తం: ${formatINR(entry.netAmount)}`);
  lines.push(`ఇచ్చింది: ${formatINR(entry.amountPaid)}`);
  lines.push(`బాకీ (మనం ఇవ్వాలి): ${formatINR(entry.balance)}`);
  lines.push('');
  lines.push('ధన్యవాదాలు!');

  return lines.join('\n');
}

/**
 * Prevent CSV / Excel formula injection when exporting user-entered text.
 */
export function sanitizeSpreadsheetText(value: string): string {
  const trimmed = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

/**
 * Build a WhatsApp share URL (https://wa.me/...) with optional Indian customer phone.
 */
export function buildWhatsAppShareUrl(receiptText: string, customerPhone?: string): string {
  const encoded = encodeURIComponent(receiptText);
  const digits = (customerPhone || '').replace(/\D/g, '');
  if (digits.length === 10) {
    return `https://wa.me/91${digits}?text=${encoded}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}
