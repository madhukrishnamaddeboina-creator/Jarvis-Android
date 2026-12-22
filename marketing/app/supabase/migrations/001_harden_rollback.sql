-- 001_harden_rollback.sql
-- Rollback for 001_harden.sql. Use only if you need to revert the hardening.
-- Review before running.

begin;

-- Drop hardened policies
drop policy if exists "items_public_read_active" on public.items;
drop policy if exists "items_admin_select" on public.items;
drop policy if exists "items_admin_insert" on public.items;
drop policy if exists "items_admin_update" on public.items;
drop policy if exists "items_admin_delete" on public.items;

drop policy if exists "channel_configs_admin_select" on public.channel_configs;
drop policy if exists "channel_configs_admin_insert" on public.channel_configs;
drop policy if exists "channel_configs_admin_update" on public.channel_configs;
drop policy if exists "channel_configs_admin_delete" on public.channel_configs;

drop policy if exists "marketing_logs_admin_select" on public.marketing_logs;
drop policy if exists "marketing_logs_admin_insert" on public.marketing_logs;
drop policy if exists "marketing_logs_admin_update" on public.marketing_logs;
drop policy if exists "marketing_logs_admin_delete" on public.marketing_logs;

drop policy if exists "daily_digests_admin_select" on public.daily_digests;
drop policy if exists "daily_digests_admin_insert" on public.daily_digests;
drop policy if exists "daily_digests_admin_update" on public.daily_digests;
drop policy if exists "daily_digests_admin_delete" on public.daily_digests;

-- Restore original-ish policies (owner-based, as before hardening)
create policy "Public read active items" on public.items
  for select using (status = 'active');

create policy "Owner read all items" on public.items
  for select to authenticated using (auth.uid() = user_id);

create policy "Owner insert items" on public.items
  for insert to authenticated with check (auth.uid() = user_id);

create policy "Owner update items" on public.items
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Owner delete items" on public.items
  for delete to authenticated using (auth.uid() = user_id);

create policy "Owner manage channel_configs" on public.channel_configs
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Owner read marketing_logs" on public.marketing_logs
  for select to authenticated using (
    item_id is null or exists (select 1 from public.items i where i.id = marketing_logs.item_id and i.user_id = auth.uid())
  );

create policy "Owner insert marketing_logs" on public.marketing_logs
  for insert to authenticated with check (
    item_id is null or exists (select 1 from public.items i where i.id = marketing_logs.item_id and i.user_id = auth.uid())
  );

create policy "Owner read daily_digests" on public.daily_digests
  for select to authenticated using (auth.uid() = user_id);

create policy "Owner insert daily_digests" on public.daily_digests
  for insert to authenticated with check (auth.uid() = user_id);

-- Restore broad grants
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

-- NOTE: constraints added by 001_harden.sql (url/price/currency/slug unique) are kept intentionally.
-- NOTE: storage bucket limits/policies are kept intentionally.
-- NOTE: admins table and is_admin() are kept intentionally.

commit;
