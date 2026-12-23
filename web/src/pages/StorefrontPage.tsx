import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { supabase } from '../lib/supabase';
import type { ItemPublic } from '../lib/types';
import { TYPE_ICONS, TYPE_LABELS } from '../lib/utils';
import { displayPrice, safeExternalUrl } from '../lib/utils';

const inputCls =
  'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none';
const btn =
  'inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50';
const btnPrimary = btn + ' bg-sky-600 hover:bg-sky-500 text-white';
const btnGhost = btn + ' bg-slate-800 hover:bg-slate-700 text-slate-100';

function Badge({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'amber' | 'blue' }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-800 text-slate-200',
    green: 'bg-emerald-900/60 text-emerald-300',
    amber: 'bg-amber-900/60 text-amber-300',
    blue: 'bg-sky-900/60 text-sky-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone] || tones.slate}`}>
      {children}
    </span>
  );
}

const PUBLIC_COLS = 'id,type,title,slug,description,price,currency,external_url,cover_url,video_url,tags,created_at';

export function StorefrontPage() {
  const [items, setItems] = useState<ItemPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | ItemPublic['type']>('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      setError('');
      // Defense in depth: select only public columns (no user_id), only active items.
      const { data, error: err } = await supabase
        .from('items')
        .select(PUBLIC_COLS)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(100);
      if (!mounted) return;
      if (err) {
        console.error(err);
        setError('Could not load items.');
        setItems([]);
      } else {
        setItems((data as ItemPublic[]) || []);
      }
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const filtered = useMemo(() => {
    return items.filter((it) => {
      if (filter !== 'all' && it.type !== filter) return false;
      if (q) {
        const hay = `${it.title} ${it.description} ${(it.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q.toLowerCase())) return false;
      }
      return true;
    });
  }, [items, filter, q]);

  const tabs: Array<['all' | ItemPublic['type'], string]> = [
    ['all', 'All'],
    ['book', 'Books'],
    ['product', 'Products'],
    ['website', 'Websites'],
    ['painting', 'Paintings'],
    ['sketch', 'Sketches'],
    ['short_film', 'Short films'],
  ];

  return (
    <div>
      <Helmet>
        <title>Marketing Hub</title>
        <meta name="description" content="A curated hub of my books, products, and web projects." />
        <meta property="og:title" content="Marketing Hub" />
        <meta property="og:description" content="A curated hub of my books, products, and web projects." />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary" />
      </Helmet>

      <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Discover what I'm building &amp; sharing</h1>
          <p className="mt-2 max-w-2xl text-slate-400">
            A curated hub of my books, paintings, sketches, short films, products and websites. Everything in one place.
          </p>
        </div>
        <div className="w-full md:w-72">
          <input className={inputCls} placeholder="Search..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        {tabs.map(([key, label]) => (
          <button key={key} onClick={() => setFilter(key)} className={filter === key ? btnPrimary : btnGhost}>
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-slate-400">Loading items...</div>
      ) : error ? (
        <div className="rounded-xl border border-rose-900/50 bg-rose-950/20 p-4 text-rose-200">{error}</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-10 text-center text-slate-400">
          No items to show yet.
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => {
            const href = safeExternalUrl(item.external_url);
            const price = displayPrice(item.price, item.currency);
            return (
              <div key={item.id} className="group overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/50 transition hover:border-sky-700 hover:bg-slate-900">
                <Link to={`/i/${encodeURIComponent(item.slug)}`} className="block">
                  <div className="aspect-[16/10] overflow-hidden bg-slate-800">
                    {item.cover_url ? (
                      <img src={item.cover_url} alt={item.title} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-4xl">
                        {TYPE_ICONS[item.type]}
                      </div>
                    )}
                  </div>
                </Link>
                <div className="p-5">
                  <div className="mb-2 flex items-center gap-2">
                    <Badge tone={item.type === 'book' ? 'blue' : item.type === 'product' ? 'green' : 'amber'}>
                      {TYPE_LABELS[item.type]}
                    </Badge>
                    {price && <span className="text-sm text-slate-300">{price}</span>}
                  </div>
                  <Link to={`/i/${encodeURIComponent(item.slug)}`} className="block">
                    <h3 className="text-lg font-semibold text-white hover:text-sky-300">{item.title}</h3>
                  </Link>
                  <p className="mt-2 line-clamp-3 text-sm text-slate-400">{item.description || 'No description yet.'}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(item.tags || []).slice(0, 4).map((t) => (
                      <span key={t} className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-400">
                        #{t}
                      </span>
                    ))}
                  </div>
                  <div className="mt-4 flex items-center gap-3">
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-sky-400 hover:text-sky-300">
                        Visit →
                      </a>
                    ) : (
                      <span className="text-sm text-slate-500">Link unavailable</span>
                    )}
                    <Link to={`/i/${encodeURIComponent(item.slug)}`} className="text-sm text-slate-400 hover:text-slate-200">
                      Details
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
