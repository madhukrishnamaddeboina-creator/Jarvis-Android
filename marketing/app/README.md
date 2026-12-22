# Marketing Hub (Hardened)

Vite + React + TypeScript rebuild of the Marketing Hub. The browser bundle contains only the Supabase URL and publishable (anon) key. All privileged operations are enforced server-side by Supabase Auth, RLS, and Edge Functions.

## What was hardened (Step 1-3)

- **Auth & admin gating**: `public.admins` table + `public.is_admin()` (SECURITY DEFINER). Dashboard requires a signed-in admin. Non-admin signed-in users see "Not authorized" (no data access).
- **RLS rewritten**: `channel_configs`, `marketing_logs`, `daily_digests` are admin-only. `items` public read is limited to active rows and safe columns (no `user_id` leak). Admin writes require `is_admin() AND user_id = auth.uid()`.
- **Storage hardened**: `covers` bucket enforces 5 MB max and allowed MIME types (`image/jpeg,image/png,image/webp,image/avif`). Upload/update/delete policies require admin + own folder (`user_id/uuid.ext`). Client uses UUID filenames and `upsert: false`.
- **Input validation**: `external_url` must be `http(s)` (DB CHECK + client validation + safe render). `price` is non-negative numeric. `currency` is allowlisted (`USD,EUR,GBP,INR,AUD,CAD`). `slug` is globally unique with conflict resolver.
- **Edge function hardened**: verifies cron secret OR authenticated admin JWT, enforces `KILL_SWITCH`, takes an advisory lock to prevent double-fire, enforces per-channel daily limit server-side, never trusts client `user_id`.
- **Recovery flow**: real `/admin/reset` route calls `supabase.auth.updateUser({ password })`. Recovery links are detected.
- **Error boundary**: root boundary renders a recoverable shell and best-effort logs to `marketing_logs`.
- **SEO / safety**: per-item route `/i/:slug` with OG/Twitter/JSON-LD. `robots.txt` allows `/` and disallows `/admin`. `sitemap.xml` generated at build time. `_headers` file includes CSP/HSTS/X-Content-Type-Options/Referrer-Policy (for Netlify/Cloudflare Pages).
- **No secrets in client**: no service-role key, no provider tokens. `.env` holds only public Vite values.

## Project layout

```
app/
  public/robots.txt
  public/_headers
  public/sitemap.xml            # generated at build time
  scripts/generate-sitemap.mjs
  src/                          # React + TS app
  supabase/migrations/001_harden.sql
  supabase/migrations/001_harden_rollback.sql
  supabase/functions/run-daily-marketing/index.ts
  .env.example
```

## Environment variables

### Browser (public, safe in bundle)
- `VITE_SUPABASE_URL` — e.g. `https://qhahybnqmsjedusgixzm.supabase.co`
- `VITE_SUPABASE_ANON_KEY` — Supabase publishable/anon key

### Server-side only (Supabase Edge Function secrets / dashboard)
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (never in browser)
- `CRON_SECRET` — random secret for cron invocation
- `KILL_SWITCH` — `true` to stop all runs immediately
- `ALLOWED_ORIGIN` — e.g. `https://your-domain.example` (optional; defaults to `*`)
- Optional LLM: `LLM_API_KEY` / `OPENAI_API_KEY`, `LLM_API_URL`, `LLM_MODEL`
- Optional channel env fallbacks: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `DISCORD_WEBHOOK_URL`, `BLUESKY_IDENTIFIER`, `BLUESKY_APP_PASSWORD`, `BLUESKY_SERVICE`, `MASTODON_BASE_URL`, `MASTODON_ACCESS_TOKEN`, `INSTAGRAM_IG_USER_ID`, `INSTAGRAM_ACCESS_TOKEN`

## Setup

1. **Create the owner user** in Supabase Auth (email confirmed). Do not enable public signups for production.
2. **Disable public signups** (Supabase Dashboard → Authentication → Providers/Settings): set `disable_signup = true`.
3. **Run the migration**: execute `supabase/migrations/001_harden.sql` in Supabase SQL Editor.
4. **Confirm admin bootstrap**: the migration inserts the owner by email (`YOUR_OWNER_EMAIL`). Verify:
   ```sql
   select * from public.admins;
   ```
5. **Set Edge Function secrets** (server-side only):
   ```bash
   supabase secrets set CRON_SECRET=<LONG_RANDOM_SECRET> KILL_SWITCH=false
   supabase secrets set ALLOWED_ORIGIN=https://your-domain.example
   ```
6. **Deploy the Edge Function**:
   ```bash
   supabase functions deploy run-daily-marketing --no-verify-jwt
   ```
7. **Configure cron settings** (if using pg_cron schedule):
   ```sql
   insert into private.app_settings (key, value) values
     ('project_functions_base_url', 'https://<PROJECT_REF>.supabase.co/functions/v1'),
     ('cron_secret', '<LONG_RANDOM_SECRET>'),
     ('service_role_key', '<SERVICE_ROLE_KEY>')
   on conflict (key) do update set value = excluded.value;
   ```
8. **Build and deploy the frontend**:
   ```bash
   npm install
   npm run build
   ```
   Deploy `dist/` to Netlify or Cloudflare Pages (recommended for `_headers` support). Surge does not support custom headers and free `*.surge.sh` subdomains are blocked from indexing.

## Add a second admin

Only run this from SQL Editor / service-role context (never from the client):

```sql
-- Replace with the user's auth.users.id
insert into public.admins (user_id)
values ('00000000-0000-0000-0000-000000000000')
on conflict (user_id) do nothing;
```

To remove an admin:

```sql
delete from public.admins where user_id = '00000000-0000-0000-0000-000000000000';
```

## Rollback

- SQL rollback: run `supabase/migrations/001_harden_rollback.sql` (review first; it restores the previous policy shape but keeps safety constraints).
- Frontend rollback: redeploy the previous `dist/`.
- Function rollback: redeploy the previous function version.
- Emergency stop: set `KILL_SWITCH=true` in Edge Function secrets.

## Security notes / remaining step-4+ work

This repo state completes Steps 1-3 of the build plan (schema hardening, Vite/TS scaffold, security hardening). The following are **not** implemented yet and are the next steps:
- Step 4: generation adapters and asset pipeline (`marketing_assets`, provider adapters, format rules).
- Step 5: scoring/rubric/revision loop.
- Step 6: cron-driven publish pipeline with run budgets and dashboard metrics.
- Step 7: full ops docs for provider keys/cost ceilings.

Do not deploy step-4+ features without server-side budget guards and KILL_SWITCH in place.
