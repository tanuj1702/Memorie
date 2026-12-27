import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type { AutoLockMinutes, LocalAuthRecord } from '../types/vault';
import {
  createLocalAuthRecord,
  formatCooldown,
  getLockoutDurationMs,
  getPasswordStrength,
  normalizeLoginId,
  validateLoginId,
  validatePassword,
  verifyLoginIdAgainstRecord,
  verifyPasswordAgainstRecord,
} from '../lib/auth';
import {
  recordAuthFailure,
  resetAuthFailures,
  resetVaultAndAuth,
  saveAuthRecord,
} from '../lib/db';

interface AuthGateProps {
  mode: 'setup' | 'login';
  authRecord: LocalAuthRecord | null;
  onAuthenticated: (record: LocalAuthRecord) => void;
  onAuthRecordUpdated: (record: LocalAuthRecord | null) => void;
  onSkipSetup?: () => void;
  onVaultReset: () => void;
}

const STRENGTH_BAR_COLORS = [
  'bg-slate-200',
  'bg-red-500',
  'bg-amber-500',
  'bg-emerald-500',
  'bg-emerald-600',
];

export const AuthGate: React.FC<AuthGateProps> = ({
  mode,
  authRecord,
  onAuthenticated,
  onAuthRecordUpdated,
  onSkipSetup,
  onVaultReset,
}) => {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [autoLockMinutes, setAutoLockMinutes] = useState<AutoLockMinutes>(0);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Forgot-password reset flow
  const [showForgot, setShowForgot] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');
  const [resetting, setResetting] = useState(false);

  // Live cooldown countdown for repeated failed attempts
  const [nowTs, setNowTs] = useState(() => Date.now());
  const lockedUntil = authRecord?.lockedUntil ?? 0;
  const remainingSec = Math.max(0, Math.ceil((lockedUntil - nowTs) / 1000));
  const isCoolingDown = mode === 'login' && remainingSec > 0;

  useEffect(() => {
    if (!isCoolingDown) return;
    const id = window.setInterval(() => {
      setNowTs(Date.now());
    }, 500);
    return () => window.clearInterval(id);
  }, [isCoolingDown]);

  const strength = getPasswordStrength(password);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const idErr = validateLoginId(loginId);
    if (idErr) {
      setError(idErr);
      return;
    }
    const pwErr = validatePassword(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const record = await createLocalAuthRecord(loginId, password, autoLockMinutes);
      await saveAuthRecord(record);
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(record);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your login credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authRecord) return;
    setError(null);

    const currentNow = Date.now();
    if (authRecord.lockedUntil > currentNow) {
      setNowTs(currentNow);
      setError(`Too many attempts. Try again in ${formatCooldown((authRecord.lockedUntil - currentNow) / 1000)}.`);
      return;
    }

    const cleanedId = normalizeLoginId(loginId);
    if (!cleanedId || !password) {
      setError('Enter both your Login ID and password.');
      return;
    }

    setSubmitting(true);
    try {
      const idMatches = verifyLoginIdAgainstRecord(authRecord, cleanedId);
      const pwMatches = await verifyPasswordAgainstRecord(authRecord, password);

      if (idMatches && pwMatches) {
        const cleared = (await resetAuthFailures()) ?? {
          ...authRecord,
          failedAttempts: 0,
          lockedUntil: 0,
        };
        setPassword('');
        onAuthenticated(cleared);
        return;
      }

      const nextAttempts = (authRecord.failedAttempts || 0) + 1;
      const cooldownMs = getLockoutDurationMs(nextAttempts);
      const nextLockedUntil = cooldownMs > 0 ? Date.now() + cooldownMs : 0;
      const updated = (await recordAuthFailure(nextAttempts, nextLockedUntil)) ?? {
        ...authRecord,
        failedAttempts: nextAttempts,
        lockedUntil: nextLockedUntil,
      };
      onAuthRecordUpdated(updated);
      setNowTs(Date.now());
      setPassword('');

      if (cooldownMs > 0) {
        setError(`Incorrect Login ID or password. Locked for ${formatCooldown(cooldownMs / 1000)}.`);
      } else {
        const left = 5 - nextAttempts;
        setError(
          left > 0
            ? `Incorrect Login ID or password. ${left} ${left === 1 ? 'attempt' : 'attempts'} left before a short pause.`
            : 'Incorrect Login ID or password.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify credentials right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetPhrase.trim().toUpperCase() !== 'RESET') {
      setError('Type RESET in all caps to confirm erasing this device vault.');
      return;
    }
    setResetting(true);
    setError(null);
    try {
      await resetVaultAndAuth();
      setLoginId('');
      setPassword('');
      setConfirmPassword('');
      setResetPhrase('');
      setShowForgot(false);
      onVaultReset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset local storage.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10 bg-transparent text-[#2D1920]">
      <div className="w-full max-w-[420px]">
        {/* Brand header */}
        <div className="text-center mb-6">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-50 border border-blue-200/80 text-blue-700 flex items-center justify-center shadow-sm">
            {mode === 'setup' ? (
              <KeyRound className="w-5 h-5" />
            ) : (
              <Lock className="w-5 h-5" />
            )}
          </div>
          <p className="mt-4 font-display text-3xl font-semibold tracking-tight text-[#9F2E52]">
            Memories
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {showForgot
              ? 'Reset forgotten device login'
              : mode === 'setup'
              ? 'Create a Login ID & password to protect your folders'
              : 'Sign in with your Login ID & password to unlock'}
          </p>
        </div>

        {/* Main card */}
        <div className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-7 shadow-[0_14px_40px_-16px_rgba(159,46,82,0.16)]">
          {showForgot ? (
            <form onSubmit={handleResetAll} className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setShowForgot(false);
                  setResetPhrase('');
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to sign in</span>
              </button>

              <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-900 leading-relaxed flex gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Passwords stay strictly on this device</p>
                  <p className="mt-1 text-red-800">
                    Because Memories has no cloud server, a forgotten password cannot be recovered.
                    Resetting will erase the saved Login ID, password, and all local folders stored
                    in this browser.
                  </p>
                </div>
              </div>

              <label className="block text-sm font-medium text-slate-700">
                Type <span className="font-mono font-semibold text-red-700">RESET</span> to confirm
                <input
                  type="text"
                  value={resetPhrase}
                  onChange={(e) => setResetPhrase(e.target.value)}
                  placeholder="RESET"
                  autoComplete="off"
                  className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                />
              </label>

              {error && (
                <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={resetting || resetPhrase.trim().toUpperCase() !== 'RESET'}
                className="w-full min-h-[44px] rounded-xl bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-45 transition-colors"
              >
                {resetting ? 'Resetting...' : 'Erase vault & create new login'}
              </button>
            </form>
          ) : mode === 'setup' ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Login ID
                <div className="relative mt-1.5">
                  <UserRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    autoComplete="username"
                    value={loginId}
                    onChange={(e) => {
                      setLoginId(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="e.g. priya.memories"
                    maxLength={48}
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                  />
                </div>
              </label>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Password
                  <div className="relative mt-1.5">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="At least 6 characters"
                      maxLength={128}
                      className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>

                {password.length > 0 && (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex-1 flex gap-1">
                      {[1, 2, 3, 4].map((step) => (
                        <div
                          key={step}
                          className={`h-1 flex-1 rounded-full transition-colors ${
                            strength.score >= step
                              ? STRENGTH_BAR_COLORS[strength.score]
                              : 'bg-slate-200'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 w-12 text-right">
                      {strength.label}
                    </span>
                  </div>
                )}
              </div>

              <label className="block text-sm font-medium text-slate-700">
                Confirm password
                <div className="relative mt-1.5">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Re-enter password"
                    maxLength={128}
                    className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                  >
                    {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <label className="block text-sm font-medium text-slate-700">
                Auto-lock when idle
                <select
                  value={autoLockMinutes}
                  onChange={(e) => setAutoLockMinutes(Number(e.target.value) as AutoLockMinutes)}
                  className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                >
                  <option value={0}>Only when closed or locked</option>
                  <option value={5}>After 5 minutes</option>
                  <option value={15}>After 15 minutes</option>
                  <option value={30}>After 30 minutes</option>
                </select>
              </label>

              {error && (
                <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-55 transition-colors"
              >
                {submitting ? 'Securing vault...' : 'Create login & unlock'}
              </button>

              {onSkipSetup && (
                <button
                  type="button"
                  onClick={onSkipSetup}
                  className="w-full min-h-[38px] text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
                >
                  Skip for now
                </button>
              )}
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Login ID
                <div className="relative mt-1.5">
                  <UserRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    autoComplete="username"
                    value={loginId}
                    onChange={(e) => {
                      setLoginId(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Enter your Login ID"
                    disabled={isCoolingDown}
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 disabled:opacity-60"
                  />
                </div>
              </label>

              <label className="block text-sm font-medium text-slate-700">
                Password
                <div className="relative mt-1.5">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Enter your password"
                    disabled={isCoolingDown}
                    className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              {isCoolingDown && (
                <p role="alert" className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 tabular-nums">
                  Too many incorrect attempts. Please wait {formatCooldown(remainingSec)} before trying again.
                </p>
              )}

              {error && !isCoolingDown && (
                <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || isCoolingDown}
                className="w-full min-h-[46px] rounded-xl bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 disabled:opacity-55 transition-colors"
              >
                {submitting ? 'Checking...' : isCoolingDown ? `Wait ${formatCooldown(remainingSec)}` : 'Sign in'}
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setShowForgot(true);
                    setError(null);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-blue-700 transition-colors"
                >
                  Forgot Login ID or password?
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Privacy note */}
        <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-slate-500 text-center">
          <ShieldCheck className="w-3.5 h-3.5 text-blue-700 shrink-0" />
          <span>Salted PBKDF2 protection · Works offline on this device</span>
        </p>
      </div>
    </div>
  );
};
