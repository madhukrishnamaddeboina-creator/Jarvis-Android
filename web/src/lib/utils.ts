export const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'AUD', 'CAD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CHANNELS = ['telegram', 'discord', 'bluesky', 'mastodon', 'instagram', 'webhook'] as const;
export const MANUAL_CHANNELS = ['linkedin', 'pinterest', 'goodreads'] as const;

export const CHANNEL_FIELDS: Record<string, { key: string; label: string; placeholder: string; secret?: boolean }[]> = {
  telegram: [
    { key: 'bot_token', label: 'Bot Token', placeholder: '123456:ABC...', secret: true },
    { key: 'chat_id', label: 'Chat ID / Channel', placeholder: '@yourchannel or -100...' },
  ],
  discord: [
    { key: 'webhook_url', label: 'Webhook URL', placeholder: 'https://discord.com/api/webhooks/...', secret: true },
  ],
  bluesky: [
    { key: 'identifier', label: 'Handle / Identifier', placeholder: 'you.bsky.social' },
    { key: 'app_password', label: 'App Password', placeholder: 'xxxx-xxxx-xxxx-xxxx', secret: true },
    { key: 'service', label: 'Service URL (optional)', placeholder: 'https://bsky.social' },
  ],
  mastodon: [
    { key: 'base_url', label: 'Instance URL', placeholder: 'https://mastodon.social' },
    { key: 'access_token', label: 'Access Token', placeholder: '...', secret: true },
    { key: 'visibility', label: 'Visibility (public/unlisted)', placeholder: 'public' },
  ],
  instagram: [
    { key: 'ig_user_id', label: 'Instagram Business/Creator ID', placeholder: '1784...' },
    { key: 'access_token', label: 'Long-lived Access Token', placeholder: 'EAA...', secret: true },
    { key: 'api_version', label: 'Graph API Version (optional)', placeholder: 'v20.0' },
  ],
  webhook: [
    { key: 'webhook_url', label: 'Webhook URL', placeholder: 'https://...', secret: true },
    { key: 'headers_json', label: 'Extra Headers (JSON, optional)', placeholder: '{"X-Api-Key":"..."}' },
  ],
};

export function slugify(s: string): string {
  return String(s || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function fmtDate(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

export function isSafeHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  return isSafeHttpUrl(value) ? value : null;
}

export function normalizePrice(value: string): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export function parseTags(raw: string): string[] {
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20);
}

export function displayPrice(price: number | null, currency: string): string | null {
  if (price == null) return null;
  const n = Number(price);
  if (!Number.isFinite(n)) return null;
  return `${currency} ${n.toFixed(2)}`;
}
