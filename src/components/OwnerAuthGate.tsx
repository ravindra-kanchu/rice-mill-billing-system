import { useState } from 'react';
import { AlertCircle, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { AuthStatus } from '../types/mill.ts';
import { loginOwnerApi, setupOwnerPasswordApi } from '../services/api.ts';

interface OwnerAuthGateProps {
  auth: AuthStatus;
  title?: string;
  subtitle?: string;
  onAuthenticated: () => void;
}

export function OwnerAuthGate({
  auth,
  title = 'యజమాని లాగిన్ · Owner Login',
  subtitle = 'Only the mill owner can open sales totals, Excel backups, bill cancellations, and mill settings.',
  onAuthenticated,
}: OwnerAuthGateProps) {
  const isFirstRunSetup = !auth.hasAdminPasswordConfigured;

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (isFirstRunSetup) {
      if (password.trim().length < 6) {
        setError('Please choose a password with at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (isFirstRunSetup) {
        await setupOwnerPasswordApi(password);
      } else {
        await loginOwnerApi(password);
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mill-card rounded-2xl overflow-hidden">
      <div className="bg-[#123B26] text-white px-6 py-5 border-b-2 border-[#E8B84B] space-y-2">
        <div className="w-10 h-10 rounded-xl bg-white/15 text-[#FCE49C] flex items-center justify-center">
          {isFirstRunSetup ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
        </div>
        <h2 className="font-display text-xl font-bold text-[#FCE49C]">
          {isFirstRunSetup ? 'Set Owner Password · యజమాని పాస్‌వర్డ్' : title}
        </h2>
        <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
          {isFirstRunSetup
            ? 'First-time setup: Create a private Owner password to protect mill settings, Excel exports, and bill cancellations.'
            : subtitle}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="p-6 sm:p-7 space-y-4">
        <div>
          <label
            htmlFor="owner-password"
            className="block text-sm font-medium text-[#353936] mb-1.5"
          >
            {isFirstRunSetup ? 'Create Owner Password' : 'Owner Password'}
          </label>
          <input
            id="owner-password"
            type="password"
            autoComplete={isFirstRunSetup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isFirstRunSetup ? 'Minimum 6 characters' : 'Enter Owner password'}
            required
            className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#CFC7B4] bg-[#FBF9F4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#164A30]/25 focus:border-[#164A30] text-base"
          />
        </div>

        {isFirstRunSetup && (
          <div>
            <label
              htmlFor="owner-password-confirm"
              className="block text-sm font-medium text-[#353936] mb-1.5"
            >
              Confirm Password
            </label>
            <input
              id="owner-password-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter Owner password"
              required
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-[#CFC7B4] bg-[#FBF9F4] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#164A30]/25 focus:border-[#164A30] text-base"
            />
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#164A30] hover:bg-[#103824] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-xs"
        >
          <KeyRound className="w-4 h-4 text-[#FCE49C]" />
          <span>
            {submitting
              ? 'Please wait...'
              : isFirstRunSetup
              ? 'Save Owner Password & Sign In'
              : 'Sign In as Owner'}
          </span>
        </button>
      </form>
    </div>
  );
}
