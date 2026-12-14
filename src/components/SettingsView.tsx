import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, LogOut, Save } from 'lucide-react';
import type { AuthStatus, MillSettings, ProductConfig } from '../types/mill.ts';
import {
  changeOwnerPasswordApi,
  logoutOwnerApi,
  updateSettingsApi,
} from '../services/api.ts';
import { OwnerAuthGate } from './OwnerAuthGate.tsx';

interface SettingsViewProps {
  settings: MillSettings;
  auth: AuthStatus;
  onSettingsUpdated: (updated: MillSettings) => void;
  onOwnerAuthenticated: () => void;
  onOwnerLoggedOut: () => void;
}

export function SettingsView({
  settings,
  auth,
  onSettingsUpdated,
  onOwnerAuthenticated,
  onOwnerLoggedOut,
}: SettingsViewProps) {
  const [millName, setMillName] = useState(settings.millName);
  const [millLocation, setMillLocation] = useState(settings.millLocation);
  const [millPhone, setMillPhone] = useState(settings.millPhone);
  const [products, setProducts] = useState<ProductConfig[]>(() =>
    settings.products.map((p) => ({ ...p }))
  );

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdMessage, setPwdMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setMillName(settings.millName);
    setMillLocation(settings.millLocation);
    setMillPhone(settings.millPhone);
    setProducts(settings.products.map((p) => ({ ...p })));
  }, [settings]);

  if (!auth.isAdmin) {
    return (
      <OwnerAuthGate
        auth={auth}
        title="సెట్టింగ్స్ · Owner Settings"
        subtitle="Only the mill owner can change the mill phone number, product names, or default Paddy & Sale rates."
        onAuthenticated={onOwnerAuthenticated}
      />
    );
  }

  const updateProduct = (id: string, patch: Partial<ProductConfig>) => {
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    setSaveSuccess(false);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const updated = await updateSettingsApi({
        millName: millName.trim() || 'CHITTAMMA RICE INDUSTRIES',
        millLocation: millLocation.trim() || 'Chintada',
        millPhone: millPhone.trim(),
        products,
      });
      onSettingsUpdated(updated);
      setSaveSuccess(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdSaving) return;
    setPwdSaving(true);
    setPwdMessage(null);
    try {
      await changeOwnerPasswordApi(currentPwd, newPwd);
      setCurrentPwd('');
      setNewPwd('');
      setPwdMessage({ type: 'ok', text: 'Owner password updated.' });
    } catch (err) {
      setPwdMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update password.',
      });
    } finally {
      setPwdSaving(false);
    }
  };

  const handleLogout = async () => {
    await logoutOwnerApi();
    onOwnerLoggedOut();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <form
        onSubmit={handleSaveSettings}
        className="mill-card rounded-2xl overflow-hidden"
      >
        <div className="px-5 sm:px-6 py-4 bg-[#E7F2EB] border-b border-[#C5DEC9]">
          <h2 className="font-display text-lg font-bold text-[#14402A]">
            మిల్ సెట్టింగ్స్ · Mill Settings
          </h2>
          <p className="text-xs text-[#355A45] mt-0.5">
            Configure your real mill phone number, product names (e.g. confirm Palace / పొట్టు), and optional default Paddy & Sale rates.
          </p>
        </div>

        <div className="p-5 sm:p-6 space-y-6">

        {/* Business Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="mill-name" className="block text-sm font-medium text-[#353936] mb-1.5">
              Mill Name · మిల్ పేరు
            </label>
            <input
              id="mill-name"
              type="text"
              value={millName}
              onChange={(e) => {
                setMillName(e.target.value);
                setSaveSuccess(false);
              }}
              required
              className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-base font-semibold"
            />
          </div>

          <div>
            <label
              htmlFor="mill-location"
              className="block text-sm font-medium text-[#353936] mb-1.5"
            >
              Location · ఊరు
            </label>
            <input
              id="mill-location"
              type="text"
              value={millLocation}
              onChange={(e) => {
                setMillLocation(e.target.value);
                setSaveSuccess(false);
              }}
              required
              className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-base"
            />
          </div>

          <div>
            <label htmlFor="mill-phone" className="block text-sm font-medium text-[#353936] mb-1.5">
              Mill Phone Number · మిల్ ఫోన్ నంబర్
            </label>
            <input
              id="mill-phone"
              type="tel"
              inputMode="tel"
              value={millPhone}
              onChange={(e) => {
                setMillPhone(e.target.value);
                setSaveSuccess(false);
              }}
              placeholder="Enter real mill phone number"
              className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/25 focus:border-[#1B5E3A] text-base font-mono-nums"
            />
          </div>
        </div>

        {/* Products & Paddy / Sale Default Rates */}
        <div className="space-y-3 pt-4 border-t border-[#EFECE6]">
          <div>
            <h3 className="text-sm font-semibold text-[#1C1F1D]">
              రకాలు & Default రేట్లు · Products, Paddy Rates & Sale Rates (₹/kg)
            </h3>
            <p className="text-xs text-[#5C615D] mt-0.5">
              Paddy Rate = rate used in Paddy Entry (Rice / Miller by-product purchase). Sale Rate = rate used in Sale Bills. Leave blank if rates vary daily.
            </p>
          </div>

          <div className="space-y-3">
            {products.map((prod) => (
              <div
                key={prod.id}
                className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E5E2DC] grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
              >
                <div className="sm:col-span-3">
                  <label className="flex items-center gap-2.5 cursor-pointer mb-1.5">
                    <input
                      type="checkbox"
                      checked={prod.enabled}
                      onChange={() => updateProduct(prod.id, { enabled: !prod.enabled })}
                      className="w-4 h-4 rounded accent-[#1B5E3A]"
                    />
                    <span className="text-xs font-semibold text-[#353936]">Enabled (Sale)</span>
                  </label>
                  <input
                    type="text"
                    value={prod.nameEn}
                    onChange={(e) => updateProduct(prod.id, { nameEn: e.target.value })}
                    placeholder="English name"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-[#D7D2C8] bg-white text-sm font-medium"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] text-[#5C615D] mb-1">Telugu Label</label>
                  <input
                    type="text"
                    value={prod.nameTe}
                    onChange={(e) => updateProduct(prod.id, { nameTe: e.target.value })}
                    placeholder="తెలుగు పేరు"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-[#D7D2C8] bg-white text-sm"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] text-[#5C615D] mb-1">
                    Paddy Rate (₹/kg)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={prod.paddyRate === null ? '' : String(prod.paddyRate)}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      updateProduct(prod.id, {
                        paddyRate: val === '' ? null : parseFloat(val),
                      });
                    }}
                    placeholder="Optional"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-[#D7D2C8] bg-white text-sm font-mono-nums"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[11px] text-[#5C615D] mb-1">
                    Sale Rate (₹/kg)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={prod.defaultRate === null ? '' : String(prod.defaultRate)}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      updateProduct(prod.id, {
                        defaultRate: val === '' ? null : parseFloat(val),
                      });
                    }}
                    placeholder="Optional"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-[#D7D2C8] bg-white text-sm font-mono-nums"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {saveError && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{saveError}</span>
          </div>
        )}

        {saveSuccess && (
          <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Settings saved successfully · సెట్టింగ్స్ సేవ్ అయ్యాయి</span>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-xl bg-[#164A30] hover:bg-[#103824] disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving...' : 'Save Settings · సెట్టింగ్స్ సేవ్ చేయండి'}</span>
        </button>
        </div>
      </form>

      {/* Owner Access & Security */}
      <div className="mill-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#1C1F1D]">
              Owner Session · యజమాని ఖాతా
            </h3>
            <p className="text-xs text-[#5C615D] mt-0.5">
              Sign out when handing the device back to the operator.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] hover:bg-[#EFECE6] text-[#1C1F1D] text-sm font-semibold inline-flex items-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out Owner</span>
          </button>
        </div>

        {!auth.envPasswordActive && (
          <form
            onSubmit={handleChangePassword}
            className="pt-4 border-t border-[#EFECE6] space-y-3"
          >
            <h4 className="text-sm font-semibold text-[#1C1F1D] flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#5C615D]" />
              <span>Change Owner Password</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="password"
                value={currentPwd}
                onChange={(e) => setCurrentPwd(e.target.value)}
                placeholder="Current password"
                required
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] text-sm"
              />
              <input
                type="password"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                placeholder="New password (min 6 chars)"
                required
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D7D2C8] bg-[#FAF9F6] text-sm"
              />
            </div>
            {pwdMessage && (
              <p
                className={`text-xs font-medium ${
                  pwdMessage.type === 'ok' ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {pwdMessage.text}
              </p>
            )}
            <button
              type="submit"
              disabled={pwdSaving}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D7D2C8] bg-white hover:bg-[#FAF9F6] text-xs font-semibold text-[#1C1F1D]"
            >
              {pwdSaving ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
