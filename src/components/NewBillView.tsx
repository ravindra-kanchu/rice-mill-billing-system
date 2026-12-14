import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FolderCheck, Plus, Trash2, UserCheck, UserPlus } from 'lucide-react';
import type { Bill, CustomerWithStats, MillSettings } from '../types/mill.ts';
import { createBillApi } from '../services/api.ts';
import { syncSingleDateToDesktopFolder } from '../services/desktopFolderSync.ts';
import {
  computePaymentStatus,
  formatINR,
  getISTDateTimeNow,
  getPaymentStatusLabel,
  normalizePhone,
  roundMoney,
} from '../utils/formatters.ts';
import { ReceiptActions, ReceiptPreview } from './ReceiptPreview.tsx';

interface DraftRow {
  rowKey: string;
  productId: string;
  quantityStr: string;
  rateStr: string;
}

interface NewBillViewProps {
  settings: MillSettings;
  customers: CustomerWithStats[];
  prefillCustomer?: CustomerWithStats | null;
  onClearPrefill?: () => void;
  onBillSaved: (bill: Bill) => void;
}

function makeRequestId(): string {
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function NewBillView({
  settings,
  customers,
  prefillCustomer,
  onClearPrefill,
  onBillSaved,
}: NewBillViewProps) {
  const enabledProducts = useMemo(
    () => settings.products.filter((p) => p.enabled),
    [settings.products]
  );

  const defaultProduct = enabledProducts[0] ?? settings.products[0];

  const createInitialRow = (): DraftRow => ({
    rowKey: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    productId: defaultProduct?.id ?? 'rice',
    quantityStr: '',
    rateStr:
      defaultProduct && defaultProduct.defaultRate !== null
        ? String(defaultProduct.defaultRate)
        : '',
  });

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | undefined>(undefined);
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerVillage, setCustomerVillage] = useState('');
  const [rows, setRows] = useState<DraftRow[]>(() => [createInitialRow()]);
  const [receivedStr, setReceivedStr] = useState('');
  const [clientRequestId, setClientRequestId] = useState<string>(() => makeRequestId());

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedBill, setSavedBill] = useState<Bill | null>(null);
  const [syncedDesktopPath, setSyncedDesktopPath] = useState<string | null>(null);
  const [liveClock, setLiveClock] = useState(() => getISTDateTimeNow().display);

  // Keep live IST clock fresh every 30s
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveClock(getISTDateTimeNow().display);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Apply prefilled customer when navigating from Customers screen
  useEffect(() => {
    if (prefillCustomer) {
      setSelectedCustomerId(prefillCustomer.customerId);
      setCustomerName(prefillCustomer.name);
      setCustomerPhone(prefillCustomer.phone);
      setCustomerVillage(prefillCustomer.village);
      setSavedBill(null);
      setSaveError(null);
      setClientRequestId(makeRequestId());
      onClearPrefill?.();
    }
  }, [prefillCustomer, onClearPrefill]);

  // Suggest existing customers when phone (4+ digits) or name (2+ chars) matches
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

  const parsedItems = useMemo(() => {
    return rows.map((row) => {
      const prod =
        settings.products.find((p) => p.id === row.productId) ??
        enabledProducts[0] ?? { id: row.productId, nameEn: 'Rice', nameTe: 'బియ్యం' };
      const qty = parseFloat(row.quantityStr);
      const rate = parseFloat(row.rateStr);
      const safeQty = Number.isFinite(qty) && qty > 0 ? roundMoney(qty) : 0;
      const safeRate = Number.isFinite(rate) && rate > 0 ? roundMoney(rate) : 0;
      return {
        rowKey: row.rowKey,
        billId: '',
        productId: prod.id,
        productNameEn: prod.nameEn,
        productNameTe: prod.nameTe,
        quantityKg: safeQty,
        ratePerKg: safeRate,
        lineTotal: roundMoney(safeQty * safeRate),
      };
    });
  }, [rows, settings.products, enabledProducts]);

  const totalAmount = useMemo(
    () => roundMoney(parsedItems.reduce((sum, i) => sum + i.lineTotal, 0)),
    [parsedItems]
  );

  const amountReceived = useMemo(() => {
    if (receivedStr.trim() === '') return 0;
    const num = parseFloat(receivedStr);
    return Number.isFinite(num) ? roundMoney(num) : NaN;
  }, [receivedStr]);

  const safeReceived = Number.isFinite(amountReceived) && amountReceived >= 0 ? amountReceived : 0;
  const balance = roundMoney(Math.max(0, totalAmount - safeReceived));
  const paymentStatus = computePaymentStatus(totalAmount, safeReceived);
  const statusLabels = getPaymentStatusLabel(paymentStatus);

  const phoneRequired = balance > 0;

  // Validate form
  const validationError = useMemo(() => {
    if (!customerName.trim()) return 'Customer name is required (కస్టమర్ పేరు తప్పనిసరి).';
    if (rows.length === 0) return 'Add at least one product.';
    for (let i = 0; i < rows.length; i += 1) {
      const qty = parseFloat(rows[i].quantityStr);
      const rate = parseFloat(rows[i].rateStr);
      if (!Number.isFinite(qty) || qty <= 0) {
        return `Row ${i + 1}: Enter quantity in kg greater than 0.`;
      }
      if (!Number.isFinite(rate) || rate <= 0) {
        return `Row ${i + 1}: Enter rate per kg greater than 0.`;
      }
    }
    if (!Number.isFinite(amountReceived) || amountReceived < 0) {
      return 'Amount received cannot be negative.';
    }
    if (amountReceived > totalAmount) {
      return 'Amount received cannot exceed the bill total.';
    }
    if (balance > 0 && normalizePhone(customerPhone).length < 10) {
      return '10-digit phone number is required when balance remains (బాకీ ఉంటే 10 అంకెల ఫోన్ తప్పనిసరి).';
    }
    return null;
  }, [customerName, rows, amountReceived, totalAmount, balance, customerPhone]);

  const handleRowProductChange = (rowKey: string, nextProductId: string) => {
    const prod = settings.products.find((p) => p.id === nextProductId);
    setRows((prev) =>
      prev.map((r) =>
        r.rowKey === rowKey
          ? {
              ...r,
              productId: nextProductId,
              rateStr:
                prod && prod.defaultRate !== null ? String(prod.defaultRate) : r.rateStr,
            }
          : r
      )
    );
  };

  const handleRowFieldChange = (
    rowKey: string,
    field: 'quantityStr' | 'rateStr',
    value: string
  ) => {
    setRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, [field]: value } : r)));
  };

  const handleAddRow = () => {
    const nextProd = enabledProducts[rows.length % enabledProducts.length] ?? defaultProduct;
    setRows((prev) => [
      ...prev,
      {
        rowKey: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: nextProd?.id ?? 'rice',
        quantityStr: '',
        rateStr:
          nextProd && nextProd.defaultRate !== null ? String(nextProd.defaultRate) : '',
      },
    ]);
  };

  const handleRemoveRow = (rowKey: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.rowKey !== rowKey) : prev));
  };

  const handleSelectSuggestedCustomer = (c: CustomerWithStats) => {
    setSelectedCustomerId(c.customerId);
    setCustomerName(c.name);
    setCustomerPhone(c.phone);
    setCustomerVillage(c.village);
  };

  const handleResetForm = () => {
    setSelectedCustomerId(undefined);
    setCustomerPhone('');
    setCustomerName('');
    setCustomerVillage('');
    setRows([createInitialRow()]);
    setReceivedStr('');
    setSaveError(null);
    setSavedBill(null);
    setClientRequestId(makeRequestId());
    setLiveClock(getISTDateTimeNow().display);
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    if (validationError) {
      setSaveError(validationError);
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    try {
      const saved = await createBillApi({
        clientRequestId,
        customerId: selectedCustomerId,
        customerName: customerName.trim(),
        customerPhone: normalizePhone(customerPhone),
        customerVillage: customerVillage.trim(),
        amountReceived: safeReceived,
        items: parsedItems.map((i) => ({
          productId: i.productId,
          productNameEn: i.productNameEn,
          productNameTe: i.productNameTe,
          quantityKg: i.quantityKg,
          ratePerKg: i.ratePerKg,
        })),
      });
      setSavedBill(saved);
      onBillSaved(saved);
      try {
        const relPath = await syncSingleDateToDesktopFolder(saved.isoDate);
        if (relPath) setSyncedDesktopPath(relPath);
      } catch {
        // Non-fatal if Desktop folder is not connected
      }
    } catch (err) {
      // Never show a fake success receipt when save fails
      const msg =
        err instanceof Error
          ? err.message
          : 'Bill was NOT saved. Please check your internet connection and try again.';
      setSaveError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  // Completed saved bill screen
  if (savedBill) {
    return (
      <div className="max-w-xl mx-auto space-y-5">
        <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-sm">
              బిల్లు సేవ్ అయింది · Bill Saved ({savedBill.billNumber})
            </p>
            <p className="text-xs text-emerald-800 mt-0.5">
              Saved permanently to spreadsheet records. You can copy or share on WhatsApp now.
            </p>
            {syncedDesktopPath && (
              <p className="text-xs font-mono-nums text-emerald-900 flex items-center gap-1.5 pt-1">
                <FolderCheck className="w-3.5 h-3.5 shrink-0" />
                Desktop CSV updated: {syncedDesktopPath}
              </p>
            )}
          </div>
        </div>

        <ReceiptPreview bill={savedBill} settings={settings} />

        <ReceiptActions bill={savedBill} settings={settings} onNewBill={handleResetForm} />
      </div>
    );
  }

  const draftPreviewBill = {
    billNumber: '',
    dateTime: liveClock,
    customerName: customerName.trim(),
    customerPhone: normalizePhone(customerPhone),
    totalAmount,
    amountReceived: safeReceived,
    balance,
    paymentStatus,
    billStatus: 'Active' as const,
    items: parsedItems.filter((i) => i.quantityKg > 0 && i.ratePerKg > 0),
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Fast Bill Entry Form */}
      <form
        onSubmit={handleSaveBill}
        className="lg:col-span-7 mill-card rounded-2xl overflow-hidden"
      >
        <div className="bg-[#E7F2EB] border-b border-[#C5DEC9] px-5 sm:px-6 py-4 flex items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-[#14402A]">
              🛒 కొత్త బిల్లు · New Sale Bill
            </h2>
            <p className="text-xs text-[#3C604C] mt-0.5 font-mono-nums">{liveClock} (IST)</p>
          </div>
          <button
            type="button"
            onClick={handleResetForm}
            className="text-xs font-semibold text-[#14402A] hover:text-[#0E2F1E] px-3 py-1.5 rounded-lg bg-white/80 hover:bg-white border border-[#C5DEC9] transition-colors whitespace-nowrap"
          >
            Clear / క్లియర్
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-6">

        {/* Section 1: Customer Details */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#1C1F1D]">
              కస్టమర్ వివరాలు · Customer Details
            </h3>
            {selectedCustomerId && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCustomerId(undefined);
                }}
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
                htmlFor="customer-phone"
                className="block text-sm font-medium text-[#353936] mb-1.5"
              >
                ఫోన్ నంబర్ · Phone{' '}
                {phoneRequired ? (
                  <span className="text-red-700 font-semibold">*</span>
                ) : (
                  <span className="text-xs font-normal text-[#78746C]">(Optional if paid)</span>
                )}
              </label>
              <input
                id="customer-phone"
                type="tel"
                inputMode="tel"
                value={customerPhone}
                onChange={(e) => {
                  setCustomerPhone(e.target.value);
                  if (selectedCustomerId) setSelectedCustomerId(undefined);
                }}
                placeholder="10-digit phone number"
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-base font-mono-nums"
              />
            </div>

            <div>
              <label
                htmlFor="customer-name"
                className="block text-sm font-medium text-[#353936] mb-1.5"
              >
                పేరు · Customer Name <span className="text-red-700 font-semibold">*</span>
              </label>
              <input
                id="customer-name"
                type="text"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (selectedCustomerId) setSelectedCustomerId(undefined);
                }}
                placeholder="e.g. Ravindra"
                required
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-base"
              />
            </div>
          </div>

          {/* Existing customer suggestions (handles shared family phones cleanly) */}
          {matchingCustomers.length > 0 && (
            <div className="rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] p-3 space-y-2">
              <p className="text-xs font-medium text-[#5C615D]">
                పాత కస్టమర్లు · Existing customer match (tap to select, or continue typing for a new person):
              </p>
              <div className="space-y-1.5">
                {matchingCustomers.map((c) => (
                  <button
                    key={c.customerId}
                    type="button"
                    onClick={() => handleSelectSuggestedCustomer(c)}
                    className="w-full text-left px-3 py-2.5 rounded-lg bg-white border border-[#E5E2DC] hover:border-[#1B5E3A] flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1C1F1D] truncate">{c.name}</p>
                      <p className="text-xs text-[#5C615D] font-mono-nums">
                        {c.phone || 'No phone'}
                        {c.village ? ` · ${c.village}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      {c.totalBalance > 0 ? (
                        <span className="text-xs font-mono-nums font-semibold text-red-700">
                          బాకీ {formatINR(c.totalBalance)}
                        </span>
                      ) : (
                        <span className="text-xs text-[#5C615D]">{c.billCount} bills</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              {normalizePhone(customerPhone).length >= 7 && (
                <p className="text-[11px] text-[#6B675E] flex items-center gap-1.5 pt-0.5">
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  Family member with same phone? Just type their name above — we will keep both people separate.
                </p>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="customer-village"
              className="block text-sm font-medium text-[#353936] mb-1.5"
            >
              గ్రామం / చిరునామా · Village / Address{' '}
              <span className="text-xs font-normal text-[#78746C]">(Optional)</span>
            </label>
            <input
              id="customer-village"
              type="text"
              value={customerVillage}
              onChange={(e) => setCustomerVillage(e.target.value)}
              placeholder="e.g. Chintada"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-sm"
            />
          </div>
        </div>

        {/* Section 2: Products & Quantities */}
        <div className="space-y-3 pt-4 border-t border-[#EFECE6]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#1C1F1D]">
              రకాలు · Products
            </h3>
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#1B5E3A] bg-[#1B5E3A]/10 hover:bg-[#1B5E3A]/15 transition-colors whitespace-nowrap min-h-[38px]"
            >
              <Plus className="w-4 h-4" />
              <span>Add Item · మరో రకం</span>
            </button>
          </div>

          <div className="space-y-3">
            {rows.map((row, idx) => {
              const line = parsedItems[idx];
              return (
                <div
                  key={row.rowKey}
                  className="p-3.5 rounded-xl bg-[#FAF9F6] border border-[#E5E2DC] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <select
                      aria-label={`Product ${idx + 1}`}
                      value={row.productId}
                      onChange={(e) => handleRowProductChange(row.rowKey, e.target.value)}
                      className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-[#D7D2C8] bg-white text-sm font-semibold text-[#1C1F1D] focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A]"
                    >
                      {enabledProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nameTe} ({p.nameEn})
                        </option>
                      ))}
                    </select>

                    {rows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row.rowKey)}
                        aria-label="Remove product row"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#78746C] hover:text-red-700 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-medium text-[#5C615D] mb-1">
                        బరువు · Quantity (kg) *
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={row.quantityStr}
                        onChange={(e) =>
                          handleRowFieldChange(row.rowKey, 'quantityStr', e.target.value)
                        }
                        placeholder="e.g. 200"
                        required
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[#D7D2C8] bg-white font-mono-nums text-base focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#5C615D] mb-1">
                        రేటు · Rate (₹/kg) *
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={row.rateStr}
                        onChange={(e) =>
                          handleRowFieldChange(row.rowKey, 'rateStr', e.target.value)
                        }
                        placeholder="₹ per kg"
                        required
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[#D7D2C8] bg-white font-mono-nums text-base focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A]"
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-1 flex sm:flex-col justify-between sm:justify-end items-baseline sm:items-end pt-1 sm:pt-0 sm:pb-1.5">
                      <span className="text-xs text-[#5C615D]">మొత్తం · Line Total</span>
                      <span className="font-mono-nums font-bold text-base text-[#1C1F1D]">
                        {formatINR(line?.lineTotal ?? 0)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Section 3: Payment Received (Simple — no payment methods) */}
        <div className="space-y-4 pt-4 border-t border-[#E6E0D2]">
          <div className="flex items-baseline justify-between p-4 rounded-xl bg-[#14402A] text-white shadow-xs">
            <span className="text-sm font-bold text-emerald-50">
              మొత్తం · Bill Total
            </span>
            <span className="text-2xl font-mono-nums font-bold text-[#FCE49C]">
              {formatINR(totalAmount)}
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="amount-received"
                className="text-sm font-medium text-[#353936]"
              >
                ఇచ్చింది · Amount Received (₹)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReceivedStr(totalAmount > 0 ? String(totalAmount) : '0')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors whitespace-nowrap"
                >
                  పూర్తిగా · Full Paid
                </button>
                <button
                  type="button"
                  onClick={() => setReceivedStr('0')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F4F2EC] text-[#464B47] border border-[#DFDBD2] hover:bg-[#EAE6DC] transition-colors whitespace-nowrap"
                >
                  ₹0 · బాకీ
                </button>
              </div>
            </div>

            <input
              id="amount-received"
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={receivedStr}
              onChange={(e) => setReceivedStr(e.target.value)}
              placeholder="0"
              className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-lg font-mono-nums font-semibold"
            />
          </div>

          {/* Live Balance & Auto Status */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E2DC]">
            <div>
              <p className="text-xs text-[#5C615D]">బాకీ · Balance</p>
              <p
                className={`text-xl font-mono-nums font-bold ${
                  balance > 0 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {formatINR(balance)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#5C615D]">చెల్లింపు స్థితి · Payment Status</p>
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

        {/* Validation or Network Error */}
        {saveError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{saveError}</span>
          </div>
        )}

        {/* Save Button */}
        <button
          type="submit"
          disabled={isSaving}
          className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#164A30] hover:bg-[#103824] disabled:opacity-60 disabled:cursor-not-allowed text-white font-display font-bold text-base transition-colors shadow-sm"
        >
          {isSaving ? 'సేవ్ అవుతోంది... Saving Bill...' : '✔ బిల్లు సేవ్ చేయండి · Save Sale Bill'}
        </button>
        </div>
      </form>

      {/* Right Column: Live Printed Receipt Preview */}
      <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#5A5447]">
            Live Receipt Preview · బిల్లు ప్రివ్యూ
          </h3>
        </div>
        <ReceiptPreview bill={draftPreviewBill} settings={settings} isDraft />
      </div>
    </div>
  );
}
