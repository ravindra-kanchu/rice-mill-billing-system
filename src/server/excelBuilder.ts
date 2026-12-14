import ExcelJS from 'exceljs';
import type {
  ActivityRecord,
  Bill,
  BillItem,
  Customer,
  DashboardSummary,
  MillSettings,
  PaddyEntry,
  Settlement,
} from '../types/mill.ts';
import { getISTDateTimeNow, sanitizeSpreadsheetText } from '../utils/formatters.ts';

export interface MillDataset {
  paddyEntries: PaddyEntry[];
  bills: Bill[];
  billItems: BillItem[];
  settlements: Settlement[];
  customers: Customer[];
  settings: MillSettings;
  activity: ActivityRecord[];
}

const HEADER_FILL: ExcelJS.FillPattern = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF14452C' },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  bold: true,
  color: { argb: 'FFFFFFFF' },
  size: 11,
};

const CANCELLED_FILL: ExcelJS.FillPattern = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFEE2E2' },
};

const CANCELLED_FONT: Partial<ExcelJS.Font> = {
  strike: true,
  color: { argb: 'FF991B1B' },
};

function styleHeaderRow(sheet: ExcelJS.Worksheet): void {
  const row = sheet.getRow(1);
  row.font = HEADER_FONT;
  row.fill = HEADER_FILL;
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

function styleCancelledRow(row: ExcelJS.Row): void {
  row.eachCell((cell) => {
    cell.fill = CANCELLED_FILL;
    cell.font = { ...(cell.font ?? {}), ...CANCELLED_FONT };
  });
}

export async function buildExcelWorkbookBuffer(
  data: MillDataset,
  summary: DashboardSummary
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = data.settings.millName || 'CHITTAMMA RICE INDUSTRIES';
  workbook.created = new Date();

  const { display: generatedAt } = getISTDateTimeNow();

  // Tab 1: Report Summary (Automatically recalculated excluding Cancelled bills/entries)
  const reportSheet = workbook.addWorksheet('Report Summary');
  reportSheet.columns = [
    { header: 'Report Metric (Active Only — Cancelled Excluded)', key: 'metric', width: 44 },
    { header: 'Value', key: 'value', width: 24 },
  ];
  styleHeaderRow(reportSheet);

  const reportRows: Array<{ metric: string; value: string | number; isCurrency?: boolean }> = [
    { metric: 'Mill Name', value: sanitizeSpreadsheetText(data.settings.millName) },
    { metric: 'Location', value: sanitizeSpreadsheetText(data.settings.millLocation) },
    { metric: 'Mill Phone', value: sanitizeSpreadsheetText(data.settings.millPhone || 'Not set') },
    { metric: 'Report Updated At (IST)', value: generatedAt },
    { metric: 'Active Paddy Entries', value: summary.paddyCount },
    { metric: 'Total Rice from Paddy (kg)', value: summary.totalRiceKg },
    { metric: 'Total Farmers Payout Net (₹)', value: summary.farmersPayout, isCurrency: true },
    { metric: 'Total Paid to Farmers on Entry (₹)', value: summary.farmersPaid, isCurrency: true },
    { metric: 'Active Sale Bills', value: summary.totalBills },
    { metric: 'Total Sales Income (₹)', value: summary.totalSales, isCurrency: true },
    { metric: 'Total Sales Received (₹)', value: summary.totalReceived, isCurrency: true },
    { metric: 'Net Cashflow (Sales − Farmers Payout) (₹)', value: summary.netIncome, isCurrency: true },
    { metric: 'Open Farmer Baaki — We Owe (₹)', value: summary.totalWeOweAllTime, isCurrency: true },
    { metric: 'Open Customer Baaki — They Owe (₹)', value: summary.totalTheyOweAllTime, isCurrency: true },
    { metric: 'Cancelled Bills & Entries (Excluded from Totals)', value: summary.cancelledCount },
  ];

  for (const item of reportRows) {
    const r = reportSheet.addRow({ metric: item.metric, value: item.value });
    if (item.isCurrency) {
      r.getCell('value').numFmt = '₹#,##0.00';
      r.getCell('value').font = { bold: true };
    }
  }

  // Tab 2: Paddy Entries
  const paddySheet = workbook.addWorksheet('Paddy Entries');
  paddySheet.columns = [
    { header: 'Entry ID', key: 'entryId', width: 22 },
    { header: 'Receipt #', key: 'entryNumber', width: 15 },
    { header: 'Date & Time', key: 'dateTime', width: 22 },
    { header: 'Customer Name', key: 'customerName', width: 22 },
    { header: 'Phone', key: 'customerPhone', width: 15 },
    { header: 'Rice (kg)', key: 'riceKg', width: 12 },
    { header: 'Rice Rate (₹)', key: 'riceRate', width: 13 },
    { header: 'Rice Amt (₹)', key: 'riceAmount', width: 14 },
    { header: 'By-Products', key: 'byProducts', width: 36 },
    { header: 'Deduction (₹)', key: 'deduction', width: 14 },
    { header: 'Net Payable (₹)', key: 'netAmount', width: 15 },
    { header: 'Paid Now (₹)', key: 'amountPaid', width: 14 },
    { header: 'Baaki / We Owe (₹)', key: 'balance', width: 17 },
    { header: 'Payment Status', key: 'paymentStatus', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Cancel Reason', key: 'cancelReason', width: 24 },
  ];
  styleHeaderRow(paddySheet);

  for (const e of data.paddyEntries) {
    const bpText = e.byProducts
      .filter((b) => b.kg > 0)
      .map(
        (b) =>
          `${b.nameEn}: ${b.kg}kg@${b.rate} (${b.takenByCustomer ? 'Taken' : 'Sold -' + b.deductionAmount})`
      )
      .join('; ');
    const row = paddySheet.addRow({
      entryId: sanitizeSpreadsheetText(e.entryId),
      entryNumber: sanitizeSpreadsheetText(e.entryNumber),
      dateTime: sanitizeSpreadsheetText(e.dateTime),
      customerName: sanitizeSpreadsheetText(e.customerName),
      customerPhone: sanitizeSpreadsheetText(e.customerPhone),
      riceKg: e.riceKg,
      riceRate: e.riceRate,
      riceAmount: e.riceAmount,
      byProducts: sanitizeSpreadsheetText(bpText),
      deduction: e.totalByProductDeduction,
      netAmount: e.netAmount,
      amountPaid: e.amountPaid,
      balance: e.balance,
      paymentStatus: sanitizeSpreadsheetText(e.paymentStatus),
      status: sanitizeSpreadsheetText(e.status),
      cancelReason: sanitizeSpreadsheetText(e.cancelReason ?? ''),
    });
    for (const k of ['riceRate', 'riceAmount', 'deduction', 'netAmount', 'amountPaid', 'balance']) {
      row.getCell(k).numFmt = '₹#,##0.00';
    }
    if (e.status === 'Cancelled') {
      styleCancelledRow(row);
    }
  }

  // Tab 3: Sales Bills
  const billsSheet = workbook.addWorksheet('Bills');
  billsSheet.columns = [
    { header: 'Bill ID', key: 'billId', width: 22 },
    { header: 'Bill number', key: 'billNumber', width: 15 },
    { header: 'Date and time', key: 'dateTime', width: 22 },
    { header: 'Customer ID', key: 'customerId', width: 18 },
    { header: 'Customer name', key: 'customerName', width: 22 },
    { header: 'Customer phone', key: 'customerPhone', width: 15 },
    { header: 'Total amount', key: 'totalAmount', width: 15 },
    { header: 'Amount received', key: 'amountReceived', width: 15 },
    { header: 'Balance', key: 'balance', width: 14 },
    { header: 'Payment status', key: 'paymentStatus', width: 15 },
    { header: 'Created by', key: 'createdBy', width: 14 },
    { header: 'Bill status', key: 'billStatus', width: 13 },
    { header: 'Cancel reason', key: 'cancelReason', width: 24 },
  ];
  styleHeaderRow(billsSheet);

  for (const bill of data.bills) {
    const row = billsSheet.addRow({
      billId: sanitizeSpreadsheetText(bill.billId),
      billNumber: sanitizeSpreadsheetText(bill.billNumber),
      dateTime: sanitizeSpreadsheetText(bill.dateTime),
      customerId: sanitizeSpreadsheetText(bill.customerId),
      customerName: sanitizeSpreadsheetText(bill.customerName),
      customerPhone: sanitizeSpreadsheetText(bill.customerPhone),
      totalAmount: bill.totalAmount,
      amountReceived: bill.amountReceived,
      balance: bill.balance,
      paymentStatus: sanitizeSpreadsheetText(bill.paymentStatus),
      createdBy: sanitizeSpreadsheetText(bill.createdBy),
      billStatus: sanitizeSpreadsheetText(bill.billStatus),
      cancelReason: sanitizeSpreadsheetText(bill.cancelReason ?? ''),
    });
    row.getCell('totalAmount').numFmt = '₹#,##0.00';
    row.getCell('amountReceived').numFmt = '₹#,##0.00';
    row.getCell('balance').numFmt = '₹#,##0.00';
    if (bill.billStatus === 'Cancelled') {
      styleCancelledRow(row);
    }
  }

  // Tab 4: Bill Items
  const itemsSheet = workbook.addWorksheet('Bill Items');
  itemsSheet.columns = [
    { header: 'Bill ID', key: 'billId', width: 22 },
    { header: 'Product name', key: 'productName', width: 24 },
    { header: 'Quantity kg', key: 'quantityKg', width: 14 },
    { header: 'Rate per kg', key: 'ratePerKg', width: 14 },
    { header: 'Line total', key: 'lineTotal', width: 15 },
  ];
  styleHeaderRow(itemsSheet);

  for (const item of data.billItems) {
    const label = item.productNameTe
      ? `${item.productNameEn} / ${item.productNameTe}`
      : item.productNameEn;
    const row = itemsSheet.addRow({
      billId: sanitizeSpreadsheetText(item.billId),
      productName: sanitizeSpreadsheetText(label),
      quantityKg: item.quantityKg,
      ratePerKg: item.ratePerKg,
      lineTotal: item.lineTotal,
    });
    row.getCell('ratePerKg').numFmt = '₹#,##0.00';
    row.getCell('lineTotal').numFmt = '₹#,##0.00';
  }

  // Tab 5: Settlements (Baaki Ledger Payments)
  const settlementsSheet = workbook.addWorksheet('Settlements');
  settlementsSheet.columns = [
    { header: 'Settlement ID', key: 'settlementId', width: 20 },
    { header: 'Date & Time', key: 'dateTime', width: 22 },
    { header: 'Customer Name', key: 'customerName', width: 22 },
    { header: 'Phone', key: 'customerPhone', width: 15 },
    { header: 'Type', key: 'type', width: 24 },
    { header: 'Amount (₹)', key: 'amount', width: 15 },
    { header: 'Note', key: 'note', width: 28 },
    { header: 'Recorded By', key: 'createdBy', width: 14 },
  ];
  styleHeaderRow(settlementsSheet);

  for (const s of data.settlements) {
    const row = settlementsSheet.addRow({
      settlementId: sanitizeSpreadsheetText(s.settlementId),
      dateTime: sanitizeSpreadsheetText(s.dateTime),
      customerName: sanitizeSpreadsheetText(s.customerName),
      customerPhone: sanitizeSpreadsheetText(s.customerPhone),
      type: s.direction === 'out' ? 'Paid to Farmer (ఇచ్చాం)' : 'Received from Customer (తీసుకున్నాం)',
      amount: s.amount,
      note: sanitizeSpreadsheetText(s.note),
      createdBy: sanitizeSpreadsheetText(s.createdBy),
    });
    row.getCell('amount').numFmt = '₹#,##0.00';
  }

  // Tab 6: Stock
  const stockSheet = workbook.addWorksheet('Stock');
  stockSheet.columns = [
    { header: 'Item', key: 'item', width: 24 },
    { header: 'In from Paddy (kg)', key: 'inKg', width: 18 },
    { header: 'Sold (kg)', key: 'outKg', width: 15 },
    { header: 'Current Stock (kg)', key: 'balanceKg', width: 18 },
  ];
  styleHeaderRow(stockSheet);

  const { stock } = summary;
  for (const s of [stock.rice, stock.thavudu, stock.nukalu, stock.palace]) {
    stockSheet.addRow({
      item: sanitizeSpreadsheetText(`${s.nameEn} / ${s.nameTe}`),
      inKg: s.inKg,
      outKg: s.outKg,
      balanceKg: s.balanceKg,
    });
  }

  // Tab 7: Customers
  const customersSheet = workbook.addWorksheet('Customers');
  customersSheet.columns = [
    { header: 'Customer ID', key: 'customerId', width: 18 },
    { header: 'Name', key: 'name', width: 24 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Village/address', key: 'village', width: 24 },
    { header: 'Date added', key: 'dateAdded', width: 22 },
  ];
  styleHeaderRow(customersSheet);

  for (const c of data.customers) {
    customersSheet.addRow({
      customerId: sanitizeSpreadsheetText(c.customerId),
      name: sanitizeSpreadsheetText(c.name),
      phone: sanitizeSpreadsheetText(c.phone),
      village: sanitizeSpreadsheetText(c.village),
      dateAdded: sanitizeSpreadsheetText(c.dateAdded),
    });
  }

  // Tab 8: Settings
  const settingsSheet = workbook.addWorksheet('Settings');
  settingsSheet.columns = [
    { header: 'Setting', key: 'key', width: 28 },
    { header: 'Value', key: 'value', width: 46 },
  ];
  styleHeaderRow(settingsSheet);

  settingsSheet.addRow({
    key: 'Mill name',
    value: sanitizeSpreadsheetText(data.settings.millName),
  });
  settingsSheet.addRow({
    key: 'Mill location',
    value: sanitizeSpreadsheetText(data.settings.millLocation),
  });
  settingsSheet.addRow({
    key: 'Mill phone number',
    value: sanitizeSpreadsheetText(data.settings.millPhone),
  });
  for (const prod of data.settings.products) {
    settingsSheet.addRow({
      key: `Product: ${prod.nameEn} / ${prod.nameTe}`,
      value: sanitizeSpreadsheetText(
        `${prod.enabled ? 'Enabled' : 'Disabled'} | Paddy Rate: ${
          prod.paddyRate !== null ? `₹${prod.paddyRate}/kg` : 'Not set'
        } | Sale Rate: ${prod.defaultRate !== null ? `₹${prod.defaultRate}/kg` : 'Not set'}`
      ),
    });
  }

  // Tab 9: Activity Log (Excel reserves the exact name "History")
  const activitySheet = workbook.addWorksheet('Activity Log');
  activitySheet.columns = [
    { header: 'Date and time', key: 'dateTime', width: 22 },
    { header: 'User', key: 'user', width: 14 },
    { header: 'Action', key: 'action', width: 22 },
    { header: 'Reference', key: 'reference', width: 20 },
    { header: 'Details / Reason', key: 'reason', width: 38 },
  ];
  styleHeaderRow(activitySheet);

  for (const act of data.activity) {
    activitySheet.addRow({
      dateTime: sanitizeSpreadsheetText(act.dateTime),
      user: sanitizeSpreadsheetText(act.user),
      action: sanitizeSpreadsheetText(act.action),
      reference: sanitizeSpreadsheetText(act.reference),
      reason: sanitizeSpreadsheetText(act.reason),
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function escapeCsvCell(value: string | number): string {
  const safe = typeof value === 'string' ? sanitizeSpreadsheetText(value) : String(value);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvString(
  tab: 'paddy' | 'bills' | 'bill-items' | 'settlements' | 'customers' | 'activity',
  data: MillDataset
): string {
  const rows: Array<Array<string | number>> = [];

  if (tab === 'paddy') {
    rows.push([
      'Entry ID',
      'Receipt #',
      'Date & Time',
      'Customer Name',
      'Phone',
      'Rice kg',
      'Rice Rate',
      'Rice Amount',
      'By-Product Deduction',
      'Net Payable',
      'Paid',
      'Baaki (We Owe)',
      'Payment Status',
      'Status',
      'Cancel Reason',
    ]);
    for (const e of data.paddyEntries) {
      rows.push([
        e.entryId,
        e.entryNumber,
        e.dateTime,
        e.customerName,
        e.customerPhone,
        e.riceKg,
        e.riceRate,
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
  } else if (tab === 'bills') {
    rows.push([
      'Bill ID',
      'Bill number',
      'Date and time',
      'Customer ID',
      'Customer name',
      'Customer phone',
      'Total amount',
      'Amount received',
      'Balance',
      'Payment status',
      'Created by',
      'Bill status',
      'Cancel reason',
    ]);
    for (const b of data.bills) {
      rows.push([
        b.billId,
        b.billNumber,
        b.dateTime,
        b.customerId,
        b.customerName,
        b.customerPhone,
        b.totalAmount,
        b.amountReceived,
        b.balance,
        b.paymentStatus,
        b.createdBy,
        b.billStatus,
        b.cancelReason ?? '',
      ]);
    }
  } else if (tab === 'bill-items') {
    rows.push(['Bill ID', 'Product name', 'Quantity kg', 'Rate per kg', 'Line total']);
    for (const i of data.billItems) {
      rows.push([
        i.billId,
        i.productNameTe ? `${i.productNameEn} / ${i.productNameTe}` : i.productNameEn,
        i.quantityKg,
        i.ratePerKg,
        i.lineTotal,
      ]);
    }
  } else if (tab === 'settlements') {
    rows.push(['Settlement ID', 'Date & Time', 'Customer Name', 'Phone', 'Direction', 'Amount', 'Note']);
    for (const s of data.settlements) {
      rows.push([
        s.settlementId,
        s.dateTime,
        s.customerName,
        s.customerPhone,
        s.direction === 'out' ? 'Paid to Farmer' : 'Received from Customer',
        s.amount,
        s.note,
      ]);
    }
  } else if (tab === 'customers') {
    rows.push(['Customer ID', 'Name', 'Phone', 'Village/address', 'Date added']);
    for (const c of data.customers) {
      rows.push([c.customerId, c.name, c.phone, c.village, c.dateAdded]);
    }
  } else {
    rows.push(['Date and time', 'User', 'Action', 'Reference', 'Reason']);
    for (const a of data.activity) {
      rows.push([a.dateTime, a.user, a.action, a.reference, a.reason]);
    }
  }

  return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}
