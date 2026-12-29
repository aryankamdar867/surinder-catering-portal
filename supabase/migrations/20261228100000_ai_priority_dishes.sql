-- =============================================================================
-- Surinder Caterers – AI Priority Dishes (admin portal → public AI Menu Planner)
-- Admins mark dishes the AI Menu Planner should favour when they genuinely suit an event
-- (to use available stock and reduce wastage). Priority is a gentle preference only: the
-- planner applies it AFTER its dietary, allergy, food-preference, package and availability
-- screening, so it can never bring in a dish those rules exclude.
--   * Internal: admins only can read or change it. Customers, salespeople and anonymous
--     visitors have no access; get_public_catalogue() does not expose it. The planner API
--     reads it with the service role.
--   * A row per dish; `is_active` switches priority off without losing the selection.
--     Deleting a dish removes its row.
--   * Every change is written to audit_log.
-- Additive only: nothing existing is changed.
-- Rollback: supabase/rollbacks/20261228100000_ai_priority_dishes.down.sql
-- Safe to re-run.
-- =============================================================================

create table if not exists public.ai_priority_dishes (
  dish_id     uuid primary key references public.dishes (id) on delete cascade,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id) on delete set null default auth.uid()
);
create index if not exists ai_priority_dishes_active_idx on public.ai_priority_dishes (dish_id) where is_active;

-- Who changed it last, and when.
create or replace function public.ai_priority_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

drop trigger if exists ai_priority_dishes_touch on public.ai_priority_dishes;
create trigger ai_priority_dishes_touch before insert or update on public.ai_priority_dishes
  for each row execute function public.ai_priority_touch();

create or replace function public.ai_priority_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dish uuid := coalesce(new.dish_id, old.dish_id);
begin
  if tg_op = 'UPDATE' and old.is_active is not distinct from new.is_active then
    return null;
  end if;
  perform public.write_audit(
    'ai_priority.' || lower(tg_op), 'ai_priority_dishes', v_dish::text,
    case when tg_op <> 'INSERT' then jsonb_build_object('is_active', old.is_active) end,
    case when tg_op <> 'DELETE' then jsonb_build_object('is_active', new.is_active) end,
    jsonb_build_object('dish', (select d.name from public.dishes d where d.id = v_dish)));
  return null;
end;
$$;

drop trigger if exists ai_priority_dishes_audit on public.ai_priority_dishes;
create trigger ai_priority_dishes_audit after insert or update or delete on public.ai_priority_dishes
  for each row execute function public.ai_priority_audit();

-- RLS: admins only, for reading too. Nothing for anon.
alter table public.ai_priority_dishes enable row level security;
revoke all on public.ai_priority_dishes from public, anon, authenticated;
grant select, insert, update, delete on public.ai_priority_dishes to authenticated;

drop policy if exists "ai_priority_dishes: admin read" on public.ai_priority_dishes;
drop policy if exists "ai_priority_dishes: admin insert" on public.ai_priority_dishes;
drop policy if exists "ai_priority_dishes: admin update" on public.ai_priority_dishes;
drop policy if exists "ai_priority_dishes: admin delete" on public.ai_priority_dishes;
drop policy if exists "deny deactivated users" on public.ai_priority_dishes;

create policy "ai_priority_dishes: admin read" on public.ai_priority_dishes for select to authenticated
  using ((select public.is_admin()));
create policy "ai_priority_dishes: admin insert" on public.ai_priority_dishes for insert to authenticated
  with check ((select public.is_admin()));
create policy "ai_priority_dishes: admin update" on public.ai_priority_dishes for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "ai_priority_dishes: admin delete" on public.ai_priority_dishes for delete to authenticated
  using ((select public.is_admin()));
create policy "deny deactivated users" on public.ai_priority_dishes as restrictive for all to authenticated
  using ((select public.is_not_deactivated())) with check ((select public.is_not_deactivated()));

revoke execute on function public.ai_priority_audit() from public, anon, authenticated;
revoke execute on function public.ai_priority_touch() from public, anon, authenticated;

notify pgrst, 'reload schema';
