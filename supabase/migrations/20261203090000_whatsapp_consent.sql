-- =============================================================================
-- Surinder Caterers – WhatsApp communication consent
--
-- Consent lives on public.profiles, next to the phone number it covers
-- (profiles.phone). No new tables and no second phone field.
--
-- * Everyone, including every existing customer, starts as NOT opted in.
-- * Consent covers one number: the profile's phone. Changing or removing that
--   number withdraws it, so a number nobody agreed to is never messaged.
-- * Customers opt in or out only through set_whatsapp_consent() (or the sign-up
--   checkbox). Times come from the server. Nobody using the API, the owner
--   included, can write these columns directly or opt someone else in.
-- * whatsapp_recipient() is the single gate for the future sender: it returns a
--   number only while consent is valid. NOTHING SENDS MESSAGES YET.
-- Safe to re-run.
-- =============================================================================

alter table public.profiles
  add column if not exists whatsapp_opt_in         boolean not null default false,
  add column if not exists whatsapp_consent_at     timestamptz,
  add column if not exists whatsapp_consent_source text,
  add column if not exists whatsapp_withdrawn_at   timestamptz;

comment on column public.profiles.whatsapp_opt_in is 'Customer currently agrees to WhatsApp messages on profiles.phone';
comment on column public.profiles.whatsapp_consent_at is 'When consent was last given (kept after withdrawal as a record)';
comment on column public.profiles.whatsapp_consent_source is 'Where consent was last given: registration, enquiry or profile';
comment on column public.profiles.whatsapp_withdrawn_at is 'When consent was withdrawn; null while opted in or never asked';

alter table public.profiles drop constraint if exists profiles_whatsapp_source_check;
alter table public.profiles add constraint profiles_whatsapp_source_check
  check (whatsapp_consent_source in ('registration', 'enquiry', 'profile'));

-- "Opted in" without a number, a time and a source can't be stored by anyone.
alter table public.profiles drop constraint if exists profiles_whatsapp_consent_check;
alter table public.profiles add constraint profiles_whatsapp_consent_check
  check (not whatsapp_opt_in
         or (phone is not null and whatsapp_consent_at is not null
             and whatsapp_consent_source is not null and whatsapp_withdrawn_at is null));

-- -----------------------------------------------------------------------------
-- Guard: no direct writes by API users (column privileges already block them),
-- and a changed phone number ends consent. Spacing and punctuation don't count.
-- -----------------------------------------------------------------------------

create or replace function public.profiles_guard_whatsapp_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.whatsapp_opt_in is distinct from old.whatsapp_opt_in
          or new.whatsapp_consent_at is distinct from old.whatsapp_consent_at
          or new.whatsapp_consent_source is distinct from old.whatsapp_consent_source
          or new.whatsapp_withdrawn_at is distinct from old.whatsapp_withdrawn_at) then
    raise exception 'WhatsApp consent can only be changed by the customer' using errcode = '42501';
  end if;

  if old.whatsapp_opt_in and new.whatsapp_opt_in
     and regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g')
         <> regexp_replace(coalesce(old.phone, ''), '[^0-9]', '', 'g') then
    new.whatsapp_opt_in := false;
    new.whatsapp_withdrawn_at := now();
  end if;
  return new;
end;
$$;

revoke execute on function public.profiles_guard_whatsapp_consent() from public, anon, authenticated;

drop trigger if exists profiles_whatsapp_consent on public.profiles;
create trigger profiles_whatsapp_consent
  before update on public.profiles
  for each row execute function public.profiles_guard_whatsapp_consent();

-- -----------------------------------------------------------------------------
-- Sign-up: same as before, plus the optional checkbox. Consent is recorded only
-- if the box was ticked AND a valid phone number was given.
-- -----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta_phone text := btrim(coalesce(new.raw_user_meta_data ->> 'phone', ''));
  v_phone    text := case when meta_phone ~ '^\+?[0-9 ()-]{7,20}$' then meta_phone end;
  v_opt_in   boolean := v_phone is not null
                        and coalesce(new.raw_user_meta_data ->> 'whatsapp_opt_in', '') = 'true';
begin
  insert into public.profiles (id, email, full_name, phone,
                               whatsapp_opt_in, whatsapp_consent_at, whatsapp_consent_source)
  values (
    new.id,
    coalesce(new.email, ''),
    left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120),
    v_phone,
    v_opt_in,
    case when v_opt_in then now() end,
    case when v_opt_in then 'registration' end
  );
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- The signed-in user gives or withdraws their own consent.
--
-- p_phone is the number the customer was shown when they agreed. It must be the
-- profile's number; if the profile has none yet, it is saved there. Repeating the
-- current choice changes nothing, so the original consent time is kept.
-- -----------------------------------------------------------------------------

create or replace function public.set_whatsapp_consent(p_opt_in boolean, p_source text default 'profile',
                                                       p_phone text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid     uuid := auth.uid();
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  p       public.profiles;
begin
  select * into p from public.profiles where id = uid for update;
  if not found then
    raise exception 'Please sign in to change your WhatsApp preference.' using errcode = '42501';
  end if;
  if p_opt_in is null then
    raise exception 'Choose whether to receive WhatsApp updates.' using errcode = '22023';
  end if;

  if p_opt_in then
    if p_source is null or p_source not in ('enquiry', 'profile') then
      raise exception 'Invalid consent source.' using errcode = '22023';
    end if;
    if v_phone is null or v_phone !~ '^\+?[0-9 ()-]{7,20}$' then
      raise exception 'Add a valid phone number to get WhatsApp updates.' using errcode = '22023';
    end if;
    if p.phone is not null
       and regexp_replace(p.phone, '[^0-9]', '', 'g') <> regexp_replace(v_phone, '[^0-9]', '', 'g') then
      raise exception 'Your phone number has changed. Please check it in your profile and try again.'
        using errcode = '22023';
    end if;
  end if;

  if p_opt_in and not p.whatsapp_opt_in then
    update public.profiles
       set phone = coalesce(phone, v_phone),
           whatsapp_opt_in = true,
           whatsapp_consent_at = now(),
           whatsapp_consent_source = p_source,
           whatsapp_withdrawn_at = null
     where id = uid
    returning * into p;
  elsif not p_opt_in and p.whatsapp_opt_in then
    update public.profiles
       set whatsapp_opt_in = false,
           whatsapp_withdrawn_at = now()
     where id = uid
    returning * into p;
  end if;

  return jsonb_build_object(
    'phone', p.phone,
    'whatsapp_opt_in', p.whatsapp_opt_in,
    'whatsapp_consent_at', p.whatsapp_consent_at,
    'whatsapp_consent_source', p.whatsapp_consent_source,
    'whatsapp_withdrawn_at', p.whatsapp_withdrawn_at
  );
end;
$$;

revoke execute on function public.set_whatsapp_consent(boolean, text, text) from public, anon;
grant execute on function public.set_whatsapp_consent(boolean, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- The only way the future WhatsApp sender may obtain a number (server only).
-- Call it immediately before EVERY send; null means "do not send". Never use
-- enquiries.contact_phone: it can belong to someone who hasn't agreed.
-- -----------------------------------------------------------------------------

create or replace function public.whatsapp_recipient(p_customer_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select p.phone
    from public.profiles p
   where p.id = p_customer_id
     and p.whatsapp_opt_in
     and p.whatsapp_withdrawn_at is null;
$$;

revoke execute on function public.whatsapp_recipient(uuid) from public, anon, authenticated;
grant execute on function public.whatsapp_recipient(uuid) to service_role;
