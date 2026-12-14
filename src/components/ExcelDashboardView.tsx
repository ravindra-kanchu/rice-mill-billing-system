import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderOpen,
  FolderSync,
  History,
  Package,
  RefreshCw,
  Scale,
} from 'lucide-react';
import type {
  ActivityRecord,
  AuthStatus,
  Bill,
  CustomerWithStats,
  DailyCsvFileInfo,
  DashboardSummary,
  MillSettings,
  PaddyEntry,
} from '../types/mill.ts';
import {
  createSettlementApi,
  downloadCsvBackup,
  downloadDailyCsvFile,
  downloadExcelBackup,
  fetchDashboard,
} from '../services/api.ts';
import {
  connectDesktopFolder,
  disconnectDesktopFolder,
  getConnectedDesktopFolderName,
  isDesktopFolderApiSupported,
  syncAllDatesToDesktopFolder,
  syncSingleDateToDesktopFolder,
} from '../services/desktopFolderSync.ts';
import {
  formatINR,
  formatQty,
  getFolderPartsForIsoDate,
  getISTDateOffset,
  getISTDateTimeNow,
} from '../utils/formatters.ts';
import { OwnerAuthGate } from './OwnerAuthGate.tsx';

type RangeKey = 'today' | '7d' | '30d' | 'all' | 'custom';
type AdminSubTab = 'report' | 'stock' | 'ledger' | 'excel' | 'history';

interface ExcelDashboardViewProps {
  auth: AuthStatus;
  settings: MillSettings;
  paddyEntries: PaddyEntry[];
  bills: Bill[];
  customers: CustomerWithStats[];
  onOwnerAuthenticated: () => void;
  onDataChanged: () => void;
}

export function ExcelDashboardView({
  auth,
  paddyEntries,
  bills,
  customers,
  onOwnerAuthenticated,
  onDataChanged,
}: ExcelDashboardViewProps) {
  const todayIso = useMemo(() => getISTDateTimeNow().isoDate, []);
  const todayFolder = useMemo(() => getFolderPartsForIsoDate(todayIso), [todayIso]);

  const [subTab, setSubTab] = useState<AdminSubTab>('report');
  const [range, setRange] = useState<RangeKey>('today');
  const [customFrom, setCustomFrom] = useState(() => getISTDateOffset(7));
  const [customTo, setCustomTo] = useState(todayIso);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [activity, setActivity] = useState<ActivityRecord[]>([]);
  const [dailyFiles, setDailyFiles] = useState<DailyCsvFileInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Baaki Ledger settle state
  const [settleInputs, setSettleInputs] = useState<Record<string, string>>({});
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [settleMessage, setSettleMessage] = useState<string | null>(null);

  // Excel & Desktop Folder Sync state
  const [downloading, setDownloading] = useState<string | null>(null);
  const [desktopFolderName, setDesktopFolderName] = useState<string | null>(() =>
    getConnectedDesktopFolderName()
  );
  const [syncingDesktop, setSyncingDesktop] = useState(false);
  const [desktopNotice, setDesktopNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const loadSummary = useCallback(async () => {
    if (!auth.isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const from =
        range === 'today'
          ? todayIso
          : range === '7d'
          ? getISTDateOffset(6)
          : range === '30d'
          ? getISTDateOffset(29)
          : range === 'custom'
          ? customFrom
          : undefined;
      const to = range === 'today' ? todayIso : range === 'custom' ? customTo : undefined;
      const res = await fetchDashboard(from, to);
      setSummary(res.summary);
      setActivity(res.activity);
      setDailyFiles(res.dailyFiles);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load owner report.');
    } finally {
      setLoading(false);
    }
  }, [auth.isAdmin, range, customFrom, customTo, todayIso]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, paddyEntries.length, bills.length]);

  const openLedgerCustomers = useMemo(
    () => customers.filter((c) => Math.abs(c.weOwe) > 0.01 || Math.abs(c.theyOwe) > 0.01),
    [customers]
  );

  // Group daily CSV files by Year -> Month for clear folder preview
  const groupedDailyFiles = useMemo(() => {
    const groups = new Map<string, DailyCsvFileInfo[]>();
    for (const file of dailyFiles) {
      const key = `${file.year} / ${file.month}`;
      const list = groups.get(key) ?? [];
      list.push(file);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [dailyFiles]);

  if (!auth.isAdmin) {
    return (
      <OwnerAuthGate
        auth={auth}
        title="యజమాని Admin · Owner Dashboard & Excel"
        subtitle="Sign in with your Owner password to open Reports, Stock, Baaki Ledger, History, and Desktop Excel/CSV folder sync."
        onAuthenticated={onOwnerAuthenticated}
      />
    );
  }

  const handleSettle = async (customer: CustomerWithStats, direction: 'out' | 'in') => {
    const raw = settleInputs[customer.customerId] ?? '';
    const amount = parseFloat(raw);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Please enter a settlement amount greater than ₹0.');
      return;
    }

    setSettlingId(customer.customerId);
    setError(null);
    setSettleMessage(null);
    try {
      const settlement = await createSettlementApi({
        customerId: customer.customerId,
        direction,
        amount,
        note: direction === 'out' ? 'Paid to farmer (ఇచ్చాం)' : 'Received from customer (తీసుకున్నాం)',
      });
      setSettleInputs((prev) => ({ ...prev, [customer.customerId]: '' }));
      setSettleMessage(
        `${
          direction === 'out' ? 'ఇచ్చాం (Paid to Farmer)' : 'తీసుకున్నాం (Received)'
        } ${formatINR(amount)} recorded for ${customer.name}.`
      );
      onDataChanged();
      await loadSummary();

      // Auto-sync Desktop folder CSV for today if connected
      try {
        await syncSingleDateToDesktopFolder(settlement.isoDate);
      } catch {
        // Non-fatal
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record settlement.');
    } finally {
      setSettlingId(null);
    }
  };

  const handleConnectDesktopFolder = async () => {
    setDesktopNotice(null);
    setSyncingDesktop(true);
    try {
      const res = await connectDesktopFolder();
      setDesktopFolderName(res.folderName);
      const synced = await syncAllDatesToDesktopFolder();
      setDesktopNotice({
        type: 'ok',
        text: `Connected "${res.folderName}"! Synced ${synced.count} daily CSV file(s) into chittamma ricemill/<Year>/<Month>/<YYYY-MM-DD_Day>.csv. New bills will auto-save there too.`,
      });
    } catch (err) {
      setDesktopNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not connect Desktop folder.',
      });
    } finally {
      setSyncingDesktop(false);
    }
  };

  const handleSyncAllDesktop = async () => {
    setDesktopNotice(null);
    setSyncingDesktop(true);
    try {
      const synced = await syncAllDatesToDesktopFolder();
      setDesktopNotice({
        type: 'ok',
        text: `Synced ${synced.count} daily CSV file(s) into ${desktopFolderName}/chittamma ricemill/<Year>/<Month>/.`,
      });
    } catch (err) {
      setDesktopNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not sync files to Desktop folder.',
      });
    } finally {
      setSyncingDesktop(false);
    }
  };

  const handleDownloadXlsx = async () => {
    setDownloading('xlsx');
    setError(null);
    try {
      await downloadExcelBackup();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel download failed.');
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadDaily = async (file: DailyCsvFileInfo) => {
    setDownloading(file.isoDate);
    setError(null);
    try {
      await downloadDailyCsvFile(file.isoDate, file.fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Daily CSV download failed.');
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadTabCsv = async (
    tab: 'paddy' | 'bills' | 'bill-items' | 'settlements' | 'customers' | 'activity'
  ) => {
    setDownloading(tab);
    setError(null);
    try {
      await downloadCsvBackup(tab);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV download failed.');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-tab Navigation Bar */}
      <div className="mill-card rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E5DFD0] border border-[#D4CCB8] rounded-xl">
          {(
            [
              { id: 'report', label: 'Report · రిపోర్ట్' },
              { id: 'stock', label: 'Stock · స్టాక్' },
              { id: 'ledger', label: `బాకీ Ledger (${openLedgerCustomers.length})` },
              { id: 'excel', label: 'Excel & Desktop Folder' },
              { id: 'history', label: 'History · లాగ్' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap min-h-[38px] ${
                subTab === t.id
                  ? 'bg-[#14402A] text-[#FCE49C] shadow-xs'
                  : 'text-[#3F4842] hover:text-[#18221C]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadSummary()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CFC7B4] bg-[#FBF9F4] hover:bg-[#EFECE3] text-xs font-bold text-[#18221C] min-h-[38px]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: REPORT */}
      {subTab === 'report' && (
        <div className="space-y-5">
          <div className="mill-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFECE3] border border-[#DDD6C6] rounded-xl">
                {(
                  [
                    { id: 'today', label: 'ఈ రోజు · Today' },
                    { id: '7d', label: '7 రోజులు' },
                    { id: '30d', label: '30 రోజులు' },
                    { id: 'all', label: 'అన్నీ · All' },
                    { id: 'custom', label: 'Custom' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRange(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap min-h-[36px] ${
                      range === opt.id
                        ? 'bg-[#14402A] text-white shadow-xs font-semibold'
                        : 'text-[#4B524D] hover:text-[#18221C]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {range === 'custom' && (
              <div className="grid grid-cols-2 sm:max-w-md gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#4B524D] mb-1">From</label>
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-[#CFC7B4] bg-[#FBF9F4] text-xs font-mono-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B524D] mb-1">To</label>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-[#CFC7B4] bg-[#FBF9F4] text-xs font-mono-nums"
                  />
                </div>
              </div>
            )}

            {/* 6 Tonal Harvest KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5 pt-1">
              <div className="p-4 rounded-xl bg-[#F4F2EA] border border-[#DBD4C2]">
                <p className="text-xs font-semibold text-[#4B524D]">Paddy Customers · వడ్లు ఎంట్రీలు</p>
                <p className="text-2xl font-mono-nums font-bold text-[#18221C] mt-1">
                  {summary?.paddyCount ?? 0}
                </p>
                <p className="text-[11px] text-[#5C615D] mt-1 font-mono-nums">
                  మొత్తం బియ్యం: {formatQty(summary?.totalRiceKg ?? 0)} kg
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#FBF3DF] border border-[#E7D4A9]">
                <p className="text-xs font-semibold text-[#7A4708]">Farmers కి చెల్లింపు · Payout (Net)</p>
                <p className="text-2xl font-mono-nums font-bold text-[#7A4708] mt-1">
                  {formatINR(summary?.farmersPayout ?? 0)}
                </p>
                <p className="text-[11px] text-[#7D663F] mt-1 font-mono-nums">
                  Paid now: {formatINR(summary?.farmersPaid ?? 0)}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#E7F2EB] border border-[#C3DEC9]">
                <p className="text-xs font-semibold text-[#14402A]">అమ్మకం ఆదాయం · Sales Income</p>
                <p className="text-2xl font-mono-nums font-bold text-[#14402A] mt-1">
                  {formatINR(summary?.totalSales ?? 0)}
                </p>
                <p className="text-[11px] text-[#355A45] mt-1 font-mono-nums">
                  {summary?.totalBills ?? 0} bills · Received {formatINR(summary?.totalReceived ?? 0)}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#14402A] text-white border border-[#1E593A] shadow-xs">
                <p className="text-xs font-semibold text-emerald-100">Period Balance · Sales − Payout</p>
                <p className="text-2xl font-mono-nums font-bold text-[#FCE49C] mt-1">
                  {formatINR(summary?.netIncome ?? 0)}
                </p>
                <p className="text-[11px] text-emerald-200/80 mt-1">
                  Sales total minus Farmers payout
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#FEF7E6] border border-[#EED39B]">
                <p className="text-xs font-semibold text-[#8A530B]">మనం ఇవ్వాలి · Open Farmer Baaki</p>
                <p className="text-2xl font-mono-nums font-bold text-[#9E5908] mt-1">
                  {formatINR(summary?.totalWeOweAllTime ?? 0)}
                </p>
                <p className="text-[11px] text-[#83663B] mt-1">All-time pending to farmers</p>
              </div>

              <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#F5C6C6]">
                <p className="text-xs font-semibold text-red-900">వాళ్ళు ఇవ్వాలి · Open Customer Baaki</p>
                <p className="text-2xl font-mono-nums font-bold text-red-700 mt-1">
                  {formatINR(summary?.totalTheyOweAllTime ?? 0)}
                </p>
                <p className="text-[11px] text-red-900/70 mt-1">All-time pending from buyers</p>
              </div>
            </div>
          </div>

          {/* Quick Stock Strip inside Report */}
          {summary && (
            <div className="mill-card rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-[#E7F2EB] border-b border-[#C5DEC9] flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#14402A] flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#14402A]" />
                  <span>📦 Live Stock · ప్రస్తుత స్టాక్</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setSubTab('stock')}
                  className="text-xs font-bold text-[#14402A] hover:underline"
                >
                  Full Stock Breakdown →
                </button>
              </div>
              <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  summary.stock.rice,
                  summary.stock.thavudu,
                  summary.stock.nukalu,
                  summary.stock.palace,
                ].map((item) => (
                  <div
                    key={item.key}
                    className="p-3.5 rounded-xl bg-[#FBF9F4] border border-[#DDD6C6]"
                  >
                    <p className="text-xs font-medium text-[#4B524D]">
                      {item.nameTe} ({item.nameEn})
                    </p>
                    <p
                      className={`text-lg font-mono-nums font-bold mt-1 ${
                        item.balanceKg < 0 ? 'text-red-700' : 'text-[#14402A]'
                      }`}
                    >
                      {formatQty(item.balanceKg)} kg
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STOCK */}
      {subTab === 'stock' && summary && (
        <div className="mill-card rounded-2xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#E7F2EB] border-b border-[#C5DEC9]">
            <h2 className="font-display text-lg font-bold text-[#14402A]">
              📦 స్టాక్ వివరాలు · Live Mill Stock
            </h2>
            <p className="text-xs text-[#355A45] mt-0.5">
              బియ్యం = Farmers నుండి వచ్చినది − అమ్మినది. By-products = Miller కొన్నవి (టిక్ లేనివి) − అమ్మినవి.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#D7D1C2] bg-[#F5F2EA] text-xs font-bold text-[#4B524D]">
                  <th className="py-3.5 px-5">Item · రకం</th>
                  <th className="py-3.5 px-5 text-right">In (Paddy / Mill Buy)</th>
                  <th className="py-3.5 px-5 text-right">Out (Sold)</th>
                  <th className="py-3.5 px-5 text-right">Remaining Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE6]">
                {[
                  summary.stock.rice,
                  summary.stock.thavudu,
                  summary.stock.nukalu,
                  summary.stock.palace,
                ].map((row) => (
                  <tr key={row.key}>
                    <td className="py-3.5 px-4 font-semibold text-[#1C1F1D]">
                      {row.nameTe}{' '}
                      <span className="text-xs font-normal text-[#5C615D]">({row.nameEn})</span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-nums text-[#353936]">
                      {formatQty(row.inKg)} kg
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-nums text-[#5C615D]">
                      {formatQty(row.outKg)} kg
                    </td>
                    <td
                      className={`py-3.5 px-4 text-right font-mono-nums font-bold ${
                        row.balanceKg < 0 ? 'text-red-700' : 'text-[#1B5E3A]'
                      }`}
                    >
                      {formatQty(row.balanceKg)} kg
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: BAAKI LEDGER */}
      {subTab === 'ledger' && (
        <div className="mill-card rounded-2xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 bg-[#FBF3DF] border-b border-[#E7D4A9]">
            <h2 className="font-display text-lg font-bold text-[#7A4708] flex items-center gap-2">
              <Scale className="w-5 h-5 text-[#A66510]" />
              <span>📒 బాకీ Ledger · Pending Balances</span>
            </h2>
            <p className="text-xs text-[#7D663F] mt-0.5">
              “మనం ఇవ్వాలి” = Farmer కి ఇవ్వాల్సిన బాకీ. “వాళ్ళు ఇవ్వాలి” = Customer నుండి రావాల్సిన బాకీ.
            </p>
          </div>
          <div className="p-5 sm:p-6 space-y-4">

          {settleMessage && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{settleMessage}</span>
            </div>
          )}

          {openLedgerCustomers.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#5C615D]">
              బాకీలు లేవు · All farmer and customer balances are settled!
            </p>
          ) : (
            <div className="divide-y divide-[#EFECE6]">
              {openLedgerCustomers.map((c) => {
                const isBusy = settlingId === c.customerId;
                return (
                  <div
                    key={c.customerId}
                    className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <p className="font-semibold text-base text-[#1C1F1D]">{c.name}</p>
                      <p className="text-xs font-mono-nums text-[#5C615D]">
                        {c.phone || 'No phone'}
                        {c.village ? ` · ${c.village}` : ''}
                      </p>
                      <div className="flex flex-wrap gap-4 pt-1 text-xs font-mono-nums">
                        <span className={c.weOwe > 0 ? 'font-bold text-amber-700' : 'text-[#78746C]'}>
                          మనం ఇవ్వాలి (We Owe): {formatINR(c.weOwe)}
                        </span>
                        <span className={c.theyOwe > 0 ? 'font-bold text-red-700' : 'text-[#78746C]'}>
                          వాళ్ళు ఇవ్వాలి (They Owe): {formatINR(c.theyOwe)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        placeholder="Amount ₹"
                        value={settleInputs[c.customerId] ?? ''}
                        onChange={(e) =>
                          setSettleInputs((prev) => ({
                            ...prev,
                            [c.customerId]: e.target.value,
                          }))
                        }
                        className="w-32 min-h-[42px] px-3 py-1.5 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] text-sm font-mono-nums"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSettle(c, 'out')}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#1B5E3A] hover:bg-[#144A2D] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        ఇచ్చాం (Paid)
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSettle(c, 'in')}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#1B5E3A]/30 bg-[#1B5E3A]/10 hover:bg-[#1B5E3A]/15 disabled:opacity-60 text-[#144A2D] text-xs font-semibold whitespace-nowrap"
                      >
                        తీసుకున్నాం (Received)
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </div>
      )}

      {/* TAB 4: DESKTOP FOLDER CSV + FULL EXCEL */}
      {subTab === 'excel' && (
        <div className="space-y-5">
          {/* Desktop Folder Auto-Save Card */}
          <div className="mill-card rounded-2xl overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#E7F2EB] border-b border-[#C5DEC9]">
              <h2 className="font-display text-lg font-bold text-[#14402A] flex items-center gap-2">
                <FolderOpen className="w-5 h-5 text-[#14402A]" />
                <span>Desktop Folder CSV Sync · chittamma ricemill</span>
              </h2>
              <p className="text-xs sm:text-sm text-[#355A45] mt-0.5">
                Automatically organizes daily CSV files (with live Report Summary) in your exact folder hierarchy:
              </p>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
            <div className="p-3.5 rounded-xl bg-[#F4F2EA] border border-[#D7D1C2] font-mono-nums text-xs sm:text-sm text-[#18221C] overflow-x-auto">
              Desktop / chittamma ricemill / {todayFolder.year} / {todayFolder.month} /{' '}
              <span className="font-bold text-[#14402A]">{todayFolder.fileName}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {!desktopFolderName ? (
                <button
                  type="button"
                  onClick={() => void handleConnectDesktopFolder()}
                  disabled={syncingDesktop}
                  className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#1B5E3A] hover:bg-[#144A2D] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <FolderSync className="w-4 h-4" />
                  <span>
                    {syncingDesktop
                      ? 'Syncing Desktop Folder...'
                      : 'Connect Desktop Folder (Chrome / Edge)'}
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleSyncAllDesktop()}
                    disabled={syncingDesktop}
                    className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#1B5E3A] hover:bg-[#144A2D] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                  >
                    <FolderSync className="w-4 h-4" />
                    <span>
                      {syncingDesktop
                        ? 'Syncing...'
                        : `Sync Now to "${desktopFolderName}/chittamma ricemill"`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      disconnectDesktopFolder();
                      setDesktopFolderName(null);
                      setDesktopNotice(null);
                    }}
                    className="min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D7D2C8] bg-white hover:bg-[#FAF9F6] text-xs font-semibold text-[#5C615D]"
                  >
                    Change Folder
                  </button>
                </>
              )}
            </div>

            {!isDesktopFolderApiSupported() && (
              <p className="text-xs text-[#6B675E]">
                Direct folder picker is supported on desktop Chrome/Edge. On mobile or Safari, download each day’s <span className="font-mono-nums">YYYY-MM-DD_Day.csv</span> below.
              </p>
            )}

            {desktopNotice && (
              <div
                className={`p-3.5 rounded-xl border text-xs sm:text-sm ${
                  desktopNotice.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                {desktopNotice.text}
              </div>
            )}

            <p className="text-xs text-[#6B675E]">
              Server mirror folder:{' '}
              <span className="font-mono-nums">{auth.serverExportDir}</span>
            </p>

            {/* Daily Folder Browser */}
            <div className="pt-3 border-t border-[#EFECE6] space-y-3">
              <h3 className="text-sm font-semibold text-[#1C1F1D]">
                Generated Daily CSV Files ({dailyFiles.length})
              </h3>
              {groupedDailyFiles.length === 0 ? (
                <p className="text-xs text-[#5C615D]">
                  Save your first Paddy Entry or Sale Bill to generate today’s{' '}
                  <span className="font-mono-nums">{todayFolder.fileName}</span>.
                </p>
              ) : (
                <div className="space-y-3">
                  {groupedDailyFiles.map(([folderLabel, files]) => (
                    <div
                      key={folderLabel}
                      className="rounded-xl border border-[#E5E2DC] bg-[#FAF9F6] overflow-hidden"
                    >
                      <div className="px-4 py-2 bg-[#F4F2EC] border-b border-[#E5E2DC] text-xs font-mono-nums font-semibold text-[#353936]">
                        chittamma ricemill / {folderLabel}
                      </div>
                      <div className="divide-y divide-[#EFECE6]">
                        {files.map((f) => (
                          <div
                            key={f.isoDate}
                            className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white"
                          >
                            <div>
                              <p className="text-sm font-mono-nums font-semibold text-[#1C1F1D]">
                                {f.fileName}
                              </p>
                              <p className="text-xs text-[#5C615D]">
                                Paddy: {f.paddyCount} · Sales: {f.saleCount} · Settlements:{' '}
                                {f.settlementCount}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDownloadDaily(f)}
                              disabled={downloading !== null}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#D7D2C8] bg-[#FAF9F6] hover:bg-[#EFECE6] text-xs font-semibold text-[#1C1F1D] inline-flex items-center gap-1.5"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>
                                {downloading === f.isoDate ? 'Downloading...' : 'Download CSV'}
                              </span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            </div>
          </div>

          {/* Full Excel Workbook (.xlsx) Export Card */}
          <div className="mill-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="font-display text-base font-bold text-[#14402A] flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-[#14402A]" />
                <span>Complete Excel Workbook (.xlsx) · పూర్తి ఎక్సెల్ బ్యాకప్</span>
              </h3>
              <p className="text-xs text-[#5C615D]">
                Includes live <strong>Report Summary</strong> (cancelled bills automatically excluded), Paddy Entries, Sales Bills, Bill Items, Settlements, Stock, Customers, Settings, and History.
              </p>
            </div>

            <button
              type="button"
              onClick={handleDownloadXlsx}
              disabled={downloading !== null}
              className="w-full sm:w-auto min-h-[48px] px-6 py-3 rounded-xl bg-[#14402A] hover:bg-[#0E2F1E] disabled:opacity-60 text-[#FCE49C] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
            >
              <Download className="w-4 h-4" />
              <span>
                {downloading === 'xlsx'
                  ? 'Preparing Excel file...'
                  : 'Download Complete Excel (.xlsx)'}
              </span>
            </button>

            <div className="flex flex-wrap gap-2 pt-1">
              {(
                [
                  { id: 'paddy', label: 'All Paddy (.csv)' },
                  { id: 'bills', label: 'All Sales (.csv)' },
                  { id: 'bill-items', label: 'Sale Items (.csv)' },
                  { id: 'settlements', label: 'Settlements (.csv)' },
                  { id: 'customers', label: 'Customers (.csv)' },
                  { id: 'activity', label: 'History (.csv)' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleDownloadTabCsv(item.id)}
                  disabled={downloading !== null}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#CFC7B4] bg-[#FBF9F4] hover:bg-[#EFECE3] text-xs font-semibold text-[#18221C]"
                >
                  {downloading === item.id ? 'Downloading...' : item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: HISTORY */}
      {subTab === 'history' && (
        <div className="mill-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#C5DEC9] bg-[#E7F2EB] flex items-center gap-2">
            <History className="w-4 h-4 text-[#14402A]" />
            <h2 className="text-sm font-bold text-[#14402A]">
              🕵 Activity & Audit History ({activity.length})
            </h2>
          </div>
          {activity.length === 0 ? (
            <p className="p-8 text-sm text-[#5C615D] text-center">No activity logged yet.</p>
          ) : (
            <div className="divide-y divide-[#EFECE6]">
              {activity.map((item, idx) => (
                <div
                  key={`${item.dateTime}-${item.reference}-${idx}`}
                  className="px-5 py-3 flex flex-wrap items-baseline justify-between gap-2 text-sm"
                >
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#1C1F1D]">
                      {item.action} · <span className="font-mono-nums">{item.reference}</span>
                    </p>
                    {item.reason && <p className="text-xs text-[#5C615D]">{item.reason}</p>}
                  </div>
                  <p className="text-xs font-mono-nums text-[#6B675E]">
                    {item.user} · {item.dateTime}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
