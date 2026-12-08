-- =============================================================================
-- Surinder Caterers – quotation emails (Resend)
--
-- When the owner sends a quotation, /api/quotation-email also emails the PDF to the
-- customer's registered address (profiles.email). This file only adds the log:
--
-- * quotation_emails: one row per sent quotation VERSION (unique), with the delivery
--   status, the Resend message id, attempts and the last error. Owner can read it;
--   nobody can write it directly.
-- * begin_quotation_email(): owner only. Locks the row for the current sent version and
--   decides whether a send may start. A version already emailed is never emailed again,
--   and a send in progress (< 2 minutes old) blocks a second one. Returns the recipient
--   and the Resend idempotency key to use.
-- * finish_quotation_email(): owner only. Records the outcome of that attempt.
-- * Test addresses ending in @example.com are never emailed: the API records them as
--   'skipped' without contacting Resend (E2E test accounts use them).
--
-- send_quotation() and portal delivery are NOT changed: an email failure can't undo a send.
-- Safe to re-run.
-- =============================================================================

create table if not exists public.quotation_emails (
  id                 uuid primary key default gen_random_uuid(),
  quotation_id       uuid not null references public.quotations (id) on delete cascade,
  version_id         uuid not null unique references public.quotation_versions (id) on delete cascade,
  recipient_email    text not null,
  status             text not null,
  resend_message_id  text,
  -- Bumped only after a definite failure, so a retry after a timeout reuses the same key
  -- and Resend drops the duplicate if the first request actually got through.
  key_generation     integer not null default 1,
  attempts           integer not null default 0,
  last_error         text check (char_length(last_error) <= 500),
  requested_by       uuid references public.profiles (id) on delete set null,
  sent_at            timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 'skipped': a test address (@example.com) – nothing was sent. Re-adding the check keeps
-- this file safe to re-run over an earlier copy that lacked 'skipped'.
alter table public.quotation_emails drop constraint if exists quotation_emails_status_check;
alter table public.quotation_emails add constraint quotation_emails_status_check
  check (status in ('sending', 'sent', 'failed', 'skipped'));

create index if not exists quotation_emails_quotation_idx on public.quotation_emails (quotation_id);

drop trigger if exists quotation_emails_set_updated_at on public.quotation_emails;
create trigger quotation_emails_set_updated_at
  before update on public.quotation_emails
  for each row execute function public.set_updated_at();

alter table public.quotation_emails enable row level security;
revoke insert, update, delete on public.quotation_emails from authenticated, anon;
grant select on public.quotation_emails to authenticated;

drop policy if exists "quotation_emails: admin read" on public.quotation_emails;
create policy "quotation_emails: admin read"
  on public.quotation_emails for select to authenticated
  using ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- begin_quotation_email(quotation) → jsonb
--   action: 'send' | 'already_sent' | 'in_progress'
-- -----------------------------------------------------------------------------
create or replace function public.begin_quotation_email(p_quotation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  q     record;
  v     record;
  em    text;
  rec   public.quotation_emails;
begin
  if not public.is_admin() then
    raise exception 'Only the owner can email quotations.' using errcode = '42501';
  end if;

  select * into q from public.quotations where id = p_quotation_id;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  if q.status not in ('sent', 'accepted') or q.current_version_id is null then
    raise exception 'Only a sent quotation can be emailed.' using errcode = '22023';
  end if;
  select * into v from public.quotation_versions where id = q.current_version_id;
  if v.status <> 'sent' then
    raise exception 'Only a sent quotation can be emailed.' using errcode = '22023';
  end if;

  select nullif(btrim(p.email), '') into em from public.profiles p where p.id = q.customer_id;
  if em is null then
    raise exception 'The customer has no registered email address.' using errcode = '22023';
  end if;

  insert into public.quotation_emails (quotation_id, version_id, recipient_email, status, requested_by)
  values (q.id, v.id, em, 'failed', auth.uid())
  on conflict (version_id) do nothing;

  select * into rec from public.quotation_emails where version_id = v.id for update;

  if rec.status = 'sent' then
    return jsonb_build_object('action', 'already_sent', 'version_id', v.id, 'recipient', rec.recipient_email,
                              'message_id', rec.resend_message_id, 'sent_at', rec.sent_at);
  end if;
  if rec.status = 'sending' and rec.updated_at > now() - interval '2 minutes' then
    return jsonb_build_object('action', 'in_progress', 'version_id', v.id, 'recipient', rec.recipient_email);
  end if;

  update public.quotation_emails
     set status = 'sending', attempts = attempts + 1, recipient_email = em, requested_by = auth.uid(),
         last_error = null
   where id = rec.id
   returning * into rec;

  return jsonb_build_object(
    'action', 'send',
    'version_id', v.id,
    'recipient', rec.recipient_email,
    'idempotency_key', 'quotation-email/' || v.id || '/' || rec.key_generation
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- finish_quotation_email(version, status, message id, error, definite_failure)
--   p_definite_failure: Resend refused the request, so it certainly wasn't sent and the
--   next retry needs a fresh idempotency key. False for timeouts/5xx (outcome unknown).
-- -----------------------------------------------------------------------------
create or replace function public.finish_quotation_email(p_version_id uuid, p_status text, p_message_id text default null,
                                                        p_error text default null, p_definite_failure boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the owner can email quotations.' using errcode = '42501';
  end if;
  if p_status not in ('sent', 'failed', 'skipped') then
    raise exception 'Invalid email status.' using errcode = '22023';
  end if;

  update public.quotation_emails
     set status = p_status,
         resend_message_id = case when p_status = 'sent' then left(p_message_id, 200) else resend_message_id end,
         sent_at = case when p_status = 'sent' then now() else sent_at end,
         last_error = case when p_status = 'failed' then left(coalesce(p_error, 'Unknown error'), 500) end,
         key_generation = key_generation + case when p_status = 'failed' and p_definite_failure then 1 else 0 end
   where version_id = p_version_id
     and status = 'sending';  -- never overwrite a recorded success
end;
$$;

revoke execute on function public.begin_quotation_email(uuid) from public, anon;
revoke execute on function public.finish_quotation_email(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.begin_quotation_email(uuid) to authenticated;
grant execute on function public.finish_quotation_email(uuid, text, text, text, boolean) to authenticated;

notify pgrst, 'reload schema';
