-- Supabase-only marketing hub: schema, RLS, storage policies, and daily cron schedule.
-- Run this in Supabase SQL Editor (or via supabase db push).

create extension if not exists pgcrypto;
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------- enums ----------
do $$ begin
  create type public.item_type as enum ('book', 'product', 'website');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.item_status as enum ('active', 'paused');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.channel_name as enum ('telegram', 'discord', 'bluesky', 'mastodon', 'webhook');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.log_status as enum ('sent', 'skipped', 'failed', 'draft');
exception when duplicate_object then null; end $$;

-- ---------- updated_at helper ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- items ----------
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type public.item_type not null,
  title text not null,
  slug text not null,
  description text not null default '',
  price numeric(12,2),
  currency text not null default 'USD',
  external_url text not null,
  cover_url text,
  tags text[] not null default '{}',
  status public.item_status not null default 'active',
  last_promoted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint items_slug_unique unique (user_id, slug)
);

create index if not exists items_user_id_idx on public.items(user_id);
create index if not exists items_status_idx on public.items(status);
create index if not exists items_last_promoted_idx on public.items(last_promoted_at nulls first);
create index if not exists items_type_idx on public.items(type);

drop trigger if exists trg_items_updated_at on public.items;
create trigger trg_items_updated_at before update on public.items
for each row execute function public.set_updated_at();

-- ---------- channel_configs ----------
create table if not exists public.channel_configs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel public.channel_name not null,
  enabled boolean not null default false,
  config_json jsonb not null default '{}'::jsonb,
  daily_limit integer not null default 1,
  updated_at timestamptz not null default now(),
  constraint channel_configs_user_channel_unique unique (user_id, channel)
);

create index if not exists channel_configs_user_id_idx on public.channel_configs(user_id);

drop trigger if exists trg_channel_configs_updated_at on public.channel_configs;
create trigger trg_channel_configs_updated_at before update on public.channel_configs
for each row execute function public.set_updated_at();

-- ---------- marketing_logs ----------
create table if not exists public.marketing_logs (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.items(id) on delete set null,
  channel text not null,
  status public.log_status not null,
  generated_copy text,
  response_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists marketing_logs_item_id_idx on public.marketing_logs(item_id);
create index if not exists marketing_logs_created_at_idx on public.marketing_logs(created_at desc);
create index if not exists marketing_logs_channel_idx on public.marketing_logs(channel);

-- ---------- daily_digests ----------
create table if not exists public.daily_digests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  run_date date not null default current_date,
  markdown_pack text not null,
  created_at timestamptz not null default now()
);

create index if not exists daily_digests_run_date_idx on public.daily_digests(run_date desc);
create index if not exists daily_digests_user_id_idx on public.daily_digests(user_id);

-- ---------- RLS ----------
alter table public.items enable row level security;
alter table public.channel_configs enable row level security;
alter table public.marketing_logs enable row level security;
alter table public.daily_digests enable row level security;

-- items: public can read active items; owner has full control
drop policy if exists "Public read active items" on public.items;
create policy "Public read active items" on public.items
  for select using (status = 'active');

drop policy if exists "Owner read all items" on public.items;
create policy "Owner read all items" on public.items
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Owner insert items" on public.items;
create policy "Owner insert items" on public.items
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "Owner update items" on public.items;
create policy "Owner update items" on public.items
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Owner delete items" on public.items;
create policy "Owner delete items" on public.items
  for delete to authenticated using (auth.uid() = user_id);

-- channel_configs: owner only
drop policy if exists "Owner manage channel_configs" on public.channel_configs;
create policy "Owner manage channel_configs" on public.channel_configs
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- marketing_logs: owner can read/insert logs for their own items (service role bypasses RLS for cron).
drop policy if exists "Owner read marketing_logs" on public.marketing_logs;
create policy "Owner read marketing_logs" on public.marketing_logs
  for select to authenticated using (
    item_id is null or exists (select 1 from public.items i where i.id = marketing_logs.item_id and i.user_id = auth.uid())
  );

drop policy if exists "Owner insert marketing_logs" on public.marketing_logs;
create policy "Owner insert marketing_logs" on public.marketing_logs
  for insert to authenticated with check (
    item_id is null or exists (select 1 from public.items i where i.id = marketing_logs.item_id and i.user_id = auth.uid())
  );

-- daily_digests: owner only
drop policy if exists "Owner read daily_digests" on public.daily_digests;
create policy "Owner read daily_digests" on public.daily_digests
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Owner insert daily_digests" on public.daily_digests;
create policy "Owner insert daily_digests" on public.daily_digests
  for insert to authenticated with check (auth.uid() = user_id);

-- ---------- Grants (required for PostgREST/Supabase API access) ----------
grant usage on schema public to anon, authenticated, service_role;
grant select on public.items to anon, authenticated;
grant select, insert, update, delete on public.items to authenticated;
grant select, insert, update, delete on public.channel_configs to authenticated;
grant select, insert on public.marketing_logs to authenticated;
grant select, insert on public.daily_digests to authenticated;
grant all on public.items to service_role;
grant all on public.channel_configs to service_role;
grant all on public.marketing_logs to service_role;
grant all on public.daily_digests to service_role;
grant usage, select on all sequences in schema public to anon, authenticated;
grant all on all sequences in schema public to service_role;

-- ---------- Storage bucket (covers) ----------
-- Create the bucket via Dashboard (Storage > New bucket > "covers", Public = ON)
-- or via SQL below (works on Supabase):
insert into storage.buckets (id, name, public)
values ('covers', 'covers', true)
on conflict (id) do update set public = true;

-- Storage policies for covers bucket
drop policy if exists "Public read covers" on storage.objects;
create policy "Public read covers" on storage.objects
  for select using (bucket_id = 'covers');

drop policy if exists "Owner upload covers" on storage.objects;
create policy "Owner upload covers" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Owner update covers" on storage.objects;
create policy "Owner update covers" on storage.objects
  for update to authenticated using (
    bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Owner delete covers" on storage.objects;
create policy "Owner delete covers" on storage.objects
  for delete to authenticated using (
    bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------- Daily cron schedule (pg_cron + pg_net) ----------
-- IMPORTANT: Replace placeholders before running this block, or run it separately after setting secrets.
-- You can also configure the schedule in the Supabase Dashboard (Integrations > Cron).
--
-- Example (run daily at 09:00 UTC):
-- select cron.schedule(
--   'daily-marketing-run',
--   '0 9 * * *',
--   $$
--   select net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/run-daily-marketing',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer <SUPABASE_ANON_OR_SERVICE_ROLE_KEY>',
--       'x-cron-secret', '<CRON_SECRET>'
--     ),
--     body := jsonb_build_object('source', 'pg_cron', 'dryRun', false)
--   );
--   $$
-- );
--
-- To unschedule: select cron.unschedule('daily-marketing-run');
--
-- Convenience: store settings in a private table so the cron call doesn't hardcode secrets in SQL history.
create schema if not exists private;
create table if not exists private.app_settings (
  key text primary key,
  value text not null
);

-- Lock down private schema/table (no RLS, not exposed to PostgREST by default since not in public;
-- ensure it's not in exposed schemas).
revoke all on table private.app_settings from anon, authenticated;

-- Helper function called by cron (runs as postgres). Reads URL/secret from private.app_settings.
create or replace function public.invoke_daily_marketing()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
  v_key text;
begin
  select value into v_url from private.app_settings where key = 'project_functions_base_url';
  select value into v_secret from private.app_settings where key = 'cron_secret';
  select value into v_key from private.app_settings where key = 'service_role_key';
  if v_url is null or v_secret is null or v_key is null then
    raise notice 'daily marketing not configured: missing private.app_settings keys';
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || '/run-daily-marketing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key,
      'x-cron-secret', v_secret
    ),
    body := jsonb_build_object('source', 'pg_cron', 'dryRun', false)
  );
end;
$$;

revoke all on function public.invoke_daily_marketing() from public, anon, authenticated;

-- Schedule the job to run daily at 09:00 UTC. The job calls the helper above.
-- Make sure you have inserted the 3 keys into private.app_settings first (see README).
do $$
begin
  if exists (select 1 from cron.job where jobname = 'daily-marketing-run') then
    perform cron.unschedule('daily-marketing-run');
  end if;
  perform cron.schedule('daily-marketing-run', '0 9 * * *', 'select public.invoke_daily_marketing();');
exception when others then
  raise notice 'Could not schedule cron job (pg_cron may need setup): %', sqlerrm;
end;
$$;
