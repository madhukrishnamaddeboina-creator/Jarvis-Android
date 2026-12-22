-- 002_content_model.sql
-- Content model + generation/scoring foundation (Steps 4-5).
-- Run after 001_harden.sql.

begin;

create extension if not exists pgcrypto;

-- ---------- marketing_assets ----------
create table if not exists public.marketing_assets (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  format text not null check (format in ('text','image','video')),
  channel text not null,
  parent_id uuid references public.marketing_assets(id) on delete set null,
  revision int not null default 1 check (revision >= 1 and revision <= 10),
  state text not null default 'draft'
    check (state in ('draft','scoring','revising','approved','published','rejected','failed')),
  body text,                    -- text copy, or generation prompt for media
  storage_path text,            -- image/video object path in storage bucket
  poster_path text,             -- video thumbnail path
  score numeric(4,2),
  rubric jsonb,                 -- per-criterion scores + reasons
  critique text,
  provider text,
  model text,
  cost_cents int not null default 0 check (cost_cents >= 0),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists marketing_assets_item_format_created_idx
  on public.marketing_assets(item_id, format, created_at desc);
create index if not exists marketing_assets_user_created_idx
  on public.marketing_assets(user_id, created_at desc);
create index if not exists marketing_assets_state_idx
  on public.marketing_assets(state);

alter table public.marketing_assets enable row level security;

drop policy if exists "marketing_assets_admin_select" on public.marketing_assets;
drop policy if exists "marketing_assets_admin_insert" on public.marketing_assets;
drop policy if exists "marketing_assets_admin_update" on public.marketing_assets;
drop policy if exists "marketing_assets_admin_delete" on public.marketing_assets;

create policy "marketing_assets_admin_select" on public.marketing_assets
  for select to authenticated using (public.is_admin() and user_id = auth.uid());
create policy "marketing_assets_admin_insert" on public.marketing_assets
  for insert to authenticated with check (public.is_admin() and user_id = auth.uid());
create policy "marketing_assets_admin_update" on public.marketing_assets
  for update to authenticated using (public.is_admin() and user_id = auth.uid()) with check (public.is_admin() and user_id = auth.uid());
create policy "marketing_assets_admin_delete" on public.marketing_assets
  for delete to authenticated using (public.is_admin() and user_id = auth.uid());

revoke all on public.marketing_assets from anon, authenticated;
grant select, insert, update, delete on public.marketing_assets to authenticated;
grant all on public.marketing_assets to service_role;

-- Add asset_id to marketing_logs for traceability.
alter table public.marketing_logs
  add column if not exists asset_id uuid references public.marketing_assets(id) on delete set null;
create index if not exists marketing_logs_asset_id_idx on public.marketing_logs(asset_id);

-- ---------- channel_specs (per-channel constraints) ----------
create table if not exists public.channel_specs (
  channel text primary key,
  max_chars int not null,
  max_hashtags int not null default 5,
  link_allowed boolean not null default true,
  tone text not null default 'clear, helpful, non-spammy',
  updated_at timestamptz not null default now()
);

insert into public.channel_specs (channel, max_chars, max_hashtags, link_allowed, tone) values
  ('telegram', 1024, 5, true, 'direct, warm, concise'),
  ('discord', 2000, 5, true, 'conversational, clear'),
  ('bluesky', 300, 4, true, 'punchy, human, no hashtag spam'),
  ('mastodon', 500, 5, true, 'friendly, thoughtful'),
  ('instagram', 2200, 12, true, 'visual-first caption, hooky first line'),
  ('webhook', 2000, 5, true, 'neutral, informative')
on conflict (channel) do update set
  max_chars = excluded.max_chars,
  max_hashtags = excluded.max_hashtags,
  link_allowed = excluded.link_allowed,
  tone = excluded.tone,
  updated_at = now();

alter table public.channel_specs enable row level security;
drop policy if exists "channel_specs_admin_select" on public.channel_specs;
drop policy if exists "channel_specs_admin_write" on public.channel_specs;
create policy "channel_specs_admin_select" on public.channel_specs for select to authenticated using (public.is_admin());
create policy "channel_specs_admin_write" on public.channel_specs for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.channel_specs from anon, authenticated;
grant select, insert, update, delete on public.channel_specs to authenticated;
grant all on public.channel_specs to service_role;

-- ---------- rubric_config ----------
create table if not exists public.rubric_config (
  id text primary key default 'default',
  weights jsonb not null,
  threshold numeric(4,2) not null default 80,
  max_revisions int not null default 3,
  media_max_revisions int not null default 2,
  updated_at timestamptz not null default now()
);

insert into public.rubric_config (id, weights, threshold, max_revisions, media_max_revisions)
values (
  'default',
  '{
    "hook_strength": 25,
    "accuracy": 20,
    "channel_fit": 20,
    "voice_match": 15,
    "distinctiveness": 10,
    "cta_clarity": 10
  }'::jsonb,
  80,
  3,
  2
)
on conflict (id) do nothing;

alter table public.rubric_config enable row level security;
drop policy if exists "rubric_config_admin_select" on public.rubric_config;
drop policy if exists "rubric_config_admin_write" on public.rubric_config;
create policy "rubric_config_admin_select" on public.rubric_config for select to authenticated using (public.is_admin());
create policy "rubric_config_admin_write" on public.rubric_config for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.rubric_config from anon, authenticated;
grant select, insert, update, delete on public.rubric_config to authenticated;
grant all on public.rubric_config to service_role;

-- ---------- brand_voice (simple single-row config) ----------
create table if not exists public.brand_voice (
  id text primary key default 'default',
  voice text not null default 'Clear, confident, practical, and human. No hype, no fake urgency, no exaggerated claims.',
  forbidden text[] not null default array['guaranteed','limited time','act now','revolutionary','secret','get rich'],
  updated_at timestamptz not null default now()
);

insert into public.brand_voice (id) values ('default') on conflict (id) do nothing;

alter table public.brand_voice enable row level security;
drop policy if exists "brand_voice_admin_select" on public.brand_voice;
drop policy if exists "brand_voice_admin_write" on public.brand_voice;
create policy "brand_voice_admin_select" on public.brand_voice for select to authenticated using (public.is_admin());
create policy "brand_voice_admin_write" on public.brand_voice for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.brand_voice from anon, authenticated;
grant select, insert, update, delete on public.brand_voice to authenticated;
grant all on public.brand_voice to service_role;

commit;
