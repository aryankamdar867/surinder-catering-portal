-- =============================================================================
-- Surinder Caterers – quotation negotiation
--
-- Builds on the existing quotation versions; it is not a second pricing system.
-- * Customers never touch amounts. request_quotation_change() records what they
--   ask for (budget, guest count, menu changes, message) about the exact version
--   they were shown. That version stays open, so they can still accept it.
-- * The owner answers an open request in one of three ways:
--     accept / counter  by sending a revision made in the quotation editor
--                       (send_quotation with p_decision). The price offered is
--                       always a new locked version with its own PDF.
--     reject            reject_quotation_request(). The quotation is unchanged.
-- * quotation_negotiations is an append-only log: who, when, what, how much.
--   Nobody using the API, the owner included, can write to it directly. What a
--   customer finally does (accept, decline) and a withdrawal are logged by a
--   trigger, so respond_to_quotation() and the others are unchanged.
-- * send_quotation() is otherwise the same as in 20261126090000. Its two new
--   parameters are optional, so the app version before this one keeps working.
-- Apply before deploying the matching app version. Safe to re-run.
-- =============================================================================

create table if not exists public.quotation_negotiations (
  id             bigint generated always as identity primary key,  -- also the order of events
  quotation_id   uuid not null references public.quotations (id) on delete cascade,
  -- request / reject / outcome: the version being discussed. accept / counter: the new version sent.
  version_id     uuid not null references public.quotation_versions (id) on delete cascade,
  actor_id       uuid references public.profiles (id) on delete set null,
  actor_role     text not null check (actor_role in ('customer', 'admin')),
  kind           text not null check (kind in ('request', 'accept', 'counter', 'reject',
                                               'customer_accepted', 'customer_declined', 'withdrawn')),
  request_types  text[] not null default '{}' check (request_types <@ array['price', 'menu', 'guests']),
  -- request: the customer's budget, if given. Otherwise the total of version_id.
  amount         numeric(12, 2) check (amount >= 0),
  guest_count    integer check (guest_count between 1 and 100000),
  message        text check (char_length(message) <= 1000),
  created_at     timestamptz not null default now(),
  constraint quotation_negotiations_request_check check (
    kind <> 'request'
    or (actor_role = 'customer' and cardinality(request_types) > 0 and message is not null
        and (amount is not null or not 'price' = any (request_types))
        and (guest_count is not null) = ('guests' = any (request_types)))),
  constraint quotation_negotiations_owner_check check (
    kind not in ('accept', 'counter', 'reject') or actor_role = 'admin')
);

create index if not exists quotation_negotiations_quotation_idx on public.quotation_negotiations (quotation_id, id desc);
create index if not exists quotation_negotiations_version_idx on public.quotation_negotiations (version_id);
create index if not exists quotation_negotiations_actor_idx on public.quotation_negotiations (actor_id);

-- Read: the owner, and the customer the quotation belongs to. Write: nobody (functions only).
alter table public.quotation_negotiations enable row level security;
revoke all on public.quotation_negotiations from anon, authenticated;
grant select on public.quotation_negotiations to authenticated;

drop policy if exists "quotation_negotiations: admin all, customer reads own" on public.quotation_negotiations;
create policy "quotation_negotiations: admin all, customer reads own"
  on public.quotation_negotiations for select to authenticated
  using (
    (select public.is_admin())
    or exists (
         select 1 from public.quotations q
          where q.id = quotation_negotiations.quotation_id
            and q.customer_id = (select auth.uid())
            and q.status <> 'draft')
  );

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('enquiry_submitted', 'enquiry_status_changed', 'quotation_sent', 'quotation_revised',
                  'quotation_accepted', 'quotation_rejected', 'quotation_negotiation', 'event_reminder', 'general'));

-- The request awaiting the owner's answer: the latest entry, if it is a request. Otherwise all NULL.
create or replace function public.open_quotation_request(p_quotation_id uuid)
returns public.quotation_negotiations
language sql
stable
security definer
set search_path = ''
as $$
  select n.* from (select * from public.quotation_negotiations
                    where quotation_id = p_quotation_id order by id desc limit 1) n
   where n.kind = 'request';
$$;

-- -----------------------------------------------------------------------------
-- Customer: ask for a better price or other changes
-- -----------------------------------------------------------------------------

create or replace function public.request_quotation_change(p_quotation_id uuid, p_version_id uuid, p_types text[],
                                                           p_message text, p_amount text default null,
                                                           p_guest_count text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid       uuid := auth.uid();
  q         record;
  v         record;
  e_status  text;
  req       public.quotation_negotiations;
  v_types   text[];
  v_amount  numeric;
  v_guests  numeric;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
  today     date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if uid is null then
    raise exception 'Please sign in.' using errcode = '42501';
  end if;

  select * into q from public.quotations where id = p_quotation_id and customer_id = uid for update;
  if not found or q.status = 'draft' then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  if q.status <> 'sent' then
    raise exception 'This quotation is no longer open for changes.' using errcode = '22023';
  end if;
  if q.current_version_id is distinct from p_version_id then
    raise exception 'This quotation has been updated. Please review the latest version.' using errcode = '22023';
  end if;

  select * into v from public.quotation_versions where id = q.current_version_id;
  if v.valid_until < today then
    raise exception 'This quotation expired on %. Please contact us for an updated quotation.',
      to_char(v.valid_until, 'FMDD Mon YYYY') using errcode = '22023';
  end if;
  select e.status into e_status from public.enquiries e where e.id = q.enquiry_id;
  if e_status <> 'quoted' then
    raise exception 'This enquiry is no longer open for changes.' using errcode = '22023';
  end if;
  req := public.open_quotation_request(q.id);
  if req.id is not null then
    raise exception 'We are already reviewing your last request. We will reply soon.' using errcode = '22023';
  end if;

  select array_agg(distinct t) into v_types from unnest(p_types) t;
  if v_types is null or array_position(v_types, null) is not null
     or not v_types <@ array['price', 'menu', 'guests'] then
    raise exception 'Choose what you would like to change.' using errcode = '22023';
  end if;
  if v_message is null then
    raise exception 'Tell us a little about your request.' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep your message under 1,000 characters.' using errcode = '22023';
  end if;

  v_amount := public.parse_quote_amount(p_amount, 'Your budget', 1e10);
  if v_amount = 0 or (v_amount is null and 'price' = any (v_types)) then
    raise exception 'Enter the budget you have in mind.' using errcode = '22023';
  end if;
  if v_types = array['price'] and v_amount >= v.total_amount then
    raise exception 'Your budget already covers this quotation. Enter a lower amount, or accept it.'
      using errcode = '22023';
  end if;

  if 'guests' = any (v_types) then
    v_guests := public.parse_quote_amount(p_guest_count, 'The guest count', 1e6);
    if v_guests is null or v_guests < 1 or v_guests > 100000 or v_guests <> trunc(v_guests) then
      raise exception 'Guest count must be a whole number between 1 and 100,000.' using errcode = '22023';
    end if;
    if v_guests = v.guest_count then
      raise exception 'The quotation is already for % guests.', v.guest_count using errcode = '22023';
    end if;
  end if;

  insert into public.quotation_negotiations (quotation_id, version_id, actor_id, actor_role, kind, request_types,
                                             amount, guest_count, message)
  values (q.id, v.id, uid, 'customer', 'request', v_types, v_amount, v_guests::integer, v_message);

  insert into public.notifications (recipient_id, type, title, body, link, enquiry_id, quotation_id)
  select p.id, 'quotation_negotiation',
         case when 'price' = any (v_types) then 'Better price requested: ' else 'Changes requested: ' end
           || q.quotation_number,
         left(concat_ws(' · ',
                'Quoted ₹' || to_char(v.total_amount, 'FM999999999990.00'),
                'budget ₹' || to_char(v_amount, 'FM999999999990.00'),
                v_guests::integer || ' guests',
                case when 'menu' = any (v_types) then 'menu changes' end) || E'\n\n' || v_message, 1000),
         '/admin/quotations/' || q.id, q.enquiry_id, q.id
    from public.profiles p
   where p.role = 'admin';
end;
$$;

-- -----------------------------------------------------------------------------
-- Owner: turn a request down. The quotation stays open at its current price.
-- -----------------------------------------------------------------------------

create or replace function public.reject_quotation_request(p_quotation_id uuid, p_message text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q         record;
  v_total   numeric;
  req       public.quotation_negotiations;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Only the owner can answer a request.' using errcode = '42501';
  end if;
  select * into q from public.quotations where id = p_quotation_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  req := public.open_quotation_request(q.id);
  if req.id is null then
    raise exception 'There is no open request from the customer. Reload the page and try again.' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep the message to the customer under 1,000 characters.' using errcode = '22023';
  end if;

  select v.total_amount into v_total from public.quotation_versions v where v.id = q.current_version_id;
  insert into public.quotation_negotiations (quotation_id, version_id, actor_id, actor_role, kind, amount, message)
  values (q.id, q.current_version_id, auth.uid(), 'admin', 'reject', v_total, v_message);

  insert into public.notifications (recipient_id, type, title, body, link, enquiry_id, quotation_id)
  values (q.customer_id, 'quotation_negotiation', 'Reply to your request on ' || q.quotation_number,
          coalesce(v_message, 'We are unable to make the change you asked for.'),
          '/account/quotations/' || q.id, q.enquiry_id, q.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- How a negotiation ended. Quotations that were never negotiated log nothing.
-- -----------------------------------------------------------------------------

create or replace function public.quotations_log_negotiation_outcome()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.quotation_negotiations (quotation_id, version_id, actor_id, actor_role, kind, amount, message)
  select new.id, v.id, auth.uid(),
         case when new.status = 'withdrawn' then 'admin' else 'customer' end,
         case new.status when 'accepted' then 'customer_accepted'
                         when 'rejected' then 'customer_declined'
                         else 'withdrawn' end,
         v.total_amount,
         case when new.status <> 'withdrawn' then new.customer_response_note end
    from public.quotation_versions v
   where v.id = new.current_version_id
     and exists (select 1 from public.quotation_negotiations n where n.quotation_id = new.id);
  return null;
end;
$$;

drop trigger if exists quotations_log_negotiation_outcome on public.quotations;
create trigger quotations_log_negotiation_outcome
  after update of status on public.quotations
  for each row
  when (new.status is distinct from old.status and new.status in ('accepted', 'rejected', 'withdrawn'))
  execute function public.quotations_log_negotiation_outcome();

-- -----------------------------------------------------------------------------
-- send_quotation(): as before, plus the owner's answer to an open request.
-- An "accept" must really meet the customer's budget and guest count.
-- -----------------------------------------------------------------------------

-- The old one-argument version must go, or calls would be ambiguous.
drop function if exists public.send_quotation(uuid);

create or replace function public.send_quotation(p_quotation_id uuid, p_decision text default null,
                                                 p_message text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q         record;
  v         record;
  e_status  text;
  today     date := (now() at time zone 'Asia/Kolkata')::date;
  req       public.quotation_negotiations;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Only the owner can send quotations.' using errcode = '42501';
  end if;

  select * into q from public.quotations where id = p_quotation_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  if q.status = 'accepted' then
    raise exception 'This quotation was already accepted.' using errcode = '22023';
  end if;

  select * into v from public.quotation_versions
   where quotation_id = q.id and status = 'draft'
   order by version_number desc limit 1;
  if not found then
    raise exception 'There is no draft to send. Start a revision first.' using errcode = '22023';
  end if;

  select e.status into e_status from public.enquiries e where e.id = q.enquiry_id for update;
  if e_status not in ('submitted', 'under_review', 'quoted') then
    raise exception 'This enquiry is %, so a quotation can''t be sent.', replace(e_status, '_', ' ')
      using errcode = '22023';
  end if;

  -- Same rules as the version trigger, with messages fit for the owner.
  if not exists (select 1 from public.quotation_items i where i.version_id = v.id) then
    raise exception 'Add at least one item before sending.' using errcode = '22023';
  end if;
  if v.pricing_mode = 'itemised'
     and exists (select 1 from public.quotation_items i where i.version_id = v.id and i.unit_price is null) then
    raise exception 'Set a price for every item, or switch to per-person pricing.' using errcode = '22023';
  end if;
  if v.valid_until is null or v.valid_until < today then
    raise exception 'Set a "valid until" date from today onwards.' using errcode = '22023';
  end if;
  if v.discount_amount > v.subtotal + v.additional_charges_total then
    raise exception 'The discount can''t be more than the subtotal plus charges.' using errcode = '22023';
  end if;
  if v.advance_amount > v.total_amount then
    raise exception 'The advance can''t be more than the total.' using errcode = '22023';
  end if;

  -- Negotiation: an open request must be answered knowingly, as an acceptance or a counter-offer.
  req := public.open_quotation_request(q.id);
  if req.id is not null and p_decision is null then
    raise exception 'The customer has asked for changes. Reload the page, then send this as an acceptance or a counter-offer.'
      using errcode = '22023';
  end if;
  if req.id is null and p_decision is not null then
    raise exception 'There is no open request from the customer. Reload the page and try again.' using errcode = '22023';
  end if;
  if p_decision not in ('accept', 'counter') then
    raise exception 'Choose whether this accepts the request or is a counter-offer.' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep the message to the customer under 1,000 characters.' using errcode = '22023';
  end if;
  if p_decision = 'accept' and v.total_amount > req.amount then
    raise exception 'The total is above the amount the customer asked for. Lower it, or send it as a counter-offer.'
      using errcode = '22023';
  end if;
  if p_decision = 'accept' and v.guest_count <> req.guest_count then
    raise exception 'The customer asked for % guests. Change the guest count, or send it as a counter-offer.', req.guest_count
      using errcode = '22023';
  end if;

  update public.quotation_versions set status = 'superseded' where quotation_id = q.id and status = 'sent';
  update public.quotation_versions set status = 'sent' where id = v.id;
  update public.quotations
     set status = 'sent', current_version_id = v.id, customer_response_note = null, responded_at = null
   where id = q.id;

  if e_status <> 'quoted' then
    update public.enquiries set status = 'quoted' where id = q.enquiry_id;
  end if;

  if p_decision is not null then
    insert into public.quotation_negotiations (quotation_id, version_id, actor_id, actor_role, kind, amount,
                                               guest_count, message)
    values (q.id, v.id, auth.uid(), 'admin', p_decision, v.total_amount, v.guest_count, v_message);
  end if;

  insert into public.notifications (recipient_id, type, title, body, link, enquiry_id, quotation_id)
  values (
    q.customer_id,
    case when v.version_number > 1 then 'quotation_revised' else 'quotation_sent' end,
    case when p_decision = 'accept'  then 'We agreed to your request: updated quotation ' || q.quotation_number
         when p_decision = 'counter' then 'We have a counter-offer for you: ' || q.quotation_number
         when v.version_number > 1   then 'Updated quotation ' || q.quotation_number
         else 'Your quotation ' || q.quotation_number || ' is ready' end,
    left('Valid until ' || to_char(v.valid_until, 'FMDD Mon YYYY') || '. Review it and let us know in your account.'
         || coalesce(E'\n\n' || v_message, ''), 1000),
    '/account/quotations/' || q.id,
    q.enquiry_id,
    q.id
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Execute rights
-- -----------------------------------------------------------------------------

revoke execute on function public.open_quotation_request(uuid) from public, anon, authenticated;
revoke execute on function public.quotations_log_negotiation_outcome() from public, anon, authenticated;

revoke execute on function public.request_quotation_change(uuid, uuid, text[], text, text, text) from public, anon;
revoke execute on function public.reject_quotation_request(uuid, text) from public, anon;
revoke execute on function public.send_quotation(uuid, text, text) from public, anon;

grant execute on function public.request_quotation_change(uuid, uuid, text[], text, text, text) to authenticated;
grant execute on function public.reject_quotation_request(uuid, text) to authenticated;
grant execute on function public.send_quotation(uuid, text, text) to authenticated;

-- Let the API see the new table and functions straight away.
notify pgrst, 'reload schema';
