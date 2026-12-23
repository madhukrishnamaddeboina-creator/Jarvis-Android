import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { supabase } from '../lib/supabase';
import type { ItemPublic } from '../lib/types';
import { TYPE_ICONS, TYPE_LABELS } from '../lib/utils';
import { displayPrice, safeExternalUrl } from '../lib/utils';

const PUBLIC_COLS = 'id,type,title,slug,description,price,currency,external_url,cover_url,video_url,tags,created_at';

export function ItemPage() {
  const { slug = '' } = useParams();
  const [item, setItem] = useState<ItemPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      setNotFound(false);
      const { data, error } = await supabase
        .from('items')
        .select(PUBLIC_COLS)
        .eq('slug', slug)
        .eq('status', 'active')
        .maybeSingle();
      if (!mounted) return;
      if (error || !data) {
        setNotFound(true);
        setItem(null);
      } else {
        setItem(data as ItemPublic);
      }
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [slug]);

  if (loading) return <div className="text-slate-400">Loading...</div>;
  if (notFound || !item) {
    return (
      <div className="max-w-2xl mx-auto rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center">
        <h1 className="text-2xl font-bold">Item not found</h1>
        <p className="mt-2 text-slate-400">This item may have been removed or paused.</p>
        <Link to="/" className="mt-4 inline-block text-sky-400 hover:text-sky-300">Back to storefront</Link>
      </div>
    );
  }

  const href = safeExternalUrl(item.external_url);
  const price = displayPrice(item.price, item.currency);
  const canonicalPath = `/i/${encodeURIComponent(item.slug)}`;
  const desc = item.description || `Discover ${item.title} on Marketing Hub.`;
  const ogImage = item.cover_url || undefined;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': item.type === 'book' ? 'Book' : 'Product',
    name: item.title,
    description: desc,
    image: item.cover_url || undefined,
    url: href || undefined,
    offers:
      item.price != null
        ? {
            '@type': 'Offer',
            price: Number(item.price).toFixed(2),
            priceCurrency: item.currency,
            availability: 'https://schema.org/InStock',
            url: href || undefined,
          }
        : undefined,
  };

  return (
    <div className="max-w-4xl mx-auto">
      <Helmet>
        <title>{`${item.title} | Marketing Hub`}</title>
        <meta name="description" content={desc} />
        <link rel="canonical" href={canonicalPath} />
        <meta property="og:title" content={item.title} />
        <meta property="og:description" content={desc} />
        <meta property="og:type" content={item.type === 'book' ? 'book' : 'product'} />
        {ogImage && <meta property="og:image" content={ogImage} />}
        <meta name="twitter:card" content={ogImage ? 'summary_large_image' : 'summary'} />
        <meta name="twitter:title" content={item.title} />
        <meta name="twitter:description" content={desc} />
        {ogImage && <meta name="twitter:image" content={ogImage} />}
        <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
      </Helmet>

      <Link to="/" className="text-sm text-slate-400 hover:text-slate-200">← Back to storefront</Link>
      <div className="mt-4 grid gap-8 md:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/50">
          <div className="aspect-[4/5] bg-slate-800">
            {item.cover_url ? (
              <img src={item.cover_url} alt={item.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-6xl">
                {TYPE_ICONS[item.type]}
              </div>
            )}
          </div>
        </div>
        <div>
          <div className="flex items-center gap-2 mb-3">
            <span className="inline-flex items-center rounded-full bg-sky-900/60 text-sky-300 px-2.5 py-0.5 text-xs font-medium">
              {TYPE_LABELS[item.type]}
            </span>
            {price && <span className="text-slate-300">{price}</span>}
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white">{item.title}</h1>
          <p className="mt-4 text-slate-300 whitespace-pre-wrap leading-relaxed">{item.description || 'No description yet.'}</p>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {(item.tags || []).map((t) => (
              <span key={t} className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-400">#{t}</span>
            ))}
          </div>
          {item.video_url && (
            <video className="mt-6 w-full rounded-xl" src={item.video_url} controls playsInline preload="metadata" />
          )}
          <div className="mt-8">
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center rounded-lg bg-sky-600 hover:bg-sky-500 px-5 py-3 text-sm font-medium text-white"
              >
                Visit {item.type === 'website' ? 'site' : TYPE_LABELS[item.type].toLowerCase()} →
              </a>
            ) : (
              <span className="text-sm text-rose-300">External link is missing or invalid.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
