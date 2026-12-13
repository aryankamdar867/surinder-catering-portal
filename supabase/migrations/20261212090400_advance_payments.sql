-- =============================================================================
-- Surinder Caterers – manual advance payments (upgrade Phase 9)
--
-- No payment gateway. The admin records payments received (cash, UPI, bank transfer …).
-- * advance_payments: amount, date, method, reference, notes, recorded_by / recorded_at.
--   Rows are never edited or deleted: a mistake is voided (with a reason) and re-entered.
-- * record_advance_payment(): active admin only; the event must have an approved quotation
--   that was sent (or accepted); the total of active payments may never exceed that
--   quotation's total, so the balance can't go negative.
-- * event_payment_summary (security_invoker view, so RLS applies): quotation total, paid,
--   outstanding balance per event.
-- * Salespersons can READ the payments of their assigned events; nobody but the admin writes.
-- * Every record / void is audited.
-- Rollback: supabase/rollbacks/20261212090400_advance_payments.down.sql
-- Safe to re-run.
-- =============================================================================

create table if not exists public.advance_payments (
  id            uuid primary key default gen_random_uuid(),
  enquiry_id    uuid not null references public.enquiries (id) on delete restrict,
  quotation_id  uuid not null references public.quotations (id) on delete restrict,
  amount        numeric(12, 2) not null check (amount > 0 and amount < 10000000000),
  paid_on       date not null,
  method        text not null check (method in ('cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other')),
  reference     text check (char_length(reference) <= 100),
  notes         text check (char_length(notes) <= 500),
  recorded_by   uuid references public.profiles (id) on delete set null,
  recorded_at   timestamptz not null default now(),
  voided_at     timestamptz,
  voided_by     uuid references public.profiles (id) on delete set null,
  void_reason   text check (char_length(void_reason) <= 500),
  check ((voided_at is null) = (void_reason is null))
);
create index if not exists advance_payments_enquiry_idx on public.advance_payments (enquiry_id, paid_on);

-- Only a void may change a row, once.
create or replace function public.advance_payments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Payments can''t be deleted. Void the payment instead.' using errcode = '42501';
  end if;
  if old.voided_at is not null
     or (to_jsonb(new) - array['voided_at', 'voided_by', 'void_reason']) <> (to_jsonb(old) - array['voided_at', 'voided_by', 'void_reason']) then
    raise exception 'Payments can''t be changed. Void it and record it again.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists advance_payments_guard on public.advance_payments;
create trigger advance_payments_guard before update or delete on public.advance_payments
  for each row execute function public.advance_payments_guard();

-- The approved quotation total an event's payments count against.
create or replace function public.event_quotation_total(p_enquiry_id uuid)
returns table (quotation_id uuid, total_amount numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select q.id, v.total_amount
    from public.quotations q join public.quotation_versions v on v.id = q.current_version_id
   where q.enquiry_id = p_enquiry_id and q.approval_status = 'approved' and q.status in ('sent', 'accepted')
   order by q.created_at limit 1;
$$;

create or replace function public.record_advance_payment(p_enquiry_id uuid, p_amount text, p_paid_on date, p_method text,
                                                         p_reference text default null, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e        public.enquiries;
  t        record;
  v_amount numeric;
  v_paid   numeric;
  v_ref    text := nullif(btrim(coalesce(p_reference, '')), '');
  v_notes  text := nullif(btrim(coalesce(p_notes, '')), '');
  today    date := (now() at time zone 'Asia/Kolkata')::date;
  v_id     uuid;
begin
  if not public.is_admin() then
    raise exception 'Only the owner can record payments.' using errcode = '42501';
  end if;
  select * into e from public.enquiries where id = p_enquiry_id for update;
  if not found then
    raise exception 'Event not found.' using errcode = 'P0002';
  end if;
  if e.status in ('cancelled', 'declined') then
    raise exception 'This event is %; payments can''t be recorded.', e.status using errcode = '22023';
  end if;
  select * into t from public.event_quotation_total(e.id);
  if t.quotation_id is null then
    raise exception 'Payments can be recorded once an approved quotation has been sent.' using errcode = '22023';
  end if;

  v_amount := public.parse_quote_amount(p_amount, 'The amount', 1e10);
  if v_amount is null or v_amount <= 0 then
    raise exception 'Enter an amount above zero.' using errcode = '22023';
  end if;
  if p_paid_on is null or p_paid_on > today or p_paid_on < today - 730 then
    raise exception 'Enter the date the payment was received (not in the future).' using errcode = '22023';
  end if;
  if p_method is null or p_method not in ('cash', 'upi', 'bank_transfer', 'cheque', 'card', 'other') then
    raise exception 'Choose how it was paid.' using errcode = '22023';
  end if;
  if char_length(v_ref) > 100 or char_length(v_notes) > 500 then
    raise exception 'Reference (100) or notes (500 characters) too long.' using errcode = '22023';
  end if;

  select coalesce(sum(amount), 0) into v_paid from public.advance_payments where enquiry_id = e.id and voided_at is null;
  if v_paid + v_amount > t.total_amount then
    raise exception 'That would be more than the quotation total (% already paid of %).',
      to_char(v_paid, 'FM999999999990.00'), to_char(t.total_amount, 'FM999999999990.00') using errcode = '22023';
  end if;

  insert into public.advance_payments (enquiry_id, quotation_id, amount, paid_on, method, reference, notes, recorded_by)
  values (e.id, t.quotation_id, v_amount, p_paid_on, p_method, v_ref, v_notes, auth.uid())
  returning id into v_id;

  perform public.write_audit('payment.recorded', 'advance_payments', v_id::text, null,
    jsonb_build_object('amount', v_amount, 'paid_on', p_paid_on, 'method', p_method, 'reference', v_ref,
                       'total_paid', v_paid + v_amount, 'balance', t.total_amount - v_paid - v_amount),
    jsonb_build_object('enquiry_number', e.enquiry_number));
  return v_id;
end;
$$;

create or replace function public.void_advance_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p        public.advance_payments;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Only the owner can void payments.' using errcode = '42501';
  end if;
  select * into p from public.advance_payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment not found.' using errcode = 'P0002';
  end if;
  if p.voided_at is not null then
    raise exception 'This payment is already void.' using errcode = '22023';
  end if;
  if v_reason is null or char_length(v_reason) > 500 then
    raise exception 'Give a reason (up to 500 characters).' using errcode = '22023';
  end if;
  update public.advance_payments set voided_at = now(), voided_by = auth.uid(), void_reason = v_reason where id = p.id;
  perform public.write_audit('payment.voided', 'advance_payments', p.id::text,
    jsonb_build_object('amount', p.amount, 'paid_on', p.paid_on, 'method', p.method), null,
    jsonb_build_object('reason', v_reason, 'enquiry_number', (select enquiry_number from public.enquiries where id = p.enquiry_id)));
end;
$$;

-- Totals per event. security_invoker: callers only see events RLS lets them see.
create or replace view public.event_payment_summary with (security_invoker = true) as
select e.id as enquiry_id,
       t.quotation_id,
       t.total_amount as quotation_total,
       coalesce((select sum(p.amount) from public.advance_payments p where p.enquiry_id = e.id and p.voided_at is null), 0) as paid_amount,
       t.total_amount - coalesce((select sum(p.amount) from public.advance_payments p
                                   where p.enquiry_id = e.id and p.voided_at is null), 0) as balance_amount
  from public.enquiries e
  left join lateral public.event_quotation_total(e.id) t on true;

alter table public.advance_payments enable row level security;
revoke all on public.advance_payments from public, anon, authenticated;
grant select on public.advance_payments to authenticated;
revoke all on public.event_payment_summary from public, anon, authenticated;
grant select on public.event_payment_summary to authenticated;

drop policy if exists "advance_payments: staff read" on public.advance_payments;
create policy "advance_payments: staff read" on public.advance_payments for select to authenticated
  using ((select public.is_admin()) or public.is_assigned_enquiry(enquiry_id));
drop policy if exists "deny deactivated users" on public.advance_payments;
create policy "deny deactivated users" on public.advance_payments as restrictive for all to authenticated
  using ((select public.is_not_deactivated())) with check ((select public.is_not_deactivated()));

revoke execute on function public.advance_payments_guard() from public, anon, authenticated;
revoke execute on function public.event_quotation_total(uuid) from public, anon;
grant execute on function public.event_quotation_total(uuid) to authenticated;
revoke execute on function public.record_advance_payment(uuid, text, date, text, text, text) from public, anon;
revoke execute on function public.void_advance_payment(uuid, text) from public, anon;
grant execute on function public.record_advance_payment(uuid, text, date, text, text, text) to authenticated;
grant execute on function public.void_advance_payment(uuid, text) to authenticated;

notify pgrst, 'reload schema';
