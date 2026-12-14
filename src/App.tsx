import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Lock,
  PlusCircle,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AuthStatus,
  Bill,
  CustomerWithStats,
  MillSettings,
  PaddyEntry,
  Settlement,
} from './types/mill.ts';
import { DEFAULT_SETTINGS } from './types/mill.ts';
import {
  fetchBills,
  fetchBootstrap,
  fetchCustomers,
  fetchPaddyEntries,
  fetchSettlements,
  logoutOwnerApi,
} from './services/api.ts';
import { getISTDateTimeNow } from './utils/formatters.ts';
import { NewBillView } from './components/NewBillView.tsx';
import { PaddyEntryView } from './components/PaddyEntryView.tsx';
import { BillsView } from './components/BillsView.tsx';
import { CustomersView } from './components/CustomersView.tsx';
import { ExcelDashboardView } from './components/ExcelDashboardView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { OwnerAuthGate } from './components/OwnerAuthGate.tsx';

type SectionId = 'new-bill' | 'bills' | 'customers' | 'excel' | 'settings';
type BillingMode = 'paddy' | 'sale';

const NAV_ITEMS: Array<{
  id: SectionId;
  labelEn: string;
  labelTe: string;
  icon: typeof PlusCircle;
}> = [
  { id: 'new-bill', labelEn: 'Entry & Bill', labelTe: 'కొత్త ఎంట్రీ', icon: PlusCircle },
  { id: 'bills', labelEn: 'Records', labelTe: 'బిల్లులు', icon: FileText },
  { id: 'customers', labelEn: 'Customers', labelTe: 'కస్టమర్లు', icon: Users },
  { id: 'excel', labelEn: 'Admin & Excel', labelTe: 'Admin', icon: FileSpreadsheet },
  { id: 'settings', labelEn: 'Settings', labelTe: 'సెట్టింగ్స్', icon: Settings },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<SectionId>('new-bill');
  const [billingMode, setBillingMode] = useState<BillingMode>('paddy');
  const [settings, setSettings] = useState<MillSettings>(DEFAULT_SETTINGS);
  const [auth, setAuth] = useState<AuthStatus>({
    isAdmin: false,
    hasAdminPasswordConfigured: false,
    envPasswordActive: false,
    storageMode: 'local-workbook',
    spreadsheetUrl: null,
    serverExportDir: '',
  });

  const [paddyEntries, setPaddyEntries] = useState<PaddyEntry[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [customers, setCustomers] = useState<CustomerWithStats[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [prefillCustomer, setPrefillCustomer] = useState<CustomerWithStats | null>(null);
  const [showOwnerModal, setShowOwnerModal] = useState(false);

  const loadAllData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [boot, paddyList, billList, settlementList, customerList] = await Promise.all([
        fetchBootstrap(),
        fetchPaddyEntries(),
        fetchBills(),
        fetchSettlements(),
        fetchCustomers(),
      ]);
      setSettings(boot.settings);
      setAuth(boot.auth);
      setPaddyEntries(paddyList);
      setBills(billList);
      setSettlements(settlementList);
      setCustomers(customerList);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load mill records. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  const todayStats = useMemo(() => {
    const todayIso = getISTDateTimeNow().isoDate;
    const todayPaddy = paddyEntries.filter(
      (e) => e.isoDate === todayIso && e.status === 'Active'
    ).length;
    const todaySales = bills.filter(
      (b) => b.isoDate === todayIso && b.billStatus === 'Active'
    ).length;
    return { todayPaddy, todaySales };
  }, [paddyEntries, bills]);

  const refreshCustomersAndSettlements = () => {
    void Promise.all([fetchCustomers(), fetchSettlements()])
      .then(([custs, sets]) => {
        setCustomers(custs);
        setSettlements(sets);
      })
      .catch(() => {});
  };

  const handlePaddySaved = (savedEntry: PaddyEntry) => {
    setPaddyEntries((prev) => [
      savedEntry,
      ...prev.filter((e) => e.entryId !== savedEntry.entryId),
    ]);
    refreshCustomersAndSettlements();
  };

  const handlePaddyCancelled = (updatedEntry: PaddyEntry) => {
    setPaddyEntries((prev) =>
      prev.map((e) => (e.entryId === updatedEntry.entryId ? updatedEntry : e))
    );
    refreshCustomersAndSettlements();
  };

  const handleBillSaved = (savedBill: Bill) => {
    setBills((prev) => [savedBill, ...prev.filter((b) => b.billId !== savedBill.billId)]);
    refreshCustomersAndSettlements();
  };

  const handleBillCancelled = (updatedBill: Bill) => {
    setBills((prev) => prev.map((b) => (b.billId === updatedBill.billId ? updatedBill : b)));
    refreshCustomersAndSettlements();
  };

  const handleOwnerAuthenticated = () => {
    setShowOwnerModal(false);
    void fetchBootstrap()
      .then((boot) => {
        setSettings(boot.settings);
        setAuth(boot.auth);
      })
      .catch(() => {});
  };

  const handleOwnerSignOut = async () => {
    await logoutOwnerApi();
    setAuth((prev) => ({ ...prev, isAdmin: false }));
    if (activeSection === 'excel' || activeSection === 'settings') {
      setActiveSection('new-bill');
    }
  };

  const handleCreateForCustomer = (customer: CustomerWithStats, mode: 'paddy' | 'sale') => {
    setPrefillCustomer(customer);
    setBillingMode(mode);
    setActiveSection('new-bill');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#ECE8DD] text-[#18221C]">
      {/* Deep Paddy Forest Top Bar (Desktop 3-Zone Contract / Compact Mobile Header) */}
      <header className="sticky top-0 z-30 bg-[#123B26] text-white border-b border-[#1E593A] shadow-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 lg:h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveSection('new-bill')}
            className="inline-flex items-center gap-2.5 font-display font-bold text-sm sm:text-base tracking-tight text-white hover:text-[#FCE49C] transition-colors whitespace-nowrap shrink-0 uppercase text-left"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="w-5 h-5 text-[#E8B84B] shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22V8" />
              <path d="M12 8c0-3.5-2.5-5.5-5.5-5.5 0 3 2 5.5 5.5 5.5Z" />
              <path d="M12 8c0-3.5 2.5-5.5 5.5-5.5 0 3-2 5.5-5.5 5.5Z" />
              <path d="M12 14c0-3-2.5-4.5-5-4.5 0 2.5 1.8 4.5 5 4.5Z" />
              <path d="M12 14c0-3 2.5-4.5 5-4.5 0 2.5-1.8 4.5-5 4.5Z" />
            </svg>
            <span>{settings.millName || 'CHITTAMMA RICE INDUSTRIES'}</span>
          </button>

          <nav
            aria-label="Main navigation"
            className="hidden lg:flex items-center gap-6 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-[#E8B84B] text-[#FCE49C] font-semibold'
                      : 'border-transparent text-emerald-100/80 hover:text-white'
                  }`}
                >
                  {item.labelEn}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            {auth.isAdmin ? (
              <button
                type="button"
                onClick={handleOwnerSignOut}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-[#FCE49C] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Owner · Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowOwnerModal(true)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#E8B84B] hover:bg-[#F3C963] text-[#123B26] text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Owner Login</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Rich Harvest Letterhead Sub-Banner */}
      <div className="bg-gradient-to-r from-[#184D32] via-[#1E5C3C] to-[#16452D] text-emerald-50 border-b-2 border-[#D9A738]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span className="font-display font-bold tracking-wide text-[#FCE49C] uppercase">
              {settings.millLocation || 'Chintada'}
            </span>
            <span aria-hidden="true" className="text-emerald-200/50">
              ·
            </span>
            {settings.millPhone ? (
              <span className="font-mono-nums font-medium text-white">
                Phone: {settings.millPhone}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setActiveSection('settings')}
                className="text-[#FCE49C] font-medium hover:underline"
              >
                Phone: Add mill number in Settings
              </button>
            )}
            <span aria-hidden="true" className="text-emerald-200/50 hidden sm:inline">
              ·
            </span>
            <span className="text-emerald-100/85 text-xs hidden sm:inline">
              {auth.isAdmin ? 'Owner Mode · యజమాని' : 'Operator Mode · ఆపరేటర్'}
            </span>
          </div>

          <div className="flex items-center gap-x-2.5 text-xs font-mono-nums text-emerald-100/95">
            <span>ఈరోజు · Today:</span>
            <span className="font-semibold text-[#FCE49C]">{todayStats.todayPaddy} Paddy</span>
            <span aria-hidden="true" className="text-emerald-200/50">
              ·
            </span>
            <span className="font-semibold text-white">{todayStats.todaySales} Sales</span>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-24 lg:pb-10">
        {loadError && (
          <div
            role="alert"
            className="mb-5 p-4 rounded-xl bg-red-50 border border-red-300 text-red-900 text-sm flex flex-wrap items-center justify-between gap-3 shadow-xs"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadAllData()}
              className="px-3 py-1.5 rounded-lg bg-white border border-red-300 text-xs font-semibold text-red-800 hover:bg-red-100"
            >
              Retry
            </button>
          </div>
        )}

        {/* Unified Operator Billing Interface (Paddy Entry & Sale Bill Tabs Together) */}
        {activeSection === 'new-bill' && (
          <div className="space-y-5">
            <div className="inline-flex w-full sm:w-auto items-center gap-1.5 p-1.5 bg-[#DED8C8] rounded-2xl border border-[#C9C1AD] shadow-inner">
              <button
                type="button"
                onClick={() => setBillingMode('paddy')}
                className={`flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-sm font-bold transition-all whitespace-nowrap min-h-[46px] ${
                  billingMode === 'paddy'
                    ? 'bg-[#A66510] text-white shadow-sm'
                    : 'text-[#3A433D] hover:bg-white/60 hover:text-[#18221C]'
                }`}
              >
                🌾 Paddy Entry · వడ్లు
              </button>
              <button
                type="button"
                onClick={() => setBillingMode('sale')}
                className={`flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-sm font-bold transition-all whitespace-nowrap min-h-[46px] ${
                  billingMode === 'sale'
                    ? 'bg-[#164A30] text-white shadow-sm'
                    : 'text-[#3A433D] hover:bg-white/60 hover:text-[#18221C]'
                }`}
              >
                🛒 Sale Bill · అమ్మకం
              </button>
            </div>

            {billingMode === 'paddy' ? (
              <PaddyEntryView
                settings={settings}
                customers={customers}
                prefillCustomer={prefillCustomer}
                onClearPrefill={() => setPrefillCustomer(null)}
                onEntrySaved={handlePaddySaved}
              />
            ) : (
              <NewBillView
                settings={settings}
                customers={customers}
                prefillCustomer={prefillCustomer}
                onClearPrefill={() => setPrefillCustomer(null)}
                onBillSaved={handleBillSaved}
              />
            )}
          </div>
        )}

        {activeSection === 'bills' && (
          <BillsView
            bills={bills}
            paddyEntries={paddyEntries}
            settings={settings}
            isAdmin={auth.isAdmin}
            isLoading={isLoading}
            onBillCancelled={handleBillCancelled}
            onPaddyCancelled={handlePaddyCancelled}
            onGoToNewBill={(mode) => {
              if (mode) setBillingMode(mode);
              setActiveSection('new-bill');
            }}
          />
        )}

        {activeSection === 'customers' && (
          <CustomersView
            customers={customers}
            paddyEntries={paddyEntries}
            bills={bills}
            settlements={settlements}
            settings={settings}
            isLoading={isLoading}
            onCreateForCustomer={handleCreateForCustomer}
          />
        )}

        {activeSection === 'excel' && (
          <ExcelDashboardView
            auth={auth}
            settings={settings}
            paddyEntries={paddyEntries}
            bills={bills}
            customers={customers}
            onOwnerAuthenticated={handleOwnerAuthenticated}
            onDataChanged={refreshCustomersAndSettlements}
          />
        )}

        {activeSection === 'settings' && (
          <SettingsView
            settings={settings}
            auth={auth}
            onSettingsUpdated={setSettings}
            onOwnerAuthenticated={handleOwnerAuthenticated}
            onOwnerLoggedOut={() => {
              setAuth((prev) => ({ ...prev, isAdmin: false }));
              setActiveSection('new-bill');
            }}
          />
        )}
      </main>

      {/* Deep Forest Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#123B26] border-t border-[#1E593A] pb-safe shadow-lg"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  isActive ? 'text-[#FCE49C]' : 'text-emerald-100/70 hover:text-white'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-3 right-3 h-0.5 bg-[#E8B84B] rounded-b-full"
                  />
                )}
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                <span className="text-[10px] font-semibold leading-tight truncate max-w-full px-0.5">
                  {item.labelTe}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Owner Login Modal */}
      {showOwnerModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0D281A]/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowOwnerModal(false)}
        >
          <div className="relative w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setShowOwnerModal(false)}
              aria-label="Close Owner login"
              className="absolute right-3 top-3 z-10 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-white/80 hover:bg-white/15"
            >
              <X className="w-4 h-4" />
            </button>
            <OwnerAuthGate auth={auth} onAuthenticated={handleOwnerAuthenticated} />
          </div>
        </div>
      )}
    </div>
  );
}
