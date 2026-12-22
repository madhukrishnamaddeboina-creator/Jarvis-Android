import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnvFile(file) {
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (!(key in process.env)) process.env[key] = value;
  }
}

const root = resolve(import.meta.dirname, '..');
loadEnvFile(resolve(root, '.env'));
loadEnvFile(resolve(root, '.env.local'));

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
// Public site URL. Set SITE_URL in env for production; fallback is fine for local build.
const SITE_URL = (process.env.SITE_URL || 'https://madhukrishna-marketing.surge.sh').replace(/\/$/, '');

function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function fetchActiveItems() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.warn('[sitemap] Missing VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY; generating base sitemap only.');
    return [];
  }
  const url = `${SUPABASE_URL}/rest/v1/items?select=slug,updated_at&status=eq.active&order=updated_at.desc&limit=5000`;
  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.warn(`[sitemap] Failed to fetch items (${res.status}). Generating base sitemap only. ${body}`);
    return [];
  }
  return await res.json();
}

function buildSitemap(items) {
  const now = new Date().toISOString();
  const urls = [
    { loc: `${SITE_URL}/`, lastmod: now, changefreq: 'daily', priority: '1.0' },
    ...items
      .filter((it) => it && typeof it.slug === 'string' && it.slug.length > 0)
      .map((it) => ({
        loc: `${SITE_URL}/i/${encodeURIComponent(it.slug)}`,
        lastmod: it.updated_at || now,
        changefreq: 'weekly',
        priority: '0.8',
      })),
  ];

  const body = urls
    .map(
      (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${escapeXml(String(u.lastmod).slice(0, 10))}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`;
}

const items = await fetchActiveItems();
const xml = buildSitemap(Array.isArray(items) ? items : []);
const outPath = resolve(root, 'public', 'sitemap.xml');
writeFileSync(outPath, xml, 'utf8');
console.log(`[sitemap] Wrote ${outPath} with ${Array.isArray(items) ? items.length : 0} item(s).`);
