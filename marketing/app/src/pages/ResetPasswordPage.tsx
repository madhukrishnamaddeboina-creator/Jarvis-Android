import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';

const inputCls =
  'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none';
const btnPrimary =
  'inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50 bg-sky-600 hover:bg-sky-500 text-white w-full';

export function ResetPasswordPage() {
  const { session, authReady } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);

  useEffect(() => {
    // Supabase may deliver recovery via hash params (type=recovery) or PKCE code.
    // detectSessionInUrl in the client handles exchange; we just need to detect the signal.
    const hash = window.location.hash;
    const search = window.location.search;
    const isRecovery =
      hash.includes('type=recovery') ||
      search.includes('type=recovery') ||
      hash.includes('type=magiclink'); // be tolerant
    if (isRecovery) setRecoveryReady(true);

    // Also listen for PASSWORD_RECOVERY event.
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (password.length < 8) {
      setMsg({ tone: 'err', text: 'Password must be at least 8 characters.' });
      return;
    }
    if (password !== confirm) {
      setMsg({ tone: 'err', text: 'Passwords do not match.' });
      return;
    }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setMsg({ tone: 'err', text: error.message });
    } else {
      setMsg({ tone: 'ok', text: 'Password updated. Redirecting to admin...' });
      setTimeout(() => navigate('/admin', { replace: true }), 1200);
    }
    setSaving(false);
  }

  if (!authReady) return <div className="text-slate-400">Loading...</div>;

  // If there's no session yet but we see recovery markers, wait briefly.
  const canReset = Boolean(session) && (recoveryReady || true); // session is enough after exchange

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
      <Helmet><title>Reset Password | Marketing Hub</title></Helmet>
      <h2 className="text-2xl font-bold">Set a new password</h2>
      <p className="mt-1 text-sm text-slate-400">
        Choose a new password for your admin account.
      </p>

      {!session ? (
        <div className="mt-5 rounded-lg bg-amber-950/30 border border-amber-800/50 px-3 py-3 text-sm text-amber-200">
          No active recovery session was found. Open the reset link from your email, or request a new one.
          <div className="mt-3">
            <Link to="/admin" className="text-sky-400 hover:text-sky-300">Back to admin sign in</Link>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <label className="block">
            <div className="mb-1 text-sm text-slate-300">New password</div>
            <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
          </label>
          <label className="block">
            <div className="mb-1 text-sm text-slate-300">Confirm password</div>
            <input className={inputCls} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} autoComplete="new-password" />
          </label>
          {msg && (
            <div className={`rounded-lg px-3 py-2 text-sm ${msg.tone === 'ok' ? 'bg-emerald-950/40 text-emerald-200' : 'bg-rose-950/40 text-rose-200'}`}>
              {msg.text}
            </div>
          )}
          <button className={btnPrimary} disabled={saving || !canReset}>
            {saving ? 'Updating...' : 'Update password'}
          </button>
        </form>
      )}
    </div>
  );
}
