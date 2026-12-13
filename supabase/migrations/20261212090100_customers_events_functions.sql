-- =============================================================================
-- Surinder Caterers – customers, events and functions (upgrade Phase 3 data)
--
-- * customers: one row per customer or lead. No login needed. Existing customer accounts
--   get a customer row linked by profile_id (their profile and login are untouched).
-- * enquiries stays the EVENT record (an enquiry + its event_details). New columns:
--   customer_ref (→ customers, always set), source (account / public / walk_in / phone /
--   admin), created_by, idempotency_key. customer_id (→ profiles) becomes optional: only
--   events from customer ACCOUNTS have one. contact_email becomes optional (walk-ins).
-- * event_functions: several functions per event (Mehendi, Haldi, Wedding …), each with
--   date, time, guests, food preference, package, segment and notes; function_dishes and
--   function_addons hold its menu and add-ons (snapshots of names).
-- * event_details stays and is kept in step as the event summary (earliest date, largest
--   guest count, venue), so existing pages, exports and PDFs keep working.
-- * Backfill: every existing enquiry gets one function built from its event_details and
--   its menu_selections (copied, not moved). Old tables and rows are NOT changed.
-- * Writes go only through validated SECURITY DEFINER functions: staff_save_event() for
--   staff, and (next migration) submit_public_enquiry() for the public website.
-- Rollback: supabase/rollbacks/20261212090100_customers_events_functions.down.sql
-- Safe to re-run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- customers
-- -----------------------------------------------------------------------------

create table if not exists public.customers (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone         text check (phone ~ '^\+?[0-9 ()-]{7,20}$'),
  email         text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  company_name  text check (char_length(company_name) <= 150),
  gst_number    text check (gst_number ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  address       text check (char_length(address) <= 500),
  profile_id    uuid unique references public.profiles (id) on delete set null,
  source        text not null check (source in ('account', 'public', 'walk_in', 'phone', 'admin')),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists customers_email_idx on public.customers (lower(email));
create index if not exists customers_phone_idx on public.customers (regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'));
create index if not exists customers_created_by_idx on public.customers (created_by);

drop trigger if exists customers_set_updated_at on public.customers;
create trigger customers_set_updated_at before update on public.customers for each row execute function public.set_updated_at();

-- Existing customer accounts → customer rows (only those not linked yet).
insert into public.customers (full_name, phone, email, company_name, gst_number, address, profile_id, source, created_at)
select coalesce(nullif(btrim(p.full_name), ''), split_part(p.email, '@', 1), 'Customer'),
       p.phone, nullif(p.email, ''), p.company_name, p.gst_number, p.address, p.id, 'account', p.created_at
  from public.profiles p
 where p.role = 'customer'
   and not exists (select 1 from public.customers c where c.profile_id = p.id);

-- -----------------------------------------------------------------------------
-- enquiries (events): new columns
-- -----------------------------------------------------------------------------

alter table public.enquiries alter column customer_id drop not null;
alter table public.enquiries alter column contact_email drop not null;
alter table public.quotations alter column customer_id drop not null;

alter table public.enquiries
  add column if not exists customer_ref    uuid references public.customers (id) on delete restrict,
  add column if not exists source          text not null default 'account',
  add column if not exists created_by      uuid references public.profiles (id) on delete set null,
  add column if not exists idempotency_key uuid;

alter table public.enquiries drop constraint if exists enquiries_source_check;
alter table public.enquiries add constraint enquiries_source_check
  check (source in ('account', 'public', 'walk_in', 'phone', 'admin'));
create unique index if not exists enquiries_idempotency_key on public.enquiries (idempotency_key) where idempotency_key is not null;
create index if not exists enquiries_customer_ref_idx on public.enquiries (customer_ref);

-- Backfill without touching updated_at (it records real business changes, not this migration).
alter table public.enquiries disable trigger enquiries_set_updated_at;
update public.enquiries e
   set customer_ref = c.id
  from public.customers c
 where e.customer_ref is null and c.profile_id = e.customer_id;
alter table public.enquiries enable trigger enquiries_set_updated_at;

-- Every enquiry from a customer ACCOUNT is linked to (or creates) that account's customer row.
create or replace function public.enquiries_link_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.profiles;
begin
  if new.customer_ref is null and new.customer_id is not null then
    select c.id into new.customer_ref from public.customers c where c.profile_id = new.customer_id;
    if new.customer_ref is null then
      select * into p from public.profiles where id = new.customer_id;
      insert into public.customers (full_name, phone, email, company_name, gst_number, address, profile_id, source)
      values (coalesce(nullif(btrim(p.full_name), ''), new.contact_name), p.phone, nullif(p.email, ''), p.company_name,
              p.gst_number, p.address, p.id, 'account')
      returning id into new.customer_ref;
    end if;
  end if;
  if new.customer_ref is null then
    raise exception 'An event needs a customer.' using errcode = '23502';
  end if;
  return new;
end;
$$;

drop trigger if exists enquiries_link_customer on public.enquiries;
create trigger enquiries_link_customer
  before insert on public.enquiries
  for each row execute function public.enquiries_link_customer();

-- Phase 2 rule, adjusted: an enquiry's customer_id (when present) must be a customer account.
create or replace function public.enquiries_require_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.customer_id is not null
     and not exists (select 1 from public.profiles p where p.id = new.customer_id and p.role = 'customer') then
    raise exception 'Enquiries can only be created for customer accounts.' using errcode = '42501';
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (select 1 from public.enquiries where customer_ref is null) then
    alter table public.enquiries alter column customer_ref set not null;
  end if;
end;
$$;

-- customer_ref, source, created_by and idempotency_key are set once.
create or replace function public.enquiries_protect_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.enquiry_number is distinct from old.enquiry_number
     or new.customer_id is distinct from old.customer_id
     or new.submitted_at is distinct from old.submitted_at
     or (current_user in ('anon', 'authenticated')
         and (new.customer_ref is distinct from old.customer_ref or new.source is distinct from old.source
              or new.created_by is distinct from old.created_by
              or new.idempotency_key is distinct from old.idempotency_key)) then
    raise exception 'enquiry_number, customer, source and submitted_at cannot be changed'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Functions under an event
-- -----------------------------------------------------------------------------

create table if not exists public.event_functions (
  id               uuid primary key default gen_random_uuid(),
  enquiry_id       uuid not null references public.enquiries (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 80),
  function_date    date not null,
  function_time    time,
  guest_count      integer not null check (guest_count between 1 and 100000),
  food_preference  text check (food_preference in ('veg', 'non_veg', 'both')),  -- NULL only on migrated history
  segment          text not null default 'standard' check (segment in ('standard', 'corporate', 'small_event')),
  package_id       uuid references public.packages (id) on delete restrict,       -- NULL only on migrated history
  notes            text check (char_length(notes) <= 2000),
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists event_functions_enquiry_idx on public.event_functions (enquiry_id, sort_order);
create index if not exists event_functions_date_idx on public.event_functions (function_date);

create table if not exists public.function_dishes (
  id              uuid primary key default gen_random_uuid(),
  function_id     uuid not null references public.event_functions (id) on delete cascade,
  dish_id         uuid references public.dishes (id) on delete set null,
  dish_name       text not null,
  category_name   text,
  dietary_labels  text[] not null default '{}',
  sort_order      integer not null default 0
);
create index if not exists function_dishes_function_idx on public.function_dishes (function_id, sort_order);

create table if not exists public.function_addons (
  id           uuid primary key default gen_random_uuid(),
  function_id  uuid not null references public.event_functions (id) on delete cascade,
  addon_id     uuid references public.addons (id) on delete set null,
  addon_name   text not null,
  quantity     numeric(10, 2) not null default 1 check (quantity > 0 and quantity <= 100000),
  notes        text check (char_length(notes) <= 500),
  sort_order   integer not null default 0
);
create index if not exists function_addons_function_idx on public.function_addons (function_id, sort_order);

drop trigger if exists event_functions_set_updated_at on public.event_functions;
create trigger event_functions_set_updated_at before update on public.event_functions for each row execute function public.set_updated_at();

-- Backfill: one function per existing enquiry, from its event details and requested menu.
do $$
declare
  e record;
  f uuid;
  pref text;
begin
  for e in
    select en.id, ed.event_type, ed.event_type_other, ed.event_date, ed.event_time, ed.guest_count
      from public.enquiries en join public.event_details ed on ed.enquiry_id = en.id
     where not exists (select 1 from public.event_functions ef where ef.enquiry_id = en.id)
  loop
    select case
             when bool_or('non_vegetarian' = any (m.dietary_labels)) and bool_or(not ('non_vegetarian' = any (m.dietary_labels))) then 'both'
             when bool_or('non_vegetarian' = any (m.dietary_labels)) then 'non_veg'
             when count(*) > 0 then 'veg'
           end
      into pref
      from public.menu_selections m where m.enquiry_id = e.id;

    insert into public.event_functions (enquiry_id, name, function_date, function_time, guest_count, food_preference, sort_order)
    values (e.id,
            case when e.event_type = 'other' then coalesce(e.event_type_other, 'Event') else initcap(e.event_type) end,
            e.event_date, e.event_time, e.guest_count, pref, 1)
    returning id into f;

    insert into public.function_dishes (function_id, dish_id, dish_name, category_name, dietary_labels, sort_order)
    select f, m.dish_id, m.dish_name, m.category_name, m.dietary_labels,
           (row_number() over (order by m.created_at, m.category_name, m.dish_name))::integer
      from public.menu_selections m where m.enquiry_id = e.id;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Visibility helpers
-- -----------------------------------------------------------------------------

-- Can the caller see this customer record? Admin: all. Salesperson: customers they created
-- or whose events are assigned to them. Customer account: their own linked record.
create or replace function public.can_view_customer(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or (public.is_salesperson() and exists (
            select 1 from public.customers c where c.id = p_customer_id
               and (c.created_by = (select auth.uid())
                    or exists (select 1 from public.enquiries e
                                where e.customer_ref = c.id and e.assigned_to = (select auth.uid())))))
      or exists (select 1 from public.customers c where c.id = p_customer_id and c.profile_id = (select auth.uid()));
$$;

-- Can the caller see this event (enquiry) and everything under it?
create or replace function public.can_view_enquiry(p_enquiry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or public.is_assigned_enquiry(p_enquiry_id)
      or exists (select 1 from public.enquiries e where e.id = p_enquiry_id and e.customer_id = (select auth.uid()));
$$;

create or replace function public.can_view_function(p_function_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.event_functions f where f.id = p_function_id and public.can_view_enquiry(f.enquiry_id));
$$;

-- -----------------------------------------------------------------------------
-- Writing functions: shared validation (internal; not callable through the API)
-- p_public: true for the public website (dates from tomorrow, standard segment only).
-- -----------------------------------------------------------------------------

create or replace function public.write_event_functions(p_enquiry_id uuid, p_functions jsonb, p_public boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today     date := (now() at time zone 'Asia/Kolkata')::date;
  fn        jsonb;
  idx       integer;
  v_fid     uuid;
  v_name    text;
  v_date    date;
  v_time    time;
  v_guests  numeric;
  v_pref    text;
  v_segment text;
  v_pkg     public.packages;
  v_notes   text;
  dish      jsonb;
  d_idx     integer;
  d         record;
  ad        jsonb;
  a         record;
  v_qty     numeric;
  course    record;
  n_in      integer;
  v_dish_ids uuid[];
  v_min_date date := today + (case when p_public then 1 else 0 end);
  v_min_label text := case when p_public then 'tomorrow' else 'today' end;
begin
  if jsonb_typeof(p_functions) <> 'array' or jsonb_array_length(p_functions) not between 1 and 20 then
    raise exception 'Add between 1 and 20 functions.' using errcode = '22023';
  end if;

  delete from public.event_functions where enquiry_id = p_enquiry_id;

  for fn, idx in select value, ordinality::integer from jsonb_array_elements(p_functions) with ordinality loop
    v_name := nullif(btrim(coalesce(fn ->> 'name', '')), '');
    if v_name is null or char_length(v_name) > 80 then
      raise exception 'Function %: enter a name (up to 80 characters).', idx using errcode = '22023';
    end if;
    begin
      v_date := (fn ->> 'function_date')::date;
      v_time := nullif(fn ->> 'function_time', '')::time;
    exception when others then
      raise exception '%: enter a valid date and time.', v_name using errcode = '22023';
    end;
    if v_date is null or v_date < v_min_date then
      raise exception '%: the date must be from % onwards.', v_name, v_min_label using errcode = '22023';
    end if;
    if v_date > today + 730 then
      raise exception '%: the date must be within the next two years.', v_name using errcode = '22023';
    end if;
    begin
      v_guests := (fn ->> 'guest_count')::numeric;
    exception when others then
      v_guests := null;
    end;
    if v_guests is null or v_guests <> trunc(v_guests) or v_guests not between 1 and 100000 then
      raise exception '%: guest count must be a whole number between 1 and 100,000.', v_name using errcode = '22023';
    end if;
    v_pref := fn ->> 'food_preference';
    if v_pref is null or v_pref not in ('veg', 'non_veg', 'both') then
      raise exception '%: choose Veg, Non-Veg or Both.', v_name using errcode = '22023';
    end if;
    v_segment := coalesce(nullif(fn ->> 'segment', ''), 'standard');
    if p_public then
      v_segment := 'standard';
    elsif v_segment not in ('standard', 'corporate', 'small_event') then
      raise exception '%: invalid pricing segment.', v_name using errcode = '22023';
    end if;

    v_pkg := null;
    begin
      select * into v_pkg from public.packages p where p.id = (fn ->> 'package_id')::uuid and p.is_active;
    exception when others then
      v_pkg := null;
    end;
    if v_pkg.id is null then
      raise exception '%: choose a package.', v_name using errcode = '22023';
    end if;
    v_notes := nullif(btrim(coalesce(fn ->> 'notes', '')), '');
    if char_length(v_notes) > 2000 then
      raise exception '%: keep the notes under 2,000 characters.', v_name using errcode = '22023';
    end if;

    insert into public.event_functions (enquiry_id, name, function_date, function_time, guest_count, food_preference,
                                        segment, package_id, notes, sort_order)
    values (p_enquiry_id, v_name, v_date, v_time, v_guests::integer, v_pref, v_segment, v_pkg.id, v_notes, idx)
    returning id into v_fid;

    -- Dishes ---------------------------------------------------------------------
    if jsonb_typeof(coalesce(fn -> 'dishes', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(fn -> 'dishes', '[]'::jsonb)) > 200 then
      raise exception '%: choose at most 200 dishes.', v_name using errcode = '22023';
    end if;
    v_dish_ids := '{}';
    for dish, d_idx in select value, ordinality::integer from jsonb_array_elements(coalesce(fn -> 'dishes', '[]'::jsonb)) with ordinality loop
      begin
        select ds.id, ds.name, ds.dietary_labels, ds.category_id, c.name as category_name
          into d
          from public.dishes ds join public.categories c on c.id = ds.category_id
         where ds.id = (case jsonb_typeof(dish) when 'object' then dish ->> 'dish_id' else dish #>> '{}' end)::uuid
           and ds.is_available and c.is_active;
      exception when others then
        d := null;
      end;
      if d.id is null then
        raise exception '%: one of the dishes is not available.', v_name using errcode = '22023';
      end if;
      if d.id = any (v_dish_ids) then
        continue;
      end if;
      if v_pref = 'veg' and 'non_vegetarian' = any (d.dietary_labels) then
        raise exception '%: "%" is not vegetarian.', v_name, d.name using errcode = '22023';
      end if;
      v_dish_ids := v_dish_ids || d.id;
      insert into public.function_dishes (function_id, dish_id, dish_name, category_name, dietary_labels, sort_order)
      values (v_fid, d.id, d.name, d.category_name, d.dietary_labels, d_idx);
    end loop;

    -- Package menus: every dish must belong to one of the package's courses, within its allowance.
    if not v_pkg.is_custom and cardinality(v_dish_ids) > 0 then
      if exists (select 1 from public.dishes ds where ds.id = any (v_dish_ids)
                    and not exists (select 1 from public.package_courses pc
                                     where pc.package_id = v_pkg.id and pc.choices > 0 and ds.category_id = any (pc.category_ids))) then
        raise exception '%: some dishes are not part of the % package. Choose the Custom package to pick any dish.',
          v_name, v_pkg.name using errcode = '22023';
      end if;
      for course in select * from public.package_courses pc where pc.package_id = v_pkg.id and pc.choices > 0 loop
        select count(*) into n_in from public.dishes ds where ds.id = any (v_dish_ids) and ds.category_id = any (course.category_ids);
        if n_in > course.choices then
          raise exception '%: the % package includes % choice(s) of %; % were selected.',
            v_name, v_pkg.name, course.choices, lower(course.label), n_in using errcode = '22023';
        end if;
      end loop;
    end if;

    -- Add-ons -----------------------------------------------------------------------
    if jsonb_typeof(coalesce(fn -> 'addons', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(fn -> 'addons', '[]'::jsonb)) > 40 then
      raise exception '%: choose at most 40 add-ons.', v_name using errcode = '22023';
    end if;
    for ad, d_idx in select value, ordinality::integer from jsonb_array_elements(coalesce(fn -> 'addons', '[]'::jsonb)) with ordinality loop
      begin
        select ao.id, ao.name into a from public.addons ao
         where ao.id = (case jsonb_typeof(ad) when 'object' then ad ->> 'addon_id' else ad #>> '{}' end)::uuid and ao.is_active;
      exception when others then
        a := null;
      end;
      if a.id is null then
        raise exception '%: one of the add-ons is not available.', v_name using errcode = '22023';
      end if;
      if exists (select 1 from public.function_addons fa where fa.function_id = v_fid and fa.addon_id = a.id) then
        continue;
      end if;
      v_qty := 1;
      if jsonb_typeof(ad) = 'object' and nullif(ad ->> 'quantity', '') is not null then
        begin
          v_qty := round((ad ->> 'quantity')::numeric, 2);
        exception when others then
          v_qty := null;
        end;
        if v_qty is null or v_qty <= 0 or v_qty > 100000 then
          raise exception '%: invalid quantity for "%".', v_name, a.name using errcode = '22023';
        end if;
      end if;
      insert into public.function_addons (function_id, addon_id, addon_name, quantity, notes, sort_order)
      values (v_fid, a.id, a.name, v_qty,
              left(nullif(btrim(coalesce(case when jsonb_typeof(ad) = 'object' then ad ->> 'notes' end, '')), ''), 500), d_idx);
    end loop;
  end loop;
end;
$$;

-- Event-level details, kept as the summary of the functions (earliest date, largest guest count).
create or replace function public.write_event_summary(p_enquiry_id uuid, p_event jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type    text := p_event ->> 'event_type';
  v_other   text := nullif(btrim(coalesce(p_event ->> 'event_type_other', '')), '');
  v_venue   text := nullif(btrim(coalesce(p_event ->> 'venue_name', '')), '');
  v_address text := nullif(btrim(coalesce(p_event ->> 'venue_address', '')), '');
  v_service text := coalesce(nullif(p_event ->> 'service_type', ''), 'buffet');
  v_dietary text := nullif(btrim(coalesce(p_event ->> 'dietary_requirements', '')), '');
  v_special text := nullif(btrim(coalesce(p_event ->> 'special_instructions', '')), '');
  first_fn  public.event_functions;
  v_guests  integer;
begin
  if v_type is null or v_type not in ('wedding', 'reception', 'engagement', 'sangeet', 'mehendi', 'birthday', 'anniversary',
                                      'corporate', 'religious', 'housewarming', 'festival', 'other') then
    raise exception 'Choose the type of event.' using errcode = '22023';
  end if;
  if v_type = 'other' and v_other is null then
    raise exception 'Describe the type of event.' using errcode = '22023';
  end if;
  if v_type <> 'other' then v_other := null; end if;
  if v_venue is null or char_length(v_venue) > 200 or char_length(v_other) > 80 or char_length(v_address) > 500 then
    raise exception 'Enter the event location (up to 200 characters).' using errcode = '22023';
  end if;
  if v_service not in ('buffet', 'plated', 'live_counters', 'family_style', 'packed_meals', 'mixed') then
    raise exception 'Choose a service style.' using errcode = '22023';
  end if;
  if char_length(v_dietary) > 1000 or char_length(v_special) > 2000 then
    raise exception 'Keep the instructions shorter.' using errcode = '22023';
  end if;

  select * into first_fn from public.event_functions where enquiry_id = p_enquiry_id
   order by function_date, function_time nulls last, sort_order limit 1;
  select max(guest_count) into v_guests from public.event_functions where enquiry_id = p_enquiry_id;

  insert into public.event_details (enquiry_id, event_type, event_type_other, event_date, event_time, venue_name, venue_address,
                                    guest_count, service_type, dietary_requirements, special_instructions)
  values (p_enquiry_id, v_type, v_other, first_fn.function_date, first_fn.function_time, v_venue, v_address, v_guests,
          v_service, v_dietary, v_special)
  on conflict (enquiry_id) do update
    set event_type = excluded.event_type, event_type_other = excluded.event_type_other, event_date = excluded.event_date,
        event_time = excluded.event_time, venue_name = excluded.venue_name, venue_address = excluded.venue_address,
        guest_count = excluded.guest_count, service_type = excluded.service_type,
        dietary_requirements = excluded.dietary_requirements, special_instructions = excluded.special_instructions;
end;
$$;

-- Validated customer details from JSON → a new customers row. Returns its id.
create or replace function public.create_customer_record(p_customer jsonb, p_source text, p_require_email boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name    text := nullif(btrim(coalesce(p_customer ->> 'full_name', '')), '');
  v_phone   text := nullif(btrim(coalesce(p_customer ->> 'phone', '')), '');
  v_email   text := nullif(lower(btrim(coalesce(p_customer ->> 'email', ''))), '');
  v_company text := nullif(btrim(coalesce(p_customer ->> 'company_name', '')), '');
  v_gst     text := nullif(upper(btrim(coalesce(p_customer ->> 'gst_number', ''))), '');
  v_address text := nullif(btrim(coalesce(p_customer ->> 'address', '')), '');
  v_id      uuid;
begin
  if v_name is null or char_length(v_name) not between 2 and 120 then
    raise exception 'Enter the customer''s name (2 to 120 characters).' using errcode = '22023';
  end if;
  if v_phone is null or v_phone !~ '^\+?[0-9 ()-]{7,20}$' then
    raise exception 'Enter a valid phone number.' using errcode = '22023';
  end if;
  if (p_require_email and v_email is null)
     or (v_email is not null and (v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254)) then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if v_gst is not null and v_gst !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'Enter a valid GST number, or leave it blank.' using errcode = '22023';
  end if;
  if char_length(v_company) > 150 or char_length(v_address) > 500 then
    raise exception 'Company name or address is too long.' using errcode = '22023';
  end if;
  insert into public.customers (full_name, phone, email, company_name, gst_number, address, source, created_by)
  values (v_name, v_phone, v_email, v_company, v_gst, v_address, p_source, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Staff: create or update an event (walk-in, phone, admin-entered).
-- payload: { source, customer: {id} | {full_name, phone, email?, …}, assigned_to? (admin),
--            event: {event_type, event_type_other?, venue_name, venue_address?, service_type?,
--                    dietary_requirements?, special_instructions?},
--            functions: [{name, function_date, function_time?, guest_count, food_preference,
--                         segment?, package_id, notes?, dishes: [dish_id…], addons: [{addon_id, quantity?}]}] }
-- A salesperson's new event is assigned to them. Returns the enquiry (event) id.
-- -----------------------------------------------------------------------------

create or replace function public.staff_save_event(p_enquiry_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid        uuid := auth.uid();
  is_adm     boolean := public.is_admin();
  v_source   text := coalesce(nullif(p_payload ->> 'source', ''), 'walk_in');
  v_cust     jsonb := coalesce(p_payload -> 'customer', '{}'::jsonb);
  v_cust_id  uuid;
  c          public.customers;
  e          public.enquiries;
  v_assignee uuid;
  v_id       uuid;
  creating   boolean := p_enquiry_id is null;
begin
  if not public.is_staff() then
    raise exception 'Only staff can create or edit events.' using errcode = '42501';
  end if;

  if creating then
    if v_source not in ('walk_in', 'phone', 'admin') then
      raise exception 'Choose where the enquiry came from (walk-in or phone).' using errcode = '22023';
    end if;
    if nullif(v_cust ->> 'id', '') is not null then
      begin
        v_cust_id := (v_cust ->> 'id')::uuid;
      exception when others then
        v_cust_id := null;
      end;
      if v_cust_id is null or not public.can_view_customer(v_cust_id) then
        raise exception 'Customer not found.' using errcode = 'P0002';
      end if;
    else
      v_cust_id := public.create_customer_record(v_cust, v_source, false);
    end if;
    select * into c from public.customers where id = v_cust_id;
    if c.phone is null then
      raise exception 'Add a phone number to this customer first.' using errcode = '22023';
    end if;

    v_assignee := case when is_adm then nullif(p_payload ->> 'assigned_to', '')::uuid else uid end;

    insert into public.enquiries (customer_id, customer_ref, source, created_by, status, contact_name, contact_phone,
                                  contact_email, address, company_name, gst_number, assigned_to, assigned_at)
    values (c.profile_id, c.id, v_source, uid, 'under_review', c.full_name, c.phone, c.email, c.address, c.company_name,
            c.gst_number, v_assignee, case when v_assignee is not null then now() end)
    returning id into v_id;
  else
    select * into e from public.enquiries where id = p_enquiry_id for update;
    if not found or not (is_adm or e.assigned_to = uid) then
      raise exception 'Event not found.' using errcode = 'P0002';
    end if;
    if e.status not in ('submitted', 'under_review', 'quoted') then
      raise exception 'This event is % and can no longer be edited.', replace(e.status, '_', ' ') using errcode = '22023';
    end if;
    v_id := e.id;
  end if;

  perform public.write_event_functions(v_id, coalesce(p_payload -> 'functions', '[]'::jsonb), false);
  perform public.write_event_summary(v_id, coalesce(p_payload -> 'event', '{}'::jsonb));

  perform public.write_audit(case when creating then 'event.created' else 'event.updated' end, 'enquiries', v_id::text,
    null, jsonb_build_object('functions', (select count(*) from public.event_functions where enquiry_id = v_id), 'source',
                             (select source from public.enquiries where id = v_id)),
    jsonb_build_object('enquiry_number', (select enquiry_number from public.enquiries where id = v_id)));

  if creating and not is_adm then
    perform public.notify_admins('enquiry_submitted',
      'New ' || replace(v_source, '_', '-') || ' event ' || (select enquiry_number from public.enquiries where id = v_id),
      'Entered by ' || coalesce((select full_name from public.profiles where id = uid), 'a salesperson') || ' for '
        || (select contact_name from public.enquiries where id = v_id) || '.',
      v_id, null);
  end if;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Notifications to customer ACCOUNTS only (public / walk-in customers have none).
-- -----------------------------------------------------------------------------

create or replace function public.notify_customer_of_status(p_enquiry_id uuid, p_status text, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer uuid;
  v_number   text;
begin
  select e.customer_id, e.enquiry_number into v_customer, v_number
    from public.enquiries e where e.id = p_enquiry_id;
  if v_customer is null then
    return;
  end if;

  insert into public.notifications (recipient_id, type, title, body, link, enquiry_id)
  values (
    v_customer,
    'enquiry_status_changed',
    case p_status
      when 'under_review' then 'We are reviewing your enquiry ' || v_number
      when 'confirmed'    then 'Your event is confirmed'
      when 'completed'    then 'Thank you for choosing Surinder Caterers'
      when 'cancelled'    then 'Enquiry ' || v_number || ' was cancelled'
      else 'Update on your enquiry ' || v_number
    end,
    coalesce(p_message, case p_status
      when 'under_review' then 'Our team is preparing options for your event.'
      when 'confirmed'    then 'Thank you for accepting our quotation. We look forward to serving you.'
      when 'completed'    then 'We hope you and your guests enjoyed the food.'
      when 'cancelled'    then 'This enquiry has been cancelled. Please contact us if this is unexpected.'
      when 'declined'     then 'We are unable to cater this event. Please contact us for details.'
    end),
    '/account/enquiries/' || p_enquiry_id,
    p_enquiry_id
  );
end;
$$;

create or replace function public.withdraw_quotation(p_quotation_id uuid, p_message text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  q         record;
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Only the owner can withdraw quotations.' using errcode = '42501';
  end if;
  select * into q from public.quotations where id = p_quotation_id for update;
  if not found then
    raise exception 'Quotation not found.' using errcode = 'P0002';
  end if;
  if q.status <> 'sent' then
    raise exception 'Only a quotation awaiting the customer''s reply can be withdrawn.' using errcode = '22023';
  end if;
  if char_length(v_message) > 1000 then
    raise exception 'Keep the message to the customer under 1,000 characters.' using errcode = '22023';
  end if;

  update public.quotations set status = 'withdrawn' where id = q.id;
  update public.enquiries set status = 'under_review' where id = q.enquiry_id and status = 'quoted';

  if q.customer_id is not null then
    insert into public.notifications (recipient_id, type, title, body, link, enquiry_id, quotation_id)
    values (q.customer_id, 'general', 'Quotation ' || q.quotation_number || ' was withdrawn',
            coalesce(v_message, 'We will be in touch with an updated quotation.'),
            '/account/quotations/' || q.id, q.enquiry_id, q.id);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS and grants: read through the visibility helpers; writes only via functions.
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['customers', 'event_functions', 'function_dishes', 'function_addons'] loop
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

create policy "customers: read" on public.customers for select to authenticated using (public.can_view_customer(id));
create policy "event_functions: read" on public.event_functions for select to authenticated using (public.can_view_enquiry(enquiry_id));
create policy "function_dishes: read" on public.function_dishes for select to authenticated using (public.can_view_function(function_id));
create policy "function_addons: read" on public.function_addons for select to authenticated using (public.can_view_function(function_id));

drop policy if exists "enquiries: salesperson reads own created" on public.enquiries;

revoke execute on function public.enquiries_link_customer() from public, anon, authenticated;
revoke execute on function public.write_event_functions(uuid, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.write_event_summary(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.create_customer_record(jsonb, text, boolean) from public, anon, authenticated;
revoke execute on function public.notify_customer_of_status(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.can_view_customer(uuid) from public, anon;
revoke execute on function public.can_view_enquiry(uuid) from public, anon;
revoke execute on function public.can_view_function(uuid) from public, anon;
revoke execute on function public.staff_save_event(uuid, jsonb) from public, anon;
revoke execute on function public.withdraw_quotation(uuid, text) from public, anon;
grant execute on function public.can_view_customer(uuid) to authenticated;
grant execute on function public.can_view_enquiry(uuid) to authenticated;
grant execute on function public.can_view_function(uuid) to authenticated;
grant execute on function public.staff_save_event(uuid, jsonb) to authenticated;
grant execute on function public.withdraw_quotation(uuid, text) to authenticated;

notify pgrst, 'reload schema';
