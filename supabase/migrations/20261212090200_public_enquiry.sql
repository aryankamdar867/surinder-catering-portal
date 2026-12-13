-- =============================================================================
-- Surinder Caterers – public enquiries without login (upgrade Phase 5 data)
--
-- submit_public_enquiry() is the ONLY way an anonymous visitor's enquiry reaches the
-- database. It is executable by the service role only, so it is reachable solely through
-- /api/public-enquiry, which first verifies the CAPTCHA (Cloudflare Turnstile) and passes a
-- salted hash of the visitor's IP. Here:
--   * rate limit per IP hash: 3 per 10 minutes, 10 per day. The API calls
--     claim_public_enquiry_slot() FIRST, in its own transaction, so attempts that later fail
--     validation still count (a bot can't probe by sending invalid data);
--   * duplicate protection: the browser's idempotency key is unique; repeating the same
--     submission returns the original enquiry instead of creating a second one;
--   * full validation through the same writer staff use (write_event_functions), with
--     public rules: dates from tomorrow, standard pricing only;
--   * the customer is matched to an existing lead with the same email AND phone, else created;
--   * admins are notified; the enquiry appears in the admin portal as "submitted".
-- Anonymous users still have no table privileges at all.
-- Rollback: supabase/rollbacks/20261212090200_public_enquiry.down.sql
-- Safe to re-run.
-- =============================================================================

create table if not exists public.public_enquiry_attempts (
  id          bigint generated always as identity primary key,
  client_key  text not null check (char_length(client_key) between 16 and 128),  -- salted hash, never the raw IP
  outcome     text not null default 'attempt' check (outcome in ('attempt', 'accepted', 'duplicate', 'rejected', 'limited')),
  created_at  timestamptz not null default now()
);
create index if not exists public_enquiry_attempts_key_idx on public.public_enquiry_attempts (client_key, created_at desc);

alter table public.public_enquiry_attempts enable row level security;
revoke all on public.public_enquiry_attempts from public, anon, authenticated;
-- No policies: only SECURITY DEFINER functions and the service role touch it.

-- Notifications get their own type for public website enquiries.
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('enquiry_submitted', 'enquiry_status_changed', 'quotation_sent', 'quotation_revised',
                  'quotation_accepted', 'quotation_rejected', 'quotation_negotiation', 'quotation_review',
                  'event_reminder', 'payment_recorded', 'general'));

-- payload: { idempotency_key, customer: {full_name, phone, email, company_name?},
--            event: {event_type, event_type_other?, venue_name, venue_address?, service_type?,
--                    dietary_requirements?, special_instructions?},
--            functions: [ … same shape as staff_save_event … ] }
-- Returns { enquiry_id, enquiry_number, duplicate } or raises 22023 (validation).
create or replace function public.submit_public_enquiry(p_payload jsonb, p_client_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key     uuid;
  v_cust    jsonb := coalesce(p_payload -> 'customer', '{}'::jsonb);
  v_email   text := nullif(lower(btrim(coalesce(v_cust ->> 'email', ''))), '');
  v_digits  text := regexp_replace(coalesce(v_cust ->> 'phone', ''), '[^0-9]', '', 'g');
  v_cust_id uuid;
  c         public.customers;
  e         public.enquiries;
  v_id      uuid;
begin
  if p_client_key is null or char_length(p_client_key) not between 16 and 128 then
    raise exception 'Missing client key.' using errcode = '22023';
  end if;
  begin
    v_key := (p_payload ->> 'idempotency_key')::uuid;
  exception when others then
    v_key := null;
  end;
  if v_key is null then
    raise exception 'Please reload the page and try again.' using errcode = '22023';
  end if;

  -- Duplicate submission (double click, retry after a timeout): return the original.
  select * into e from public.enquiries where idempotency_key = v_key;
  if found then
    insert into public.public_enquiry_attempts (client_key, outcome) values (p_client_key, 'duplicate');
    return jsonb_build_object('enquiry_id', e.id, 'enquiry_number', e.enquiry_number, 'duplicate', true);
  end if;

  -- Customer: reuse a lead with the same email and phone, otherwise create one.
  if v_email is not null and char_length(v_digits) >= 7 then
    select * into c from public.customers
     where lower(email) = v_email and regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') = v_digits
       and profile_id is null
     order by created_at limit 1;
  end if;
  if c.id is null then
    v_cust_id := public.create_customer_record(v_cust, 'public', true);
    select * into c from public.customers where id = v_cust_id;
  end if;

  insert into public.enquiries (customer_ref, source, idempotency_key, status, contact_name, contact_phone, contact_email,
                                company_name)
  values (c.id, 'public', v_key, 'submitted', c.full_name, c.phone, c.email, c.company_name)
  returning id into v_id;

  perform public.write_event_functions(v_id, coalesce(p_payload -> 'functions', '[]'::jsonb), true);
  perform public.write_event_summary(v_id, coalesce(p_payload -> 'event', '{}'::jsonb));

  update public.public_enquiry_attempts set outcome = 'accepted'
   where id = (select max(id) from public.public_enquiry_attempts where client_key = p_client_key and outcome = 'attempt');

  select * into e from public.enquiries where id = v_id;
  perform public.notify_admins('enquiry_submitted', 'New website enquiry ' || e.enquiry_number,
    e.contact_name || ' · ' || (select count(*) from public.event_functions where enquiry_id = v_id) || ' function(s) · from '
      || to_char((select min(function_date) from public.event_functions where enquiry_id = v_id), 'FMDD Mon YYYY'),
    v_id, null);

  return jsonb_build_object('enquiry_id', e.id, 'enquiry_number', e.enquiry_number, 'duplicate', false);
end;
$$;

-- Rate limit: records an attempt and says whether it is allowed. Called by the API in its own
-- request (committed) before submit_public_enquiry().
create or replace function public.claim_public_enquiry_slot(p_client_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent integer;
  daily  integer;
begin
  if p_client_key is null or char_length(p_client_key) not between 16 and 128 then
    raise exception 'Missing client key.' using errcode = '22023';
  end if;
  -- Serialise per key so parallel requests can't slip through together.
  perform pg_advisory_xact_lock(hashtext('public_enquiry:' || p_client_key));
  select count(*) filter (where created_at > now() - interval '10 minutes'),
         count(*) filter (where created_at > now() - interval '1 day')
    into recent, daily
    from public.public_enquiry_attempts
   where client_key = p_client_key and outcome in ('attempt', 'accepted');
  if recent >= 3 or daily >= 10 then
    insert into public.public_enquiry_attempts (client_key, outcome) values (p_client_key, 'limited');
    return false;
  end if;
  insert into public.public_enquiry_attempts (client_key, outcome) values (p_client_key, 'attempt');
  return true;
end;
$$;

-- Old attempt rows are only needed for the rate limit window.
create or replace function public.prune_public_enquiry_attempts()
returns integer
language sql
security definer
set search_path = ''
as $$
  with d as (delete from public.public_enquiry_attempts where created_at < now() - interval '7 days' returning 1)
  select count(*)::integer from d;
$$;

revoke execute on function public.submit_public_enquiry(jsonb, text) from public, anon, authenticated;
revoke execute on function public.prune_public_enquiry_attempts() from public, anon, authenticated;
revoke execute on function public.claim_public_enquiry_slot(text) from public, anon, authenticated;
grant execute on function public.claim_public_enquiry_slot(text) to service_role;
grant execute on function public.submit_public_enquiry(jsonb, text) to service_role;
grant execute on function public.prune_public_enquiry_attempts() to service_role;

notify pgrst, 'reload schema';
