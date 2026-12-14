import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  FileText,
  FolderCheck,
  Search,
  X,
} from 'lucide-react';
import type { Bill, MillSettings, PaddyEntry } from '../types/mill.ts';
import { cancelBillApi, cancelPaddyEntryApi } from '../services/api.ts';
import { syncSingleDateToDesktopFolder } from '../services/desktopFolderSync.ts';
import {
  formatINR,
  formatQty,
  getISTDateOffset,
  getISTDateTimeNow,
  getPaymentStatusLabel,
} from '../utils/formatters.ts';
import { ReceiptActions, ReceiptPreview } from './ReceiptPreview.tsx';
import { PaddyReceiptActions, PaddyReceiptPreview } from './PaddyReceiptPreview.tsx';

type RecordKind = 'sales' | 'paddy';
type DateRangePreset = 'today' | '7d' | '30d' | 'all' | 'custom';
type StatusFilter = 'all' | 'Paid' | 'Partly Paid' | 'Not Paid' | 'Cancelled';

interface BillsViewProps {
  bills: Bill[];
  paddyEntries: PaddyEntry[];
  settings: MillSettings;
  isAdmin: boolean;
  isLoading: boolean;
  onBillCancelled: (updatedBill: Bill) => void;
  onPaddyCancelled: (updatedEntry: PaddyEntry) => void;
  onGoToNewBill: (mode?: 'paddy' | 'sale') => void;
}

export function BillsView({
  bills,
  paddyEntries,
  settings,
  isAdmin,
  isLoading,
  onBillCancelled,
  onPaddyCancelled,
  onGoToNewBill,
}: BillsViewProps) {
  const todayIso = useMemo(() => getISTDateTimeNow().isoDate, []);
  const [recordKind, setRecordKind] = useState<RecordKind>('paddy');
  const [search, setSearch] = useState('');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('all');
  const [customFrom, setCustomFrom] = useState(() => getISTDateOffset(7));
  const [customTo, setCustomTo] = useState(todayIso);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);
  const [selectedPaddy, setSelectedPaddy] = useState<PaddyEntry | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSuccessInfo, setCancelSuccessInfo] = useState<{
    message: string;
    desktopPath: string | null;
  } | null>(null);

  const dateBounds = useMemo(() => {
    const minDate =
      datePreset === 'today'
        ? todayIso
        : datePreset === '7d'
        ? getISTDateOffset(6)
        : datePreset === '30d'
        ? getISTDateOffset(29)
        : datePreset === 'custom'
        ? customFrom
        : '';
    const maxDate = datePreset === 'custom' ? customTo : '';
    return { minDate, maxDate };
  }, [datePreset, customFrom, customTo, todayIso]);

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((bill) => {
      if (dateBounds.minDate && bill.isoDate < dateBounds.minDate) return false;
      if (dateBounds.maxDate && bill.isoDate > dateBounds.maxDate) return false;
      if (statusFilter === 'Cancelled') {
        if (bill.billStatus !== 'Cancelled') return false;
      } else if (statusFilter !== 'all') {
        if (bill.billStatus === 'Cancelled' || bill.paymentStatus !== statusFilter) return false;
      }
      if (q) {
        if (
          !bill.customerName.toLowerCase().includes(q) &&
          !bill.customerPhone.toLowerCase().includes(q) &&
          !bill.billNumber.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [bills, search, dateBounds, statusFilter]);

  const filteredPaddy = useMemo(() => {
    const q = search.trim().toLowerCase();
    return paddyEntries.filter((entry) => {
      if (dateBounds.minDate && entry.isoDate < dateBounds.minDate) return false;
      if (dateBounds.maxDate && entry.isoDate > dateBounds.maxDate) return false;
      if (statusFilter === 'Cancelled') {
        if (entry.status !== 'Cancelled') return false;
      } else if (statusFilter !== 'all') {
        if (entry.status === 'Cancelled' || entry.paymentStatus !== statusFilter) return false;
      }
      if (q) {
        if (
          !entry.customerName.toLowerCase().includes(q) &&
          !entry.customerPhone.toLowerCase().includes(q) &&
          !entry.entryNumber.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [paddyEntries, search, dateBounds, statusFilter]);

  const resetCancelState = () => {
    setShowCancelConfirm(false);
    setCancelReason('');
    setCancelError(null);
    setCancelSuccessInfo(null);
  };

  const handleConfirmCancelBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBill || cancelling) return;
    if (cancelReason.trim().length < 3) {
      setCancelError('Please enter a short reason for cancelling.');
      return;
    }
    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await cancelBillApi(selectedBill.billId, cancelReason.trim());
      setSelectedBill(updated);
      setShowCancelConfirm(false);
      setCancelReason('');
      onBillCancelled(updated);

      let desktopPath: string | null = null;
      try {
        desktopPath = await syncSingleDateToDesktopFolder(updated.isoDate);
      } catch {
        // Non-fatal if Desktop folder is not connected
      }
      setCancelSuccessInfo({
        message: `${updated.billNumber} cancelled — Report, Stock, Baaki, Excel (.xlsx) & daily CSV updated automatically.`,
        desktopPath,
      });
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Could not cancel bill.');
    } finally {
      setCancelling(false);
    }
  };

  const handleConfirmCancelPaddy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPaddy || cancelling) return;
    if (cancelReason.trim().length < 3) {
      setCancelError('Please enter a short reason for cancelling.');
      return;
    }
    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await cancelPaddyEntryApi(selectedPaddy.entryId, cancelReason.trim());
      setSelectedPaddy(updated);
      setShowCancelConfirm(false);
      setCancelReason('');
      onPaddyCancelled(updated);

      let desktopPath: string | null = null;
      try {
        desktopPath = await syncSingleDateToDesktopFolder(updated.isoDate);
      } catch {
        // Non-fatal if Desktop folder is not connected
      }
      setCancelSuccessInfo({
        message: `${updated.entryNumber} cancelled — Report, Stock, Baaki, Excel (.xlsx) & daily CSV updated automatically.`,
        desktopPath,
      });
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Could not cancel paddy entry.');
    } finally {
      setCancelling(false);
    }
  };

  const renderStatusText = (status: 'Active' | 'Cancelled', paymentStatus: Bill['paymentStatus']) => {
    if (status === 'Cancelled') {
      return <span className="text-xs font-bold text-red-700">Cancelled · రద్దు</span>;
    }
    const label = getPaymentStatusLabel(paymentStatus);
    const cls =
      paymentStatus === 'Paid'
        ? 'text-emerald-800'
        : paymentStatus === 'Partly Paid'
        ? 'text-amber-800'
        : 'text-red-700';
    return (
      <span className={`text-xs font-semibold ${cls}`}>
        {label.en} · {label.te}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      <div className="mill-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#E5DFD0] rounded-xl border border-[#D4CCB8]">
            <button
              type="button"
              onClick={() => setRecordKind('paddy')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap min-h-[38px] ${
                recordKind === 'paddy'
                  ? 'bg-[#A66510] text-white shadow-xs'
                  : 'text-[#3F4842] hover:text-[#18221C]'
              }`}
            >
              🌾 Paddy Entries ({paddyEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setRecordKind('sales')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap min-h-[38px] ${
                recordKind === 'sales'
                  ? 'bg-[#164A30] text-white shadow-xs'
                  : 'text-[#3F4842] hover:text-[#18221C]'
              }`}
            >
              🛒 Sales Bills ({bills.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => onGoToNewBill(recordKind === 'paddy' ? 'paddy' : 'sale')}
            className={`px-4 py-2 rounded-xl text-white text-xs font-bold transition-colors whitespace-nowrap min-h-[40px] shadow-xs ${
              recordKind === 'paddy'
                ? 'bg-[#A66510] hover:bg-[#8A530B]'
                : 'bg-[#164A30] hover:bg-[#103824]'
            }`}
          >
            + {recordKind === 'paddy' ? 'New Paddy · కొత్త వడ్లు' : 'New Sale · కొత్త బిల్లు'}
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#6B675E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by customer name, phone number, or receipt/bill number..."
            className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-[#CFC7B4] bg-[#FBF9F4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#164A30]/25 focus:border-[#164A30] text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFECE3] border border-[#DDD6C6] rounded-xl">
            {(
              [
                { id: 'today', label: 'Today · ఈరోజు' },
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
                { id: 'all', label: 'All · అన్నీ' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDatePreset(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap min-h-[34px] ${
                  datePreset === opt.id
                    ? 'bg-[#14402A] text-white shadow-xs font-semibold'
                    : 'text-[#4B524D] hover:text-[#18221C]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFECE3] border border-[#DDD6C6] rounded-xl">
            {(
              [
                { id: 'all', label: 'All Status' },
                { id: 'Paid', label: 'Paid' },
                { id: 'Partly Paid', label: 'Partly Paid' },
                { id: 'Not Paid', label: 'Not Paid' },
                { id: 'Cancelled', label: 'Cancelled' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap min-h-[34px] ${
                  statusFilter === opt.id
                    ? 'bg-[#14402A] text-white shadow-xs font-semibold'
                    : 'text-[#4B524D] hover:text-[#18221C]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {datePreset === 'custom' && (
          <div className="grid grid-cols-2 sm:max-w-md gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-[#4B524D] mb-1">From Date</label>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-[#CFC7B4] bg-[#FBF9F4] text-xs font-mono-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#4B524D] mb-1">To Date</label>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-[#CFC7B4] bg-[#FBF9F4] text-xs font-mono-nums"
              />
            </div>
          </div>
        )}
      </div>

      {/* Records List */}
      <div className="mill-card rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-12 rounded-lg bg-[#EFECE3] animate-pulse" />
            ))}
          </div>
        ) : recordKind === 'paddy' ? (
          filteredPaddy.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-[#9B9382] mx-auto" />
              <p className="text-sm font-semibold text-[#18221C]">
                {paddyEntries.length === 0
                  ? 'వడ్లు ఎంట్రీలు ఇంకా లేవు · No Paddy entries yet'
                  : 'No matching Paddy entries'}
              </p>
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#D9D2C0] bg-[#F6EFE0] text-xs font-bold text-[#6B440C]">
                      <th className="py-3.5 px-4">Receipt #</th>
                      <th className="py-3.5 px-4">Date · తేదీ</th>
                      <th className="py-3.5 px-4">Farmer · పేరు</th>
                      <th className="py-3.5 px-4">Phone</th>
                      <th className="py-3.5 px-4 text-right">Rice (kg)</th>
                      <th className="py-3.5 px-4 text-right">Net · నికర</th>
                      <th className="py-3.5 px-4 text-right">Paid · ఇచ్చింది</th>
                      <th className="py-3.5 px-4 text-right">Baaki · బాకీ</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-3 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAE4D6] text-sm">
                    {filteredPaddy.map((entry) => (
                      <tr
                        key={entry.entryId}
                        onClick={() => {
                          setSelectedPaddy(entry);
                          resetCancelState();
                        }}
                        className={`cursor-pointer transition-colors ${
                          entry.status === 'Cancelled'
                            ? 'bg-red-50/45 hover:bg-red-50/75 text-[#6B675E]'
                            : 'hover:bg-[#FBF8F1]'
                        }`}
                      >
                        <td className="py-3.5 px-4 font-mono-nums font-bold text-[#8A530B] whitespace-nowrap">
                          {entry.entryNumber}
                        </td>
                        <td className="py-3.5 px-4 font-mono-nums text-xs text-[#5C615D] whitespace-nowrap">
                          {entry.dateTime}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-[#18221C]">
                          {entry.customerName}
                        </td>
                        <td className="py-3.5 px-4 font-mono-nums text-[#5C615D] whitespace-nowrap">
                          {entry.customerPhone}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-nums whitespace-nowrap">
                          {formatQty(entry.riceKg)} kg
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono-nums font-bold whitespace-nowrap ${
                            entry.status === 'Cancelled' ? 'line-through text-red-700/70' : ''
                          }`}
                        >
                          {formatINR(entry.netAmount)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-nums font-semibold text-emerald-800 whitespace-nowrap">
                          {formatINR(entry.amountPaid)}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono-nums font-bold whitespace-nowrap ${
                            entry.balance > 0 && entry.status === 'Active'
                              ? 'text-amber-800'
                              : 'text-[#5C615D]'
                          }`}
                        >
                          {formatINR(entry.balance)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {renderStatusText(entry.status, entry.paymentStatus)}
                        </td>
                        <td className="py-3.5 px-3 text-[#9B968B]">
                          <ChevronRight className="w-4 h-4" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-[#EAE4D6]">
                {filteredPaddy.map((entry) => (
                  <button
                    key={entry.entryId}
                    type="button"
                    onClick={() => {
                      setSelectedPaddy(entry);
                      resetCancelState();
                    }}
                    className={`w-full text-left p-4 flex items-start justify-between gap-3 transition-colors ${
                      entry.status === 'Cancelled'
                        ? 'bg-red-50/45 hover:bg-red-50/70'
                        : 'hover:bg-[#FBF8F1]'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs text-[#5C615D] font-mono-nums">
                        <span className="font-bold text-[#8A530B]">{entry.entryNumber}</span>
                        <span>·</span>
                        <span>{entry.dateTime}</span>
                      </div>
                      <p className="font-bold text-base text-[#18221C] truncate">
                        {entry.customerName}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-[#5C615D]">
                        <span className="font-mono-nums">{formatQty(entry.riceKg)} kg rice</span>
                        <span>·</span>
                        {renderStatusText(entry.status, entry.paymentStatus)}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <p
                        className={`font-mono-nums font-bold text-base ${
                          entry.status === 'Cancelled'
                            ? 'line-through text-red-700/70'
                            : 'text-[#18221C]'
                        }`}
                      >
                        {formatINR(entry.netAmount)}
                      </p>
                      <p className="text-xs font-mono-nums text-emerald-800">
                        Paid {formatINR(entry.amountPaid)}
                      </p>
                      {entry.balance > 0 && entry.status === 'Active' && (
                        <p className="text-xs font-mono-nums font-bold text-amber-800">
                          బాకీ {formatINR(entry.balance)}
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </>
          )
        ) : filteredBills.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileText className="w-8 h-8 text-[#9B9382] mx-auto" />
            <p className="text-sm font-semibold text-[#18221C]">
              {bills.length === 0
                ? 'అమ్మకం బిల్లులు ఇంకా లేవు · No Sale bills yet'
                : 'No matching Sale bills'}
            </p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#CBE0D2] bg-[#E7F2EB] text-xs font-bold text-[#14402A]">
                    <th className="py-3.5 px-4">Bill #</th>
                    <th className="py-3.5 px-4">Date · తేదీ</th>
                    <th className="py-3.5 px-4">Customer · పేరు</th>
                    <th className="py-3.5 px-4">Phone</th>
                    <th className="py-3.5 px-4 text-right">Total · మొత్తం</th>
                    <th className="py-3.5 px-4 text-right">Received · ఇచ్చింది</th>
                    <th className="py-3.5 px-4 text-right">Balance · బాకీ</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-3 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE4D6] text-sm">
                  {filteredBills.map((bill) => (
                    <tr
                      key={bill.billId}
                      onClick={() => {
                        setSelectedBill(bill);
                        resetCancelState();
                      }}
                      className={`cursor-pointer transition-colors ${
                        bill.billStatus === 'Cancelled'
                          ? 'bg-red-50/45 hover:bg-red-50/75 text-[#6B675E]'
                          : 'hover:bg-[#F5FAF7]'
                      }`}
                    >
                      <td className="py-3.5 px-4 font-mono-nums font-bold text-[#14402A] whitespace-nowrap">
                        {bill.billNumber}
                      </td>
                      <td className="py-3.5 px-4 font-mono-nums text-xs text-[#5C615D] whitespace-nowrap">
                        {bill.dateTime}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#18221C]">
                        {bill.customerName}
                      </td>
                      <td className="py-3.5 px-4 font-mono-nums text-[#5C615D] whitespace-nowrap">
                        {bill.customerPhone || '—'}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono-nums font-bold whitespace-nowrap ${
                          bill.billStatus === 'Cancelled' ? 'line-through text-red-700/70' : ''
                        }`}
                      >
                        {formatINR(bill.totalAmount)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-nums font-semibold text-emerald-800 whitespace-nowrap">
                        {formatINR(bill.amountReceived)}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono-nums font-bold whitespace-nowrap ${
                          bill.balance > 0 && bill.billStatus === 'Active'
                            ? 'text-red-700'
                            : 'text-[#5C615D]'
                        }`}
                      >
                        {formatINR(bill.balance)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {renderStatusText(bill.billStatus, bill.paymentStatus)}
                      </td>
                      <td className="py-3.5 px-3 text-[#9B968B]">
                        <ChevronRight className="w-4 h-4" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-[#EAE4D6]">
              {filteredBills.map((bill) => (
                <button
                  key={bill.billId}
                  type="button"
                  onClick={() => {
                    setSelectedBill(bill);
                    resetCancelState();
                  }}
                  className={`w-full text-left p-4 flex items-start justify-between gap-3 transition-colors ${
                    bill.billStatus === 'Cancelled'
                      ? 'bg-red-50/45 hover:bg-red-50/70'
                      : 'hover:bg-[#F5FAF7]'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[#5C615D] font-mono-nums">
                      <span className="font-bold text-[#14402A]">{bill.billNumber}</span>
                      <span>·</span>
                      <span>{bill.dateTime}</span>
                    </div>
                    <p className="font-bold text-base text-[#18221C] truncate">
                      {bill.customerName}
                    </p>
                    <div className="flex items-center gap-2 text-xs text-[#5C615D]">
                      <span className="font-mono-nums">{bill.customerPhone || 'No phone'}</span>
                      <span>·</span>
                      {renderStatusText(bill.billStatus, bill.paymentStatus)}
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <p
                      className={`font-mono-nums font-bold text-base ${
                        bill.billStatus === 'Cancelled'
                          ? 'line-through text-red-700/70'
                          : 'text-[#18221C]'
                      }`}
                    >
                      {formatINR(bill.totalAmount)}
                    </p>
                    <p className="text-xs font-mono-nums text-emerald-800">
                      ఇచ్చింది {formatINR(bill.amountReceived)}
                    </p>
                    {bill.balance > 0 && bill.billStatus === 'Active' && (
                      <p className="text-xs font-mono-nums font-bold text-red-700">
                        బాకీ {formatINR(bill.balance)}
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Sale Bill Receipt Modal */}
      {selectedBill && (
        <div
          className="fixed inset-0 z-50 bg-[#0D281A]/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedBill(null)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#ECE8DD] rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl border border-[#CFC7B4]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-base text-[#14402A]">
                బిల్లు వివరాలు · {selectedBill.billNumber}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedBill(null)}
                aria-label="Close"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#DDD6C6]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {cancelSuccessInfo && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs space-y-1">
                <p className="font-semibold flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{cancelSuccessInfo.message}</span>
                </p>
                {cancelSuccessInfo.desktopPath && (
                  <p className="font-mono-nums text-emerald-900 flex items-center gap-1.5 pl-6">
                    <FolderCheck className="w-3.5 h-3.5 shrink-0" />
                    Desktop CSV updated: {cancelSuccessInfo.desktopPath}
                  </p>
                )}
              </div>
            )}

            <ReceiptPreview bill={selectedBill} settings={settings} />
            <ReceiptActions bill={selectedBill} settings={settings} />

            {isAdmin && selectedBill.billStatus === 'Active' && (
              <div className="pt-3 border-t border-[#D4CCB8]">
                {!showCancelConfirm ? (
                  <button
                    type="button"
                    onClick={() => setShowCancelConfirm(true)}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 text-sm font-semibold transition-colors"
                  >
                    Cancel Bill (Owner Only) · బిల్లు రద్దు చేయండి
                  </button>
                ) : (
                  <form
                    onSubmit={handleConfirmCancelBill}
                    className="p-4 rounded-xl bg-red-50 border border-red-300 space-y-3"
                  >
                    <div className="flex items-start gap-2 text-red-950 text-xs">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                      <p>
                        <strong>Cancel {selectedBill.billNumber}?</strong> Totals, Stock, Baaki,
                        Excel Report Summary, and Daily CSV will update automatically.
                      </p>
                    </div>
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Reason for cancelling *"
                      required
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-red-300 bg-white text-sm"
                    />
                    {cancelError && <p className="text-xs font-medium text-red-800">{cancelError}</p>}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={resetCancelState}
                        className="flex-1 min-h-[42px] rounded-lg bg-white border border-[#CFC7B4] text-xs font-semibold"
                      >
                        Keep Bill
                      </button>
                      <button
                        type="submit"
                        disabled={cancelling}
                        className="flex-1 min-h-[42px] rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold"
                      >
                        {cancelling ? 'Cancelling...' : 'Yes, Cancel'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Paddy Entry Receipt Modal */}
      {selectedPaddy && (
        <div
          className="fixed inset-0 z-50 bg-[#0D281A]/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedPaddy(null)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#ECE8DD] rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl border border-[#CFC7B4]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-base text-[#8A530B]">
                వడ్లు రసీదు · {selectedPaddy.entryNumber}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedPaddy(null)}
                aria-label="Close"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#DDD6C6]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {cancelSuccessInfo && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs space-y-1">
                <p className="font-semibold flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{cancelSuccessInfo.message}</span>
                </p>
                {cancelSuccessInfo.desktopPath && (
                  <p className="font-mono-nums text-emerald-900 flex items-center gap-1.5 pl-6">
                    <FolderCheck className="w-3.5 h-3.5 shrink-0" />
                    Desktop CSV updated: {cancelSuccessInfo.desktopPath}
                  </p>
                )}
              </div>
            )}

            <PaddyReceiptPreview entry={selectedPaddy} settings={settings} />
            <PaddyReceiptActions entry={selectedPaddy} settings={settings} />

            {isAdmin && selectedPaddy.status === 'Active' && (
              <div className="pt-3 border-t border-[#D4CCB8]">
                {!showCancelConfirm ? (
                  <button
                    type="button"
                    onClick={() => setShowCancelConfirm(true)}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 text-sm font-semibold transition-colors"
                  >
                    Cancel Paddy Entry (Owner Only) · రద్దు చేయండి
                  </button>
                ) : (
                  <form
                    onSubmit={handleConfirmCancelPaddy}
                    className="p-4 rounded-xl bg-red-50 border border-red-300 space-y-3"
                  >
                    <div className="flex items-start gap-2 text-red-950 text-xs">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                      <p>
                        <strong>Cancel {selectedPaddy.entryNumber}?</strong> Stock, Baaki, Excel
                        Report Summary, and Daily CSV will update automatically.
                      </p>
                    </div>
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Reason for cancelling *"
                      required
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-red-300 bg-white text-sm"
                    />
                    {cancelError && <p className="text-xs font-medium text-red-800">{cancelError}</p>}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={resetCancelState}
                        className="flex-1 min-h-[42px] rounded-lg bg-white border border-[#CFC7B4] text-xs font-semibold"
                      >
                        Keep Entry
                      </button>
                      <button
                        type="submit"
                        disabled={cancelling}
                        className="flex-1 min-h-[42px] rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold"
                      >
                        {cancelling ? 'Cancelling...' : 'Yes, Cancel'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
