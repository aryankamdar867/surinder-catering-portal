-- =============================================================================
-- Surinder Caterers – rate limit for the AI Menu Planner on the public enquiry form
-- /api/public-menu-plan is reachable without login, so every call is claimed here first:
--   * per visitor (salted hash of the IP, never the raw IP): 4 per 10 minutes, 15 per day;
--   * across all visitors: 600 per day, a cost ceiling against distributed abuse.
-- Claimed BEFORE the AI is asked, in its own call, so failed or invalid plans still count.
-- Executable by the service role only; anonymous users have no access to the table.
-- Additive only: nothing existing is changed.
-- Rollback: supabase/rollbacks/20261228090000_public_menu_planner_rate_limit.down.sql
-- Safe to re-run.
-- =============================================================================

create table if not exists public.public_menu_plan_attempts (
  id          bigint generated always as identity primary key,
  client_key  text not null check (char_length(client_key) between 16 and 128),  -- salted hash, never the raw IP
  allowed     boolean not null,
  created_at  timestamptz not null default now()
);
create index if not exists public_menu_plan_attempts_key_idx on public.public_menu_plan_attempts (client_key, created_at desc);
create index if not exists public_menu_plan_attempts_time_idx on public.public_menu_plan_attempts (created_at desc);

alter table public.public_menu_plan_attempts enable row level security;
revoke all on public.public_menu_plan_attempts from public, anon, authenticated;
-- No policies: only the SECURITY DEFINER function below and the service role touch it.

create or replace function public.claim_public_menu_plan_slot(p_client_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent integer;
  daily  integer;
  global integer;
begin
  if p_client_key is null or char_length(p_client_key) not between 16 and 128 then
    raise exception 'Missing client key.' using errcode = '22023';
  end if;
  -- Serialise per visitor so parallel requests can't slip through together.
  perform pg_advisory_xact_lock(hashtext('public_menu_plan:' || p_client_key));

  select count(*) filter (where created_at > now() - interval '10 minutes'),
         count(*) filter (where created_at > now() - interval '1 day')
    into recent, daily
    from public.public_menu_plan_attempts
   where client_key = p_client_key and allowed;
  select count(*) into global
    from public.public_menu_plan_attempts
   where allowed and created_at > now() - interval '1 day';

  if recent >= 4 or daily >= 15 or global >= 600 then
    insert into public.public_menu_plan_attempts (client_key, allowed) values (p_client_key, false);
    return jsonb_build_object('allowed', false, 'reason', case when global >= 600 then 'global' else 'visitor' end);
  end if;

  insert into public.public_menu_plan_attempts (client_key, allowed) values (p_client_key, true);
  -- Rows are only needed for the windows above.
  delete from public.public_menu_plan_attempts where created_at < now() - interval '2 days';
  return jsonb_build_object('allowed', true);
end;
$$;

revoke execute on function public.claim_public_menu_plan_slot(text) from public, anon, authenticated;
grant execute on function public.claim_public_menu_plan_slot(text) to service_role;

notify pgrst, 'reload schema';
