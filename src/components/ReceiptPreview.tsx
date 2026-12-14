import { useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import type { Bill, MillSettings } from '../types/mill.ts';
import {
  buildWhatsAppShareUrl,
  formatBillReceiptText,
  formatINR,
  formatQty,
  getPaymentStatusLabel,
} from '../utils/formatters.ts';

interface ReceiptPreviewProps {
  bill: Pick<
    Bill,
    | 'billNumber'
    | 'dateTime'
    | 'customerName'
    | 'customerPhone'
    | 'totalAmount'
    | 'amountReceived'
    | 'balance'
    | 'paymentStatus'
    | 'billStatus'
    | 'cancelReason'
    | 'items'
  >;
  settings: Pick<MillSettings, 'millName' | 'millLocation' | 'millPhone'>;
  isDraft?: boolean;
}

export function ReceiptPreview({ bill, settings, isDraft = false }: ReceiptPreviewProps) {
  const statusLabel = getPaymentStatusLabel(bill.paymentStatus);
  const statusColorClass =
    bill.billStatus === 'Cancelled'
      ? 'text-red-700'
      : bill.paymentStatus === 'Paid'
      ? 'text-emerald-800'
      : bill.paymentStatus === 'Partly Paid'
      ? 'text-amber-800'
      : 'text-red-700';

  return (
    <div className="receipt-sheet rounded-2xl overflow-hidden text-[#18221C]">
      {/* Authentic Deep Forest Mill Letterhead */}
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
        {/* Receipt Title */}
        <div className="pb-3 text-center border-b border-dashed border-[#C9C0AD]">
          <p className="text-base font-bold text-[#14402A]">🛒 రైస్ మిల్ బిల్లు</p>
          {isDraft && (
            <p className="text-xs text-[#6B675E] mt-0.5">
              బిల్లు ప్రివ్యూ · Preview before saving
            </p>
          )}
          {bill.billStatus === 'Cancelled' && (
            <p className="text-xs font-bold text-red-700 mt-1.5 py-1 px-2.5 rounded-lg bg-red-50 border border-red-200 inline-block">
              రద్దు చేయబడింది · CANCELLED
              {bill.cancelReason ? ` (${bill.cancelReason})` : ''}
            </p>
          )}
        </div>

        {/* Meta details */}
        <div className="py-3.5 space-y-1.5 text-sm border-b border-dashed border-[#C9C0AD]">
          {bill.billNumber && (
            <div className="flex justify-between gap-2">
              <span className="text-[#5C615D]">బిల్లు నం:</span>
              <span className="font-mono-nums font-bold text-[#14402A]">
                {bill.billNumber}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-[#5C615D]">తేదీ:</span>
            <span className="font-mono-nums text-[#18221C]">{bill.dateTime}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#5C615D]">పేరు:</span>
            <span className="font-bold text-[#18221C] text-right break-words">
              {bill.customerName || '—'}
            </span>
          </div>
          {bill.customerPhone && (
            <div className="flex justify-between gap-2">
              <span className="text-[#5C615D]">ఫోన్:</span>
              <span className="font-mono-nums text-[#18221C]">{bill.customerPhone}</span>
            </div>
          )}
        </div>

        {/* Line items */}
        <div className="py-3.5 space-y-2 border-b border-dashed border-[#C9C0AD]">
          {bill.items.length === 0 ? (
            <p className="text-sm text-[#8A857A] text-center py-2">
              రకం మరియు బరువు నమోదు చేయండి
            </p>
          ) : (
            bill.items.map((item, idx) => (
              <div
                key={`${item.productId}-${idx}`}
                className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-sm"
              >
                <span className="text-[#18221C] font-semibold">
                  {item.productNameTe || item.productNameEn}:{' '}
                  <span className="font-mono-nums font-normal text-[#464B47]">
                    {formatQty(item.quantityKg)} kg × {formatINR(item.ratePerKg)}
                  </span>
                </span>
                <span className="font-mono-nums font-bold text-[#18221C]">
                  = {formatINR(item.lineTotal)}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Totals */}
        <div className="my-3.5 p-3.5 rounded-xl bg-[#F5F0E3] border border-[#E0D8C3] space-y-2">
          <div className="flex justify-between items-baseline">
            <span className="text-sm font-semibold text-[#3C453F]">మొత్తం (Total)</span>
            <span
              className={`text-lg font-mono-nums font-bold ${
                bill.billStatus === 'Cancelled' ? 'line-through text-red-700/70' : 'text-[#18221C]'
              }`}
            >
              {formatINR(bill.totalAmount)}
            </span>
          </div>
          <div className="flex justify-between items-baseline">
            <span className="text-sm font-medium text-[#464B47]">ఇచ్చింది (Received)</span>
            <span className="text-base font-mono-nums font-bold text-emerald-800">
              {formatINR(bill.amountReceived)}
            </span>
          </div>
          <div className="flex justify-between items-baseline pt-2 border-t border-dashed border-[#C9C0AD]">
            <span className="text-sm font-bold text-[#18221C]">బాకీ (Balance)</span>
            <span
              className={`text-lg font-mono-nums font-bold ${
                bill.balance > 0 ? 'text-red-700' : 'text-emerald-800'
              }`}
            >
              {formatINR(bill.balance)}
            </span>
          </div>
          <div className="flex justify-between items-baseline pt-1 text-xs">
            <span className="text-[#5C615D]">స్థితి (Status)</span>
            <span className={`font-bold ${statusColorClass}`}>
              {bill.billStatus === 'Cancelled'
                ? 'Cancelled / రద్దు చేయబడింది'
                : `${statusLabel.en} / ${statusLabel.te}`}
            </span>
          </div>
        </div>

        {/* Footer thank you */}
        <p className="text-center text-sm font-bold text-[#14402A] pt-1">ధన్యవాదాలు!</p>
      </div>
    </div>
  );
}

interface ReceiptActionsProps {
  bill: Bill;
  settings: MillSettings;
  onNewBill?: () => void;
}

export function ReceiptActions({ bill, settings, onNewBill }: ReceiptActionsProps) {
  const [copied, setCopied] = useState(false);

  const receiptText = formatBillReceiptText(bill, settings);
  const waUrl = buildWhatsAppShareUrl(receiptText, bill.customerPhone);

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
          <span>{copied ? 'కాపీ అయింది · Copied' : 'Copy Bill · కాపీ చేయండి'}</span>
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
        WhatsApp opens with the bill ready — please review and tap Send.
      </p>

      {onNewBill && (
        <button
          type="button"
          onClick={onNewBill}
          className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#164A30]/35 bg-[#E6F2EB] hover:bg-[#D5E9DD] text-[#123B26] font-bold text-sm transition-colors"
        >
          + New Bill · కొత్త బిల్లు
        </button>
      )}
    </div>
  );
}
