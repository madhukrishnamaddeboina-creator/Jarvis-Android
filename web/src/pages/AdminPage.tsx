import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { SUPABASE_URL } from '../lib/config';
import { makeVideoAd } from '../lib/videoAd';
import type { ChannelConfig, DailyDigest, Item, MarketingLog } from '../lib/types';
import {
  CHANNELS,
  CHANNEL_FIELDS,
  CURRENCIES,
  TYPE_ICONS,
  TYPE_LABELS,
  displayPrice,
  fmtDate,
  isSafeHttpUrl,
  normalizePrice,
  parseTags,
  slugify,
} from '../lib/utils';

const inputCls =
  'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none';
const btn =
  'inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50';
const btnPrimary = btn + ' bg-sky-600 hover:bg-sky-500 text-white';
const btnGhost = btn + ' bg-slate-800 hover:bg-slate-700 text-slate-100';
const btnDanger = btn + ' bg-rose-700 hover:bg-rose-600 text-white';

type Tab = 'items' | 'channels' | 'logs' | 'digests';

interface ItemForm {
  id?: string;
  type: Item['type'];
  title: string;
  slug: string;
  description: string;
  price: string;
  currency: string;
  external_url: string;
  cover_url: string;
  video_url: string;
  tags: string;
  status: Item['status'];
}

const emptyForm: ItemForm = {
  type: 'book',
  title: '',
  slug: '',
  description: '',
  price: '',
  currency: 'USD',
  external_url: '',
  cover_url: '',
  video_url: '',
  tags: '',
  status: 'active',
};

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <div className="mb-1 text-sm text-slate-300">{label}</div>
      {children}
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </label>
  );
}

function Badge({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'amber' | 'red' | 'blue' }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-800 text-slate-200',
    green: 'bg-emerald-900/60 text-emerald-300',
    amber: 'bg-amber-900/60 text-amber-300',
    red: 'bg-rose-900/60 text-rose-300',
    blue: 'bg-sky-900/60 text-sky-300',
  };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone] || tones.slate}`}>{children}</span>;
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function extForMime(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    default:
      return 'bin';
  }
}

export function AdminPage() {
  const { session, user, isAdmin, authReady, adminChecked } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [mode, setMode] = useState<'signin' | 'reset'>('signin');

  const [tab, setTab] = useState<Tab>('items');
  const [items, setItems] = useState<Item[]>([]);
  const [channels, setChannels] = useState<ChannelConfig[]>([]);
  const [logs, setLogs] = useState<MarketingLog[]>([]);
  const [digests, setDigests] = useState<DailyDigest[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const [form, setForm] = useState<ItemForm>(emptyForm);
  const [savingItem, setSavingItem] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [running, setRunning] = useState(false);
  const [autoAd, setAutoAd] = useState(true);
  const [song, setSong] = useState<File | null>(null);
  const [making, setMaking] = useState(false);

  const isAuthedAdmin = Boolean(session && user && isAdmin);

  const channelMap = useMemo(() => {
    const m = new Map<string, ChannelConfig>();
    for (const c of channels) m.set(c.channel, c);
    return m;
  }, [channels]);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthMsg('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setAuthMsg(error.message);
    setAuthLoading(false);
  }

  async function requestReset(e: React.FormEvent) {
    e.preventDefault();
    setAuthLoading(true);
    setAuthMsg('');
    // Inside the Android app the email link must reopen the app, which holds the sign-in verifier.
    const redirectTo =
      window.location.hostname === 'appassets.androidplatform.net'
        ? 'marketinghub://reset'
        : `${window.location.origin}/admin/reset`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) setAuthMsg(error.message);
    else setAuthMsg('If the account exists, a password reset email was sent.');
    setAuthLoading(false);
  }

  async function loadAll() {
    if (!user) return;
    setLoading(true);
    setNotice(null);
    const [itemsRes, channelsRes, logsRes, digestsRes] = await Promise.all([
      supabase
        .from('items')
        .select('id,type,title,slug,description,price,currency,external_url,cover_url,video_url,tags,status,last_promoted_at,created_at,updated_at')
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('channel_configs')
        .select('id,user_id,channel,enabled,config_json,daily_limit,updated_at')
        .eq('user_id', user.id)
        .order('channel', { ascending: true }),
      supabase
        .from('marketing_logs')
        .select('id,item_id,channel,status,generated_copy,response_meta,created_at')
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('daily_digests')
        .select('id,run_date,markdown_pack,created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    const firstErr = itemsRes.error || channelsRes.error || logsRes.error || digestsRes.error;
    if (firstErr) {
      console.error(firstErr);
      setNotice({ tone: 'err', text: firstErr.message });
    }
    if (!itemsRes.error) setItems((itemsRes.data as Item[]) || []);
    if (!channelsRes.error) setChannels((channelsRes.data as ChannelConfig[]) || []);
    if (!logsRes.error) setLogs((logsRes.data as MarketingLog[]) || []);
    if (!digestsRes.error) setDigests((digestsRes.data as DailyDigest[]) || []);
    setLoading(false);
  }

  useEffect(() => {
    if (isAuthedAdmin) void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthedAdmin, user?.id]);

  function editItem(item: Item) {
    setForm({
      id: item.id,
      type: item.type,
      title: item.title,
      slug: item.slug,
      description: item.description || '',
      price: item.price == null ? '' : String(item.price),
      currency: item.currency || 'USD',
      external_url: item.external_url || '',
      cover_url: item.cover_url || '',
      video_url: item.video_url || '',
      tags: (item.tags || []).join(', '),
      status: item.status,
    });
    setTab('items');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetForm() {
    setForm(emptyForm);
  }

  function validateItem(): string | null {
    const title = form.title.trim();
    const slug = slugify(form.slug || form.title);
    const external = form.external_url.trim() || form.video_url || form.cover_url.trim();
    if (!title) return 'Title is required.';
    if (!slug) return 'Slug is required.';
    if (!external) return 'Add a link, a picture or a video.';
    if (!isSafeHttpUrl(external)) return 'External URL must start with http:// or https://';
    const price = normalizePrice(form.price);
    if (form.price.trim() !== '' && price === null) return 'Price must be a valid non-negative number.';
    if (!CURRENCIES.includes(form.currency as (typeof CURRENCIES)[number])) return 'Currency is not allowed.';
    if (form.cover_url.trim() && !isSafeHttpUrl(form.cover_url.trim())) return 'Cover URL must be http(s).';
    return null;
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const userId = user.id;
    const validationError = validateItem();
    if (validationError) {
      setNotice({ tone: 'err', text: validationError });
      return;
    }
    setSavingItem(true);
    setNotice(null);

    let videoUrl = form.video_url;
    let adProblem = '';
    if (autoAd && !videoUrl && form.cover_url.trim()) {
      try {
        videoUrl = await buildVideoAd();
      } catch (err) {
        adProblem = err instanceof Error ? err.message : String(err);
      }
    }

    const basePayload = {
      type: form.type,
      title: form.title.trim(),
      slug: slugify(form.slug || form.title),
      description: form.description.trim(),
      price: normalizePrice(form.price),
      currency: form.currency,
      external_url: form.external_url.trim() || videoUrl || form.cover_url.trim(),
      cover_url: form.cover_url.trim() || null,
      video_url: videoUrl || null,
      tags: parseTags(form.tags),
      status: form.status,
    };

    // Unique slug conflict resolver (-2, -3, ...)
    async function upsertWithSlugRetry(): Promise<string | null> {
      const candidate = basePayload.slug;
      for (let attempt = 0; attempt < 20; attempt++) {
        const slugTry = attempt === 0 ? candidate : `${candidate}-${attempt + 1}`;
        if (form.id) {
          const { error } = await supabase
            .from('items')
            .update({ ...basePayload, slug: slugTry })
            .eq('id', form.id);
          if (!error) return null;
          if (isUniqueViolation(error)) continue;
          return error.message;
        } else {
          const { error } = await supabase
            .from('items')
            .insert({ ...basePayload, slug: slugTry, user_id: userId });
          if (!error) return null;
          if (isUniqueViolation(error)) continue;
          return error.message;
        }
      }
      return 'Could not allocate a unique slug. Please choose a different slug.';
    }

    const errMsg = await upsertWithSlugRetry();
    if (errMsg) setNotice({ tone: 'err', text: errMsg });
    else {
      const saved = form.id ? 'Item updated.' : 'Item created.';
      setNotice(adProblem ? { tone: 'err', text: `${saved} The video ad was not made: ${adProblem}` } : { tone: 'ok', text: saved });
      resetForm();
      await loadAll();
    }
    setSavingItem(false);
  }

  function isUniqueViolation(err: { code?: string; message?: string }): boolean {
    return err.code === '23505' || (err.message || '').toLowerCase().includes('duplicate');
  }

  async function deleteItem(item: Item) {
    if (!user) return;
    if (!confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
    setNotice(null);
    // Delete DB row first (RLS enforces admin+ownership). Then remove storage object if it's in our bucket.
    const { error } = await supabase.from('items').delete().eq('id', item.id);
    if (error) {
      setNotice({ tone: 'err', text: error.message });
      return;
    }
    // Best-effort storage cleanup (only for our own covers bucket paths).
    if (item.cover_url) {
      const path = storagePathFromPublicUrl(item.cover_url);
      if (path && path.startsWith(`${user.id}/`)) {
        await supabase.storage.from('covers').remove([path]);
      }
    }
    const videoPath = item.video_url?.split('/storage/v1/object/public/videos/')[1];
    if (videoPath) await supabase.storage.from('videos').remove([decodeURIComponent(videoPath)]);
    setNotice({ tone: 'ok', text: 'Item deleted.' });
    if (form.id === item.id) resetForm();
    await loadAll();
  }

  function storagePathFromPublicUrl(url: string): string | null {
    try {
      const marker = '/storage/v1/object/public/covers/';
      const idx = url.indexOf(marker);
      if (idx === -1) return null;
      return decodeURIComponent(url.slice(idx + marker.length));
    } catch {
      return null;
    }
  }

  async function uploadCover(file: File) {
    if (!user) return;
    setNotice(null);
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setNotice({ tone: 'err', text: 'Cover must be a JPEG, PNG, WebP, or AVIF image.' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setNotice({ tone: 'err', text: 'Cover must be 5 MB or smaller.' });
      return;
    }
    setUploading(true);
    const ext = extForMime(file.type);
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabase.storage.from('covers').upload(path, file, {
      upsert: false,
      contentType: file.type,
      cacheControl: '3600',
    });
    if (upErr) {
      setNotice({ tone: 'err', text: upErr.message });
      setUploading(false);
      return;
    }
    const { data } = supabase.storage.from('covers').getPublicUrl(path);
    setForm((f) => ({ ...f, cover_url: data.publicUrl }));
    setNotice({ tone: 'ok', text: 'Cover uploaded.' });
    setUploading(false);
  }

  async function uploadVideo(file: File) {
    if (!user) return;
    setNotice(null);
    if (!['video/mp4', 'video/quicktime'].includes(file.type)) {
      setNotice({ tone: 'err', text: 'Video must be an MP4 or MOV file.' });
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setNotice({ tone: 'err', text: 'Video must be 50 MB or smaller (free plan limit).' });
      return;
    }
    setUploading(true);
    const path = `${user.id}/${crypto.randomUUID()}.${file.type === 'video/mp4' ? 'mp4' : 'mov'}`;
    const { error } = await supabase.storage.from('videos').upload(path, file, { contentType: file.type });
    if (error) setNotice({ tone: 'err', text: error.message });
    else {
      const { data } = supabase.storage.from('videos').getPublicUrl(path);
      setForm((f) => ({ ...f, video_url: data.publicUrl }));
      setNotice({ tone: 'ok', text: 'Video uploaded. Save the item to keep it.' });
    }
    setUploading(false);
  }

  // Turns the cover picture into a video ad and stores it. Returns its address.
  async function buildVideoAd(): Promise<string> {
    if (!user) throw new Error('Sign in first.');
    if (!form.title.trim() || !form.cover_url.trim()) throw new Error('Add a title and a cover picture first.');
    setMaking(true);
    try {
      const blob = await makeVideoAd({
        title: form.title.trim(),
        typeLabel: TYPE_LABELS[form.type],
        description: form.description,
        price: form.price.trim(),
        currency: form.currency,
        coverUrl: form.cover_url.trim(),
      }, song);
      const path = `${user.id}/${crypto.randomUUID()}.mp4`;
      const { error } = await supabase.storage.from('videos').upload(path, blob, { contentType: 'video/mp4' });
      if (error) throw new Error(error.message);
      return supabase.storage.from('videos').getPublicUrl(path).data.publicUrl;
    } finally {
      setMaking(false);
    }
  }

  async function makeAdNow() {
    setNotice(null);
    try {
      const url = await buildVideoAd();
      setForm((f) => ({ ...f, video_url: url }));
      setNotice({ tone: 'ok', text: 'Video ad made. Watch it in the form, then save the item.' });
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function saveChannelConfig(channel: string, enabled: boolean, dailyLimit: number, configJson: Record<string, unknown>) {
    if (!user) return;
    setNotice(null);
    const existing = channelMap.get(channel);
    const payload = {
      user_id: user.id,
      channel,
      enabled,
      daily_limit: Math.max(1, Math.min(50, Math.floor(dailyLimit || 1))),
      config_json: configJson,
    };
    const { error } = existing
      ? await supabase.from('channel_configs').update(payload).eq('id', existing.id).eq('user_id', user.id)
      : await supabase.from('channel_configs').insert(payload);
    if (error) setNotice({ tone: 'err', text: error.message });
    else {
      setNotice({ tone: 'ok', text: `${channel} config saved.` });
      await loadAll();
    }
  }

  async function runMarketing(dryRun: boolean) {
    if (!user) return;
    setRunning(true);
    setNotice(null);
    try {
      const lines: string[] = [];
      let failed = false;
      // One after the other: both share the same run lock.
      for (const name of ['run-daily-marketing', 'publish-social']) {
        const { data, error } = await supabase.functions.invoke(name, { body: { dryRun, source: 'admin_ui' } });
        if (error) {
          failed = true;
          lines.push(error.message || 'Function call failed.');
          continue;
        }
        for (const r of (data?.results || []) as { channel: string; status: string; reason?: string; error?: string; copy?: string }[]) {
          if (r.reason === 'disabled_or_not_configured') continue;
          if (r.status === 'failed') failed = true;
          lines.push(`${r.channel}: ${r.status}${r.error || r.reason ? ` (${r.error || r.reason})` : ''}${r.copy ? `\n${r.copy}` : ''}`);
        }
      }
      setNotice({ tone: failed ? 'err' : 'ok', text: `${dryRun ? 'Dry run' : 'Run'} finished.\n${lines.join('\n\n') || 'No channels are switched on.'}` });
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'err', text: err instanceof Error ? err.message : 'Function call failed.' });
    } finally {
      setRunning(false);
    }
  }

  if (!authReady || (session && !adminChecked)) {
    return <div className="text-slate-400">Loading...</div>;
  }

  if (!session) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <Helmet><title>Admin | Marketing Hub</title></Helmet>
        <h2 className="text-2xl font-bold">Admin sign in</h2>
        <p className="mt-1 text-sm text-slate-400">Sign in to manage items, channels, and marketing runs.</p>

        <div className="mt-5 flex gap-2">
          <button className={mode === 'signin' ? btnPrimary : btnGhost} onClick={() => { setMode('signin'); setAuthMsg(''); }}>Sign in</button>
          <button className={mode === 'reset' ? btnPrimary : btnGhost} onClick={() => { setMode('reset'); setAuthMsg(''); }}>Reset password</button>
        </div>

        <form onSubmit={mode === 'signin' ? signIn : requestReset} className="mt-6 space-y-4">
          <Field label="Email">
            <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </Field>
          {mode === 'signin' && (
            <Field label="Password">
              <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </Field>
          )}
          {authMsg && <div className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200">{authMsg}</div>}
          <button className={btnPrimary + ' w-full'} disabled={authLoading}>
            {authLoading ? 'Please wait...' : mode === 'signin' ? 'Sign in' : 'Send reset email'}
          </button>
        </form>
        <p className="mt-4 text-xs text-slate-500">Public sign-ups are disabled. Only approved admin accounts can access this area.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-amber-800/50 bg-amber-950/20 p-6">
        <Helmet><title>Admin | Marketing Hub</title></Helmet>
        <h2 className="text-xl font-semibold text-amber-200">Not authorized</h2>
        <p className="mt-2 text-sm text-amber-100/80">
          This account is signed in but is not an admin. Ask the owner to add your user ID to the admins list.
        </p>
        <div className="mt-4 rounded-lg bg-slate-900/70 p-3 text-xs text-slate-300">
          <div className="font-medium text-slate-200 mb-1">Your user ID</div>
          <code className="break-all">{user?.id}</code>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Helmet><title>Admin | Marketing Hub</title></Helmet>
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Admin</h1>
          <p className="mt-1 text-sm text-slate-400">Manage items, channel configs, and marketing runs.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={btnGhost} onClick={() => void runMarketing(true)} disabled={running}>
            {running ? 'Running...' : 'Dry run'}
          </button>
          <button className={btnPrimary} onClick={() => void runMarketing(false)} disabled={running}>
            {running ? 'Running...' : 'Run now'}
          </button>
        </div>
      </div>

      {notice && (
        <div className={`whitespace-pre-wrap rounded-xl border px-4 py-3 text-sm ${notice.tone === 'ok' ? 'border-emerald-800/60 bg-emerald-950/30 text-emerald-200' : 'border-rose-800/60 bg-rose-950/30 text-rose-200'}`}>
          {notice.text}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {([
          ['items', 'Items'],
          ['channels', 'Channels'],
          ['logs', 'Logs'],
          ['digests', 'Digests'],
        ] as [Tab, string][]).map(([key, label]) => (
          <button key={key} className={tab === key ? btnPrimary : btnGhost} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
        <button className={btnGhost} onClick={() => void loadAll()} disabled={loading}>{loading ? 'Refreshing...' : 'Refresh'}</button>
      </div>

      <PostingStatus channels={channels} logs={logs} />

      {tab === 'items' && (
        <div className="grid gap-6 lg:grid-cols-[420px_minmax(0,1fr)]">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-lg font-semibold">{form.id ? 'Edit item' : 'Add item'}</h2>
              {form.id && <button className={btnGhost} onClick={resetForm}>New</button>}
            </div>
            <form onSubmit={saveItem} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Type">
                  <select className={inputCls} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Item['type'] })}>
                    <option value="book">Book</option>
                    <option value="product">Product</option>
                    <option value="website">Website</option>
                    <option value="painting">Painting</option>
                    <option value="sketch">Sketch</option>
                    <option value="short_film">Short film</option>
                  </select>
                </Field>
                <Field label="Status">
                  <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Item['status'] })}>
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                  </select>
                </Field>
              </div>
              <Field label="Title">
                <input className={inputCls} value={form.title} onChange={(e) => {
                  const title = e.target.value;
                  setForm((f) => ({ ...f, title, slug: f.id ? f.slug : slugify(title) }));
                }} required />
              </Field>
              <Field label="Slug" hint="Lowercase letters, numbers, and hyphens. Must be unique.">
                <input className={inputCls} value={form.slug} onChange={(e) => setForm({ ...form, slug: slugify(e.target.value) })} required />
              </Field>
              <Field label="Description">
                <textarea className={inputCls + ' min-h-[110px]'} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Price">
                  <input className={inputCls} type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="9.99" />
                </Field>
                <Field label="Currency">
                  <select className={inputCls} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                    {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Link (optional)" hint="Where people should go. Leave empty to use the picture or video.">
                <input className={inputCls} type="url" value={form.external_url} onChange={(e) => setForm({ ...form, external_url: e.target.value })} placeholder="https://..." />
              </Field>
              <Field label="Cover image" hint="JPEG/PNG/WebP/AVIF, max 5 MB. Stored in your private folder.">
                <div className="flex gap-2 items-center">
                  <input
                    className="block w-full text-sm text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-sm file:text-slate-100 hover:file:bg-slate-700"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    disabled={uploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadCover(f);
                      e.currentTarget.value = '';
                    }}
                  />
                  {uploading && <span className="text-xs text-slate-400">Uploading...</span>}
                </div>
              </Field>
              <Field label="Cover URL (optional)">
                <input className={inputCls} type="url" value={form.cover_url} onChange={(e) => setForm({ ...form, cover_url: e.target.value })} placeholder="https://..." />
              </Field>
              <Field label="Video (reels, short films)" hint="MP4 or MOV, max 50 MB. Upright 9:16 works best for reels.">
                <input
                  className="block w-full text-sm text-slate-300"
                  type="file"
                  accept="video/mp4,video/quicktime"
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadVideo(f);
                    e.currentTarget.value = '';
                  }}
                />
                {form.video_url && <video className="mt-2 max-h-72 rounded-lg" src={form.video_url} controls playsInline />}
                {form.video_url && (
                  <div className="mt-2 flex items-center gap-2 text-xs text-emerald-300">
                    Video attached
                    <button type="button" className={btnGhost} onClick={() => setForm((f) => ({ ...f, video_url: '' }))}>Remove</button>
                  </div>
                )}
              </Field>
              <div className="rounded-xl border border-sky-800 p-3 space-y-2 text-sm">
                <div className="font-medium">Video ad with music</div>
                <label className="flex items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={autoAd} onChange={(e) => setAutoAd(e.target.checked)} />
                  Make it from the picture when I save
                </label>
                <label className="block text-xs text-slate-400">
                  Your own song (optional; only music you have the right to use)
                  <input className="mt-1 block w-full text-sm" type="file" accept="audio/*" onChange={(e) => setSong(e.target.files?.[0] || null)} />
                </label>
                <button type="button" className={btnGhost} disabled={making || savingItem || uploading} onClick={() => void makeAdNow()}>
                  {form.video_url ? 'Make a new one' : 'Preview the ad now'}
                </button>
                {making && <div className="text-amber-300">Making your video (about 20 seconds). Keep the app open.</div>}
              </div>
              <Field label="Tags (comma separated)">
                <input className={inputCls} value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="fiction, thriller" />
              </Field>
              <div className="flex gap-2">
                <button className={btnPrimary} disabled={savingItem || uploading || making}>{savingItem ? 'Saving...' : form.id ? 'Update item' : 'Create item'}</button>
                <button type="button" className={btnGhost} onClick={resetForm}>Clear</button>
              </div>
            </form>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold">Your items</h2>
              <span className="text-sm text-slate-400">{items.length} total</span>
            </div>
            {items.length === 0 ? (
              <div className="text-slate-400 text-sm">No items yet.</div>
            ) : (
              <div className="space-y-3">
                {items.map((item) => (
                  <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                    <div className="flex gap-4">
                      <div className="h-20 w-20 flex-shrink-0 overflow-hidden rounded-lg bg-slate-800">
                        {item.cover_url ? <img src={item.cover_url} alt={item.title} className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-2xl">{TYPE_ICONS[item.type]}</div>}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="font-semibold truncate">{item.title}</div>
                          <Badge tone={item.status === 'active' ? 'green' : 'amber'}>{item.status}</Badge>
                          <Badge tone="blue">{TYPE_LABELS[item.type]}</Badge>
                          {displayPrice(item.price, item.currency) && <span className="text-xs text-slate-400">{displayPrice(item.price, item.currency)}</span>}
                        </div>
                        <div className="mt-1 text-xs text-slate-500 truncate">/{item.slug} · {item.external_url}</div>
                        <div className="mt-1 text-xs text-slate-500">Last promoted: {fmtDate(item.last_promoted_at)}</div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button className={btnGhost} onClick={() => editItem(item)}>Edit</button>
                          <button className={btnDanger} onClick={() => void deleteItem(item)}>Delete</button>
                          <a className={btnGhost} href={`/i/${encodeURIComponent(item.slug)}`} target="_blank" rel="noreferrer">View</a>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'channels' && (
        <div className="grid gap-4 md:grid-cols-2">
          <ConnectCard />
          {CHANNELS.map((channel) => (
            <ChannelCard
              key={channel}
              channel={channel}
              existing={channelMap.get(channel)}
              onSave={saveChannelConfig}
            />
          ))}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 md:col-span-2">
            <h3 className="font-semibold">Manual channels (no API auto-post)</h3>
            <p className="mt-1 text-sm text-slate-400">LinkedIn and Goodreads are included in the daily digest for manual copy-paste posting.</p>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">Marketing logs</h2>
            <span className="text-sm text-slate-400">Latest 100</span>
          </div>
          {logs.length === 0 ? <div className="text-sm text-slate-400">No logs yet.</div> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-slate-400">
                  <tr className="border-b border-slate-800">
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Channel</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Item</th>
                    <th className="py-2">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-b border-slate-900 align-top">
                      <td className="py-2 pr-3 whitespace-nowrap text-slate-300">{fmtDate(log.created_at)}</td>
                      <td className="py-2 pr-3">{log.channel}</td>
                      <td className="py-2 pr-3">
                        <Badge tone={log.status === 'sent' ? 'green' : log.status === 'failed' ? 'red' : 'amber'}>{log.status}</Badge>
                      </td>
                      <td className="py-2 pr-3 text-slate-400 font-mono text-xs">{log.item_id ? log.item_id.slice(0, 8) : '—'}</td>
                      <td className="py-2 text-slate-400 max-w-md truncate" title={log.generated_copy || ''}>
                        {log.status === 'failed' ? String((log.response_meta as { error?: string })?.error || 'Failed') : (log.generated_copy || '—')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'digests' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
            <h2 className="text-lg font-semibold mb-1">Daily digests</h2>
            <p className="text-sm text-slate-400 mb-4">Manual-channel copy packs generated per run.</p>
            {digests.length === 0 ? <div className="text-sm text-slate-400">No digests yet.</div> : (
              <div className="space-y-4">
                {digests.map((d) => (
                  <details key={d.id} className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                    <summary className="cursor-pointer font-medium">
                      {d.run_date} <span className="text-slate-500 font-normal">· {fmtDate(d.created_at)}</span>
                    </summary>
                    <pre className="mt-3 whitespace-pre-wrap text-xs text-slate-300 overflow-x-auto">{d.markdown_pack}</pre>
                  </details>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// What the automatic posting is doing, without reading the logs.
function PostingStatus({ channels, logs }: { channels: ChannelConfig[]; logs: MarketingLog[] }) {
  const on = channels.filter((c) => c.enabled);
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4 text-sm space-y-2">
      <h2 className="font-semibold">Posting status</h2>
      {on.length === 0 && <p className="text-amber-300">No account is switched on, so nothing is being posted. Open Channels to connect one.</p>}
      {on.map((c) => {
        const last = logs.find((l) => l.channel === c.channel && l.status !== 'skipped');
        const failed = last?.status === 'failed';
        return (
          <div key={c.channel} className="flex gap-2">
            <span className="w-24 shrink-0 capitalize">{c.channel}</span>
            <span className={`min-w-0 break-words ${failed ? 'text-rose-300' : 'text-slate-400'}`}>
              {!last ? 'No post yet' : failed
                ? `Failed ${fmtDate(last.created_at)}: ${String((last.response_meta as { error?: string })?.error || 'unknown error')}`
                : `Posted ${fmtDate(last.created_at)}`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const PLATFORMS = [
  { id: 'meta', name: 'Instagram + Facebook Page', idLabel: 'Meta App ID', secretLabel: 'Meta App Secret' },
  { id: 'youtube', name: 'YouTube', idLabel: 'Google Client ID', secretLabel: 'Google Client Secret' },
  { id: 'pinterest', name: 'Pinterest', idLabel: 'Pinterest App ID', secretLabel: 'Pinterest App Secret' },
];

function ConnectCard() {
  const [platform, setPlatform] = useState(PLATFORMS[0]);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const callback = `${SUPABASE_URL}/functions/v1/publish-social`;

  async function connect() {
    setBusy(true);
    setError('');
    setLink('');
    const { data, error: err } = await supabase.functions.invoke('publish-social', {
      body: { action: 'connect', platform: platform.id, clientId, clientSecret },
    });
    if (err || !data?.url) setError(data?.error || err?.message || 'Could not start the connection.');
    else setLink(data.url);
    setBusy(false);
  }

  return (
    <div className="rounded-2xl border border-sky-800 bg-slate-900/60 p-5 md:col-span-2 space-y-3">
      <h3 className="font-semibold">Connect an account</h3>
      <div className="flex flex-wrap gap-2">
        {PLATFORMS.map((p) => (
          <button key={p.id} className={p.id === platform.id ? btnPrimary : btnGhost}
            onClick={() => { setPlatform(p); setClientId(''); setClientSecret(''); setLink(''); setError(''); }}>
            {p.name}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-400">Redirect URL to paste into that platform's app settings (once):</p>
      <code className="block break-all rounded bg-slate-950 p-2 text-xs select-all">{callback}</code>
      <Field label={platform.idLabel}>
        <input className={inputCls} value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
      </Field>
      <Field label={platform.secretLabel}>
        <input className={inputCls} type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="off" />
      </Field>
      <button className={btnPrimary} disabled={busy || !clientId || !clientSecret} onClick={() => void connect()}>
        {busy ? 'Please wait...' : 'Connect'}
      </button>
      {error && <div className="text-sm text-rose-300">{error}</div>}
      {link && (
        <div className="text-sm">
          <a className={btnPrimary} href={link} target="_blank" rel="noopener noreferrer">Approve in browser</a>
          <p className="mt-2 text-slate-400">After approving, come back here and press Refresh.</p>
        </div>
      )}
    </div>
  );
}

function ChannelCard({
  channel,
  existing,
  onSave,
}: {
  channel: string;
  existing?: ChannelConfig;
  onSave: (channel: string, enabled: boolean, dailyLimit: number, configJson: Record<string, unknown>) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(existing?.enabled ?? false);
  const [dailyLimit, setDailyLimit] = useState(String(existing?.daily_limit ?? 1));
  const [config, setConfig] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const f of CHANNEL_FIELDS[channel] || []) {
      const v = (existing?.config_json || {})[f.key];
      out[f.key] = typeof v === 'string' ? v : '';
    }
    return out;
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(existing?.enabled ?? false);
    setDailyLimit(String(existing?.daily_limit ?? 1));
    const out: Record<string, string> = {};
    for (const f of CHANNEL_FIELDS[channel] || []) {
      const v = (existing?.config_json || {})[f.key];
      out[f.key] = typeof v === 'string' ? v : '';
    }
    setConfig(out);
  }, [existing, channel]);

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="font-semibold capitalize">{channel}</h3>
          <p className="text-xs text-slate-500">Stored server-side in Supabase (protected by RLS).</p>
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Enabled
        </label>
      </div>
      <div className="space-y-3">
        <Field label="Daily limit">
          <input className={inputCls} type="number" min={1} max={50} value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
        </Field>
        {(CHANNEL_FIELDS[channel] || []).map((f) => (
          <Field key={f.key} label={f.label}>
            <input
              className={inputCls}
              type={f.secret ? 'password' : 'text'}
              value={config[f.key] || ''}
              placeholder={f.placeholder}
              onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })}
              autoComplete="off"
            />
          </Field>
        ))}
        <button
          className={btnPrimary}
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            await onSave(channel, enabled, Number(dailyLimit || 1), config);
            setSaving(false);
          }}
        >
          {saving ? 'Saving...' : 'Save channel'}
        </button>
      </div>
    </div>
  );
}
