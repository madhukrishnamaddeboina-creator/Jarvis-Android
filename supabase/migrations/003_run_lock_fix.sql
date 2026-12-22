-- The old advisory lock belonged to one pooled database session, so the release call
-- could land on another session and leave the lock held. Use an expiring row instead.
begin;
create schema if not exists private;
create table if not exists private.run_locks (
  name text primary key,
  locked_at timestamptz not null default now()
);

create or replace function public.try_marketing_run_lock()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into private.run_locks as l (name) values ('daily_marketing_run')
  on conflict (name) do update set locked_at = now()
    where l.locked_at < now() - interval '15 minutes';
  return found;
end;
$$;

create or replace function public.release_marketing_run_lock()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  delete from private.run_locks where name = 'daily_marketing_run';
  return found;
end;
$$;

revoke all on function public.try_marketing_run_lock() from public, anon, authenticated;
revoke all on function public.release_marketing_run_lock() from public, anon, authenticated;
grant execute on function public.try_marketing_run_lock() to service_role;
grant execute on function public.release_marketing_run_lock() to service_role;
commit;
