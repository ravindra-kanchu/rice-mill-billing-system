import { useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import type { MillSettings, PaddyEntry } from '../types/mill.ts';
import {
  buildWhatsAppShareUrl,
  formatINR,
  formatPaddyReceiptText,
  formatQty,
  getPaymentStatusLabel,
} from '../utils/formatters.ts';

interface PaddyReceiptPreviewProps {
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
    | 'paymentStatus'
    | 'status'
    | 'cancelReason'
  >;
  settings: Pick<MillSettings, 'millName' | 'millLocation' | 'millPhone'>;
  isDraft?: boolean;
}

export function PaddyReceiptPreview({
  entry,
  settings,
  isDraft = false,
}: PaddyReceiptPreviewProps) {
  const statusLabel = getPaymentStatusLabel(entry.paymentStatus);
  const statusColorClass =
    entry.status === 'Cancelled'
      ? 'text-red-700'
      : entry.paymentStatus === 'Paid'
      ? 'text-emerald-800'
      : entry.paymentStatus === 'Partly Paid'
      ? 'text-amber-800'
      : 'text-red-700';

  const activeByProducts = entry.byProducts.filter((bp) => bp.kg > 0);

  return (
    <div className="receipt-sheet rounded-2xl overflow-hidden text-[#18221C]">
      {/* Warm Harvest Mill Letterhead */}
      <div className="bg-[#14402A] text-white px-5 py-4 text-center border-b-2 border-[#E8B84B]">
        <p className="font-display font-bold text-base sm:text-lg tracking-wide text-[#FCE49C] uppercase">
          {settings.millName || 'CHITTAMMA RICE INDUSTRIES'}
        </p>
        <p className="text-xs sm:text-sm font-medium text-emerald-50/95 mt-0.5">
          {settings.millLocation || 'Chintada'}
          {settings.millPhone ? ` | Phone: ${settings.millPhone}` : ''}
        </p>
        {!settings.millPhone && (
          <p className="text-[11px] text-emerald-200/75 mt-0.5">
            Phone: Add mill phone in Settings
          </p>
        )}
      </div>

      <div className="p-5 sm:p-6">
        <div className="pb-3 text-center border-b border-dashed border-[#C9C0AD]">
          <p className="text-base font-bold text-[#94580B]">
            🌾 రైస్ మిల్ రసీదు · Paddy Entry
          </p>
          {isDraft && (
            <p className="text-xs text-[#6B675E] mt-0.5">
              రసీదు ప్రివ్యూ · Preview before saving
            </p>
          )}
          {entry.status === 'Cancelled' && (
            <p className="text-xs font-bold text-red-700 mt-1.5 py-1 px-2.5 rounded-lg bg-red-50 border border-red-200 inline-block">
              రద్దు చేయబడింది · CANCELLED
              {entry.cancelReason ? ` (${entry.cancelReason})` : ''}
            </p>
          )}
        </div>

        <div className="py-3.5 space-y-1.5 text-sm border-b border-dashed border-[#C9C0AD]">
          {entry.entryNumber && (
            <div className="flex justify-between gap-2">
              <span className="text-[#5C615D]">రసీదు నం:</span>
              <span className="font-mono-nums font-bold text-[#94580B]">
                {entry.entryNumber}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-[#5C615D]">తేదీ:</span>
            <span className="font-mono-nums text-[#18221C]">{entry.dateTime}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#5C615D]">పేరు:</span>
            <span className="font-bold text-[#18221C] text-right break-words">
              {entry.customerName || '—'}
            </span>
          </div>
          {entry.customerPhone && (
            <div className="flex justify-between gap-2">
              <span className="text-[#5C615D]">ఫోన్:</span>
              <span className="font-mono-nums text-[#18221C]">{entry.customerPhone}</span>
            </div>
          )}
        </div>

        {/* Rice & By-Products Breakdown */}
        <div className="py-3.5 space-y-2 border-b border-dashed border-[#C9C0AD] text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="font-semibold text-[#18221C]">
              బియ్యం:{' '}
              <span className="font-mono-nums font-normal text-[#464B47]">
                {formatQty(entry.riceKg)} kg × {formatINR(entry.riceRate)}
              </span>
            </span>
            <span className="font-mono-nums font-bold text-[#18221C]">
              {formatINR(entry.riceAmount)}
            </span>
          </div>

          {activeByProducts.map((bp) => (
            <div
              key={bp.key}
              className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs sm:text-sm"
            >
              <span className="text-[#464B47]">
                {bp.nameTe || bp.nameEn}:{' '}
                <span className="font-mono-nums">{formatQty(bp.kg)} kg</span>{' '}
                <span className="text-xs text-[#6B675E]">
                  {bp.takenByCustomer
                    ? '(తీసుకున్నారు ✔)'
                    : `(అమ్మారు ×${formatINR(bp.rate)})`}
                </span>
              </span>
              <span
                className={`font-mono-nums font-bold ${
                  bp.takenByCustomer ? 'text-[#5C615D]' : 'text-amber-800'
                }`}
              >
                {bp.takenByCustomer ? '₹0' : `−${formatINR(bp.deductionAmount)}`}
              </span>
            </div>
          ))}
        </div>

        {/* Net Totals */}
        <div className="my-3.5 p-3.5 rounded-xl bg-[#FBF4E4] border border-[#E7D4A9] space-y-2">
          {entry.totalByProductDeduction > 0 && (
            <div className="flex justify-between items-baseline text-xs text-[#5C615D]">
              <span>By-products తగ్గింపు (−)</span>
              <span className="font-mono-nums font-bold text-amber-800">
                −{formatINR(entry.totalByProductDeduction)}
              </span>
            </div>
          )}
          <div className="flex justify-between items-baseline">
            <span className="text-sm font-bold text-[#18221C]">
              నికర మొత్తం (Net Payable)
            </span>
            <span
              className={`text-lg font-mono-nums font-bold ${
                entry.status === 'Cancelled' ? 'line-through text-red-700/70' : 'text-[#14402A]'
              }`}
            >
              {formatINR(entry.netAmount)}
            </span>
          </div>
          <div className="flex justify-between items-baseline">
            <span className="text-sm font-medium text-[#464B47]">ఇచ్చింది (Paid Now)</span>
            <span className="text-base font-mono-nums font-bold text-emerald-800">
              {formatINR(entry.amountPaid)}
            </span>
          </div>
          <div className="flex justify-between items-baseline pt-2 border-t border-dashed border-[#D3C19A]">
            <span className="text-sm font-bold text-[#18221C]">
              బాకీ · మనం ఇవ్వాలి (Pending)
            </span>
            <span
              className={`text-lg font-mono-nums font-bold ${
                entry.balance > 0 ? 'text-amber-800' : 'text-emerald-800'
              }`}
            >
              {formatINR(entry.balance)}
            </span>
          </div>
          <div className="flex justify-between items-baseline pt-1 text-xs">
            <span className="text-[#5C615D]">స్థితి (Status)</span>
            <span className={`font-bold ${statusColorClass}`}>
              {entry.status === 'Cancelled'
                ? 'Cancelled / రద్దు చేయబడింది'
                : `${statusLabel.en} / ${statusLabel.te}`}
            </span>
          </div>
        </div>

        <p className="text-center text-sm font-bold text-[#14402A] pt-1">ధన్యవాదాలు!</p>
      </div>
    </div>
  );
}

interface PaddyReceiptActionsProps {
  entry: PaddyEntry;
  settings: MillSettings;
  onNewEntry?: () => void;
}

export function PaddyReceiptActions({
  entry,
  settings,
  onNewEntry,
}: PaddyReceiptActionsProps) {
  const [copied, setCopied] = useState(false);

  const receiptText = formatPaddyReceiptText(entry, settings);
  const waUrl = buildWhatsAppShareUrl(receiptText, entry.customerPhone);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(receiptText);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = receiptText;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[46px] px-4 py-2.5 rounded-xl border border-[#C9C1AD] bg-white hover:bg-[#F5F1E6] text-[#18221C] font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shadow-xs"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
          <span>{copied ? 'కాపీ అయింది · Copied' : 'Copy Receipt · కాపీ చేయండి'}</span>
        </button>

        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#166534] hover:bg-[#14532D] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shadow-xs"
        >
          <MessageCircle className="w-4 h-4" />
          <span>WhatsApp Share · వాట్సాప్</span>
        </a>
      </div>

      <p className="text-xs text-[#5C615D] text-center">
        WhatsApp opens with the receipt ready — review and tap Send.
      </p>

      {onNewEntry && (
        <button
          type="button"
          onClick={onNewEntry}
          className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#A66510]/35 bg-[#FBF3DF] hover:bg-[#F5E6C4] text-[#7D4B09] font-bold text-sm transition-colors"
        >
          + New Paddy Entry · కొత్త వడ్లు ఎంట్రీ
        </button>
      )}
    </div>
  );
}
