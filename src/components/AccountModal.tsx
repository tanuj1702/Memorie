import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldOff,
  UserRound,
  X,
} from 'lucide-react';
import type { AutoLockMinutes, LocalAuthRecord } from '../types/vault';
import {
  createLocalAuthRecord,
  getPasswordStrength,
  validateLoginId,
  validatePassword,
  verifyPasswordAgainstRecord,
} from '../lib/auth';
import {
  deleteAuthRecord,
  saveAuthRecord,
  updateAuthAutoLock,
} from '../lib/db';

interface AccountModalProps {
  open: boolean;
  authRecord: LocalAuthRecord | null;
  onAuthUpdated: (record: LocalAuthRecord | null) => void;
  onLockNow: () => void;
  onClose: () => void;
  onNotify: (message: string) => void;
}

type ModalSection = 'overview' | 'change' | 'remove';

const STRENGTH_BAR_COLORS = [
  'bg-slate-200',
  'bg-red-500',
  'bg-amber-500',
  'bg-emerald-500',
  'bg-emerald-600',
];

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  authRecord,
  onAuthUpdated,
  onLockNow,
  onClose,
  onNotify,
}) => {
  const [section, setSection] = useState<ModalSection>('overview');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newLoginId, setNewLoginId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [autoLockMinutes, setAutoLockMinutes] = useState<AutoLockMinutes>(0);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSection('overview');
    setCurrentPassword('');
    setNewLoginId(authRecord?.loginId ?? '');
    setNewPassword('');
    setConfirmPassword('');
    setAutoLockMinutes(authRecord?.autoLockMinutes ?? 0);
    setShowCurrent(false);
    setShowNew(false);
    setError(null);
    setBusy(false);
  }, [open, authRecord]);

  if (!open) return null;

  const strength = getPasswordStrength(newPassword);

  const handleCreateFirstTime = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const idErr = validateLoginId(newLoginId);
    if (idErr) {
      setError(idErr);
      return;
    }
    const pwErr = validatePassword(newPassword);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const record = await createLocalAuthRecord(newLoginId, newPassword, autoLockMinutes);
      await saveAuthRecord(record);
      onAuthUpdated(record);
      onNotify(`Login lock enabled for ${record.loginId}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create login credentials.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authRecord) return;
    setError(null);

    if (!currentPassword) {
      setError('Enter your current password to make changes.');
      return;
    }
    const idErr = validateLoginId(newLoginId);
    if (idErr) {
      setError(idErr);
      return;
    }
    const changingPassword = newPassword.length > 0 || confirmPassword.length > 0;
    if (changingPassword) {
      const pwErr = validatePassword(newPassword);
      if (pwErr) {
        setError(pwErr);
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('New passwords do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      const ok = await verifyPasswordAgainstRecord(authRecord, currentPassword);
      if (!ok) {
        setError('Current password is incorrect.');
        return;
      }
      const nextPassword = changingPassword ? newPassword : currentPassword;
      const updated = await createLocalAuthRecord(
        newLoginId,
        nextPassword,
        authRecord.autoLockMinutes,
        authRecord.createdAt
      );
      await saveAuthRecord(updated);
      onAuthUpdated(updated);
      onNotify(
        changingPassword
          ? 'Login ID & password updated'
          : `Login ID updated to ${updated.loginId}`
      );
      setSection('overview');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update login credentials.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authRecord) return;
    setError(null);
    if (!currentPassword) {
      setError('Enter your current password to remove the lock.');
      return;
    }
    setBusy(true);
    try {
      const ok = await verifyPasswordAgainstRecord(authRecord, currentPassword);
      if (!ok) {
        setError('Current password is incorrect.');
        return;
      }
      await deleteAuthRecord();
      onAuthUpdated(null);
      onNotify('Password lock removed from this device');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove password lock.');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoLockChange = async (minutes: AutoLockMinutes) => {
    setAutoLockMinutes(minutes);
    if (!authRecord) return;
    const updated = await updateAuthAutoLock(minutes);
    if (updated) {
      onAuthUpdated(updated);
      onNotify(minutes === 0 ? 'Auto-lock turned off' : `Auto-lock set to ${minutes} minutes`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Login and account security"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-semibold text-slate-900">
              {!authRecord
                ? 'Set up Login ID & Password'
                : section === 'change'
                ? 'Update Login ID & Password'
                : section === 'remove'
                ? 'Remove password lock'
                : 'Account & lock'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {!authRecord
                ? 'Protect your local folders with a sign-in screen'
                : 'Saved strictly on this device with salted PBKDF2 hashing'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] -mr-2 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* First-time setup inside modal (if user skipped earlier) */}
        {!authRecord && (
          <form onSubmit={handleCreateFirstTime} className="mt-5 space-y-4">
            <label className="block text-sm font-medium text-slate-700">
              Login ID
              <div className="relative mt-1.5">
                <UserRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  autoComplete="username"
                  value={newLoginId}
                  onChange={(e) => {
                    setNewLoginId(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. priya.memories"
                  maxLength={48}
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                />
              </div>
            </label>

            <div>
              <label className="block text-sm font-medium text-slate-700">
                Password
                <div className="relative mt-1.5">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showNew ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="At least 6 characters"
                    maxLength={128}
                    className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    aria-label={showNew ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                  >
                    {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
              {newPassword.length > 0 && (
                <div className="mt-2 flex items-center gap-2">
                  <div className="flex-1 flex gap-1">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-1 flex-1 rounded-full ${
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
              <input
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Re-enter password"
                maxLength={128}
                className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
              />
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

            <div className="pt-1 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Enable login lock'}
              </button>
            </div>
          </form>
        )}

        {/* Overview when login exists */}
        {authRecord && section === 'overview' && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                <UserRound className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {authRecord.loginId}
                </p>
                <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>
                    Updated {new Date(authRecord.updatedAt).toLocaleDateString()}
                  </span>
                </p>
              </div>
            </div>

            <label className="block text-sm font-medium text-slate-700">
              Auto-lock when idle
              <select
                value={autoLockMinutes}
                onChange={(e) => handleAutoLockChange(Number(e.target.value) as AutoLockMinutes)}
                className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
              >
                <option value={0}>Only when closed or locked</option>
                <option value={5}>After 5 minutes</option>
                <option value={15}>After 15 minutes</option>
                <option value={30}>After 30 minutes</option>
              </select>
            </label>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLockNow();
                }}
                className="w-full min-h-[44px] px-4 rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Lock className="w-4 h-4" />
                <span>Lock vault now</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSection('change');
                  setError(null);
                }}
                className="w-full min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <KeyRound className="w-4 h-4 text-blue-700" />
                <span>Change Login ID or password</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSection('remove');
                  setCurrentPassword('');
                  setError(null);
                }}
                className="w-full min-h-[40px] px-4 rounded-xl text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <ShieldOff className="w-3.5 h-3.5" />
                <span>Remove password lock</span>
              </button>
            </div>
          </div>
        )}

        {/* Change Login ID / password */}
        {authRecord && section === 'change' && (
          <form onSubmit={handleUpdateCredentials} className="mt-5 space-y-3.5">
            <label className="block text-sm font-medium text-slate-700">
              Current password
              <div className="relative mt-1.5">
                <input
                  type={showCurrent ? 'text' : 'password'}
                  autoFocus
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Verify current password"
                  className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((v) => !v)}
                  aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            <label className="block text-sm font-medium text-slate-700">
              Login ID
              <input
                type="text"
                autoComplete="username"
                value={newLoginId}
                onChange={(e) => {
                  setNewLoginId(e.target.value);
                  if (error) setError(null);
                }}
                maxLength={48}
                className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
              />
            </label>

            <label className="block text-sm font-medium text-slate-700">
              New password <span className="text-xs font-normal text-slate-400">(optional)</span>
              <div className="relative mt-1.5">
                <input
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Leave blank to keep current"
                  maxLength={128}
                  className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  aria-label={showNew ? 'Hide new password' : 'Show new password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            {newPassword.length > 0 && (
              <label className="block text-sm font-medium text-slate-700">
                Confirm new password
                <input
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Re-enter new password"
                  maxLength={128}
                  className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600"
                />
              </label>
            )}

            {error && (
              <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSection('overview');
                  setError(null);
                }}
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-5 rounded-xl bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 disabled:opacity-50"
              >
                {busy ? 'Updating...' : 'Save changes'}
              </button>
            </div>
          </form>
        )}

        {/* Remove lock */}
        {authRecord && section === 'remove' && (
          <form onSubmit={handleRemoveLock} className="mt-5 space-y-4">
            <p className="text-sm text-slate-600 leading-relaxed">
              Your folders and files will stay safe on this device, and anyone opening Memories on
              this browser will be able to view them without signing in.
            </p>

            <label className="block text-sm font-medium text-slate-700">
              Current password
              <input
                type={showCurrent ? 'text' : 'password'}
                autoFocus
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter current password"
                className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
              />
            </label>

            {error && (
              <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSection('overview');
                  setError(null);
                }}
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-5 rounded-xl bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? 'Removing...' : 'Remove lock'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
