-- 001_harden.sql
-- Hardening migration for Marketing Hub.
-- Safe to run on the existing project after reviewing.
-- Run in Supabase SQL Editor (or via supabase db push).
--
-- IMPORTANT MANUAL STEP (not SQL): in Supabase Auth settings set
--   disable_signup = true
-- once the owner account exists and is confirmed.

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1) Admin role source of truth
-- ---------------------------------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

-- An authenticated user may only see their own admin row (used by the client admin check).
drop policy if exists "admins_select_own" on public.admins;
create policy "admins_select_own" on public.admins
  for select to authenticated
  using (user_id = auth.uid());

-- No insert/update/delete policies for anon/authenticated: only service_role / SQL editor manages admins.

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins a where a.user_id = auth.uid()
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- Bootstrap the owner admin (idempotent). Adjust email if needed.
insert into public.admins (user_id)
select id from auth.users where email = 'YOUR_OWNER_EMAIL'
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------
-- 2) Items: constraints + safe public surface
-- ---------------------------------------------------------------------------
-- Ensure external_url is http(s) only.
do $$ begin
  alter table public.items
    add constraint items_external_url_http_check
    check (external_url ~* '^https?://');
exception when duplicate_object then null; end $$;

-- Ensure cover_url is http(s) when present.
do $$ begin
  alter table public.items
    add constraint items_cover_url_http_check
    check (cover_url is null or cover_url ~* '^https?://');
exception when duplicate_object then null; end $$;

-- Price must be non-negative.
do $$ begin
  alter table public.items
    add constraint items_price_non_negative_check
    check (price is null or price >= 0);
exception when duplicate_object then null; end $$;

-- Currency allowlist.
do $$ begin
  alter table public.items
    add constraint items_currency_check
    check (currency in ('USD','EUR','GBP','INR','AUD','CAD'));
exception when duplicate_object then null; end $$;

-- Slug must be unique globally (public routing uses /i/:slug).
-- First resolve any existing duplicates by suffixing -2, -3, ...
with dups as (
  select id, slug, row_number() over (partition by slug order by created_at, id) as rn
  from public.items
)
update public.items i
set slug = i.slug || '-' || dups.rn::text
from dups
where i.id = dups.id and dups.rn > 1;

-- The old unique was (user_id, slug). Replace with global slug uniqueness.
do $$ begin
  alter table public.items drop constraint if exists items_slug_unique;
exception when undefined_object then null; end $$;
do $$ begin
  alter table public.items drop constraint if exists items_user_slug_unique;
exception when undefined_object then null; end $$;
drop index if exists public.items_slug_unique; -- leftover index name, if any
drop index if exists public.items_user_slug_unique;
do $$ begin
  alter table public.items add constraint items_slug_unique unique (slug);
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 3) RLS: admin-only writes, safe reads
-- ---------------------------------------------------------------------------
alter table public.items enable row level security;
alter table public.channel_configs enable row level security;
alter table public.marketing_logs enable row level security;
alter table public.daily_digests enable row level security;

-- ITEMS
drop policy if exists "Public read active items" on public.items;
drop policy if exists "Owner read all items" on public.items;
drop policy if exists "Owner insert items" on public.items;
drop policy if exists "Owner update items" on public.items;
drop policy if exists "Owner delete items" on public.items;
drop policy if exists "items_public_read_active" on public.items;
drop policy if exists "items_admin_select" on public.items;
drop policy if exists "items_admin_insert" on public.items;
drop policy if exists "items_admin_update" on public.items;
drop policy if exists "items_admin_delete" on public.items;

-- Public storefront may read active items only.
create policy "items_public_read_active" on public.items
  for select to anon, authenticated
  using (status = 'active');

-- Admin may read all items (including paused).
create policy "items_admin_select" on public.items
  for select to authenticated
  using (public.is_admin());

create policy "items_admin_insert" on public.items
  for insert to authenticated
  with check (public.is_admin() and user_id = auth.uid());

create policy "items_admin_update" on public.items
  for update to authenticated
  using (public.is_admin() and user_id = auth.uid())
  with check (public.is_admin() and user_id = auth.uid());

create policy "items_admin_delete" on public.items
  for delete to authenticated
  using (public.is_admin() and user_id = auth.uid());

-- CHANNEL_CONFIGS (contain secrets) - admin only, no anon/authenticated reads.
drop policy if exists "Owner manage channel_configs" on public.channel_configs;
drop policy if exists "channel_configs_admin_select" on public.channel_configs;
drop policy if exists "channel_configs_admin_insert" on public.channel_configs;
drop policy if exists "channel_configs_admin_update" on public.channel_configs;
drop policy if exists "channel_configs_admin_delete" on public.channel_configs;

create policy "channel_configs_admin_select" on public.channel_configs
  for select to authenticated
  using (public.is_admin() and user_id = auth.uid());

create policy "channel_configs_admin_insert" on public.channel_configs
  for insert to authenticated
  with check (public.is_admin() and user_id = auth.uid());

create policy "channel_configs_admin_update" on public.channel_configs
  for update to authenticated
  using (public.is_admin() and user_id = auth.uid())
  with check (public.is_admin() and user_id = auth.uid());

create policy "channel_configs_admin_delete" on public.channel_configs
  for delete to authenticated
  using (public.is_admin() and user_id = auth.uid());

-- MARKETING_LOGS - admin only.
drop policy if exists "Owner read marketing_logs" on public.marketing_logs;
drop policy if exists "Owner insert marketing_logs" on public.marketing_logs;
drop policy if exists "marketing_logs_admin_select" on public.marketing_logs;
drop policy if exists "marketing_logs_admin_insert" on public.marketing_logs;
drop policy if exists "marketing_logs_admin_update" on public.marketing_logs;
drop policy if exists "marketing_logs_admin_delete" on public.marketing_logs;

create policy "marketing_logs_admin_select" on public.marketing_logs
  for select to authenticated
  using (public.is_admin());

create policy "marketing_logs_admin_insert" on public.marketing_logs
  for insert to authenticated
  with check (public.is_admin());

create policy "marketing_logs_admin_update" on public.marketing_logs
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "marketing_logs_admin_delete" on public.marketing_logs
  for delete to authenticated
  using (public.is_admin());

-- DAILY_DIGESTS - admin only.
drop policy if exists "Owner read daily_digests" on public.daily_digests;
drop policy if exists "Owner insert daily_digests" on public.daily_digests;
drop policy if exists "daily_digests_admin_select" on public.daily_digests;
drop policy if exists "daily_digests_admin_insert" on public.daily_digests;
drop policy if exists "daily_digests_admin_update" on public.daily_digests;
drop policy if exists "daily_digests_admin_delete" on public.daily_digests;

create policy "daily_digests_admin_select" on public.daily_digests
  for select to authenticated
  using (public.is_admin() and user_id = auth.uid());

create policy "daily_digests_admin_insert" on public.daily_digests
  for insert to authenticated
  with check (public.is_admin() and user_id = auth.uid());

create policy "daily_digests_admin_update" on public.daily_digests
  for update to authenticated
  using (public.is_admin() and user_id = auth.uid())
  with check (public.is_admin() and user_id = auth.uid());

create policy "daily_digests_admin_delete" on public.daily_digests
  for delete to authenticated
  using (public.is_admin() and user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 4) Grants: tighten column-level access
-- ---------------------------------------------------------------------------
revoke all on public.items from anon, authenticated;
revoke all on public.channel_configs from anon, authenticated;
revoke all on public.marketing_logs from anon, authenticated;
revoke all on public.daily_digests from anon, authenticated;
revoke all on public.admins from anon, authenticated;

-- Public storefront: only safe columns, no user_id.
grant select (id, type, title, slug, description, price, currency, external_url, cover_url, tags, status, last_promoted_at, created_at, updated_at)
  on public.items to anon, authenticated;

-- Admin writes still go through RLS; grant needed for PostgREST.
grant insert (user_id, type, title, slug, description, price, currency, external_url, cover_url, tags, status, last_promoted_at)
  on public.items to authenticated;
grant update (type, title, slug, description, price, currency, external_url, cover_url, tags, status, last_promoted_at)
  on public.items to authenticated;
grant delete on public.items to authenticated;

grant select, insert, update, delete on public.channel_configs to authenticated;
grant select, insert, update, delete on public.marketing_logs to authenticated;
grant select, insert, update, delete on public.daily_digests to authenticated;
grant select (user_id, created_at) on public.admins to authenticated;

-- service_role keeps full access for edge functions / cron.
grant all on public.items to service_role;
grant all on public.channel_configs to service_role;
grant all on public.marketing_logs to service_role;
grant all on public.daily_digests to service_role;
grant all on public.admins to service_role;

-- ---------------------------------------------------------------------------
-- 5) Storage: harden covers bucket
-- ---------------------------------------------------------------------------
-- Ensure bucket exists with size/mime limits.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'covers',
  'covers',
  true,
  5242880, -- 5 MB
  array['image/jpeg','image/png','image/webp','image/avif']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif'];

-- Storage policies for covers bucket (owner folder only).
drop policy if exists "Public read covers" on storage.objects;
drop policy if exists "Owner upload covers" on storage.objects;
drop policy if exists "Owner update covers" on storage.objects;
drop policy if exists "Owner delete covers" on storage.objects;
drop policy if exists "covers_public_read" on storage.objects;
drop policy if exists "covers_admin_insert_own_folder" on storage.objects;
drop policy if exists "covers_admin_update_own_folder" on storage.objects;
drop policy if exists "covers_admin_delete_own_folder" on storage.objects;

create policy "covers_public_read" on storage.objects
  for select
  using (bucket_id = 'covers');

create policy "covers_admin_insert_own_folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'covers'
    and public.is_admin()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "covers_admin_update_own_folder" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'covers'
    and public.is_admin()
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'covers'
    and public.is_admin()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "covers_admin_delete_own_folder" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'covers'
    and public.is_admin()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- 6) Safety helpers
-- ---------------------------------------------------------------------------
-- Ensure updated_at trigger exists (idempotent).
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Advisory lock helpers for marketing runs (used by Edge Function via RPC).
create or replace function public.try_marketing_run_lock()
returns boolean
language sql
security definer
set search_path = public
as $$
  select pg_try_advisory_lock(hashtext('daily_marketing_run'));
$$;

create or replace function public.release_marketing_run_lock()
returns boolean
language sql
security definer
set search_path = public
as $$
  select pg_advisory_unlock(hashtext('daily_marketing_run'));
$$;

revoke all on function public.try_marketing_run_lock() from public, anon, authenticated;
revoke all on function public.release_marketing_run_lock() from public, anon, authenticated;
grant execute on function public.try_marketing_run_lock() to service_role;
grant execute on function public.release_marketing_run_lock() to service_role;

commit;
