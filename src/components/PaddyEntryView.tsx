import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FolderCheck, UserCheck, UserPlus } from 'lucide-react';
import type {
  ByProductKey,
  CustomerWithStats,
  MillSettings,
  PaddyByProductItem,
  PaddyEntry,
} from '../types/mill.ts';
import { BY_PRODUCT_KEYS } from '../types/mill.ts';
import { createPaddyEntryApi } from '../services/api.ts';
import { syncSingleDateToDesktopFolder } from '../services/desktopFolderSync.ts';
import {
  computePaymentStatus,
  formatINR,
  getISTDateTimeNow,
  getPaymentStatusLabel,
  normalizePhone,
  roundMoney,
} from '../utils/formatters.ts';
import { PaddyReceiptActions, PaddyReceiptPreview } from './PaddyReceiptPreview.tsx';

interface PaddyEntryViewProps {
  settings: MillSettings;
  customers: CustomerWithStats[];
  prefillCustomer?: CustomerWithStats | null;
  onClearPrefill?: () => void;
  onEntrySaved: (entry: PaddyEntry) => void;
}

interface ByProductDraft {
  kgStr: string;
  rateStr: string;
  takenByCustomer: boolean;
}

function makeRequestId(): string {
  return `paddy_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function PaddyEntryView({
  settings,
  customers,
  prefillCustomer,
  onClearPrefill,
  onEntrySaved,
}: PaddyEntryViewProps) {
  const getProd = (id: string) => settings.products.find((p) => p.id === id);

  const buildInitialByProducts = (): Record<ByProductKey, ByProductDraft> => ({
    thavudu: {
      kgStr: '',
      rateStr:
        getProd('thavudu')?.paddyRate !== null && getProd('thavudu')?.paddyRate !== undefined
          ? String(getProd('thavudu')?.paddyRate)
          : '',
      takenByCustomer: false,
    },
    nukalu: {
      kgStr: '',
      rateStr:
        getProd('nukalu')?.paddyRate !== null && getProd('nukalu')?.paddyRate !== undefined
          ? String(getProd('nukalu')?.paddyRate)
          : '',
      takenByCustomer: false,
    },
    palace: {
      kgStr: '',
      rateStr:
        getProd('palace')?.paddyRate !== null && getProd('palace')?.paddyRate !== undefined
          ? String(getProd('palace')?.paddyRate)
          : '',
      takenByCustomer: false,
    },
  });

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | undefined>(undefined);
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerVillage, setCustomerVillage] = useState('');
  const [riceKgStr, setRiceKgStr] = useState('');
  const [riceRateStr, setRiceRateStr] = useState(() => {
    const rate = getProd('rice')?.paddyRate;
    return rate !== null && rate !== undefined ? String(rate) : '';
  });
  const [byProductsDraft, setByProductsDraft] =
    useState<Record<ByProductKey, ByProductDraft>>(buildInitialByProducts);
  const [paidStr, setPaidStr] = useState(''); // Blank = Full Paid per requirements
  const [clientRequestId, setClientRequestId] = useState<string>(() => makeRequestId());

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedEntry, setSavedEntry] = useState<PaddyEntry | null>(null);
  const [syncedDesktopPath, setSyncedDesktopPath] = useState<string | null>(null);
  const [liveClock, setLiveClock] = useState(() => getISTDateTimeNow().display);

  useEffect(() => {
    const timer = setInterval(() => {
      setLiveClock(getISTDateTimeNow().display);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Update blank default rates when settings finish loading
  useEffect(() => {
    const riceDefault = getProd('rice')?.paddyRate;
    if (riceRateStr === '' && riceDefault !== null && riceDefault !== undefined) {
      setRiceRateStr(String(riceDefault));
    }
    setByProductsDraft((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const k of BY_PRODUCT_KEYS) {
        const defRate = getProd(k)?.paddyRate;
        if (next[k].rateStr === '' && defRate !== null && defRate !== undefined) {
          next[k] = { ...next[k], rateStr: String(defRate) };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  useEffect(() => {
    if (prefillCustomer) {
      setSelectedCustomerId(prefillCustomer.customerId);
      setCustomerName(prefillCustomer.name);
      setCustomerPhone(prefillCustomer.phone);
      setCustomerVillage(prefillCustomer.village);
      setSavedEntry(null);
      setSaveError(null);
      setClientRequestId(makeRequestId());
      onClearPrefill?.();
    }
  }, [prefillCustomer, onClearPrefill]);

  const matchingCustomers = useMemo(() => {
    if (selectedCustomerId) return [];
    const cleanPhone = normalizePhone(customerPhone);
    const cleanName = customerName.trim().toLowerCase();
    if (cleanPhone.length >= 4) {
      return customers.filter((c) => normalizePhone(c.phone).includes(cleanPhone)).slice(0, 6);
    }
    if (cleanName.length >= 2) {
      return customers.filter((c) => c.name.toLowerCase().includes(cleanName)).slice(0, 5);
    }
    return [];
  }, [customers, customerPhone, customerName, selectedCustomerId]);

  const riceKg = useMemo(() => {
    const n = parseFloat(riceKgStr);
    return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0;
  }, [riceKgStr]);

  const riceRate = useMemo(() => {
    const n = parseFloat(riceRateStr);
    return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0;
  }, [riceRateStr]);

  const riceAmount = useMemo(() => roundMoney(riceKg * riceRate), [riceKg, riceRate]);

  const computedByProducts: PaddyByProductItem[] = useMemo(() => {
    return BY_PRODUCT_KEYS.map((key) => {
      const meta = settings.products.find((p) => p.id === key);
      const draft = byProductsDraft[key];
      const kg = parseFloat(draft.kgStr);
      const rate = parseFloat(draft.rateStr);
      const safeKg = Number.isFinite(kg) && kg > 0 ? roundMoney(kg) : 0;
      const safeRate = Number.isFinite(rate) && rate > 0 ? roundMoney(rate) : 0;
      const deductionAmount = draft.takenByCustomer ? 0 : roundMoney(safeKg * safeRate);
      return {
        key,
        nameEn: meta?.nameEn ?? key,
        nameTe: meta?.nameTe ?? key,
        kg: safeKg,
        rate: safeRate,
        takenByCustomer: draft.takenByCustomer,
        deductionAmount,
      };
    });
  }, [byProductsDraft, settings.products]);

  const totalByProductDeduction = useMemo(
    () => roundMoney(computedByProducts.reduce((sum, bp) => sum + bp.deductionAmount, 0)),
    [computedByProducts]
  );

  const netAmount = useMemo(
    () => roundMoney(riceAmount - totalByProductDeduction),
    [riceAmount, totalByProductDeduction]
  );

  // Per requirement: blank amount paid = full net paid
  const amountPaid = useMemo(() => {
    if (paidStr.trim() === '') return Math.max(0, netAmount);
    const n = parseFloat(paidStr);
    return Number.isFinite(n) ? roundMoney(n) : NaN;
  }, [paidStr, netAmount]);

  const safePaid = Number.isFinite(amountPaid) && amountPaid >= 0 ? amountPaid : 0;
  const balance = roundMoney(netAmount - safePaid);
  const paymentStatus = computePaymentStatus(netAmount, safePaid);
  const statusLabels = getPaymentStatusLabel(paymentStatus);

  const validationError = useMemo(() => {
    if (!customerName.trim()) return 'పేరు తప్పనిసరి · Farmer / Customer name is required.';
    if (!/^\d{10}$/.test(normalizePhone(customerPhone))) {
      return '10 అంకెల ఫోన్ నంబర్ ఇవ్వండి · Please enter a valid 10-digit phone number.';
    }
    if (riceKg <= 0) return 'బియ్యం kgs 0 కంటే ఎక్కువ ఉండాలి · Enter Rice quantity (kg).';
    if (riceRate <= 0) return 'బియ్యం రేటు 0 కంటే ఎక్కువ ఉండాలి · Enter Rice rate (₹/kg).';
    if (!Number.isFinite(amountPaid) || amountPaid < 0) {
      return 'Amount paid cannot be negative.';
    }
    if (netAmount >= 0 && amountPaid > netAmount) {
      return 'Amount paid cannot exceed the net payable amount.';
    }
    return null;
  }, [customerName, customerPhone, riceKg, riceRate, amountPaid, netAmount]);

  const updateByProduct = (
    key: ByProductKey,
    patch: Partial<ByProductDraft>
  ) => {
    setByProductsDraft((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  };

  const handleReset = () => {
    setSelectedCustomerId(undefined);
    setCustomerPhone('');
    setCustomerName('');
    setCustomerVillage('');
    setRiceKgStr('');
    const riceDef = getProd('rice')?.paddyRate;
    setRiceRateStr(riceDef !== null && riceDef !== undefined ? String(riceDef) : '');
    setByProductsDraft(buildInitialByProducts());
    setPaidStr('');
    setSaveError(null);
    setSavedEntry(null);
    setSyncedDesktopPath(null);
    setClientRequestId(makeRequestId());
    setLiveClock(getISTDateTimeNow().display);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    if (validationError) {
      setSaveError(validationError);
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setSyncedDesktopPath(null);

    try {
      const saved = await createPaddyEntryApi({
        clientRequestId,
        customerId: selectedCustomerId,
        customerName: customerName.trim(),
        customerPhone: normalizePhone(customerPhone),
        customerVillage: customerVillage.trim(),
        riceKg,
        riceRate,
        byProducts: computedByProducts.map((bp) => ({
          key: bp.key,
          kg: bp.kg,
          rate: bp.rate,
          takenByCustomer: bp.takenByCustomer,
        })),
        amountPaid: safePaid,
      });

      setSavedEntry(saved);
      onEntrySaved(saved);

      // Auto-sync to connected Desktop folder if active (non-blocking)
      try {
        const relPath = await syncSingleDateToDesktopFolder(saved.isoDate);
        if (relPath) setSyncedDesktopPath(relPath);
      } catch {
        // Non-fatal if user didn't connect folder or permission expired
      }
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Paddy entry was NOT saved. Please check your connection and try again.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (savedEntry) {
    return (
      <div className="max-w-xl mx-auto space-y-5">
        <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-sm">
              వడ్లు ఎంట్రీ సేవ్ అయింది · Paddy Entry Saved ({savedEntry.entryNumber})
            </p>
            <p className="text-xs text-emerald-800">
              Stock and Baaki Ledger updated automatically.
            </p>
            {syncedDesktopPath && (
              <p className="text-xs font-mono-nums text-emerald-900 flex items-center gap-1.5 pt-0.5">
                <FolderCheck className="w-3.5 h-3.5 shrink-0" />
                Desktop CSV updated: {syncedDesktopPath}
              </p>
            )}
          </div>
        </div>

        <PaddyReceiptPreview entry={savedEntry} settings={settings} />
        <PaddyReceiptActions entry={savedEntry} settings={settings} onNewEntry={handleReset} />
      </div>
    );
  }

  const draftPreview = {
    entryNumber: '',
    dateTime: liveClock,
    customerName: customerName.trim(),
    customerPhone: normalizePhone(customerPhone),
    riceKg,
    riceRate,
    riceAmount,
    byProducts: computedByProducts,
    totalByProductDeduction,
    netAmount,
    amountPaid: safePaid,
    balance,
    paymentStatus,
    status: 'Active' as const,
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSave}
        className="lg:col-span-7 mill-card rounded-2xl overflow-hidden"
      >
        <div className="bg-[#FBF3DF] border-b border-[#E7D4A9] px-5 sm:px-6 py-4 flex items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[#7A4708]">
              🌾 వడ్లు ఎంట్రీ · Paddy Entry (Farmer / Customer)
            </h2>
            <p className="text-xs text-[#7D663F] mt-0.5 font-mono-nums">{liveClock} (IST)</p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="text-xs font-semibold text-[#7A4708] hover:text-[#5A3405] px-3 py-1.5 rounded-lg bg-white/75 hover:bg-white border border-[#E7D4A9] transition-colors whitespace-nowrap"
          >
            Clear / క్లియర్
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-6">

        {/* Farmer / Customer Info */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#1C1F1D]">
              రైతు / కస్టమర్ వివరాలు · Farmer / Customer
            </h3>
            {selectedCustomerId && (
              <button
                type="button"
                onClick={() => setSelectedCustomerId(undefined)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B5E3A] hover:underline"
              >
                <UserCheck className="w-3.5 h-3.5" />
                Existing customer selected (Change)
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="paddy-phone"
                className="block text-sm font-medium text-[#353936] mb-1.5"
              >
                ఫోన్ (10 అంకెలు) · Phone <span className="text-red-700 font-semibold">*</span>
              </label>
              <input
                id="paddy-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={customerPhone}
                onChange={(e) => {
                  setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                  if (selectedCustomerId) setSelectedCustomerId(undefined);
                }}
                placeholder="10-digit phone number"
                required
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-base font-mono-nums"
              />
            </div>

            <div>
              <label
                htmlFor="paddy-name"
                className="block text-sm font-medium text-[#353936] mb-1.5"
              >
                పేరు · Name <span className="text-red-700 font-semibold">*</span>
              </label>
              <input
                id="paddy-name"
                type="text"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (selectedCustomerId) setSelectedCustomerId(undefined);
                }}
                placeholder="e.g. Subba Rao"
                required
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-base"
              />
            </div>
          </div>

          {matchingCustomers.length > 0 && (
            <div className="rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] p-3 space-y-2">
              <p className="text-xs font-medium text-[#5C615D]">
                పాత కస్టమర్ · Existing customer match:
              </p>
              <div className="space-y-1.5">
                {matchingCustomers.map((c) => (
                  <button
                    key={c.customerId}
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId(c.customerId);
                      setCustomerName(c.name);
                      setCustomerPhone(c.phone);
                      setCustomerVillage(c.village);
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-lg bg-white border border-[#E5E2DC] hover:border-[#1B5E3A] flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1C1F1D] truncate">{c.name}</p>
                      <p className="text-xs text-[#5C615D] font-mono-nums">
                        {c.phone}
                        {c.village ? ` · ${c.village}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0 text-xs font-mono-nums">
                      {c.weOwe > 0 && (
                        <span className="font-semibold text-amber-700 block">
                          మనం ఇవ్వాలి {formatINR(c.weOwe)}
                        </span>
                      )}
                      {c.theyOwe > 0 && (
                        <span className="font-semibold text-red-700 block">
                          వాళ్ళు ఇవ్వాలి {formatINR(c.theyOwe)}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#6B675E] flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                New person sharing this phone? Keep typing their name to keep them separate.
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="paddy-village"
              className="block text-sm font-medium text-[#353936] mb-1.5"
            >
              గ్రామం · Village <span className="text-xs font-normal text-[#78746C]">(Optional)</span>
            </label>
            <input
              id="paddy-village"
              type="text"
              value={customerVillage}
              onChange={(e) => setCustomerVillage(e.target.value)}
              placeholder="e.g. Chintada"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-sm"
            />
          </div>
        </div>

        {/* Rice Output Section */}
        <div className="space-y-3 pt-4 border-t border-[#EFECE6]">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-[#1C1F1D]">
              బియ్యం · Rice Output
            </h3>
            <span className="font-mono-nums text-base font-bold text-[#1B5E3A]">
              {formatINR(riceAmount)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="paddy-rice-kg" className="block text-xs font-medium text-[#5C615D] mb-1">
                బియ్యం (kgs) *
              </label>
              <input
                id="paddy-rice-kg"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={riceKgStr}
                onChange={(e) => setRiceKgStr(e.target.value)}
                placeholder="e.g. 100"
                required
                className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white font-mono-nums text-base focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A]"
              />
            </div>

            <div>
              <label htmlFor="paddy-rice-rate" className="block text-xs font-medium text-[#5C615D] mb-1">
                రేటు ₹/kg *
              </label>
              <input
                id="paddy-rice-rate"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={riceRateStr}
                onChange={(e) => setRiceRateStr(e.target.value)}
                placeholder="e.g. 30"
                required
                className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white font-mono-nums text-base focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A]"
              />
            </div>
          </div>
        </div>

        {/* By-products Section */}
        <div className="space-y-3 pt-4 border-t border-[#EFECE6]">
          <div>
            <h3 className="text-sm font-semibold text-[#1C1F1D]">
              మిగిలినవి · By-products (తవుడు, నూకలు, Palace)
            </h3>
            <p className="text-xs text-[#5C615D] mt-0.5 leading-relaxed">
              ✔ టిక్ చేస్తే కస్టమర్ తీసుకున్నారు (amount మారదు). టిక్ లేకపోతే Miller కి అమ్మినట్టు, ఆ amount బియ్యం amount నుండి మైనస్ అవుతుంది.
            </p>
          </div>

          <div className="space-y-2.5">
            {computedByProducts.map((bp) => {
              const draft = byProductsDraft[bp.key];
              return (
                <div
                  key={bp.key}
                  className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E2DC] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#1C1F1D]">
                      {bp.nameTe} <span className="text-xs font-normal text-[#5C615D]">({bp.nameEn})</span>
                    </span>
                    <span
                      className={`text-sm font-mono-nums font-bold ${
                        bp.takenByCustomer
                          ? 'text-[#5C615D]'
                          : bp.deductionAmount > 0
                          ? 'text-amber-700'
                          : 'text-[#8A857A]'
                      }`}
                    >
                      {bp.takenByCustomer
                        ? 'తీసుకున్నారు (₹0)'
                        : bp.deductionAmount > 0
                        ? `−${formatINR(bp.deductionAmount)}`
                        : '₹0'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-center">
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] text-[#5C615D] mb-1">Kgs</label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={draft.kgStr}
                        onChange={(e) => updateByProduct(bp.key, { kgStr: e.target.value })}
                        placeholder="0"
                        className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-[#D7D2C8] bg-white font-mono-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A]"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label className="block text-[11px] text-[#5C615D] mb-1">రేటు ₹/kg</label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={draft.rateStr}
                        onChange={(e) => updateByProduct(bp.key, { rateStr: e.target.value })}
                        placeholder="₹/kg"
                        className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-[#D7D2C8] bg-white font-mono-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A]"
                      />
                    </div>

                    <label className="col-span-2 sm:col-span-4 flex items-center gap-2.5 pt-1 sm:pt-4 cursor-pointer select-none min-h-[42px]">
                      <input
                        type="checkbox"
                        checked={draft.takenByCustomer}
                        onChange={(e) =>
                          updateByProduct(bp.key, { takenByCustomer: e.target.checked })
                        }
                        className="w-5 h-5 rounded accent-[#1B5E3A] shrink-0"
                      />
                      <span className="text-xs font-medium text-[#353936] leading-tight">
                        కస్టమర్ తీసుకున్నారు
                      </span>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Net Summary & Paid Now */}
        <div className="space-y-4 pt-4 border-t border-[#E6E0D2]">
          <div className="p-4 rounded-xl bg-[#14402A] text-white space-y-1.5 text-sm shadow-xs">
            <div className="flex justify-between text-emerald-100/90">
              <span>బియ్యం amount</span>
              <span className="font-mono-nums font-semibold text-white">{formatINR(riceAmount)}</span>
            </div>
            <div className="flex justify-between text-emerald-100/90">
              <span>By-products తగ్గింపు (−)</span>
              <span className="font-mono-nums font-semibold text-[#FCE49C]">
                −{formatINR(totalByProductDeduction)}
              </span>
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-white/20">
              <span className="font-bold text-white">నికర మొత్తం · Net Payable</span>
              <span className="text-2xl font-mono-nums font-bold text-[#FCE49C]">
                {formatINR(netAmount)}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="paddy-paid" className="text-sm font-medium text-[#353936]">
                ఇప్పుడు ఇచ్చిన amount (₹){' '}
                <span className="text-xs font-normal text-[#78746C]">(ఖాళీ = మొత్తం ఇచ్చినట్టు)</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPaidStr('')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 whitespace-nowrap"
                >
                  పూర్తిగా · Full
                </button>
                <button
                  type="button"
                  onClick={() => setPaidStr('0')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F4F2EC] text-[#464B47] border border-[#DFDBD2] hover:bg-[#EAE6DC] whitespace-nowrap"
                >
                  ₹0 · బాకీ
                </button>
              </div>
            </div>

            <input
              id="paddy-paid"
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={paidStr}
              onChange={(e) => setPaidStr(e.target.value)}
              placeholder={`ఖాళీ = ${formatINR(Math.max(0, netAmount))}`}
              className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-lg font-mono-nums font-semibold"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E2DC]">
            <div>
              <p className="text-xs text-[#5C615D]">బాకీ · మనం ఇవ్వాలి (Pending)</p>
              <p
                className={`text-xl font-mono-nums font-bold ${
                  balance > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {formatINR(balance)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#5C615D]">స్థితి · Status</p>
              <p
                className={`text-sm font-bold ${
                  paymentStatus === 'Paid'
                    ? 'text-emerald-700'
                    : paymentStatus === 'Partly Paid'
                    ? 'text-amber-700'
                    : 'text-red-700'
                }`}
              >
                {statusLabels.en} · {statusLabels.te}
              </p>
            </div>
          </div>
        </div>

        {saveError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{saveError}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={isSaving}
          className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#A66510] hover:bg-[#8A530B] disabled:opacity-60 text-white font-display font-bold text-base transition-colors shadow-sm"
        >
          {isSaving ? 'సేవ్ అవుతోంది... Saving...' : '✔ Save + రసీదు · Save Paddy Entry'}
        </button>
        </div>
      </form>

      {/* Right Column: Live Printed Receipt */}
      <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">
        <div className="px-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#5A5447]">
            Live Paddy Receipt · రసీదు ప్రివ్యూ
          </h3>
        </div>
        <PaddyReceiptPreview entry={draftPreview} settings={settings} isDraft />
      </div>
    </div>
  );
}
