export type PaymentStatus = 'Paid' | 'Partly Paid' | 'Not Paid';

export type BillStatus = 'Active' | 'Cancelled';

export type StorageMode = 'google-sheets' | 'local-workbook';

export type ByProductKey = 'thavudu' | 'nukalu' | 'palace';
export type ItemKey = 'rice' | ByProductKey;

export interface ProductConfig {
  id: ItemKey;
  nameEn: string;
  nameTe: string;
  enabled: boolean;
  defaultRate: number | null; // Default Sale rate (₹/kg)
  paddyRate: number | null; // Default Paddy / Miller buy rate (₹/kg)
}

export interface MillSettings {
  millName: string;
  millLocation: string;
  millPhone: string;
  products: ProductConfig[];
}

export interface BillItem {
  billId: string;
  productId: string;
  productNameEn: string;
  productNameTe: string;
  quantityKg: number;
  ratePerKg: number;
  lineTotal: number;
}

export interface Bill {
  billId: string;
  billNumber: string;
  dateTime: string;
  isoDate: string; // YYYY-MM-DD in Asia/Kolkata
  customerId: string;
  customerName: string;
  customerPhone: string;
  totalAmount: number;
  amountReceived: number;
  balance: number;
  paymentStatus: PaymentStatus;
  createdBy: string;
  billStatus: BillStatus;
  cancelReason?: string;
  cancelledAt?: string;
  items: BillItem[];
}

export interface PaddyByProductItem {
  key: ByProductKey;
  nameEn: string;
  nameTe: string;
  kg: number;
  rate: number;
  takenByCustomer: boolean; // true = customer takes it (amount unchanged); false = miller buys it (deducted)
  deductionAmount: number; // 0 if takenByCustomer, else kg * rate
}

export interface PaddyEntry {
  entryId: string;
  entryNumber: string;
  dateTime: string;
  isoDate: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  riceKg: number;
  riceRate: number;
  riceAmount: number;
  byProducts: PaddyByProductItem[];
  totalByProductDeduction: number;
  netAmount: number;
  amountPaid: number;
  balance: number; // We owe farmer (netAmount - amountPaid)
  paymentStatus: PaymentStatus;
  createdBy: string;
  status: BillStatus;
  cancelReason?: string;
  cancelledAt?: string;
}

export interface Settlement {
  settlementId: string;
  dateTime: string;
  isoDate: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  direction: 'out' | 'in'; // 'out' = paid to farmer (ఇచ్చాం), 'in' = received from customer (తీసుకున్నాం)
  amount: number;
  note: string;
  createdBy: string;
}

export interface Customer {
  customerId: string;
  name: string;
  phone: string;
  village: string;
  dateAdded: string;
}

export interface CustomerWithStats extends Customer {
  billCount: number;
  paddyCount: number;
  totalPurchases: number; // Sales total
  totalPaid: number; // Sales received + in settlements
  totalBalance: number; // Legacy alias for theyOwe
  totalPaddyNet: number;
  weOwe: number; // మనం ఇవ్వాలి (to farmer)
  theyOwe: number; // వాళ్ళు ఇవ్వాలి (from customer)
}

export interface ActivityRecord {
  dateTime: string;
  user: string;
  action: string;
  reference: string;
  reason: string;
}

export interface StockRow {
  key: ItemKey;
  nameEn: string;
  nameTe: string;
  inKg: number;
  outKg: number;
  balanceKg: number;
}

export interface StockSummary {
  rice: StockRow;
  thavudu: StockRow;
  nukalu: StockRow;
  palace: StockRow;
}

export interface DashboardSummary {
  totalBills: number; // Active sales count
  totalSales: number; // Sales income
  totalReceived: number; // Sales amount received
  totalOutstanding: number; // Sales balance in range
  paddyCount: number; // Active paddy entries
  totalRiceKg: number; // Total rice kgs from paddy
  farmersPayout: number; // Sum of paddy netAmount
  farmersPaid: number; // Sum of paddy amountPaid
  netIncome: number; // Sales - Farmers Payout
  totalWeOweAllTime: number; // Overall open farmer baaki
  totalTheyOweAllTime: number; // Overall open customer baaki
  paidCount: number;
  partlyPaidCount: number;
  notPaidCount: number;
  cancelledCount: number;
  stock: StockSummary;
}

export interface DailyCsvFileInfo {
  year: string;
  month: string;
  fileName: string;
  relativePath: string;
  isoDate: string;
  paddyCount: number;
  saleCount: number;
  settlementCount: number;
}

export interface AuthStatus {
  isAdmin: boolean;
  hasAdminPasswordConfigured: boolean;
  envPasswordActive: boolean;
  storageMode: StorageMode;
  spreadsheetUrl: string | null;
  serverExportDir: string;
}

export interface CreateBillPayload {
  clientRequestId: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerVillage?: string;
  amountReceived: number;
  createdBy?: string;
  items: Array<{
    productId: string;
    productNameEn: string;
    productNameTe: string;
    quantityKg: number;
    ratePerKg: number;
  }>;
}

export interface CreatePaddyEntryPayload {
  clientRequestId: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerVillage?: string;
  riceKg: number;
  riceRate: number;
  byProducts: Array<{
    key: ByProductKey;
    kg: number;
    rate: number;
    takenByCustomer: boolean;
  }>;
  amountPaid: number;
  createdBy?: string;
}

export interface CreateSettlementPayload {
  customerId: string;
  direction: 'out' | 'in';
  amount: number;
  note?: string;
}

export const BY_PRODUCT_KEYS: ByProductKey[] = ['thavudu', 'nukalu', 'palace'];
export const ALL_ITEM_KEYS: ItemKey[] = ['rice', 'thavudu', 'nukalu', 'palace'];

export const DEFAULT_PRODUCTS: ProductConfig[] = [
  {
    id: 'rice',
    nameEn: 'Rice',
    nameTe: 'బియ్యం',
    enabled: true,
    defaultRate: null,
    paddyRate: null,
  },
  {
    id: 'thavudu',
    nameEn: 'Thavudu (Bran)',
    nameTe: 'తవుడు',
    enabled: true,
    defaultRate: null,
    paddyRate: null,
  },
  {
    id: 'nukalu',
    nameEn: 'Nukalu (Broken rice)',
    nameTe: 'నూకలు',
    enabled: true,
    defaultRate: null,
    paddyRate: null,
  },
  {
    id: 'palace',
    nameEn: 'Palace',
    nameTe: 'Palace',
    enabled: true,
    defaultRate: null,
    paddyRate: null,
  },
];

export const DEFAULT_SETTINGS: MillSettings = {
  millName: 'CHITTAMMA RICE INDUSTRIES',
  millLocation: 'Chintada',
  millPhone: '',
  products: DEFAULT_PRODUCTS,
};
