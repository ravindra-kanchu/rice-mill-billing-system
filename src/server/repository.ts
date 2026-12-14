import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActivityRecord,
  Bill,
  BillItem,
  ByProductKey,
  CreateBillPayload,
  CreatePaddyEntryPayload,
  CreateSettlementPayload,
  Customer,
  CustomerWithStats,
  DailyCsvFileInfo,
  DashboardSummary,
  ItemKey,
  MillSettings,
  PaddyByProductItem,
  PaddyEntry,
  ProductConfig,
  Settlement,
  StockSummary,
  StorageMode,
} from '../types/mill.ts';
import { BY_PRODUCT_KEYS, DEFAULT_PRODUCTS, DEFAULT_SETTINGS } from '../types/mill.ts';
import {
  computePaymentStatus,
  getFolderPartsForIsoDate,
  getISTDateTimeNow,
  normalizePhone,
  roundMoney,
} from '../utils/formatters.ts';
import {
  buildDailyCsvContent,
  listDailyCsvFilesFromState,
  resolveServerExportRoot,
  writeDailyCsvFileToDisk,
} from './dailyCsvStore.ts';
import { buildCsvString, buildExcelWorkbookBuffer, type MillDataset } from './excelBuilder.ts';
import { resolveWritableDataDir } from './storagePaths.ts';

export interface MillRepository {
  getStorageInfo(): {
    storageMode: StorageMode;
    spreadsheetUrl: string | null;
    serverExportDir: string;
  };
  getSettings(): Promise<MillSettings>;
  updateSettings(next: MillSettings, actor: string): Promise<MillSettings>;
  listPaddyEntries(): Promise<PaddyEntry[]>;
  createPaddyEntry(payload: CreatePaddyEntryPayload): Promise<PaddyEntry>;
  cancelPaddyEntry(entryId: string, reason: string, actor: string): Promise<PaddyEntry>;
  listBills(): Promise<Bill[]>;
  createBill(payload: CreateBillPayload): Promise<Bill>;
  cancelBill(billId: string, reason: string, actor: string): Promise<Bill>;
  listSettlements(): Promise<Settlement[]>;
  createSettlement(payload: CreateSettlementPayload, actor: string): Promise<Settlement>;
  listCustomersWithStats(): Promise<CustomerWithStats[]>;
  listActivity(): Promise<ActivityRecord[]>;
  getDashboardSummary(fromIsoDate?: string, toIsoDate?: string): Promise<DashboardSummary>;
  listDailyCsvFiles(): Promise<DailyCsvFileInfo[]>;
  getDailyCsv(isoDate: string): Promise<{ fileName: string; relativePath: string; content: string }>;
  exportExcelBuffer(): Promise<Buffer>;
  exportCsv(
    tab: 'paddy' | 'bills' | 'bill-items' | 'settlements' | 'customers' | 'activity'
  ): Promise<string>;
}

/**
 * Normalize legacy product IDs (broken_rice -> nukalu, bran -> thavudu, husk -> palace)
 * so existing saved bills and settings stay 100% compatible.
 */
function normalizeItemKey(rawId: string): ItemKey {
  const lower = String(rawId || '').toLowerCase().trim();
  if (lower === 'rice') return 'rice';
  if (lower === 'thavudu' || lower === 'bran') return 'thavudu';
  if (lower === 'nukalu' || lower === 'broken_rice') return 'nukalu';
  if (lower === 'palace' || lower === 'husk') return 'palace';
  return 'rice';
}

function normalizeProductsList(raw?: Partial<ProductConfig>[]): ProductConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_PRODUCTS.map((p) => ({ ...p }));
  }
  const byId = new Map<ItemKey, ProductConfig>();
  for (const def of DEFAULT_PRODUCTS) {
    byId.set(def.id, { ...def });
  }
  for (const item of raw) {
    const key = normalizeItemKey(String(item.id ?? ''));
    const existing = byId.get(key);
    if (!existing) continue;
    byId.set(key, {
      id: key,
      nameEn: String(item.nameEn ?? existing.nameEn).trim() || existing.nameEn,
      nameTe: String(item.nameTe ?? existing.nameTe).trim() || existing.nameTe,
      enabled: item.enabled !== undefined ? Boolean(item.enabled) : existing.enabled,
      defaultRate:
        item.defaultRate === null || item.defaultRate === undefined || String(item.defaultRate) === ''
          ? null
          : roundMoney(Number(item.defaultRate)),
      paddyRate:
        item.paddyRate === null || item.paddyRate === undefined || String(item.paddyRate) === ''
          ? null
          : roundMoney(Number(item.paddyRate)),
    });
  }
  return ['rice', 'thavudu', 'nukalu', 'palace'].map((k) => byId.get(k as ItemKey)!);
}

function validateCreateBillPayload(payload: CreateBillPayload) {
  const customerName = String(payload.customerName ?? '').trim();
  const customerPhone = normalizePhone(String(payload.customerPhone ?? ''));
  const customerVillage = String(payload.customerVillage ?? '').trim();
  const createdBy = String(payload.createdBy ?? 'Operator').trim() || 'Operator';

  if (!customerName || customerName.length > 100) {
    throw new Error('Customer name is required (max 100 characters).');
  }
  if (customerPhone.length > 20) {
    throw new Error('Customer phone number is too long.');
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new Error('Please add at least one product row.');
  }
  if (payload.items.length > 25) {
    throw new Error('Too many product rows on one bill.');
  }

  const normalizedItems = payload.items.map((item, idx) => {
    const qty = Number(item.quantityKg);
    const rate = Number(item.ratePerKg);
    const nameEn = String(item.productNameEn ?? '').trim();
    const nameTe = String(item.productNameTe ?? '').trim();
    const productId = normalizeItemKey(String(item.productId ?? 'rice'));

    if (!nameEn && !nameTe) {
      throw new Error(`Row ${idx + 1}: Product name is required.`);
    }
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1000000) {
      throw new Error(`Row ${idx + 1}: Quantity (kg) must be greater than zero.`);
    }
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100000) {
      throw new Error(`Row ${idx + 1}: Rate per kg must be greater than zero.`);
    }

    const lineTotal = roundMoney(qty * rate);
    return {
      productId,
      productNameEn: nameEn || nameTe,
      productNameTe: nameTe || nameEn,
      quantityKg: roundMoney(qty),
      ratePerKg: roundMoney(rate),
      lineTotal,
    };
  });

  const totalAmount = roundMoney(normalizedItems.reduce((sum, r) => sum + r.lineTotal, 0));
  const rawReceived =
    payload.amountReceived === undefined || payload.amountReceived === null
      ? 0
      : Number(payload.amountReceived);

  if (!Number.isFinite(rawReceived) || rawReceived < 0) {
    throw new Error('Amount received cannot be negative.');
  }
  const amountReceived = roundMoney(rawReceived);
  if (amountReceived > totalAmount) {
    throw new Error('Amount received cannot be greater than the bill total.');
  }

  const balance = roundMoney(totalAmount - amountReceived);
  if (balance > 0 && customerPhone.length < 10) {
    throw new Error('10-digit customer phone number is required when balance remains.');
  }

  return {
    customerName,
    customerPhone,
    customerVillage,
    amountReceived,
    createdBy,
    items: normalizedItems,
    totalAmount,
    balance,
  };
}

function validateCreatePaddyPayload(payload: CreatePaddyEntryPayload, settings: MillSettings) {
  const customerName = String(payload.customerName ?? '').trim();
  const customerPhone = normalizePhone(String(payload.customerPhone ?? ''));
  const customerVillage = String(payload.customerVillage ?? '').trim();
  const createdBy = String(payload.createdBy ?? 'Operator').trim() || 'Operator';

  if (!customerName || customerName.length > 100) {
    throw new Error('Customer / Farmer name is required.');
  }
  if (!/^\d{10}$/.test(customerPhone)) {
    throw new Error('Please enter a valid 10-digit phone number.');
  }

  const riceKg = Number(payload.riceKg);
  const riceRate = Number(payload.riceRate);
  if (!Number.isFinite(riceKg) || riceKg <= 0 || riceKg > 1000000) {
    throw new Error('Rice quantity (kg) must be greater than zero.');
  }
  if (!Number.isFinite(riceRate) || riceRate <= 0 || riceRate > 100000) {
    throw new Error('Rice rate (₹/kg) must be greater than zero.');
  }

  const riceAmount = roundMoney(riceKg * riceRate);

  const byProductMap = new Map<ByProductKey, { kg: number; rate: number; takenByCustomer: boolean }>();
  if (Array.isArray(payload.byProducts)) {
    for (const bp of payload.byProducts) {
      if (!BY_PRODUCT_KEYS.includes(bp.key)) continue;
      const kg = Number(bp.kg || 0);
      const rate = Number(bp.rate || 0);
      if (!Number.isFinite(kg) || kg < 0 || kg > 1000000) {
        throw new Error(`Invalid kg for ${bp.key}.`);
      }
      if (!Number.isFinite(rate) || rate < 0 || rate > 100000) {
        throw new Error(`Invalid rate for ${bp.key}.`);
      }
      byProductMap.set(bp.key, {
        kg: roundMoney(kg),
        rate: roundMoney(rate),
        takenByCustomer: Boolean(bp.takenByCustomer),
      });
    }
  }

  const byProducts: PaddyByProductItem[] = BY_PRODUCT_KEYS.map((key) => {
    const prodMeta = settings.products.find((p) => p.id === key);
    const input = byProductMap.get(key) ?? { kg: 0, rate: 0, takenByCustomer: false };
    const deductionAmount = input.takenByCustomer ? 0 : roundMoney(input.kg * input.rate);
    return {
      key,
      nameEn: prodMeta?.nameEn ?? key,
      nameTe: prodMeta?.nameTe ?? key,
      kg: input.kg,
      rate: input.rate,
      takenByCustomer: input.takenByCustomer,
      deductionAmount,
    };
  });

  const totalByProductDeduction = roundMoney(
    byProducts.reduce((sum, bp) => sum + bp.deductionAmount, 0)
  );
  const netAmount = roundMoney(riceAmount - totalByProductDeduction);

  const rawPaid =
    payload.amountPaid === undefined || payload.amountPaid === null
      ? netAmount
      : Number(payload.amountPaid);

  if (!Number.isFinite(rawPaid) || rawPaid < 0) {
    throw new Error('Amount paid cannot be negative.');
  }
  const amountPaid = roundMoney(rawPaid);
  if (netAmount >= 0 && amountPaid > netAmount) {
    throw new Error('Amount paid cannot exceed the net payable amount.');
  }

  const balance = roundMoney(netAmount - amountPaid);

  return {
    customerName,
    customerPhone,
    customerVillage,
    createdBy,
    riceKg: roundMoney(riceKg),
    riceRate: roundMoney(riceRate),
    riceAmount,
    byProducts,
    totalByProductDeduction,
    netAmount,
    amountPaid,
    balance,
  };
}

function computeStock(
  paddyEntries: PaddyEntry[],
  bills: Bill[],
  settings: MillSettings
): StockSummary {
  const getMeta = (key: ItemKey) => {
    const p = settings.products.find((item) => item.id === key);
    return { nameEn: p?.nameEn ?? key, nameTe: p?.nameTe ?? key };
  };

  const inMap: Record<ItemKey, number> = { rice: 0, thavudu: 0, nukalu: 0, palace: 0 };
  const outMap: Record<ItemKey, number> = { rice: 0, thavudu: 0, nukalu: 0, palace: 0 };

  for (const e of paddyEntries) {
    if (e.status === 'Cancelled') continue;
    inMap.rice = roundMoney(inMap.rice + e.riceKg);
    for (const bp of e.byProducts) {
      if (!bp.takenByCustomer && bp.kg > 0) {
        inMap[bp.key] = roundMoney(inMap[bp.key] + bp.kg);
      }
    }
  }

  for (const b of bills) {
    if (b.billStatus === 'Cancelled') continue;
    for (const item of b.items) {
      const key = normalizeItemKey(item.productId);
      outMap[key] = roundMoney(outMap[key] + item.quantityKg);
    }
  }

  const makeRow = (key: ItemKey) => {
    const meta = getMeta(key);
    return {
      key,
      nameEn: meta.nameEn,
      nameTe: meta.nameTe,
      inKg: inMap[key],
      outKg: outMap[key],
      balanceKg: roundMoney(inMap[key] - outMap[key]),
    };
  };

  return {
    rice: makeRow('rice'),
    thavudu: makeRow('thavudu'),
    nukalu: makeRow('nukalu'),
    palace: makeRow('palace'),
  };
}

function computeCustomersWithStats(
  customers: Customer[],
  paddyEntries: PaddyEntry[],
  bills: Bill[],
  settlements: Settlement[]
): CustomerWithStats[] {
  const map = new Map<
    string,
    {
      billCount: number;
      paddyCount: number;
      totalPurchases: number;
      totalPaid: number;
      totalPaddyNet: number;
      weOwe: number;
      theyOwe: number;
    }
  >();

  const ensure = (id: string) => {
    let cur = map.get(id);
    if (!cur) {
      cur = {
        billCount: 0,
        paddyCount: 0,
        totalPurchases: 0,
        totalPaid: 0,
        totalPaddyNet: 0,
        weOwe: 0,
        theyOwe: 0,
      };
      map.set(id, cur);
    }
    return cur;
  };

  for (const e of paddyEntries) {
    if (e.status === 'Cancelled') continue;
    const cur = ensure(e.customerId);
    cur.paddyCount += 1;
    cur.totalPaddyNet = roundMoney(cur.totalPaddyNet + e.netAmount);
    cur.weOwe = roundMoney(cur.weOwe + e.balance);
  }

  for (const b of bills) {
    if (b.billStatus === 'Cancelled') continue;
    const cur = ensure(b.customerId);
    cur.billCount += 1;
    cur.totalPurchases = roundMoney(cur.totalPurchases + b.totalAmount);
    cur.totalPaid = roundMoney(cur.totalPaid + b.amountReceived);
    cur.theyOwe = roundMoney(cur.theyOwe + b.balance);
  }

  for (const s of settlements) {
    const cur = ensure(s.customerId);
    if (s.direction === 'out') {
      cur.weOwe = roundMoney(cur.weOwe - s.amount);
    } else {
      cur.theyOwe = roundMoney(cur.theyOwe - s.amount);
      cur.totalPaid = roundMoney(cur.totalPaid + s.amount);
    }
  }

  return customers.map((c) => {
    const s = ensure(c.customerId);
    return {
      ...c,
      ...s,
      totalBalance: s.theyOwe,
    };
  });
}

function computeDashboard(
  paddyEntries: PaddyEntry[],
  bills: Bill[],
  settlements: Settlement[],
  customers: Customer[],
  settings: MillSettings,
  fromIsoDate?: string,
  toIsoDate?: string
): DashboardSummary {
  const inRange = (isoDate: string) => {
    if (fromIsoDate && isoDate < fromIsoDate) return false;
    if (toIsoDate && isoDate > toIsoDate) return false;
    return true;
  };

  let totalBills = 0;
  let totalSales = 0;
  let totalReceived = 0;
  let totalOutstanding = 0;
  let paidCount = 0;
  let partlyPaidCount = 0;
  let notPaidCount = 0;
  let cancelledCount = 0;

  for (const b of bills) {
    if (!inRange(b.isoDate)) continue;
    if (b.billStatus === 'Cancelled') {
      cancelledCount += 1;
      continue;
    }
    totalBills += 1;
    totalSales = roundMoney(totalSales + b.totalAmount);
    totalReceived = roundMoney(totalReceived + b.amountReceived);
    totalOutstanding = roundMoney(totalOutstanding + b.balance);
    if (b.paymentStatus === 'Paid') paidCount += 1;
    else if (b.paymentStatus === 'Partly Paid') partlyPaidCount += 1;
    else notPaidCount += 1;
  }

  let paddyCount = 0;
  let totalRiceKg = 0;
  let farmersPayout = 0;
  let farmersPaid = 0;

  for (const e of paddyEntries) {
    if (!inRange(e.isoDate)) continue;
    if (e.status === 'Cancelled') {
      cancelledCount += 1;
      continue;
    }
    paddyCount += 1;
    totalRiceKg = roundMoney(totalRiceKg + e.riceKg);
    farmersPayout = roundMoney(farmersPayout + e.netAmount);
    farmersPaid = roundMoney(farmersPaid + e.amountPaid);
  }

  const custStats = computeCustomersWithStats(customers, paddyEntries, bills, settlements);
  let totalWeOweAllTime = 0;
  let totalTheyOweAllTime = 0;
  for (const c of custStats) {
    if (c.weOwe > 0) totalWeOweAllTime = roundMoney(totalWeOweAllTime + c.weOwe);
    if (c.theyOwe > 0) totalTheyOweAllTime = roundMoney(totalTheyOweAllTime + c.theyOwe);
  }

  return {
    totalBills,
    totalSales,
    totalReceived,
    totalOutstanding,
    paddyCount,
    totalRiceKg,
    farmersPayout,
    farmersPaid,
    netIncome: roundMoney(totalSales - farmersPayout),
    totalWeOweAllTime,
    totalTheyOweAllTime,
    paidCount,
    partlyPaidCount,
    notPaidCount,
    cancelledCount,
    stock: computeStock(paddyEntries, bills, settings),
  };
}

/**
 * Local Server Workbook + Daily CSV Folder Repository
 * Automatically maintains:
 * 1. ./data/mill_ledger.json
 * 2. ./data/chittamma_rice_industries.xlsx (full 8-tab workbook)
 * 3. <ExportRoot>/chittamma ricemill/<YYYY>/<MonthName>/<YYYY-MM-DD_DayName>.csv
 */
class LocalWorkbookRepository implements MillRepository {
  private readonly dataDir = resolveWritableDataDir();
  private readonly storePath = path.resolve(this.dataDir, 'mill_ledger.json');
  private readonly workbookPath = path.resolve(this.dataDir, 'chittamma_rice_industries.xlsx');
  private writeQueue: Promise<void> = Promise.resolve();
  private processedBillRequests = new Map<string, Bill>();
  private processedPaddyRequests = new Map<string, PaddyEntry>();
  private state: MillDataset;

  constructor() {
    this.state = this.loadInitialState();
    void this.persistWorkbookSafe();
  }

  private loadInitialState(): MillDataset {
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = fs.readFileSync(this.storePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<MillDataset>;
        const settings: MillSettings = {
          millName: parsed.settings?.millName || DEFAULT_SETTINGS.millName,
          millLocation: parsed.settings?.millLocation || DEFAULT_SETTINGS.millLocation,
          millPhone: parsed.settings?.millPhone ?? '',
          products: normalizeProductsList(parsed.settings?.products),
        };
        return {
          paddyEntries: Array.isArray(parsed.paddyEntries) ? parsed.paddyEntries : [],
          bills: Array.isArray(parsed.bills) ? parsed.bills : [],
          billItems: Array.isArray(parsed.billItems) ? parsed.billItems : [],
          settlements: Array.isArray(parsed.settlements) ? parsed.settlements : [],
          customers: Array.isArray(parsed.customers) ? parsed.customers : [],
          settings,
          activity: Array.isArray(parsed.activity) ? parsed.activity : [],
        };
      }
    } catch (err) {
      console.error('Failed to read local mill ledger; starting fresh:', err);
    }

    return {
      paddyEntries: [],
      bills: [],
      billItems: [],
      settlements: [],
      customers: [],
      settings: {
        ...DEFAULT_SETTINGS,
        products: DEFAULT_PRODUCTS.map((p) => ({ ...p })),
      },
      activity: [],
    };
  }

  private async persist(affectedIsoDate?: string): Promise<void> {
    this.writeQueue = this.writeQueue.then(async () => {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      if (!this.storePath.startsWith(this.dataDir + path.sep)) {
        throw new Error('Invalid store path');
      }
      fs.writeFileSync(this.storePath, JSON.stringify(this.state, null, 2), 'utf8');
      await this.persistWorkbookSafe();
      if (affectedIsoDate) {
        try {
          writeDailyCsvFileToDisk(
            affectedIsoDate,
            this.state.paddyEntries,
            this.state.bills,
            this.state.settlements
          );
        } catch (err) {
          console.error('Could not mirror daily CSV to folder:', err);
        }
      }
    });
    await this.writeQueue;
  }

  private async persistWorkbookSafe(): Promise<void> {
    try {
      if (!fs.existsSync(this.dataDir)) {
        fs.mkdirSync(this.dataDir, { recursive: true });
      }
      const summary = computeDashboard(
        this.state.paddyEntries,
        this.state.bills,
        this.state.settlements,
        this.state.customers,
        this.state.settings
      );
      const buffer = await buildExcelWorkbookBuffer(this.state, summary);
      fs.writeFileSync(this.workbookPath, buffer);
    } catch (err) {
      console.error('Could not mirror .xlsx file to disk:', err);
    }
  }

  private resolveOrCreateCustomer(
    customerId: string | undefined,
    name: string,
    phone: string,
    village: string,
    dateTime: string
  ): Customer {
    let customer: Customer | undefined;
    if (customerId) {
      customer = this.state.customers.find((c) => c.customerId === customerId);
    }
    if (!customer) {
      customer = this.state.customers.find(
        (c) =>
          c.name.toLowerCase() === name.toLowerCase() &&
          normalizePhone(c.phone) === phone
      );
    }
    if (!customer) {
      const nextCustNum = this.state.customers.length + 1;
      customer = {
        customerId: `CUST-${String(nextCustNum).padStart(4, '0')}`,
        name,
        phone,
        village,
        dateAdded: dateTime,
      };
      this.state.customers.unshift(customer);
    } else if (village && !customer.village) {
      customer.village = village;
    }
    return customer;
  }

  getStorageInfo() {
    return {
      storageMode: 'local-workbook' as StorageMode,
      spreadsheetUrl: null,
      serverExportDir: resolveServerExportRoot(),
    };
  }

  async getSettings(): Promise<MillSettings> {
    return structuredClone(this.state.settings);
  }

  async updateSettings(next: MillSettings, actor: string): Promise<MillSettings> {
    const millName = String(next.millName ?? '').trim() || DEFAULT_SETTINGS.millName;
    const millLocation = String(next.millLocation ?? '').trim() || DEFAULT_SETTINGS.millLocation;
    const millPhone = normalizePhone(String(next.millPhone ?? ''));

    const products = normalizeProductsList(next.products).map((p) => {
      if (p.defaultRate !== null && (!Number.isFinite(p.defaultRate) || p.defaultRate <= 0)) {
        throw new Error(`Sale rate for ${p.nameEn} must be greater than zero or blank.`);
      }
      if (p.paddyRate !== null && (!Number.isFinite(p.paddyRate) || p.paddyRate <= 0)) {
        throw new Error(`Paddy rate for ${p.nameEn} must be greater than zero or blank.`);
      }
      return p;
    });

    if (!products.some((p) => p.enabled)) {
      throw new Error('At least one product must remain enabled.');
    }

    this.state.settings = { millName, millLocation, millPhone, products };
    const { display } = getISTDateTimeNow();
    this.state.activity.unshift({
      dateTime: display,
      user: actor,
      action: 'Updated Settings',
      reference: millName,
      reason: 'Updated mill heading, product labels, or default rates',
    });

    await this.persist();
    return structuredClone(this.state.settings);
  }

  async listPaddyEntries(): Promise<PaddyEntry[]> {
    return structuredClone(this.state.paddyEntries);
  }

  async createPaddyEntry(payload: CreatePaddyEntryPayload): Promise<PaddyEntry> {
    const reqId = String(payload.clientRequestId ?? '').trim();
    if (reqId && this.processedPaddyRequests.has(reqId)) {
      return structuredClone(this.processedPaddyRequests.get(reqId)!);
    }

    const v = validateCreatePaddyPayload(payload, this.state.settings);
    const { display: dateTime, isoDate } = getISTDateTimeNow();
    const customer = this.resolveOrCreateCustomer(
      payload.customerId,
      v.customerName,
      v.customerPhone,
      v.customerVillage,
      dateTime
    );

    const nextSeq = this.state.paddyEntries.length + 1;
    const entryNumber = `PAD-${String(nextSeq).padStart(4, '0')}`;
    const entryId = `PADDY-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const paymentStatus = computePaymentStatus(v.netAmount, v.amountPaid);

    const entry: PaddyEntry = {
      entryId,
      entryNumber,
      dateTime,
      isoDate,
      customerId: customer.customerId,
      customerName: customer.name,
      customerPhone: customer.phone,
      riceKg: v.riceKg,
      riceRate: v.riceRate,
      riceAmount: v.riceAmount,
      byProducts: v.byProducts,
      totalByProductDeduction: v.totalByProductDeduction,
      netAmount: v.netAmount,
      amountPaid: v.amountPaid,
      balance: v.balance,
      paymentStatus,
      createdBy: v.createdBy,
      status: 'Active',
    };

    this.state.paddyEntries.unshift(entry);
    this.state.activity.unshift({
      dateTime,
      user: v.createdBy,
      action: 'Paddy Entry',
      reference: entryNumber,
      reason: `${customer.name} (${customer.phone}) · Rice ${v.riceKg}kg · Net ₹${v.netAmount} · Paid ₹${v.amountPaid}`,
    });

    await this.persist(isoDate);

    if (reqId) {
      this.processedPaddyRequests.set(reqId, entry);
      if (this.processedPaddyRequests.size > 500) {
        const first = this.processedPaddyRequests.keys().next().value;
        if (first) this.processedPaddyRequests.delete(first);
      }
    }

    return structuredClone(entry);
  }

  async cancelPaddyEntry(entryId: string, reason: string, actor: string): Promise<PaddyEntry> {
    const cleanReason = String(reason ?? '').trim();
    if (cleanReason.length < 3) {
      throw new Error('Please enter a short reason for cancelling this paddy entry.');
    }
    const entry = this.state.paddyEntries.find((e) => e.entryId === entryId);
    if (!entry) throw new Error('Paddy entry not found.');
    if (entry.status === 'Cancelled') throw new Error('This paddy entry is already cancelled.');

    const { display } = getISTDateTimeNow();
    entry.status = 'Cancelled';
    entry.cancelReason = cleanReason;
    entry.cancelledAt = display;

    this.state.activity.unshift({
      dateTime: display,
      user: actor,
      action: 'Cancelled Paddy Entry',
      reference: entry.entryNumber,
      reason: cleanReason,
    });

    await this.persist(entry.isoDate);
    return structuredClone(entry);
  }

  async listBills(): Promise<Bill[]> {
    return structuredClone(this.state.bills);
  }

  async createBill(payload: CreateBillPayload): Promise<Bill> {
    const reqId = String(payload.clientRequestId ?? '').trim();
    if (reqId && this.processedBillRequests.has(reqId)) {
      return structuredClone(this.processedBillRequests.get(reqId)!);
    }

    const validated = validateCreateBillPayload(payload);
    const { display: dateTime, isoDate } = getISTDateTimeNow();
    const customer = this.resolveOrCreateCustomer(
      payload.customerId,
      validated.customerName,
      validated.customerPhone,
      validated.customerVillage,
      dateTime
    );

    const nextSeq = this.state.bills.length + 1;
    const billNumber = `CRI-${String(nextSeq).padStart(4, '0')}`;
    const billId = `BILL-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const paymentStatus = computePaymentStatus(validated.totalAmount, validated.amountReceived);

    const billItems: BillItem[] = validated.items.map((item) => ({
      billId,
      productId: item.productId,
      productNameEn: item.productNameEn,
      productNameTe: item.productNameTe,
      quantityKg: item.quantityKg,
      ratePerKg: item.ratePerKg,
      lineTotal: item.lineTotal,
    }));

    const bill: Bill = {
      billId,
      billNumber,
      dateTime,
      isoDate,
      customerId: customer.customerId,
      customerName: customer.name,
      customerPhone: customer.phone,
      totalAmount: validated.totalAmount,
      amountReceived: validated.amountReceived,
      balance: validated.balance,
      paymentStatus,
      createdBy: validated.createdBy,
      billStatus: 'Active',
      items: billItems,
    };

    this.state.bills.unshift(bill);
    this.state.billItems.unshift(...billItems);
    this.state.activity.unshift({
      dateTime,
      user: validated.createdBy,
      action: 'Sale Bill',
      reference: billNumber,
      reason: `${customer.name} · Total ₹${validated.totalAmount} · Received ₹${validated.amountReceived}`,
    });

    await this.persist(isoDate);

    if (reqId) {
      this.processedBillRequests.set(reqId, bill);
      if (this.processedBillRequests.size > 500) {
        const firstKey = this.processedBillRequests.keys().next().value;
        if (firstKey) this.processedBillRequests.delete(firstKey);
      }
    }

    return structuredClone(bill);
  }

  async cancelBill(billId: string, reason: string, actor: string): Promise<Bill> {
    const cleanReason = String(reason ?? '').trim();
    if (cleanReason.length < 3) {
      throw new Error('Please enter a short reason for cancelling this bill.');
    }
    const bill = this.state.bills.find((b) => b.billId === billId);
    if (!bill) throw new Error('Bill not found.');
    if (bill.billStatus === 'Cancelled') throw new Error('This bill is already cancelled.');

    const { display } = getISTDateTimeNow();
    bill.billStatus = 'Cancelled';
    bill.cancelReason = cleanReason;
    bill.cancelledAt = display;

    this.state.activity.unshift({
      dateTime: display,
      user: actor,
      action: 'Cancelled Sale Bill',
      reference: bill.billNumber,
      reason: cleanReason,
    });

    await this.persist(bill.isoDate);
    return structuredClone(bill);
  }

  async listSettlements(): Promise<Settlement[]> {
    return structuredClone(this.state.settlements);
  }

  async createSettlement(payload: CreateSettlementPayload, actor: string): Promise<Settlement> {
    const customer = this.state.customers.find((c) => c.customerId === payload.customerId);
    if (!customer) throw new Error('Customer not found.');
    if (payload.direction !== 'out' && payload.direction !== 'in') {
      throw new Error('Invalid settlement direction.');
    }
    const amt = Number(payload.amount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 10000000) {
      throw new Error('Settlement amount must be greater than zero.');
    }

    const { display: dateTime, isoDate } = getISTDateTimeNow();
    const settlementId = `SET-${String(this.state.settlements.length + 1).padStart(4, '0')}`;
    const cleanAmount = roundMoney(amt);
    const note = String(payload.note ?? '').trim();

    const settlement: Settlement = {
      settlementId,
      dateTime,
      isoDate,
      customerId: customer.customerId,
      customerName: customer.name,
      customerPhone: customer.phone,
      direction: payload.direction,
      amount: cleanAmount,
      note,
      createdBy: actor,
    };

    this.state.settlements.unshift(settlement);
    this.state.activity.unshift({
      dateTime,
      user: actor,
      action: payload.direction === 'out' ? 'Baaki Paid to Farmer' : 'Baaki Received',
      reference: settlementId,
      reason: `${customer.name} (${customer.phone || '-'}) · ₹${cleanAmount}${note ? ` · ${note}` : ''}`,
    });

    await this.persist(isoDate);
    return structuredClone(settlement);
  }

  async listCustomersWithStats(): Promise<CustomerWithStats[]> {
    return computeCustomersWithStats(
      this.state.customers,
      this.state.paddyEntries,
      this.state.bills,
      this.state.settlements
    );
  }

  async listActivity(): Promise<ActivityRecord[]> {
    return structuredClone(this.state.activity.slice(0, 300));
  }

  async getDashboardSummary(fromIsoDate?: string, toIsoDate?: string): Promise<DashboardSummary> {
    return computeDashboard(
      this.state.paddyEntries,
      this.state.bills,
      this.state.settlements,
      this.state.customers,
      this.state.settings,
      fromIsoDate,
      toIsoDate
    );
  }

  async listDailyCsvFiles(): Promise<DailyCsvFileInfo[]> {
    return listDailyCsvFilesFromState(
      this.state.paddyEntries,
      this.state.bills,
      this.state.settlements
    );
  }

  async getDailyCsv(
    isoDate: string
  ): Promise<{ fileName: string; relativePath: string; content: string }> {
    const { fileName, relativePath } = getFolderPartsForIsoDate(isoDate);
    const content = buildDailyCsvContent(
      isoDate,
      this.state.paddyEntries,
      this.state.bills,
      this.state.settlements
    );
    return { fileName, relativePath, content };
  }

  async exportExcelBuffer(): Promise<Buffer> {
    const summary = computeDashboard(
      this.state.paddyEntries,
      this.state.bills,
      this.state.settlements,
      this.state.customers,
      this.state.settings
    );
    return buildExcelWorkbookBuffer(this.state, summary);
  }

  async exportCsv(
    tab: 'paddy' | 'bills' | 'bill-items' | 'settlements' | 'customers' | 'activity'
  ): Promise<string> {
    return buildCsvString(tab, this.state);
  }
}

export function createMillRepository(): MillRepository {
  return new LocalWorkbookRepository();
}
