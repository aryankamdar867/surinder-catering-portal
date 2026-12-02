-- =============================================================================
-- Surinder Caterers – let people mark their own notifications as unread again
--
-- Replaces the body of the trigger function from 20261127090000_notifications.sql.
-- Only one rule changes: an API user may now clear read_at (mark as unread). The time
-- is still always the server's now(), and an existing read time still can't be moved.
-- RLS and grants are unchanged: users can only update read_at on their own rows.
-- Safe to re-run.
-- =============================================================================

create or replace function public.notifications_guard_read_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and new.read_at is not null then
    -- Already read: keep the original time. Newly read: server time only.
    new.read_at := coalesce(old.read_at, now());
  end if;
  return new;
end;
$$;

revoke execute on function public.notifications_guard_read_at() from public, anon, authenticated;
