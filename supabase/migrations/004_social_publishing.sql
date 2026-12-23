-- 004: paintings, sketches, short films, video upload and auto-posting to
-- Instagram, Facebook Page and YouTube.
alter type public.item_type add value if not exists 'painting';
alter type public.item_type add value if not exists 'sketch';
alter type public.item_type add value if not exists 'short_film';
alter type public.channel_name add value if not exists 'facebook';
alter type public.channel_name add value if not exists 'youtube';

alter table public.items add column if not exists video_url text;
do $$ begin
  alter table public.items add constraint items_video_url_http_check
    check (video_url is null or video_url ~* '^https?://');
exception when duplicate_object then null; end $$;
grant select (video_url) on public.items to anon, authenticated;
grant insert (video_url), update (video_url) on public.items to authenticated;

-- 50 MB is the largest file the Supabase free plan accepts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', true, 52428800, array['video/mp4','video/quicktime'])
on conflict (id) do update set public = true, file_size_limit = 52428800,
  allowed_mime_types = array['video/mp4','video/quicktime'];

drop policy if exists "videos_public_read" on storage.objects;
create policy "videos_public_read" on storage.objects for select using (bucket_id = 'videos');
drop policy if exists "videos_admin_insert_own_folder" on storage.objects;
create policy "videos_admin_insert_own_folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'videos' and public.is_admin() and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "videos_admin_delete_own_folder" on storage.objects;
create policy "videos_admin_delete_own_folder" on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and public.is_admin() and (storage.foldername(name))[1] = auth.uid()::text);

-- Daily run, ten minutes after the text channels.
create or replace function public.invoke_social_publish()
returns void language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text; v_key text;
begin
  select value into v_url from private.app_settings where key = 'project_functions_base_url';
  select value into v_secret from private.app_settings where key = 'cron_secret';
  select value into v_key from private.app_settings where key = 'service_role_key';
  if v_url is null or v_secret is null or v_key is null then return; end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || '/publish-social',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key, 'x-cron-secret', v_secret),
    body := jsonb_build_object('source', 'pg_cron', 'dryRun', false),
    timeout_milliseconds := 150000);
end; $$;
revoke all on function public.invoke_social_publish() from public, anon, authenticated;
select cron.schedule('daily-social-publish', '10 9 * * *', 'select public.invoke_social_publish();');
