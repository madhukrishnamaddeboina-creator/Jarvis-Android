# Supabase-Only Marketing Hub

Live site: https://madhukrishna-marketing.surge.sh/  
Admin: https://madhukrishna-marketing.surge.sh/admin.html

## Files (5)
- `site.html` — complete frontend (public storefront + owner admin). Open locally or host anywhere. Supabase URL/key are set inside the file.
- `init.sql` — Supabase migration (tables, RLS, storage bucket/policies, pg_cron + pg_net schedule helper).
- `run-daily-marketing.ts` — Supabase Edge Function (`run-daily-marketing`) for daily/manual marketing.
- `.env.example` — reference env values.
- `README.md` — this guide.

## What it does
- Public storefront: Books / Products / Websites (active items only).
- Owner admin (Supabase Auth): add/edit/pause/delete items, upload covers to Supabase Storage, manage channel configs, view logs/digests, Dry Run / Run Now.
- Auto-post channels: Telegram, Discord, Bluesky, Mastodon, Instagram (Graph API), custom webhook.
- Manual digest (copy-paste): LinkedIn, Pinterest, Goodreads.
- Daily automation: `pg_cron` calls the Edge Function once per day (no GitHub Actions).

## Setup (Supabase only)
1. Create Supabase project and create owner user in Auth: `YOUR_OWNER_EMAIL` (set password / confirm user).
2. Run `init.sql` in Supabase SQL Editor.
3. Insert cron settings in SQL Editor (replace values):
   ```sql
   insert into private.app_settings (key, value) values
     ('project_functions_base_url', 'https://<PROJECT_REF>.supabase.co/functions/v1'),
     ('cron_secret', '<LONG_RANDOM_SECRET>'),
     ('service_role_key', '<SERVICE_ROLE_KEY>')
   on conflict (key) do update set value = excluded.value;
   ```
4. Deploy Edge Function and set secret (Supabase CLI):
   ```bash
   supabase secrets set CRON_SECRET=<LONG_RANDOM_SECRET>
   supabase functions deploy run-daily-marketing --no-verify-jwt
   ```
5. Open `site.html` (or hosted link), sign in as owner, add items/channels, then use Dry Run / Run Now.

## Instagram auto-post (optional)
Requires Instagram Professional (Business/Creator) account connected to a Facebook Page + Meta Graph API token.
In Admin → Channels → Instagram, set `ig_user_id` and `access_token`, enable, save. Item must have a public cover image.

## Notes
- RLS protects owner data; public can read only active items.
- Cron job: `daily-marketing-run` (09:00 UTC) calls `public.invoke_daily_marketing()`.
- Change temporary password and rotate any shared tokens/keys after setup.