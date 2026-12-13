-- =============================================================================
-- Surinder Caterers – Phase 2 (upgrade): staff roles, salesperson ownership,
-- deactivation, audit log and privilege hardening.
--
-- Extends the existing schema; nothing is dropped or rewritten and no rows are
-- deleted. Existing customer, enquiry and quotation behaviour is unchanged.
--
-- * profiles stays the single user table. role gains 'salesperson'; staff rows get
--   is_active / deactivated_at / created_by. No second "staff" profile table.
-- * is_admin() keeps its name and signature, and now also requires is_active.
--   New helpers: is_salesperson(), is_staff(), is_not_deactivated() and the
--   is_assigned_*() ownership checks. All are SECURITY DEFINER (no RLS recursion).
-- * enquiries (an enquiry + its event_details = an event) get assigned_to.
--   Only assign_enquiry() (active admin) can change it. Salespersons can READ the
--   enquiries assigned to them and everything under them (event, menu, history,
--   quotations, versions, items, negotiations, the customer's profile). They can't
--   read admin notes, email logs or the audit log, and they can't write anything:
--   every existing write path is an admin- or customer-only function.
-- * A RESTRICTIVE policy on every public table shuts out deactivated users at
--   once, even with a live session (they can still read their own profile, so the
--   app can tell them why).
-- * audit_log: append-only (no UPDATE / DELETE / TRUNCATE for anyone, the service
--   role included), readable by active admins only, written only by triggers and
--   SECURITY DEFINER functions.
-- * Staff accounts are created by api/staff.js (server, secret key) which then
--   calls admin_register_staff() WITH THE ADMIN'S OWN TOKEN, so the audit records
--   the real admin. No invitation email is sent.
-- * Privilege hardening: TRUNCATE / TRIGGER / REFERENCES are revoked from the API
--   roles on every public table, and anon loses the stray SELECT on quotation_emails.
--
-- Apply BEFORE deploying the matching app version (the app reads profiles.is_active).
-- Safe to re-run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. profiles: roles and staff status
-- -----------------------------------------------------------------------------

-- Drop the existing role CHECK whatever it is called (normally profiles_role_check), so
-- an old customer/admin-only rule can't survive under another name.
do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.profiles'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ~ '\mrole\M' and pg_get_constraintdef(oid) !~ 'whatsapp'
  loop
    execute format('alter table public.profiles drop constraint %I', c);
  end loop;
end;
$$;
alter table public.profiles add constraint profiles_role_check
  check (role in ('customer', 'salesperson', 'admin'));

alter table public.profiles
  add column if not exists is_active      boolean not null default true,
  add column if not exists deactivated_at timestamptz,
  add column if not exists created_by     uuid references public.profiles (id) on delete set null;

-- Customers are never deactivated (only staff are).
alter table public.profiles drop constraint if exists profiles_customer_active_check;
alter table public.profiles add constraint profiles_customer_active_check
  check (role <> 'customer' or is_active);

create index if not exists profiles_staff_idx on public.profiles (role, is_active) where role <> 'customer';

-- Same as before, plus the new staff columns. (Column grants already block these:
-- authenticated may only update full_name, phone, address, company_name, gst_number.)
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.id is distinct from old.id
          or new.email is distinct from old.email
          or new.role is distinct from old.role
          or new.is_active is distinct from old.is_active
          or new.deactivated_at is distinct from old.deactivated_at
          or new.created_by is distinct from old.created_by) then
    raise exception 'Not allowed to change protected profile fields'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Role helpers. SECURITY DEFINER so they read profiles without going through
--    RLS (no recursion); search_path is empty so nothing can be shadowed.
-- -----------------------------------------------------------------------------

-- Unchanged signature. Now an admin must also be active.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin' and is_active
  );
$$;

create or replace function public.is_salesperson()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'salesperson' and is_active
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('admin', 'salesperson') and is_active
  );
$$;

-- False only for a signed-in user whose account is deactivated.
create or replace function public.is_not_deactivated()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and not is_active
  );
$$;

-- -----------------------------------------------------------------------------
-- 3. Assignment of enquiries (events) to salespersons
-- -----------------------------------------------------------------------------

alter table public.enquiries
  add column if not exists assigned_to uuid references public.profiles (id) on delete set null,
  add column if not exists assigned_at timestamptz;

create index if not exists enquiries_assigned_idx
  on public.enquiries (assigned_to, submitted_at desc) where assigned_to is not null;

-- Ownership checks used by the salesperson RLS policies. Each one is true only for
-- an ACTIVE salesperson and only for records under an enquiry assigned to them.
create or replace function public.is_assigned_enquiry(p_enquiry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_salesperson() and exists (
    select 1 from public.enquiries e
     where e.id = p_enquiry_id and e.assigned_to = (select auth.uid())
  );
$$;

create or replace function public.is_assigned_quotation(p_quotation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_salesperson() and exists (
    select 1 from public.quotations q
      join public.enquiries e on e.id = q.enquiry_id
     where q.id = p_quotation_id and e.assigned_to = (select auth.uid())
  );
$$;

create or replace function public.is_assigned_version(p_version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_salesperson() and exists (
    select 1 from public.quotation_versions v
      join public.quotations q on q.id = v.quotation_id
      join public.enquiries e on e.id = q.enquiry_id
     where v.id = p_version_id and e.assigned_to = (select auth.uid())
  );
$$;

create or replace function public.is_assigned_customer(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_salesperson() and exists (
    select 1 from public.enquiries e
     where e.customer_id = p_customer_id and e.assigned_to = (select auth.uid())
  );
$$;

-- assigned_to / assigned_at change only inside assign_enquiry() (or server-side).
-- Whoever sets it, the assignee must be an active salesperson.
create or replace function public.enquiries_guard_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.assigned_to is not distinct from old.assigned_to
     and new.assigned_at is not distinct from old.assigned_at then
    return new;
  end if;
  if current_user in ('anon', 'authenticated')
     and (new.assigned_to is not null or new.assigned_at is not null or tg_op = 'UPDATE') then
    raise exception 'Enquiries can only be assigned through assign_enquiry()' using errcode = '42501';
  end if;
  if new.assigned_to is not null
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
     and not exists (select 1 from public.profiles p
                      where p.id = new.assigned_to and p.role = 'salesperson' and p.is_active) then
    raise exception 'Enquiries can only be assigned to an active salesperson.' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists enquiries_guard_assignment on public.enquiries;
create trigger enquiries_guard_assignment
  before insert or update of assigned_to, assigned_at on public.enquiries
  for each row execute function public.enquiries_guard_assignment();

-- Enquiries belong to customers. A staff account calling submit_enquiry() (or any
-- other path) can't create one in its own name. Walk-in / phone enquiries entered
-- by salespersons are a later phase and will get their own validated function.
create or replace function public.enquiries_require_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = new.customer_id and p.role = 'customer') then
    raise exception 'Enquiries can only be created for customer accounts.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists enquiries_require_customer on public.enquiries;
create trigger enquiries_require_customer
  before insert on public.enquiries
  for each row execute function public.enquiries_require_customer();

-- -----------------------------------------------------------------------------
-- 4. Audit log
-- -----------------------------------------------------------------------------

create table if not exists public.audit_log (
  id            bigint generated always as identity primary key,  -- also the order of events
  occurred_at   timestamptz not null default now(),
  -- No foreign key: entries must outlive the accounts they mention and are never updated.
  actor_id      uuid,
  actor_email   text,
  actor_role    text not null check (actor_role in ('admin', 'salesperson', 'customer', 'service', 'system')),
  action        text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity_table  text not null check (char_length(entity_table) <= 63),
  entity_id     text check (char_length(entity_id) <= 100),
  before_data   jsonb,
  after_data    jsonb,
  metadata      jsonb not null default '{}'::jsonb
);

create index if not exists audit_log_occurred_idx on public.audit_log (occurred_at desc, id desc);
create index if not exists audit_log_entity_idx on public.audit_log (entity_table, entity_id, id desc);
create index if not exists audit_log_actor_idx on public.audit_log (actor_id, id desc);
create index if not exists audit_log_action_idx on public.audit_log (action, id desc);

-- Append-only, for everyone (API users, the service role, and SQL run as postgres
-- unless it deliberately disables triggers).
create or replace function public.audit_log_block_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The audit log is append-only.' using errcode = '42501';
end;
$$;

drop trigger if exists audit_log_no_update_delete on public.audit_log;
create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function public.audit_log_block_changes();

drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function public.audit_log_block_changes();

alter table public.audit_log enable row level security;
revoke all on public.audit_log from public, anon, authenticated, service_role;
grant select on public.audit_log to authenticated, service_role;

drop policy if exists "audit_log: admin read" on public.audit_log;
create policy "audit_log: admin read"
  on public.audit_log for select to authenticated
  using ((select public.is_admin()));

-- Drops keys that could hold credentials, at any depth. Audit rows never store them.
create or replace function public.audit_redact(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case jsonb_typeof(p_data)
    when 'object' then (
      select coalesce(jsonb_object_agg(key, public.audit_redact(value)), '{}'::jsonb)
        from jsonb_each(p_data)
       where key !~* '(password|passwd|secret|token|api[_-]?key|apikey|service[_-]?role|authorization|credential)')
    when 'array' then (
      select coalesce(jsonb_agg(public.audit_redact(value)), '[]'::jsonb) from jsonb_array_elements(p_data))
    else p_data
  end;
$$;

-- The only writer. Not callable through the API; used by the triggers and functions below.
-- An optional reason from the calling function travels in the transaction-local
-- setting app.audit_reason.
create or replace function public.write_audit(p_action text, p_entity_table text, p_entity_id text,
                                              p_before jsonb default null, p_after jsonb default null,
                                              p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid      uuid := auth.uid();
  v_email  text;
  v_role   text;
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_jwt    text;
  v_reason text := nullif(btrim(coalesce(current_setting('app.audit_reason', true), '')), '');
begin
  if uid is not null then
    select p.email, p.role into v_email, v_role from public.profiles p where p.id = uid;
  end if;
  if v_role is null then
    begin
      v_jwt := v_claims::jsonb ->> 'role';
    exception when others then
      v_jwt := null;
    end;
    v_role := case when v_jwt = 'service_role' then 'service' else 'system' end;
  end if;

  insert into public.audit_log (actor_id, actor_email, actor_role, action, entity_table, entity_id,
                                before_data, after_data, metadata)
  values (uid, v_email, v_role, p_action, p_entity_table, left(p_entity_id, 100),
          public.audit_redact(p_before), public.audit_redact(p_after),
          public.audit_redact(coalesce(p_metadata, '{}'::jsonb)
                              || case when v_reason is not null then jsonb_build_object('reason', left(v_reason, 500))
                                      else '{}'::jsonb end));
end;
$$;

-- Staff changes: creation (customer → staff), role changes, activation, deactivation.
-- Catches changes made in the SQL editor too (actor 'system').
create or replace function public.profiles_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  snap_old jsonb := jsonb_build_object('role', old.role, 'is_active', old.is_active, 'email', old.email,
                                       'full_name', old.full_name);
  snap_new jsonb := jsonb_build_object('role', new.role, 'is_active', new.is_active, 'email', new.email,
                                       'full_name', new.full_name);
begin
  if new.role is distinct from old.role then
    perform public.write_audit(
      case when old.role = 'customer' then 'staff.created' else 'staff.role_changed' end,
      'profiles', new.id::text, snap_old, snap_new);
  end if;
  if new.is_active is distinct from old.is_active then
    perform public.write_audit(
      case when new.is_active then 'staff.activated' else 'staff.deactivated' end,
      'profiles', new.id::text, snap_old, snap_new);
  end if;
  return null;
end;
$$;

drop trigger if exists profiles_audit on public.profiles;
create trigger profiles_audit
  after update of role, is_active on public.profiles
  for each row execute function public.profiles_audit();

-- Assignment and every status change of an enquiry / event.
create or replace function public.enquiries_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := jsonb_build_object('enquiry_number', new.enquiry_number);
begin
  if new.assigned_to is distinct from old.assigned_to then
    perform public.write_audit(
      case when old.assigned_to is null then 'enquiry.assigned'
           when new.assigned_to is null then 'enquiry.unassigned'
           else 'enquiry.reassigned' end,
      'enquiries', new.id::text,
      jsonb_build_object('assigned_to', old.assigned_to,
                         'assigned_to_name', (select p.full_name from public.profiles p where p.id = old.assigned_to)),
      jsonb_build_object('assigned_to', new.assigned_to,
                         'assigned_to_name', (select p.full_name from public.profiles p where p.id = new.assigned_to)),
      meta);
  end if;
  if new.status is distinct from old.status then
    perform public.write_audit(
      case when new.status in ('confirmed', 'completed', 'cancelled', 'declined') then 'booking.status_changed'
           else 'enquiry.status_changed' end,
      'enquiries', new.id::text,
      jsonb_build_object('status', old.status), jsonb_build_object('status', new.status), meta);
  end if;
  return null;
end;
$$;

drop trigger if exists enquiries_audit on public.enquiries;
create trigger enquiries_audit
  after update of assigned_to, status on public.enquiries
  for each row execute function public.enquiries_audit();

-- Quotation outcome: sent (admin approval to send), accepted, rejected, withdrawn, expired.
create or replace function public.quotations_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    perform public.write_audit(
      'quotation.' || new.status, 'quotations', new.id::text,
      jsonb_build_object('status', old.status, 'current_version_id', old.current_version_id),
      jsonb_build_object('status', new.status, 'current_version_id', new.current_version_id,
                         'customer_response_note', new.customer_response_note),
      jsonb_build_object('quotation_number', new.quotation_number, 'enquiry_id', new.enquiry_id));
  end if;
  return null;
end;
$$;

drop trigger if exists quotations_audit on public.quotations;
create trigger quotations_audit
  after update of status on public.quotations
  for each row execute function public.quotations_audit();

-- Every version that goes out: its totals, the previous version's totals, and any
-- item priced differently from today's catalogue price (price overrides).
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

  select jsonb_agg(jsonb_build_object('dish_name', i.dish_name, 'catalogue_price', d.price,
                                      'quoted_price', i.unit_price) order by i.sort_order)
    into overrides
    from public.quotation_items i
    join public.dishes d on d.id = i.dish_id
   where i.version_id = new.id and d.price is not null and i.unit_price is distinct from d.price;

  perform public.write_audit(
    'quotation.version_sent', 'quotation_versions', new.id::text, prev, cur,
    jsonb_build_object('quotation_id', new.quotation_id,
                       'quotation_number', (select q.quotation_number from public.quotations q where q.id = new.quotation_id),
                       'price_overrides', coalesce(overrides, '[]'::jsonb)));
  return null;
end;
$$;

drop trigger if exists quotation_versions_audit on public.quotation_versions;
create trigger quotation_versions_audit
  after update of status on public.quotation_versions
  for each row execute function public.quotation_versions_audit();

-- Catalogue price changes.
create or replace function public.dishes_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.price is distinct from old.price or new.pricing_unit is distinct from old.pricing_unit then
    perform public.write_audit(
      'pricing.dish_price_changed', 'dishes', new.id::text,
      jsonb_build_object('price', old.price, 'pricing_unit', old.pricing_unit),
      jsonb_build_object('price', new.price, 'pricing_unit', new.pricing_unit),
      jsonb_build_object('dish_name', new.name));
  end if;
  return null;
end;
$$;

drop trigger if exists dishes_audit on public.dishes;
create trigger dishes_audit
  after update of price, pricing_unit on public.dishes
  for each row execute function public.dishes_audit();

-- -----------------------------------------------------------------------------
-- 5. Admin functions: staff and assignment
-- -----------------------------------------------------------------------------

-- Called by api/staff.js, with the requesting admin's own token, right after it
-- created the auth user with the secret key. Turns that brand-new account into an
-- active salesperson. Admins are still promoted only in the SQL editor.
create or replace function public.admin_register_staff(p_user_id uuid, p_full_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_full_name, ''));
  p      public.profiles;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can add staff.' using errcode = '42501';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'Choose a new account to add as staff.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Enter the salesperson''s full name (2 to 120 characters).' using errcode = '22023';
  end if;

  select * into p from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
  if p.role <> 'customer' then
    raise exception 'This account is already a staff account.' using errcode = '22023';
  end if;
  -- Never turn a real customer (with business records) into staff.
  if exists (select 1 from public.enquiries e where e.customer_id = p_user_id) then
    raise exception 'This email belongs to a customer with enquiries and can''t be used for staff.' using errcode = '22023';
  end if;

  update public.profiles
     set role = 'salesperson', full_name = v_name, is_active = true, deactivated_at = null,
         created_by = auth.uid()
   where id = p_user_id
   returning * into p;

  return jsonb_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name, 'role', p.role,
                            'is_active', p.is_active, 'created_at', p.created_at, 'created_by', p.created_by);
end;
$$;

-- Activate or deactivate a salesperson. Takes effect on their very next request,
-- whatever their session. (api/staff.js also bans/unbans the login.)
create or replace function public.admin_set_staff_active(p_user_id uuid, p_active boolean, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  p        public.profiles;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can change staff accounts.' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'Choose whether to activate or deactivate.' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'You can''t change your own account.' using errcode = '42501';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'Keep the reason under 500 characters.' using errcode = '22023';
  end if;

  select * into p from public.profiles where id = p_user_id for update;
  if not found or p.role = 'customer' then
    raise exception 'Staff account not found.' using errcode = 'P0002';
  end if;
  if p.role <> 'salesperson' then
    raise exception 'Admin accounts are managed by the owner in the database.' using errcode = '42501';
  end if;

  if p.is_active is distinct from p_active then
    perform set_config('app.audit_reason', coalesce(v_reason, ''), true);
    update public.profiles
       set is_active = p_active,
           deactivated_at = case when p_active then null else now() end
     where id = p_user_id
     returning * into p;
    perform set_config('app.audit_reason', '', true);
  end if;

  return jsonb_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name, 'role', p.role,
                            'is_active', p.is_active, 'deactivated_at', p.deactivated_at);
end;
$$;

-- Assign (or with NULL, unassign) an enquiry / event. The new salesperson is notified.
create or replace function public.assign_enquiry(p_enquiry_id uuid, p_salesperson_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.enquiries;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can assign enquiries.' using errcode = '42501';
  end if;

  select * into e from public.enquiries where id = p_enquiry_id for update;
  if not found then
    raise exception 'Enquiry not found.' using errcode = 'P0002';
  end if;
  if e.assigned_to is not distinct from p_salesperson_id then
    return;
  end if;
  if p_salesperson_id is not null
     and not exists (select 1 from public.profiles p
                      where p.id = p_salesperson_id and p.role = 'salesperson' and p.is_active) then
    raise exception 'Choose an active salesperson.' using errcode = '22023';
  end if;

  update public.enquiries
     set assigned_to = p_salesperson_id,
         assigned_at = case when p_salesperson_id is null then null else now() end
   where id = p_enquiry_id;

  if p_salesperson_id is not null then
    insert into public.notifications (recipient_id, type, title, body, link, enquiry_id)
    values (p_salesperson_id, 'general', 'Enquiry ' || e.enquiry_number || ' assigned to you',
            'From ' || e.contact_name || '. Open it to see the event details.',
            '/sales/enquiries/' || e.id, e.id);
  end if;
end;
$$;

-- Deactivated admins no longer receive owner notifications.
create or replace function public.notify_admins(p_type text, p_title text, p_body text, p_enquiry_id uuid, p_quotation_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (recipient_id, type, title, body, link, enquiry_id, quotation_id)
  select p.id, p_type, p_title, p_body, '/admin/enquiries/' || p_enquiry_id, p_enquiry_id, p_quotation_id
    from public.profiles p
   where p.role = 'admin' and p.is_active;
$$;

-- -----------------------------------------------------------------------------
-- 6. RLS: salesperson read access to assigned records (added alongside the
--    existing policies, which are unchanged)
-- -----------------------------------------------------------------------------

drop policy if exists "enquiries: salesperson reads assigned" on public.enquiries;
create policy "enquiries: salesperson reads assigned"
  on public.enquiries for select to authenticated
  using (assigned_to = (select auth.uid()) and (select public.is_salesperson()));

drop policy if exists "event_details: salesperson reads assigned" on public.event_details;
create policy "event_details: salesperson reads assigned"
  on public.event_details for select to authenticated
  using ((select public.is_salesperson()) and public.is_assigned_enquiry(enquiry_id));

drop policy if exists "menu_selections: salesperson reads assigned" on public.menu_selections;
create policy "menu_selections: salesperson reads assigned"
  on public.menu_selections for select to authenticated
  using ((select public.is_salesperson()) and public.is_assigned_enquiry(enquiry_id));

drop policy if exists "enquiry_status_history: salesperson reads assigned" on public.enquiry_status_history;
create policy "enquiry_status_history: salesperson reads assigned"
  on public.enquiry_status_history for select to authenticated
  using ((select public.is_salesperson()) and public.is_assigned_enquiry(enquiry_id));

drop policy if exists "quotations: salesperson reads assigned" on public.quotations;
create policy "quotations: salesperson reads assigned"
  on public.quotations for select to authenticated
  using ((select public.is_salesperson()) and public.is_assigned_enquiry(enquiry_id));

drop policy if exists "quotation_versions: salesperson reads assigned" on public.quotation_versions;
create policy "quotation_versions: salesperson reads assigned"
  on public.quotation_versions for select to authenticated
  using ((select public.is_salesperson()) and public.is_assigned_quotation(quotation_id));

drop policy if exists "quotation_items: salesperson reads assigned" on public.quotation_items;
create policy "quotation_items: salesperson reads assigned"
  on public.quotation_items for select to authenticated
  using ((select public.is_salesperson()) and public.is_assigned_version(version_id));

drop policy if exists "quotation_negotiations: salesperson reads assigned" on public.quotation_negotiations;
create policy "quotation_negotiations: salesperson reads assigned"
  on public.quotation_negotiations for select to authenticated
  using ((select public.is_salesperson()) and public.is_assigned_quotation(quotation_id));

drop policy if exists "profiles: salesperson reads assigned customers" on public.profiles;
create policy "profiles: salesperson reads assigned customers"
  on public.profiles for select to authenticated
  using ((select public.is_salesperson()) and public.is_assigned_customer(id));

-- -----------------------------------------------------------------------------
-- 7. RLS: deactivated users are shut out of every table (RESTRICTIVE = AND-ed with
--    all other policies). On profiles they may still read their own row.
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'profiles'
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "deny deactivated users" on public.%I', t);
    execute format('create policy "deny deactivated users" on public.%I as restrictive for all to authenticated '
                   'using ((select public.is_not_deactivated())) with check ((select public.is_not_deactivated()))', t);
  end loop;
end;
$$;

drop policy if exists "deny deactivated users" on public.profiles;
create policy "deny deactivated users"
  on public.profiles as restrictive for all to authenticated
  using (id = (select auth.uid()) or (select public.is_not_deactivated()))
  with check ((select public.is_not_deactivated()));

-- Storage: dish-image writes already require is_admin(), which now requires is_active.

-- -----------------------------------------------------------------------------
-- 8. Privilege hardening (RLS alone is not enough)
-- -----------------------------------------------------------------------------

-- TRUNCATE bypasses RLS; TRIGGER and REFERENCES are never needed by API users.
do $$
declare
  t text;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
  loop
    execute format('revoke truncate, trigger, references on public.%I from public, anon, authenticated', t);
  end loop;
end;
$$;

-- Logged-out visitors have no table access at all (later tables kept the Supabase
-- default SELECT for anon; RLS hid the rows, now the privilege is gone too).
revoke all on all tables in schema public from anon;

-- No API user inserts or deletes enquiries / event details directly (functions do).
revoke insert, delete on public.enquiries, public.event_details from authenticated;

-- -----------------------------------------------------------------------------
-- 9. Execute rights. New functions get Supabase's default EXECUTE for anon and
--    authenticated, so every one is revoked explicitly and re-granted on purpose.
-- -----------------------------------------------------------------------------

revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_salesperson() from public, anon;
revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.is_not_deactivated() from public, anon;
revoke execute on function public.is_assigned_enquiry(uuid) from public, anon;
revoke execute on function public.is_assigned_quotation(uuid) from public, anon;
revoke execute on function public.is_assigned_version(uuid) from public, anon;
revoke execute on function public.is_assigned_customer(uuid) from public, anon;
-- Used inside RLS policies, so the signed-in role needs EXECUTE. They only answer
-- questions about the caller's own access.
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_salesperson() to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_not_deactivated() to authenticated;
grant execute on function public.is_assigned_enquiry(uuid) to authenticated;
grant execute on function public.is_assigned_quotation(uuid) to authenticated;
grant execute on function public.is_assigned_version(uuid) to authenticated;
grant execute on function public.is_assigned_customer(uuid) to authenticated;

-- Internal only.
revoke execute on function public.protect_profile_fields() from public, anon, authenticated;
revoke execute on function public.enquiries_guard_assignment() from public, anon, authenticated;
revoke execute on function public.enquiries_require_customer() from public, anon, authenticated;
revoke execute on function public.audit_log_block_changes() from public, anon, authenticated;
revoke execute on function public.audit_redact(jsonb) from public, anon, authenticated;
revoke execute on function public.write_audit(text, text, text, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.profiles_audit() from public, anon, authenticated;
revoke execute on function public.enquiries_audit() from public, anon, authenticated;
revoke execute on function public.quotations_audit() from public, anon, authenticated;
revoke execute on function public.quotation_versions_audit() from public, anon, authenticated;
revoke execute on function public.dishes_audit() from public, anon, authenticated;
revoke execute on function public.notify_admins(text, text, text, uuid, uuid) from public, anon, authenticated;

-- Admin API functions: each checks is_admin() itself.
revoke execute on function public.admin_register_staff(uuid, text) from public, anon;
revoke execute on function public.admin_set_staff_active(uuid, boolean, text) from public, anon;
revoke execute on function public.assign_enquiry(uuid, uuid) from public, anon;
grant execute on function public.admin_register_staff(uuid, text) to authenticated;
grant execute on function public.admin_set_staff_active(uuid, boolean, text) to authenticated;
grant execute on function public.assign_enquiry(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
