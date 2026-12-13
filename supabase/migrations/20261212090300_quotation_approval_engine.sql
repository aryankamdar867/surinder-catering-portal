-- =============================================================================
-- Surinder Caterers – quotation engine: package pricing, approval, Final (upgrade Phase 7)
--
-- Extends the existing quotations / quotation_versions / quotation_items. Nothing is
-- replaced: itemised and per-person quotations keep working exactly as before.
--
-- * New pricing_mode 'package' (events with functions): one quotation_functions row per
--   function with its package rate (from package_rates, GST included), billable guests
--   (max(actual, minimum)), add-on lines (quotation_addon_lines), an optional admin rate
--   override and adjustment, and its own total. The version total is the sum. GST is never
--   added on top (gst_rate is forced to 0). A function whose rate isn't set (Custom package,
--   unset Both rate) or an add-on without a price makes the version "pricing pending": it
--   can't be sent until the admin prices it. Dishes are listed as quotation_items.
-- * Approval: quotations.approval_status draft → pending_approval → changes_requested /
--   rejected / approved. Salespersons (assigned) create, refresh and submit; only an active
--   admin approves, which is send_quotation(): approval and sending are one step, so nothing
--   unapproved ever reaches a customer. quotation_reviews logs every step (append-only).
-- * mark_event_final(): admin or the assigned salesperson, after the customer confirms an
--   approved & sent quotation → quotation accepted, event confirmed (shown as "Final").
-- * begin_quotation_email(quotation, resend): the recipient can now be a customer record
--   without an account; an admin can deliberately resend (new idempotency key).
-- Rollback: supabase/rollbacks/20261212090300_quotation_approval_engine.down.sql
-- Safe to re-run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Schema
-- -----------------------------------------------------------------------------

do $$
declare
  c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.quotation_versions'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ~ 'pricing_mode = ANY|pricing_mode IN|''itemised''' and pg_get_constraintdef(oid) !~ 'per_person_rate'
  loop
    execute format('alter table public.quotation_versions drop constraint %I', c);
  end loop;
end;
$$;
alter table public.quotation_versions add constraint quotation_versions_pricing_mode_check
  check (pricing_mode in ('itemised', 'per_person', 'package'));
alter table public.quotation_versions add column if not exists pricing_pending boolean not null default false;

alter table public.quotations
  add column if not exists approval_status text not null default 'draft',
  add column if not exists submitted_at    timestamptz,
  add column if not exists submitted_by    uuid references public.profiles (id) on delete set null,
  add column if not exists reviewed_at     timestamptz,
  add column if not exists reviewed_by     uuid references public.profiles (id) on delete set null,
  add column if not exists review_message  text check (char_length(review_message) <= 1000);

alter table public.quotations drop constraint if exists quotations_approval_status_check;
alter table public.quotations add constraint quotations_approval_status_check
  check (approval_status in ('draft', 'pending_approval', 'changes_requested', 'rejected', 'approved'));

-- Everything that already went to a customer was sent by the owner, i.e. approved.
-- (updated_at is left as it was: this records history, not a business change.)
alter table public.quotations disable trigger quotations_set_updated_at;
update public.quotations set approval_status = 'approved' where status <> 'draft' and approval_status = 'draft';
alter table public.quotations enable trigger quotations_set_updated_at;

create table if not exists public.quotation_functions (
  id                uuid primary key default gen_random_uuid(),
  version_id        uuid not null references public.quotation_versions (id) on delete cascade,
  function_id       uuid references public.event_functions (id) on delete set null,
  name              text not null,
  function_date     date not null,
  function_time     time,
  guest_count       integer not null check (guest_count between 1 and 100000),
  food_preference   text check (food_preference in ('veg', 'non_veg', 'both')),
  segment           text not null default 'standard',
  package_id        uuid references public.packages (id) on delete set null,
  package_name      text,
  catalogue_rate    numeric(10, 2),                  -- rate from package_rates when built
  rate_override     numeric(10, 2) check (rate_override >= 0 and rate_override < 1000000),  -- admin only
  rate              numeric(10, 2),                  -- effective per-guest rate (computed)
  min_guests        integer not null default 50,
  billable_guests   integer not null default 0,      -- computed
  package_amount    numeric(12, 2),                  -- computed
  addons_amount     numeric(12, 2) not null default 0,  -- computed
  adjustment        numeric(12, 2) not null default 0 check (adjustment > -100000000 and adjustment < 100000000),  -- admin only
  adjustment_note   text check (char_length(adjustment_note) <= 200),
  total             numeric(12, 2) not null default 0,  -- computed
  pricing_pending   boolean not null default true,      -- computed
  notes             text check (char_length(notes) <= 2000),
  sort_order        integer not null default 0
);
create index if not exists quotation_functions_version_idx on public.quotation_functions (version_id, sort_order);

create table if not exists public.quotation_addon_lines (
  id                     uuid primary key default gen_random_uuid(),
  quotation_function_id  uuid not null references public.quotation_functions (id) on delete cascade,
  addon_id               uuid references public.addons (id) on delete set null,
  name                   text not null,
  pricing_method         text not null check (pricing_method in ('fixed', 'per_guest', 'per_function', 'custom', 'free')),
  is_included            boolean not null default false,
  catalogue_price        numeric(12, 2),
  price_override         numeric(12, 2) check (price_override >= 0 and price_override < 100000000),  -- admin only
  unit_price             numeric(12, 2),   -- computed
  quantity               numeric(10, 2) not null default 1 check (quantity > 0 and quantity <= 100000),
  amount                 numeric(12, 2),   -- computed; NULL = price pending
  sort_order             integer not null default 0
);
create index if not exists quotation_addon_lines_function_idx on public.quotation_addon_lines (quotation_function_id, sort_order);

alter table public.quotation_items
  add column if not exists quotation_function_id uuid references public.quotation_functions (id) on delete cascade;

create table if not exists public.quotation_reviews (
  id            bigint generated always as identity primary key,
  quotation_id  uuid not null references public.quotations (id) on delete cascade,
  version_id    uuid references public.quotation_versions (id) on delete set null,
  actor_id      uuid references public.profiles (id) on delete set null,
  action        text not null check (action in ('submitted', 'changes_requested', 'rejected', 'approved', 'marked_final')),
  message       text check (char_length(message) <= 1000),
  total_amount  numeric(12, 2),
  created_at    timestamptz not null default now()
);
create index if not exists quotation_reviews_quotation_idx on public.quotation_reviews (quotation_id, id desc);

-- -----------------------------------------------------------------------------
-- Computation triggers (amounts are always computed by the database)
-- -----------------------------------------------------------------------------

create or replace function public.version_is_draft(p_version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select status = 'draft' from public.quotation_versions where id = p_version_id), true);
$$;

create or replace function public.quotation_addon_lines_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f public.quotation_functions;
begin
  select * into f from public.quotation_functions where id = coalesce(new.quotation_function_id, old.quotation_function_id);
  if f.id is not null and not public.version_is_draft(f.version_id) then
    raise exception 'This quotation version is locked. Create a revision instead.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  new.unit_price := case when new.pricing_method = 'free' or new.is_included then 0
                         else coalesce(new.price_override, new.catalogue_price) end;
  new.amount := case
                  when new.unit_price is null then null
                  when new.pricing_method = 'per_guest' then round(new.unit_price * coalesce(f.guest_count, 0) * new.quantity, 2)
                  else round(new.unit_price * new.quantity, 2)
                end;
  return new;
end;
$$;

create or replace function public.quotation_addon_lines_after_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.quotation_functions set addons_amount = addons_amount  -- recompute
   where id in (new.quotation_function_id, old.quotation_function_id);
  return null;
end;
$$;

create or replace function public.quotation_functions_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  pending_addons boolean;
begin
  if not public.version_is_draft(coalesce(new.version_id, old.version_id)) then
    raise exception 'This quotation version is locked. Create a revision instead.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  new.rate := coalesce(new.rate_override, new.catalogue_rate);
  new.billable_guests := greatest(new.guest_count, coalesce(new.min_guests, 0));
  new.package_amount := case when new.rate is null then null else round(new.rate * new.billable_guests, 2) end;
  if tg_op = 'UPDATE' then
    select coalesce(sum(amount), 0), bool_or(amount is null)
      into new.addons_amount, pending_addons
      from public.quotation_addon_lines where quotation_function_id = new.id;
  else
    new.addons_amount := 0;
  end if;
  new.pricing_pending := new.rate is null or coalesce(pending_addons, false);
  new.total := coalesce(new.package_amount, 0) + new.addons_amount + coalesce(new.adjustment, 0);
  return new;
end;
$$;

create or replace function public.quotation_functions_after_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.quotation_versions set updated_at = now()
   where id in (new.version_id, old.version_id) and status = 'draft';
  return null;
end;
$$;

-- Addon line amounts depend on the function's guest count: recompute them when it changes.
create or replace function public.quotation_functions_guests_changed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.guest_count is distinct from old.guest_count then
    update public.quotation_addon_lines set quantity = quantity where quotation_function_id = new.id;
  end if;
  return null;
end;
$$;

drop trigger if exists quotation_addon_lines_before_write on public.quotation_addon_lines;
create trigger quotation_addon_lines_before_write before insert or update or delete on public.quotation_addon_lines
  for each row execute function public.quotation_addon_lines_before_write();
drop trigger if exists quotation_addon_lines_after_write on public.quotation_addon_lines;
create trigger quotation_addon_lines_after_write after insert or update or delete on public.quotation_addon_lines
  for each row execute function public.quotation_addon_lines_after_write();
drop trigger if exists quotation_functions_before_write on public.quotation_functions;
create trigger quotation_functions_before_write before insert or update or delete on public.quotation_functions
  for each row execute function public.quotation_functions_before_write();
drop trigger if exists quotation_functions_after_write on public.quotation_functions;
create trigger quotation_functions_after_write after insert or update or delete on public.quotation_functions
  for each row execute function public.quotation_functions_after_write();
drop trigger if exists quotation_functions_guests_changed on public.quotation_functions;
create trigger quotation_functions_guests_changed after update of guest_count on public.quotation_functions
  for each row execute function public.quotation_functions_guests_changed();

-- Same as 20261126090000, plus the package mode.
create or replace function public.quotation_versions_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  gross numeric(12, 2);
begin
  if tg_op = 'UPDATE' and old.status <> 'draft' then
    if old.status = 'sent' and new.status = 'superseded'
       and (to_jsonb(new) - array['status', 'updated_at']) = (to_jsonb(old) - array['status', 'updated_at']) then
      new.updated_at := now();
      return new;
    end if;
    raise exception 'Quotation version % is locked. Create a revision instead.', old.version_number
      using errcode = '42501';
  end if;

  if exists (
    select 1 from jsonb_array_elements(new.additional_charges) e
     where jsonb_typeof(e) <> 'object'
        or jsonb_typeof(e -> 'amount') <> 'number'
        or (e ->> 'amount')::numeric < 0
        or char_length(btrim(coalesce(e ->> 'label', ''))) not between 1 and 120
  ) then
    raise exception 'Each additional charge needs a label and a non-negative amount' using errcode = '23514';
  end if;

  select coalesce(sum(line_total), 0) into new.items_total
    from public.quotation_items where version_id = new.id;

  if new.pricing_mode = 'package' then
    new.gst_rate := 0;  -- package rates already include GST
    select coalesce(sum(total), 0), coalesce(bool_or(pricing_pending), true)
      into new.subtotal, new.pricing_pending
      from public.quotation_functions where version_id = new.id;
  else
    new.pricing_pending := false;
    new.subtotal := case new.pricing_mode
                      when 'per_person' then round(new.guest_count * new.per_person_rate, 2)
                      else new.items_total
                    end;
  end if;

  select coalesce(sum((e ->> 'amount')::numeric), 0) into new.additional_charges_total
    from jsonb_array_elements(new.additional_charges) e;

  gross := new.subtotal + new.additional_charges_total;

  new.discount_amount := case new.discount_type
                           when 'amount' then new.discount_value
                           when 'percent' then round(gross * new.discount_value / 100, 2)
                           else 0
                         end;
  new.taxable_amount := gross - new.discount_amount;
  new.gst_amount     := round(new.taxable_amount * new.gst_rate / 100, 2);
  new.total_amount   := new.taxable_amount + new.gst_amount;
  new.balance_amount := new.total_amount - new.advance_amount;

  if new.status = 'sent' then
    if new.pricing_mode = 'package' then
      if not exists (select 1 from public.quotation_functions where version_id = new.id) then
        raise exception 'A package quotation needs at least one function' using errcode = '23514';
      end if;
      if new.pricing_pending then
        raise exception 'Set a price for every function and add-on before sending' using errcode = '23514';
      end if;
    else
      if not exists (select 1 from public.quotation_items where version_id = new.id) then
        raise exception 'Add at least one menu item before sending the quotation' using errcode = '23514';
      end if;
      if new.pricing_mode = 'itemised'
         and exists (select 1 from public.quotation_items where version_id = new.id and unit_price is null) then
        raise exception 'Set a price for every item before sending, or use per-person pricing' using errcode = '23514';
      end if;
    end if;
    if new.discount_amount > gross then
      raise exception 'Discount cannot exceed the subtotal plus charges' using errcode = '23514';
    end if;
    if new.advance_amount > new.total_amount then
      raise exception 'Advance payment cannot exceed the total amount' using errcode = '23514';
    end if;
    new.sent_at := coalesce(new.sent_at, now());
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Access helpers
-- -----------------------------------------------------------------------------

-- Admin, or the active salesperson the quotation's event is assigned to.
create or replace function public.can_work_on_quotation(p_quotation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin() or public.is_assigned_quotation(p_quotation_id);
$$;

create or replace function public.can_view_version(p_version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.quotation_versions v join public.quotations q on q.id = v.quotation_id
     where v.id = p_version_id
       and (public.can_work_on_quotation(q.id)
            or (q.customer_id = (select auth.uid()) and q.status <> 'draft' and v.status <> 'draft')));
$$;

-- -----------------------------------------------------------------------------
-- Building a package version from the event (internal)
-- -----------------------------------------------------------------------------

create or replace function public.build_package_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v       public.quotation_versions;
  e       public.enquiries;
  fn      record;
  qf      uuid;
  r       record;
  max_g   integer;
begin
  select * into v from public.quotation_versions where id = p_version_id;
  if v.status <> 'draft' then
    raise exception 'Only a draft can be rebuilt.' using errcode = '22023';
  end if;
  select en.* into e from public.enquiries en join public.quotations q on q.enquiry_id = en.id where q.id = v.quotation_id;

  delete from public.quotation_items where version_id = p_version_id;
  delete from public.quotation_functions where version_id = p_version_id;

  for fn in
    select f.*, p.name as package_name from public.event_functions f
      left join public.packages p on p.id = f.package_id
     where f.enquiry_id = e.id order by f.sort_order, f.function_date
  loop
    select * into r from public.package_rate(fn.package_id, fn.food_preference, fn.segment);
    insert into public.quotation_functions (version_id, function_id, name, function_date, function_time, guest_count,
                                            food_preference, segment, package_id, package_name, catalogue_rate, min_guests,
                                            notes, sort_order)
    values (p_version_id, fn.id, fn.name, fn.function_date, fn.function_time, fn.guest_count, fn.food_preference,
            fn.segment, fn.package_id, coalesce(fn.package_name, 'Custom'), r.rate,
            coalesce(r.min_guests, public.min_guest_count()), fn.notes, fn.sort_order)
    returning id into qf;

    insert into public.quotation_addon_lines (quotation_function_id, addon_id, name, pricing_method, is_included,
                                              catalogue_price, quantity, sort_order)
    select qf, a.id, fa.addon_name,
           case when a.is_dietary then 'free' else coalesce(a.pricing_method, 'custom') end,
           coalesce(a.is_included, false),
           case when a.free_when_confirmed and e.status = 'confirmed' then 0 else a.price end,
           fa.quantity, fa.sort_order
      from public.function_addons fa left join public.addons a on a.id = fa.addon_id
     where fa.function_id = fn.id;

    insert into public.quotation_items (version_id, quotation_function_id, dish_id, dish_name, category_name,
                                        unit_price, pricing_unit, quantity, sort_order)
    select p_version_id, qf, null, d.dish_name, d.category_name, null, 'per_person', fn.guest_count,
           fn.sort_order * 1000 + d.sort_order
      from public.function_dishes d where d.function_id = fn.id;
  end loop;

  select max(guest_count) into max_g from public.event_functions where enquiry_id = e.id;
  update public.quotation_versions
     set pricing_mode = 'package', per_person_rate = null, gst_rate = 0, guest_count = coalesce(max_g, guest_count)
   where id = p_version_id;
end;
$$;

-- Copy one package version's functions, add-ons and dishes into another (revisions).
create or replace function public.copy_package_version(p_from uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f  public.quotation_functions;
  nf uuid;
begin
  for f in select * from public.quotation_functions where version_id = p_from order by sort_order loop
    insert into public.quotation_functions (version_id, function_id, name, function_date, function_time, guest_count,
                                            food_preference, segment, package_id, package_name, catalogue_rate, rate_override,
                                            min_guests, adjustment, adjustment_note, notes, sort_order)
    values (p_to, f.function_id, f.name, f.function_date, f.function_time, f.guest_count, f.food_preference, f.segment,
            f.package_id, f.package_name, f.catalogue_rate, f.rate_override, f.min_guests, f.adjustment, f.adjustment_note,
            f.notes, f.sort_order)
    returning id into nf;
    insert into public.quotation_addon_lines (quotation_function_id, addon_id, name, pricing_method, is_included,
                                              catalogue_price, price_override, quantity, sort_order)
    select nf, addon_id, name, pricing_method, is_included, catalogue_price, price_override, quantity, sort_order
      from public.quotation_addon_lines where quotation_function_id = f.id;
    insert into public.quotation_items (version_id, quotation_function_id, dish_id, dish_name, description, category_name,
                                        cuisine_name, unit_price, pricing_unit, quantity, sort_order)
    select p_to, nf, dish_id, dish_name, description, category_name, cuisine_name, unit_price, pricing_unit, quantity, sort_order
      from public.quotation_items where quotation_function_id = f.id;
  end loop;
end;
$$;

create or replace function public.log_quotation_review(p_quotation_id uuid, p_action text, p_message text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.quotation_reviews (quotation_id, version_id, actor_id, action, message, total_amount)
  select q.id, v.id, auth.uid(), p_action, p_message, v.total_amount
    from public.quotations q
    left join lateral (select * from public.quotation_versions vv where vv.quotation_id = q.id
                        order by vv.version_number desc limit 1) v on true
   where q.id = p_quotation_id;
$$;

-- Notify whoever prepared / submitted the quotation (a salesperson), if anyone.
create or replace function public.notify_quotation_preparer(p_quotation_id uuid, p_title text, p_body text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (recipient_id, type, title, body, link, enquiry_id, quotation_id)
  select distinct p.id, 'quotation_review', p_title, left(p_body, 1000), '/sales/enquiries/' || q.enquiry_id, q.enquiry_id, q.id
    from public.quotations q
    join public.enquiries e on e.id = q.enquiry_id
    join public.profiles p on p.id in (q.submitted_by, e.assigned_to) and p.role = 'salesperson' and p.is_active
   where q.id = p_quotation_id and p.id is distinct from auth.uid();
$$;

-- -----------------------------------------------------------------------------
-- Quotation lifecycle (replaces the admin-only versions; same names and arguments)
-- -----------------------------------------------------------------------------

create or replace function public.create_quotation(p_enquiry_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status   text;
  v_customer uuid;
  v_source   text;
  v_guests   integer;
  v_quote    uuid;
  v_version  uuid;
  v_package  boolean;
  today      date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (public.is_admin() or public.is_assigned_enquiry(p_enquiry_id)) then
    raise exception 'Only the owner or the assigned salesperson can prepare quotations.' using errcode = '42501';
  end if;

  select e.status, e.customer_id, e.source into v_status, v_customer, v_source
    from public.enquiries e where e.id = p_enquiry_id for update;
  if not found then
    raise exception 'Enquiry not found.' using errcode = 'P0002';
  end if;

  select q.id into v_quote from public.quotations q where q.enquiry_id = p_enquiry_id order by q.created_at limit 1;
  if found then
    return v_quote;
  end if;

  if v_status not in ('submitted', 'under_review') then
    raise exception 'Quotations can only be prepared for open enquiries.' using errcode = '22023';
  end if;

  select ed.guest_count into v_guests from public.event_details ed where ed.enquiry_id = p_enquiry_id;
  -- Package pricing for events built with the package builder; the classic editor otherwise.
  v_package := exists (select 1 from public.event_functions f where f.enquiry_id = p_enquiry_id and f.package_id is not null);

  insert into public.quotations (enquiry_id, customer_id, approval_status)
  values (p_enquiry_id, v_customer, 'draft')
  returning id into v_quote;

  insert into public.quotation_versions (quotation_id, version_number, guest_count, valid_until)
  values (v_quote, 1, coalesce(v_guests, 1), today + 14)
  returning id into v_version;

  if v_package then
    perform public.build_package_version(v_version);
  else
    insert into public.quotation_items (version_id, dish_id, dish_name, category_name, cuisine_name,
                                        unit_price, pricing_unit, quantity, sort_order)
    select v_version, m.dish_id, m.dish_name, m.category_name, m.cuisine_name,
           coalesce(m.unit_price, d.price), m.pricing_unit, m.quantity,
           (row_number() over (order by m.created_at, m.category_name, m.dish_name, m.id))::integer
      from public.menu_selections m
      left join public.dishes d on d.id = m.dish_id
     where m.enquiry_id = p_enquiry_id;
  end if;

  if v_status = 'submitted' then
    update public.enquiries set status = 'under_review' where id = p_enquiry_id;
    perform public.notify_customer_of_status(p_enquiry_id, 'under_review', null);
  end if;

  return v_quote;
end;
$$;

-- Re-read the event's functions, packages and current catalogue prices into the draft.
-- Admin overrides on the draft are discarded.
create or replace function public.refresh_package_quotation(p_quotation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quotations;
  v uuid;
begin
  if not public.can_work_on_quotation(p_quotation_id) then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  select * into q from public.quotations where id = p_quotation_id for update;
  if q.approval_status = 'pending_approval' and not public.is_admin() then
    raise exception 'This quotation is waiting for approval and can''t be changed.' using errcode = '22023';
  end if;
  select id into v from public.quotation_versions where quotation_id = q.id and status = 'draft' order by version_number desc limit 1;
  if v is null then
    raise exception 'There is no draft. Start a revision first.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.event_functions where enquiry_id = q.enquiry_id and package_id is not null) then
    raise exception 'This event has no package functions.' using errcode = '22023';
  end if;
  perform public.build_package_version(v);
end;
$$;

-- Edit a package draft. payload:
--   { functions: [{id, notes?, rate_override?, adjustment?, adjustment_note?}],
--     addon_lines: [{id, price_override?}],
--     discount_type?, discount_value?, advance_amount?, valid_until?, terms?, notes_to_customer? }
-- Salespersons may change only notes (notes_to_customer and function notes). Prices, rates,
-- discounts, advance, validity and terms are the admin's.
create or replace function public.save_package_quotation(p_quotation_id uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_adm   boolean := public.is_admin();
  q        public.quotations;
  v        public.quotation_versions;
  f        jsonb;
  l        jsonb;
  v_notes  text;
  v_num    numeric;
  v_dtype  text;
  v_dvalue numeric;
  v_valid  date;
  price_keys text[] := array['rate_override', 'adjustment', 'adjustment_note'];
begin
  if not public.can_work_on_quotation(p_quotation_id) then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  select * into q from public.quotations where id = p_quotation_id for update;
  if q.status = 'accepted' then
    raise exception 'This quotation is final and can no longer be edited.' using errcode = '22023';
  end if;
  if not is_adm and q.approval_status = 'pending_approval' then
    raise exception 'This quotation is waiting for approval and can''t be changed.' using errcode = '22023';
  end if;
  select * into v from public.quotation_versions where quotation_id = q.id and status = 'draft' order by version_number desc limit 1;
  if v.id is null or v.pricing_mode <> 'package' then
    raise exception 'There is no package draft to edit.' using errcode = '22023';
  end if;

  if not is_adm and (
       exists (select 1 from jsonb_array_elements(coalesce(p_payload -> 'functions', '[]')) x, unnest(price_keys) k where x.value ? k)
       or jsonb_array_length(coalesce(p_payload -> 'addon_lines', '[]')) > 0
       or p_payload ?| array['discount_type', 'discount_value', 'advance_amount', 'valid_until', 'terms']) then
    raise exception 'Salespersons can''t change prices, discounts or terms. Ask the owner.' using errcode = '42501';
  end if;

  begin
    for f in select value from jsonb_array_elements(coalesce(p_payload -> 'functions', '[]')) loop
      if not exists (select 1 from public.quotation_functions where id = (f ->> 'id')::uuid and version_id = v.id) then
        raise exception 'Unknown function in this quotation.' using errcode = '22023';
      end if;
      v_notes := nullif(btrim(coalesce(f ->> 'notes', '')), '');
      if char_length(v_notes) > 2000 then
        raise exception 'Keep function notes under 2,000 characters.' using errcode = '22023';
      end if;
      update public.quotation_functions
         set notes = case when f ? 'notes' then v_notes else notes end,
             rate_override = case when f ? 'rate_override'
                                  then public.parse_quote_amount(f ->> 'rate_override', 'The rate', 1000000) else rate_override end,
             adjustment = case when f ? 'adjustment' then coalesce(nullif(btrim(f ->> 'adjustment'), '')::numeric, 0) else adjustment end,
             adjustment_note = case when f ? 'adjustment_note' then left(nullif(btrim(f ->> 'adjustment_note'), ''), 200) else adjustment_note end
       where id = (f ->> 'id')::uuid;
    end loop;

    for l in select value from jsonb_array_elements(coalesce(p_payload -> 'addon_lines', '[]')) loop
      update public.quotation_addon_lines al
         set price_override = public.parse_quote_amount(l ->> 'price_override', 'The add-on price', 100000000)
        from public.quotation_functions qf
       where al.id = (l ->> 'id')::uuid and qf.id = al.quotation_function_id and qf.version_id = v.id;
    end loop;
  exception
    when invalid_text_representation then
      raise exception 'Enter amounts as numbers.' using errcode = '22023';
    when numeric_value_out_of_range then
      raise exception 'These amounts are too large.' using errcode = '22023';
  end;

  v_notes := case when p_payload ? 'notes_to_customer' then nullif(btrim(coalesce(p_payload ->> 'notes_to_customer', '')), '') else v.notes_to_customer end;
  if char_length(v_notes) > 2000 then
    raise exception 'Keep the note to the customer under 2,000 characters.' using errcode = '22023';
  end if;

  if is_adm then
    v_dtype := coalesce(nullif(p_payload ->> 'discount_type', ''), v.discount_type);
    if v_dtype not in ('none', 'amount', 'percent') then
      raise exception 'Choose a discount type.' using errcode = '22023';
    end if;
    v_dvalue := case when p_payload ? 'discount_value'
                     then coalesce(public.parse_quote_amount(p_payload ->> 'discount_value', 'The discount', 1e10), 0)
                     else v.discount_value end;
    if v_dtype = 'none' then v_dvalue := 0; end if;
    if v_dtype = 'percent' and v_dvalue > 100 then
      raise exception 'A percentage discount can''t be more than 100%%.' using errcode = '22023';
    end if;
    begin
      v_valid := case when p_payload ? 'valid_until' then nullif(p_payload ->> 'valid_until', '')::date else v.valid_until end;
    exception when others then
      raise exception 'Enter a valid "valid until" date.' using errcode = '22023';
    end;
    if char_length(p_payload ->> 'terms') > 10000 then
      raise exception 'Keep the terms under 10,000 characters.' using errcode = '22023';
    end if;
    begin
      update public.quotation_versions
         set discount_type = v_dtype,
             discount_value = v_dvalue,
             advance_amount = case when p_payload ? 'advance_amount'
                                   then coalesce(public.parse_quote_amount(p_payload ->> 'advance_amount', 'The advance', 1e10), 0)
                                   else advance_amount end,
             valid_until = v_valid,
             terms = case when p_payload ? 'terms' then nullif(btrim(coalesce(p_payload ->> 'terms', '')), '') else terms end,
             notes_to_customer = v_notes
       where id = v.id;
    exception when numeric_value_out_of_range then
      raise exception 'These amounts are too large.' using errcode = '22023';
    end;
  else
    update public.quotation_versions set notes_to_customer = v_notes where id = v.id;
  end if;
end;
$$;

create or replace function public.submit_quotation_for_approval(p_quotation_id uuid, p_message text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q         public.quotations;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if not public.can_work_on_quotation(p_quotation_id) then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  select * into q from public.quotations where id = p_quotation_id for update;
  if q.approval_status not in ('draft', 'changes_requested', 'rejected') then
    raise exception 'This quotation is already %.', replace(q.approval_status, '_', ' ') using errcode = '22023';
  end if;
  if not exists (select 1 from public.quotation_versions where quotation_id = q.id and status = 'draft') then
    raise exception 'There is no draft to submit. Start a revision first.' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep the message under 1,000 characters.' using errcode = '22023';
  end if;

  update public.quotations
     set approval_status = 'pending_approval', submitted_at = now(), submitted_by = auth.uid(), review_message = null
   where id = q.id;
  perform public.log_quotation_review(q.id, 'submitted', v_message);
  perform public.notify_admins('quotation_review', 'Approval needed: ' || q.quotation_number,
    coalesce((select full_name from public.profiles where id = auth.uid()), 'A salesperson') || ' submitted a quotation for approval.'
      || coalesce(E'\n\n' || v_message, ''),
    q.enquiry_id, q.id);
end;
$$;

-- Admin: ask for changes, or reject. Approval is send_quotation().
create or replace function public.review_quotation(p_quotation_id uuid, p_decision text, p_message text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q         public.quotations;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
  v_status  text;
begin
  if not public.is_admin() then
    raise exception 'Only the owner can review quotations.' using errcode = '42501';
  end if;
  if p_decision not in ('request_changes', 'reject') then
    raise exception 'Choose whether to request changes or reject.' using errcode = '22023';
  end if;
  select * into q from public.quotations where id = p_quotation_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  if q.approval_status <> 'pending_approval' then
    raise exception 'Only a quotation waiting for approval can be reviewed.' using errcode = '22023';
  end if;
  if p_decision = 'request_changes' and v_message is null then
    raise exception 'Tell the salesperson what to change.' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep the message under 1,000 characters.' using errcode = '22023';
  end if;
  v_status := case p_decision when 'request_changes' then 'changes_requested' else 'rejected' end;

  update public.quotations
     set approval_status = v_status, reviewed_at = now(), reviewed_by = auth.uid(), review_message = v_message
   where id = q.id;
  perform public.log_quotation_review(q.id, v_status, v_message);
  perform public.notify_quotation_preparer(q.id,
    case p_decision when 'request_changes' then 'Changes requested: ' else 'Quotation rejected: ' end || q.quotation_number,
    coalesce(v_message, 'The owner rejected this quotation.'));
end;
$$;

-- send_quotation(): unchanged behaviour for the owner's own quotations, plus the package and
-- approval rules. Sending IS the approval.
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
    raise exception 'Only the owner can approve and send quotations.' using errcode = '42501';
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

  if v.pricing_mode = 'package' then
    if not exists (select 1 from public.quotation_functions f where f.version_id = v.id) then
      raise exception 'Add at least one function before sending.' using errcode = '22023';
    end if;
    if v.pricing_pending then
      raise exception 'Pending admin pricing: set a rate for every function and a price for every add-on first.' using errcode = '22023';
    end if;
  else
    if not exists (select 1 from public.quotation_items i where i.version_id = v.id) then
      raise exception 'Add at least one item before sending.' using errcode = '22023';
    end if;
    if v.pricing_mode = 'itemised'
       and exists (select 1 from public.quotation_items i where i.version_id = v.id and i.unit_price is null) then
      raise exception 'Set a price for every item, or switch to per-person pricing.' using errcode = '22023';
    end if;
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
  if v.total_amount <= 0 then
    raise exception 'The total must be more than zero.' using errcode = '22023';
  end if;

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
     set status = 'sent', current_version_id = v.id, customer_response_note = null, responded_at = null,
         approval_status = 'approved', reviewed_at = now(), reviewed_by = auth.uid(), review_message = null
   where id = q.id;

  if e_status <> 'quoted' then
    update public.enquiries set status = 'quoted' where id = q.enquiry_id;
  end if;

  if p_decision is not null then
    insert into public.quotation_negotiations (quotation_id, version_id, actor_id, actor_role, kind, amount,
                                               guest_count, message)
    values (q.id, v.id, auth.uid(), 'admin', p_decision, v.total_amount, v.guest_count, v_message);
  end if;

  perform public.log_quotation_review(q.id, 'approved', v_message);
  perform public.notify_quotation_preparer(q.id, 'Approved & sent: ' || q.quotation_number,
    'The owner approved the quotation and sent it to the customer. Download the PDF from the event page.');

  if q.customer_id is not null then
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
  end if;
end;
$$;

create or replace function public.create_quotation_revision(p_quotation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  q        record;
  src      record;
  v_new    uuid;
  e_status text;
  today    date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.can_work_on_quotation(p_quotation_id) then
    raise exception 'Only the owner or the assigned salesperson can revise quotations.' using errcode = '42501';
  end if;

  select * into q from public.quotations where id = p_quotation_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  if q.status = 'accepted' then
    raise exception 'An accepted quotation can''t be revised.' using errcode = '22023';
  end if;
  if q.approval_status = 'pending_approval' and not public.is_admin() then
    raise exception 'This quotation is waiting for approval.' using errcode = '22023';
  end if;

  select v.id into v_new from public.quotation_versions v where v.quotation_id = q.id and v.status = 'draft' limit 1;
  if found then
    return v_new;
  end if;

  select e.status into e_status from public.enquiries e where e.id = q.enquiry_id;
  if e_status not in ('submitted', 'under_review', 'quoted') then
    raise exception 'This enquiry is %, so the quotation can''t be revised.', replace(e_status, '_', ' ')
      using errcode = '22023';
  end if;

  select * into src from public.quotation_versions where quotation_id = q.id order by version_number desc limit 1;

  insert into public.quotation_versions (quotation_id, version_number, pricing_mode, guest_count, per_person_rate,
                                         additional_charges, discount_type, discount_value, gst_rate,
                                         advance_amount, terms, notes_to_customer, valid_until)
  values (q.id, src.version_number + 1, src.pricing_mode, src.guest_count, src.per_person_rate,
          src.additional_charges, src.discount_type, src.discount_value, src.gst_rate,
          src.advance_amount, src.terms, src.notes_to_customer,
          case when src.valid_until >= today then src.valid_until else today + 14 end)
  returning id into v_new;

  if src.pricing_mode = 'package' then
    perform public.copy_package_version(src.id, v_new);
    update public.quotation_versions set updated_at = now() where id = v_new;
  else
    insert into public.quotation_items (version_id, dish_id, dish_name, description, category_name, cuisine_name,
                                        unit_price, pricing_unit, quantity, sort_order)
    select v_new, i.dish_id, i.dish_name, i.description, i.category_name, i.cuisine_name,
           i.unit_price, i.pricing_unit, i.quantity, i.sort_order
      from public.quotation_items i
     where i.version_id = src.id;
  end if;

  -- A new draft needs approval again (the owner's own drafts are approved when sent).
  update public.quotations set approval_status = 'draft', review_message = null where id = q.id;
  return v_new;
end;
$$;

create or replace function public.discard_quotation_draft(p_quotation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status   text;
  v_approval text;
  v_version  uuid;
begin
  if not public.can_work_on_quotation(p_quotation_id) then
    raise exception 'Only the owner or the assigned salesperson can discard drafts.' using errcode = '42501';
  end if;

  select q.status, q.approval_status into v_status, v_approval from public.quotations q where q.id = p_quotation_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  if v_approval = 'pending_approval' and not public.is_admin() then
    raise exception 'This quotation is waiting for approval.' using errcode = '22023';
  end if;

  select v.id into v_version from public.quotation_versions v
   where v.quotation_id = p_quotation_id and v.status = 'draft' limit 1;
  if not found then
    raise exception 'There is no draft to discard.' using errcode = '22023';
  end if;

  if v_status = 'draft' then
    delete from public.quotations where id = p_quotation_id;
    return true;
  end if;
  delete from public.quotation_versions where id = v_version;
  -- Back to the approved, sent version.
  update public.quotations set approval_status = 'approved' where id = p_quotation_id;
  return false;
end;
$$;

-- After the customer confirms (by phone, in person …): the approved & sent quotation is
-- accepted and the event becomes Final (enquiry status 'confirmed').
create or replace function public.mark_event_final(p_enquiry_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e       public.enquiries;
  q       public.quotations;
  v       public.quotation_versions;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  today   date := (now() at time zone 'Asia/Kolkata')::date;
  is_adm  boolean := public.is_admin();
begin
  if not (is_adm or public.is_assigned_enquiry(p_enquiry_id)) then
    raise exception 'Event not found.' using errcode = 'P0002';
  end if;
  select * into e from public.enquiries where id = p_enquiry_id for update;
  if e.status <> 'quoted' then
    raise exception 'Only an event with an approved quotation sent to the customer can be marked Final.' using errcode = '22023';
  end if;
  select * into q from public.quotations where enquiry_id = e.id and status = 'sent' and approval_status = 'approved'
   order by created_at limit 1 for update;
  if q.id is null then
    raise exception 'There is no approved quotation awaiting the customer.' using errcode = '22023';
  end if;
  select * into v from public.quotation_versions where id = q.current_version_id;
  if v.valid_until < today then
    raise exception 'The quotation expired on %. Send an updated one first.', to_char(v.valid_until, 'FMDD Mon YYYY') using errcode = '22023';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'Keep the note under 1,000 characters.' using errcode = '22023';
  end if;

  update public.quotations set status = 'accepted', responded_at = now(), customer_response_note = v_note where id = q.id;
  delete from public.quotation_versions where quotation_id = q.id and status = 'draft';
  update public.enquiries set status = 'confirmed' where id = e.id;

  insert into public.admin_notes (enquiry_id, author_id, body)
  values (e.id, null, format('Marked Final by %s: the customer confirmed quotation %s (version %s, %s).',
                             coalesce((select full_name from public.profiles where id = auth.uid()), 'staff'),
                             q.quotation_number, v.version_number, to_char(v.total_amount, 'FM999999999990.00'))
                      || coalesce(E'\n\n"' || v_note || '"', ''));
  perform public.log_quotation_review(q.id, 'marked_final', v_note);
  if not is_adm then
    perform public.notify_admins('quotation_accepted', 'Event final: ' || e.enquiry_number,
      coalesce((select full_name from public.profiles where id = auth.uid()), 'A salesperson')
        || ' marked the event Final (quotation ' || q.quotation_number || ').', e.id, q.id);
  end if;
  perform public.notify_customer_of_status(e.id, 'confirmed', null);
end;
$$;

-- -----------------------------------------------------------------------------
-- Email: recipient for customers without accounts; deliberate admin resend.
-- -----------------------------------------------------------------------------

drop function if exists public.begin_quotation_email(uuid);
create or replace function public.begin_quotation_email(p_quotation_id uuid, p_resend boolean default false)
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
  if q.status not in ('sent', 'accepted') or q.approval_status <> 'approved' or q.current_version_id is null then
    raise exception 'Only an approved, sent quotation can be emailed.' using errcode = '22023';
  end if;
  select * into v from public.quotation_versions where id = q.current_version_id;
  if v.status <> 'sent' then
    raise exception 'Only an approved, sent quotation can be emailed.' using errcode = '22023';
  end if;

  select coalesce(nullif(btrim(p.email), ''), nullif(btrim(c.email), '')) into em
    from public.enquiries e
    left join public.profiles p on p.id = e.customer_id
    left join public.customers c on c.id = e.customer_ref
   where e.id = q.enquiry_id;
  if em is null then
    raise exception 'The customer has no email address.' using errcode = '22023';
  end if;

  insert into public.quotation_emails (quotation_id, version_id, recipient_email, status, requested_by)
  values (q.id, v.id, em, 'failed', auth.uid())
  on conflict (version_id) do nothing;

  select * into rec from public.quotation_emails where version_id = v.id for update;

  if rec.status = 'sending' and rec.updated_at > now() - interval '2 minutes' then
    return jsonb_build_object('action', 'in_progress', 'version_id', v.id, 'recipient', rec.recipient_email);
  end if;
  if rec.status = 'sent' and not coalesce(p_resend, false) then
    return jsonb_build_object('action', 'already_sent', 'version_id', v.id, 'recipient', rec.recipient_email,
                              'message_id', rec.resend_message_id, 'sent_at', rec.sent_at);
  end if;

  update public.quotation_emails
     set status = 'sending', attempts = attempts + 1, recipient_email = em, requested_by = auth.uid(), last_error = null,
         -- A deliberate resend needs a new idempotency key, or Resend would drop it as a duplicate.
         key_generation = key_generation + case when rec.status = 'sent' then 1 else 0 end
   where id = rec.id
   returning * into rec;

  if coalesce(p_resend, false) and rec.attempts > 1 then
    perform public.write_audit('quotation.email_resent', 'quotation_emails', rec.id::text, null,
      jsonb_build_object('recipient', rec.recipient_email, 'attempts', rec.attempts), jsonb_build_object('quotation_number', q.quotation_number));
  end if;

  return jsonb_build_object('action', 'send', 'version_id', v.id, 'recipient', rec.recipient_email,
                            'idempotency_key', 'quotation-email/' || v.id || '/' || rec.key_generation);
end;
$$;

-- -----------------------------------------------------------------------------
-- Audit: approval status changes; package price overrides in the version log
-- -----------------------------------------------------------------------------

create or replace function public.quotations_approval_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.approval_status is distinct from old.approval_status then
    perform public.write_audit('approval.' || new.approval_status, 'quotations', new.id::text,
      jsonb_build_object('approval_status', old.approval_status),
      jsonb_build_object('approval_status', new.approval_status, 'review_message', new.review_message),
      jsonb_build_object('quotation_number', new.quotation_number, 'enquiry_id', new.enquiry_id));
  end if;
  return null;
end;
$$;

drop trigger if exists quotations_approval_audit on public.quotations;
create trigger quotations_approval_audit after update of approval_status on public.quotations
  for each row execute function public.quotations_approval_audit();

create or replace function public.quotation_versions_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  prev      jsonb;
  overrides jsonb;
  totals    text[] := array['version_number', 'pricing_mode', 'guest_count', 'per_person_rate', 'subtotal',
                            'additional_charges_total', 'discount_amount', 'gst_rate', 'gst_amount',
                            'total_amount', 'advance_amount', 'valid_until'];
  k         text;
  cur       jsonb := '{}'::jsonb;
begin
  if not (new.status = 'sent' and old.status is distinct from 'sent') then
    return null;
  end if;

  foreach k in array totals loop
    cur := cur || jsonb_build_object(k, to_jsonb(new) -> k);
  end loop;

  select (select jsonb_object_agg(t, to_jsonb(v) -> t) from unnest(totals) t)
    into prev
    from public.quotation_versions v
   where v.quotation_id = new.quotation_id and v.id <> new.id and v.status in ('sent', 'superseded')
   order by v.version_number desc
   limit 1;

  if new.pricing_mode = 'package' then
    select jsonb_agg(x) into overrides from (
      select jsonb_build_object('dish_name', f.name || ' (rate)', 'catalogue_price', f.catalogue_rate, 'quoted_price', f.rate) x
        from public.quotation_functions f
       where f.version_id = new.id and f.rate_override is not null and f.rate_override is distinct from f.catalogue_rate
      union all
      select jsonb_build_object('dish_name', f.name || ' (adjustment)', 'catalogue_price', 0, 'quoted_price', f.adjustment)
        from public.quotation_functions f where f.version_id = new.id and f.adjustment <> 0
      union all
      select jsonb_build_object('dish_name', l.name, 'catalogue_price', l.catalogue_price, 'quoted_price', l.unit_price)
        from public.quotation_addon_lines l join public.quotation_functions f on f.id = l.quotation_function_id
       where f.version_id = new.id and l.price_override is not null and l.price_override is distinct from l.catalogue_price) s;
  else
    select jsonb_agg(jsonb_build_object('dish_name', i.dish_name, 'catalogue_price', d.price,
                                        'quoted_price', i.unit_price) order by i.sort_order)
      into overrides
      from public.quotation_items i
      join public.dishes d on d.id = i.dish_id
     where i.version_id = new.id and d.price is not null and i.unit_price is distinct from d.price;
  end if;

  perform public.write_audit(
    'quotation.version_sent', 'quotation_versions', new.id::text, prev, cur,
    jsonb_build_object('quotation_id', new.quotation_id,
                       'quotation_number', (select q.quotation_number from public.quotations q where q.id = new.quotation_id),
                       'price_overrides', coalesce(overrides, '[]'::jsonb)));
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS and grants
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['quotation_functions', 'quotation_addon_lines', 'quotation_reviews'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "%s: read" on public.%I', t, t);
    execute format('drop policy if exists "deny deactivated users" on public.%I', t);
    execute format('create policy "deny deactivated users" on public.%I as restrictive for all to authenticated '
                   'using ((select public.is_not_deactivated())) with check ((select public.is_not_deactivated()))', t);
  end loop;
end;
$$;

create policy "quotation_functions: read" on public.quotation_functions for select to authenticated
  using (public.can_view_version(version_id));
create policy "quotation_addon_lines: read" on public.quotation_addon_lines for select to authenticated
  using (exists (select 1 from public.quotation_functions f where f.id = quotation_function_id and public.can_view_version(f.version_id)));
drop policy if exists "quotation_reviews: staff read" on public.quotation_reviews;
create policy "quotation_reviews: staff read" on public.quotation_reviews for select to authenticated
  using (public.can_work_on_quotation(quotation_id));

do $$
declare
  f text;
begin
  foreach f in array array[
    'version_is_draft(uuid)', 'quotation_addon_lines_before_write()', 'quotation_addon_lines_after_write()',
    'quotation_functions_before_write()', 'quotation_functions_after_write()', 'quotation_functions_guests_changed()',
    'build_package_version(uuid)', 'copy_package_version(uuid, uuid)', 'log_quotation_review(uuid, text, text)',
    'notify_quotation_preparer(uuid, text, text)', 'quotations_approval_audit()', 'quotation_versions_audit()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'can_work_on_quotation(uuid)', 'can_view_version(uuid)', 'create_quotation(uuid)', 'refresh_package_quotation(uuid)',
    'save_package_quotation(uuid, jsonb)', 'submit_quotation_for_approval(uuid, text)', 'review_quotation(uuid, text, text)',
    'send_quotation(uuid, text, text)', 'create_quotation_revision(uuid)', 'discard_quotation_draft(uuid)',
    'mark_event_final(uuid, text)', 'begin_quotation_email(uuid, boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
