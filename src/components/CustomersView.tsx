import { useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Plus, Search, Users, X } from 'lucide-react';
import type {
  Bill,
  CustomerWithStats,
  MillSettings,
  PaddyEntry,
  Settlement,
} from '../types/mill.ts';
import { formatINR, formatQty } from '../utils/formatters.ts';
import { ReceiptActions, ReceiptPreview } from './ReceiptPreview.tsx';
import { PaddyReceiptActions, PaddyReceiptPreview } from './PaddyReceiptPreview.tsx';

interface CustomersViewProps {
  customers: CustomerWithStats[];
  paddyEntries: PaddyEntry[];
  bills: Bill[];
  settlements: Settlement[];
  settings: MillSettings;
  isLoading: boolean;
  onCreateForCustomer: (customer: CustomerWithStats, mode: 'paddy' | 'sale') => void;
}

export function CustomersView({
  customers,
  paddyEntries,
  bills,
  settlements,
  settings,
  isLoading,
  onCreateForCustomer,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedSaleBill, setSelectedSaleBill] = useState<Bill | null>(null);
  const [selectedPaddyEntry, setSelectedPaddyEntry] = useState<PaddyEntry | null>(null);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.village.toLowerCase().includes(q)
    );
  }, [customers, search]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.customerId === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const customerHistory = useMemo(() => {
    if (!selectedCustomerId) return [];
    const items: Array<
      | { kind: 'paddy'; dateTime: string; data: PaddyEntry }
      | { kind: 'sale'; dateTime: string; data: Bill }
      | { kind: 'settlement'; dateTime: string; data: Settlement }
    > = [];

    for (const e of paddyEntries) {
      if (e.customerId === selectedCustomerId) {
        items.push({ kind: 'paddy', dateTime: e.dateTime, data: e });
      }
    }
    for (const b of bills) {
      if (b.customerId === selectedCustomerId) {
        items.push({ kind: 'sale', dateTime: b.dateTime, data: b });
      }
    }
    for (const s of settlements) {
      if (s.customerId === selectedCustomerId) {
        items.push({ kind: 'settlement', dateTime: s.dateTime, data: s });
      }
    }
    return items.sort((a, b) => b.dateTime.localeCompare(a.dateTime));
  }, [selectedCustomerId, paddyEntries, bills, settlements]);

  if (selectedCustomer) {
    return (
      <div className="space-y-5">
        <div className="mill-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setSelectedCustomerId(null)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14402A] hover:underline min-h-[40px]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>All Customers · కస్టమర్లు</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onCreateForCustomer(selectedCustomer, 'paddy')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#A66510] hover:bg-[#8A530B] text-white text-xs font-bold min-h-[40px] whitespace-nowrap shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Paddy · వడ్లు</span>
              </button>
              <button
                type="button"
                onClick={() => onCreateForCustomer(selectedCustomer, 'sale')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#164A30] hover:bg-[#103824] text-white text-xs font-bold min-h-[40px] whitespace-nowrap shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Sale · అమ్మకం</span>
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-[#E6E0D2]">
            <h2 className="font-display text-xl font-bold text-[#18221C]">
              {selectedCustomer.name}
            </h2>
            <p className="text-sm text-[#5C615D] mt-1 font-mono-nums">
              {selectedCustomer.phone || 'No phone recorded'}
              {selectedCustomer.village ? ` · ${selectedCustomer.village}` : ''}
              {selectedCustomer.dateAdded ? ` · Added ${selectedCustomer.dateAdded}` : ''}
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div className="p-4 rounded-xl bg-[#FBF3DF] border border-[#E7D4A9]">
              <p className="text-xs font-semibold text-[#7A4708]">మేము ఇవ్వాలి · We Owe Farmer</p>
              <p
                className={`text-xl font-mono-nums font-bold mt-1 ${
                  selectedCustomer.weOwe > 0 ? 'text-[#9E5908]' : 'text-emerald-800'
                }`}
              >
                {formatINR(selectedCustomer.weOwe)}
              </p>
              <p className="text-[11px] text-[#7D663F] mt-0.5">
                {selectedCustomer.paddyCount} Paddy visit(s)
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#F6C8C8]">
              <p className="text-xs font-semibold text-red-900">వాళ్ళు ఇవ్వాలి · They Owe Us</p>
              <p
                className={`text-xl font-mono-nums font-bold mt-1 ${
                  selectedCustomer.theyOwe > 0 ? 'text-red-700' : 'text-emerald-800'
                }`}
              >
                {formatINR(selectedCustomer.theyOwe)}
              </p>
              <p className="text-[11px] text-red-900/70 mt-0.5">
                {selectedCustomer.billCount} Sale bill(s)
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#F4F2EA] border border-[#DDD6C6]">
              <p className="text-xs font-medium text-[#4B524D]">Total Paddy Net · వడ్లు మొత్తం</p>
              <p className="text-xl font-mono-nums font-bold text-[#18221C] mt-1">
                {formatINR(selectedCustomer.totalPaddyNet)}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#E7F2EB] border border-[#C5DEC9]">
              <p className="text-xs font-semibold text-[#14402A]">Total Sales · కొనుగోళ్లు</p>
              <p className="text-xl font-mono-nums font-bold text-[#14402A] mt-1">
                {formatINR(selectedCustomer.totalPurchases)}
              </p>
            </div>
          </div>
        </div>

        {/* Unified Visit History */}
        <div className="mill-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D7D1C2] bg-[#E7F2EB]">
            <h3 className="text-sm font-bold text-[#14402A]">
              అన్ని వివరాలు · Visit & Transaction History ({customerHistory.length})
            </h3>
          </div>

          {customerHistory.length === 0 ? (
            <p className="p-6 text-sm text-[#5C615D] text-center">No transactions recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#EFECE6]">
              {customerHistory.map((item) => {
                if (item.kind === 'paddy') {
                  const e = item.data;
                  return (
                    <button
                      key={e.entryId}
                      type="button"
                      onClick={() => setSelectedPaddyEntry(e)}
                      className={`w-full text-left p-4 hover:bg-[#FAF9F6] flex items-center justify-between gap-3 ${
                        e.status === 'Cancelled' ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-mono-nums text-[#5C615D]">
                          <span className="font-semibold text-[#144A2D]">🌾 Paddy {e.entryNumber}</span>{' '}
                          · {e.dateTime}
                        </p>
                        <p className="text-xs text-[#5C615D]">
                          Rice {formatQty(e.riceKg)} kg × {formatINR(e.riceRate)}
                          {e.totalByProductDeduction > 0
                            ? ` − By-products ${formatINR(e.totalByProductDeduction)}`
                            : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono-nums font-bold text-sm text-[#1C1F1D]">
                          Net {formatINR(e.netAmount)}
                        </p>
                        <p className="text-xs font-mono-nums text-emerald-700">
                          Paid {formatINR(e.amountPaid)}
                        </p>
                      </div>
                    </button>
                  );
                }

                if (item.kind === 'sale') {
                  const b = item.data;
                  return (
                    <button
                      key={b.billId}
                      type="button"
                      onClick={() => setSelectedSaleBill(b)}
                      className={`w-full text-left p-4 hover:bg-[#FAF9F6] flex items-center justify-between gap-3 ${
                        b.billStatus === 'Cancelled' ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-mono-nums text-[#5C615D]">
                          <span className="font-semibold text-[#1C1F1D]">🛒 Sale {b.billNumber}</span>{' '}
                          · {b.dateTime}
                        </p>
                        <p className="text-xs text-[#5C615D] truncate">
                          {b.items
                            .map((i) => `${i.productNameTe || i.productNameEn} ${formatQty(i.quantityKg)}kg`)
                            .join(', ')}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono-nums font-bold text-sm text-[#1C1F1D]">
                          {formatINR(b.totalAmount)}
                        </p>
                        <p className="text-xs font-mono-nums text-emerald-700">
                          Rec {formatINR(b.amountReceived)}
                        </p>
                      </div>
                    </button>
                  );
                }

                const s = item.data;
                return (
                  <div
                    key={s.settlementId}
                    className="p-4 flex items-center justify-between gap-3 bg-[#FAF9F6]/60"
                  >
                    <div className="space-y-0.5">
                      <p className="text-xs font-mono-nums text-[#5C615D]">
                        <span className="font-semibold text-[#1B5E3A]">
                          📒 {s.direction === 'out' ? 'ఇచ్చాం · Paid Baaki' : 'తీసుకున్నాం · Received Baaki'}
                        </span>{' '}
                        · {s.dateTime}
                      </p>
                      {s.note && <p className="text-xs text-[#6B675E]">{s.note}</p>}
                    </div>
                    <p className="font-mono-nums font-bold text-sm text-emerald-700">
                      {formatINR(s.amount)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Receipt Modals */}
        {selectedSaleBill && (
          <div
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedSaleBill(null)}
          >
            <div
              className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#FAF9F6] rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 space-y-4 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-base">{selectedSaleBill.billNumber}</h3>
                <button
                  type="button"
                  onClick={() => setSelectedSaleBill(null)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#EAE6DC]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ReceiptPreview bill={selectedSaleBill} settings={settings} />
              <ReceiptActions bill={selectedSaleBill} settings={settings} />
            </div>
          </div>
        )}

        {selectedPaddyEntry && (
          <div
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedPaddyEntry(null)}
          >
            <div
              className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#FAF9F6] rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 space-y-4 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-base">
                  {selectedPaddyEntry.entryNumber}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedPaddyEntry(null)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-[#EAE6DC]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <PaddyReceiptPreview entry={selectedPaddyEntry} settings={settings} />
              <PaddyReceiptActions entry={selectedPaddyEntry} settings={settings} />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="mill-card rounded-2xl overflow-hidden">
        <div className="bg-[#E7F2EB] border-b border-[#C5DEC9] px-5 py-4">
          <h2 className="font-display text-lg font-bold text-[#14402A]">
            కస్టమర్లు / Accountant View · Customers
          </h2>
          <p className="text-xs text-[#3C604C] mt-0.5">
            Search by phone number or name to check all Paddy visits, Sales bills, and pending balances.
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#6B675E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ఫోన్ నంబర్ లేదా పేరుతో వెతకండి · Search by phone or name..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-[#CFC7B4] bg-[#FBF9F4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#164A30]/25 focus:border-[#164A30] text-sm"
            />
          </div>
        </div>
      </div>

      <div className="mill-card rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-14 rounded-lg bg-[#F4F2EC] animate-pulse" />
            ))}
          </div>
        ) : filteredCustomers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-[#A6A196] mx-auto" />
            <p className="text-sm font-semibold text-[#1C1F1D]">
              {customers.length === 0
                ? 'కస్టమర్లు ఇంకా లేరు · No customers saved yet'
                : 'No matching customers found'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EFECE6]">
            {filteredCustomers.map((customer) => (
              <button
                key={customer.customerId}
                type="button"
                onClick={() => setSelectedCustomerId(customer.customerId)}
                className="w-full text-left p-4 sm:px-5 hover:bg-[#FAF9F6] active:bg-[#F4F2EC] transition-colors flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-base text-[#1C1F1D] truncate">
                    {customer.name}
                  </p>
                  <p className="text-xs text-[#5C615D] font-mono-nums">
                    {customer.phone || 'No phone'}
                    {customer.village ? ` · ${customer.village}` : ''}
                    {` · Paddy ${customer.paddyCount} · Sales ${customer.billCount}`}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right space-y-0.5 text-xs font-mono-nums">
                    {customer.weOwe > 0 && (
                      <p className="font-bold text-amber-700">
                        మనం ఇవ్వాలి {formatINR(customer.weOwe)}
                      </p>
                    )}
                    {customer.theyOwe > 0 && (
                      <p className="font-bold text-red-700">
                        వాళ్ళు ఇవ్వాలి {formatINR(customer.theyOwe)}
                      </p>
                    )}
                    {customer.weOwe <= 0 && customer.theyOwe <= 0 && (
                      <p className="font-semibold text-emerald-700">బాకీ లేదు · Clear</p>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#9B968B]" />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
