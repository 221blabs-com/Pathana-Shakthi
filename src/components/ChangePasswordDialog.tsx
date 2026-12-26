import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { firebaseAuthService } from '../services/firebaseAuthService';
import { authService } from '../services/authService';
import { UserSession } from '../types';

export const CHANGE_PASSWORD_EVENT = 'pathana:change-password';

// Staff change their password. Opens from the sidebar, and on its own (with no
// way to skip) after signing in with a temporary password from the headmaster.
export const ChangePasswordDialog: React.FC<{ session: UserSession | null; onSignOut: () => void }> = ({ session, onSignOut }) => {
  const staff = !!session && session.role !== 'student';
  const forced = staff && !!session.mustChangePassword;
  const [asked, setAsked] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    const open = () => {
      setDone(false);
      setError('');
      setAsked(true);
    };
    window.addEventListener(CHANGE_PASSWORD_EVENT, open);
    return () => window.removeEventListener(CHANGE_PASSWORD_EVENT, open);
  }, []);

  if (!staff || (!asked && !forced && !done)) return null;

  const close = () => {
    setAsked(false);
    setDone(false);
    setCurrent('');
    setNext('');
    setAgain('');
    setError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) return setError('The two new passwords are not the same.');
    if (next === current) return setError('Choose a password different from the current one.');
    setBusy(true);
    setError('');
    try {
      await firebaseAuthService.changePassword(current, next);
      authService.saveSession({ ...session, mustChangePassword: false });
      setDone(true);
      setAsked(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  };

  const input = 'mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-400';

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-stone-900/60 p-4" role="dialog" aria-modal="true" aria-label="Change password">
      <div id="change-password-dialog" className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl">
        <h2 className="flex items-center gap-2 text-lg font-black text-stone-900">
          <KeyRound className="h-5 w-5 text-sky-600" /> {done ? 'Password changed' : forced ? 'Choose your own password' : 'Change password'}
        </h2>
        {done ? (
          <>
            <p className="mt-2 text-sm text-stone-600">Use the new password the next time you sign in.</p>
            <button type="button" onClick={close} className="mt-4 w-full rounded-xl bg-sky-600 py-2.5 text-sm font-black text-white">
              Done
            </button>
          </>
        ) : (
          <form onSubmit={submit} className="mt-3 space-y-3">
            {forced && <p className="text-xs text-stone-600">You signed in with a temporary password. Choose one only you know.</p>}
            <label className="block text-xs font-bold text-stone-600">
              Current password
              <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} className={input} />
            </label>
            <label className="block text-xs font-bold text-stone-600">
              New password (8 or more, with a number)
              <input type="password" autoComplete="new-password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} className={input} />
            </label>
            <label className="block text-xs font-bold text-stone-600">
              New password again
              <input type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} className={input} />
            </label>
            {error && <p className="text-xs font-bold text-rose-700">{error}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={forced ? onSignOut : close} className="flex-1 rounded-xl border border-stone-200 py-2.5 text-sm font-bold text-stone-600">
                {forced ? 'Sign out' : 'Cancel'}
              </button>
              <button type="submit" disabled={busy} className="flex flex-1 items-center justify-center rounded-xl bg-sky-600 py-2.5 text-sm font-black text-white disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
