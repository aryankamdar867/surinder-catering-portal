-- =============================================================================
-- Surinder Caterers – packages, prices and add-ons (upgrade Phase 4 data)
--
-- * packages: Basic / Medium / High (tiers) and Custom (customer-selected dishes, priced
--   by the admin). Display names and descriptions are editable.
-- * package_rates: one per-guest rate per package × food preference (veg / non_veg / both)
--   × segment (standard / corporate / small_event). Rates INCLUDE GST. A NULL rate means
--   "not set": such a selection shows Pending Admin Pricing. The Both rate is configured
--   separately and is never derived from the Non-Veg rate.
-- * Minimum billable guests: app_settings.min_guest_count (default 50), optionally
--   overridden per rate row. Billable guests = max(actual guests, minimum).
-- * package_courses: what each package's menu contains ("Starters: choose 2" from these
--   dish categories). Seeded as editable PLACEHOLDERS; the admin manages them.
-- * addon_categories / addons: beverage bars, dessert counters, theme counters (linked to
--   the existing "Counter – …" dish categories so their dishes are reused), dietary
--   options (free labels, not paid upgrades), other services. Prices are admin-set; a NULL
--   price on a priced method means "price on request" (Pending Admin Pricing).
-- * Public access: get_public_catalogue() returns ONLY public fields of ACTIVE rows. No
--   table here is granted to anon. Signed-in users read active rows; admins manage all.
-- * Every price / rate / setting change is written to audit_log.
-- Safe to re-run. Rollback: supabase/rollbacks/20261212090000_packages_addons_pricing.down.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Settings
-- -----------------------------------------------------------------------------

create table if not exists public.app_settings (
  key         text primary key check (key ~ '^[a-z_]+$'),
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id) on delete set null
);

insert into public.app_settings (key, value, description) values
  ('min_guest_count', '50'::jsonb, 'Minimum billable guests per function. Billable guests = max(actual, minimum).'),
  ('rates_include_gst', 'true'::jsonb, 'Package rates already include GST. GST is never added again.')
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- Packages and rates
-- -----------------------------------------------------------------------------

create table if not exists public.packages (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[a-z_]+$'),
  name          text not null check (char_length(btrim(name)) between 1 and 60),
  tier_label    text check (char_length(tier_label) <= 80),       -- internal mapping, e.g. "Budget / Classic"
  description   text check (char_length(description) <= 1000),
  is_custom     boolean not null default false,                   -- Custom: dishes chosen freely, admin prices it
  is_active     boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.package_rates (
  id               uuid primary key default gen_random_uuid(),
  package_id       uuid not null references public.packages (id) on delete cascade,
  food_preference  text not null check (food_preference in ('veg', 'non_veg', 'both')),
  segment          text not null default 'standard' check (segment in ('standard', 'corporate', 'small_event')),
  rate             numeric(10, 2) check (rate >= 0 and rate < 1000000),  -- per guest, GST included; NULL = not set
  min_guests       integer check (min_guests between 1 and 100000),      -- NULL = app_settings.min_guest_count
  is_public        boolean not null default true,                         -- shown on the public website
  updated_at       timestamptz not null default now(),
  unique (package_id, food_preference, segment)
);

create table if not exists public.package_courses (
  id            uuid primary key default gen_random_uuid(),
  package_id    uuid not null references public.packages (id) on delete cascade,
  label         text not null check (char_length(btrim(label)) between 1 and 80),
  category_ids  uuid[] not null default '{}',
  choices       integer not null check (choices between 0 and 50),
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists package_courses_package_idx on public.package_courses (package_id, sort_order);

-- -----------------------------------------------------------------------------
-- Add-ons
-- -----------------------------------------------------------------------------

create table if not exists public.addon_categories (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[a-z_]+$'),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  sort_order  integer not null default 0,
  is_active   boolean not null default true
);

create table if not exists public.addons (
  id                   uuid primary key default gen_random_uuid(),
  category_id          uuid not null references public.addon_categories (id) on delete restrict,
  name                 text not null check (char_length(btrim(name)) between 1 and 100),
  description          text check (char_length(description) <= 1000),
  pricing_method       text not null default 'custom'
                       check (pricing_method in ('fixed', 'per_guest', 'per_function', 'custom', 'free')),
  price                numeric(12, 2) check (price >= 0 and price < 100000000),  -- NULL on a priced method = on request
  is_included          boolean not null default false,  -- part of every package: shown, never charged
  is_dietary           boolean not null default false,  -- a dietary instruction / label, never charged
  free_when_confirmed  boolean not null default false,  -- e.g. tasting session: free once the booking is final
  dish_category_id     uuid references public.categories (id) on delete set null,  -- counter: reuse these dishes
  is_active            boolean not null default true,
  sort_order           integer not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (category_id, name)
);

drop trigger if exists app_settings_set_updated_at on public.app_settings;
create trigger app_settings_set_updated_at before update on public.app_settings for each row execute function public.set_updated_at();
drop trigger if exists packages_set_updated_at on public.packages;
create trigger packages_set_updated_at before update on public.packages for each row execute function public.set_updated_at();
drop trigger if exists package_rates_set_updated_at on public.package_rates;
create trigger package_rates_set_updated_at before update on public.package_rates for each row execute function public.set_updated_at();
drop trigger if exists package_courses_set_updated_at on public.package_courses;
create trigger package_courses_set_updated_at before update on public.package_courses for each row execute function public.set_updated_at();
drop trigger if exists addons_set_updated_at on public.addons;
create trigger addons_set_updated_at before update on public.addons for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Seed data (only when missing; never overwrites admin edits)
-- -----------------------------------------------------------------------------

insert into public.packages (code, name, tier_label, description, is_custom, sort_order) values
  ('basic',  'Basic',  'Budget / Classic',   'A complete, well-balanced menu for every occasion.', false, 10),
  ('medium', 'Medium', 'Mid-level / Royal',  'More choice across every course.', false, 20),
  ('high',   'High',   'Top-tier / Grand',   'Our grandest spread, with the widest choice.', false, 30),
  ('custom', 'Custom', 'Customer-selected dishes', 'Choose any dishes you like. We will price your menu and send you a quotation.', true, 40)
on conflict (code) do nothing;

-- Initial PLACEHOLDER rates (editable). Both is deliberately left unset.
insert into public.package_rates (package_id, food_preference, segment, rate)
select p.id, r.pref, 'standard', r.rate
  from (values ('basic', 'veg', 550), ('basic', 'non_veg', 750), ('basic', 'both', null),
               ('medium', 'veg', 800), ('medium', 'non_veg', 1050), ('medium', 'both', null),
               ('high', 'veg', 1200), ('high', 'non_veg', 1600), ('high', 'both', null)) r(code, pref, rate)
  join public.packages p on p.code = r.code
on conflict (package_id, food_preference, segment) do nothing;

-- Course allowances (PLACEHOLDERS) built from the existing dish categories.
do $$
declare
  courses jsonb := '[
    {"label": "Welcome drinks", "like": ["Beverages%"],                    "basic": 1, "medium": 2, "high": 3},
    {"label": "Soups",          "like": ["Soups"],                         "basic": 0, "medium": 1, "high": 2},
    {"label": "Starters",       "like": ["Starters%"],                     "basic": 2, "medium": 4, "high": 6},
    {"label": "Main course",    "like": ["Mains%", "Seafood%"],            "basic": 2, "medium": 3, "high": 4},
    {"label": "Dal",            "like": ["Dal%"],                          "basic": 1, "medium": 1, "high": 2},
    {"label": "Rice",           "like": ["Rice"],                          "basic": 1, "medium": 1, "high": 2},
    {"label": "Breads",         "like": ["Breads%"],                       "basic": 2, "medium": 3, "high": 4},
    {"label": "Raita",          "like": ["Raita"],                         "basic": 1, "medium": 1, "high": 2},
    {"label": "Salads",         "like": ["Salads"],                        "basic": 2, "medium": 3, "high": 4},
    {"label": "Desserts",       "like": ["Desserts"],                      "basic": 1, "medium": 2, "high": 3}
  ]';
  c   jsonb;
  pk  record;
  ids uuid[];
  i   integer := 0;
begin
  for pk in select id, code from public.packages where code in ('basic', 'medium', 'high') loop
    if exists (select 1 from public.package_courses where package_id = pk.id) then
      continue;
    end if;
    i := 0;
    for c in select value from jsonb_array_elements(courses) loop
      i := i + 1;
      select coalesce(array_agg(cat.id order by cat.sort_order, cat.name), '{}') into ids
        from public.categories cat
       where exists (select 1 from jsonb_array_elements_text(c -> 'like') l where cat.name ilike l);
      insert into public.package_courses (package_id, label, category_ids, choices, sort_order)
      values (pk.id, c ->> 'label', ids, (c ->> pk.code)::integer, i * 10);
    end loop;
  end loop;
end;
$$;

insert into public.addon_categories (code, name, sort_order) values
  ('beverage_bars', 'Beverage bars', 10),
  ('desserts', 'Dessert & post-dinner', 20),
  ('theme_counters', 'Theme counters', 30),
  ('dietary', 'Dietary options', 40),
  ('other', 'Other options', 50)
on conflict (code) do nothing;

insert into public.addons (category_id, name, description, pricing_method, is_dietary, is_included, free_when_confirmed, dish_category_id, sort_order)
select ac.id, a.name, a.description, a.method, a.dietary, a.included, a.free_confirmed,
       (select cat.id from public.categories cat where cat.name = a.dish_category), a.sort
  from (values
    ('beverage_bars', 'Mocktail Counter', null, 'per_guest', false, false, false, 'Beverages - Mocktails', 10),
    ('beverage_bars', 'Kulhad Chai Bar', null, 'per_guest', false, false, false, null, 20),
    ('beverage_bars', 'Fresh Sugarcane Juice Bar', null, 'per_guest', false, false, false, null, 30),
    ('beverage_bars', 'Lassi/Chaas Counter', null, 'per_guest', false, false, false, null, 40),
    ('desserts', 'Ice Cream/Kulfi Falooda Bar', null, 'per_guest', false, false, false, null, 10),
    ('desserts', 'Live Jalebi/Malpua', null, 'per_guest', false, false, false, null, 20),
    ('desserts', 'Paan/Chaat Corner', null, 'per_guest', false, false, false, null, 30),
    ('theme_counters', 'Punjabi Dhaba', null, 'per_guest', false, false, false, 'Counter - Punjabi Fusion', 10),
    ('theme_counters', 'Amritsari Kulcha', null, 'per_guest', false, false, false, null, 20),
    ('theme_counters', 'Chaat Bazaar', null, 'per_guest', false, false, false, 'Counter - Chaat Bazaar', 30),
    ('theme_counters', 'South Indian', null, 'per_guest', false, false, false, 'Counter - South Indian', 40),
    ('theme_counters', 'Lebanese', null, 'per_guest', false, false, false, 'Counter - Lebanese', 50),
    ('theme_counters', 'Mongolian Noodle Bar', null, 'per_guest', false, false, false, null, 60),
    ('theme_counters', 'Spanish Tapas', null, 'per_guest', false, false, false, 'Counter - Live & Tapas', 70),
    ('dietary', 'Jain', 'Prepared without onion, garlic or root vegetables.', 'free', true, false, false, null, 10),
    ('dietary', 'Garlic-free', null, 'free', true, false, false, null, 20),
    ('dietary', 'Onion-free', null, 'free', true, false, false, null, 30),
    ('dietary', 'Veg', 'Pure vegetarian kitchen for this function.', 'free', true, false, false, null, 40),
    ('dietary', 'Contains Ghee', 'Dishes may be prepared with ghee.', 'free', true, false, false, null, 50),
    ('other', 'Tasting session', 'Free for confirmed bookings; chargeable otherwise.', 'fixed', false, false, true, null, 10),
    ('other', 'Function-wise menus', null, 'custom', false, false, false, null, 20),
    ('other', 'Corporate lunch boxes', null, 'per_guest', false, false, false, null, 30),
    ('other', 'Conference lunches', null, 'per_guest', false, false, false, null, 40),
    ('other', 'Snack-and-tea packages', null, 'per_guest', false, false, false, null, 50),
    ('other', 'Seasonal specials', null, 'custom', false, false, false, null, 60),
    ('other', 'Additional service staff', 'Beyond the standard staff included in every package.', 'custom', false, false, false, null, 70),
    ('other', 'Themed decor', null, 'custom', false, false, false, null, 80),
    ('other', 'Additional service arrangements', null, 'custom', false, false, false, null, 90),
    ('other', 'Standard service staff', 'Included in every package.', 'free', false, true, false, null, 100),
    ('other', 'Serving ware', 'Included in every package.', 'free', false, true, false, null, 110),
    ('other', 'Buffet setup', 'Included in every package.', 'free', false, true, false, null, 120)
  ) a(cat, name, description, method, dietary, included, free_confirmed, dish_category, sort)
  join public.addon_categories ac on ac.code = a.cat
on conflict (category_id, name) do nothing;

-- -----------------------------------------------------------------------------
-- Pricing helpers (also used by the quotation engine)
-- -----------------------------------------------------------------------------

create or replace function public.min_guest_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (value #>> '{}')::integer from public.app_settings where key = 'min_guest_count'), 50);
$$;

-- Per-guest rate for a package / preference / segment: NULL when not set (pending pricing)
-- or when the package is Custom. Falls back to the standard segment when a segment has no row.
create or replace function public.package_rate(p_package_id uuid, p_preference text, p_segment text default 'standard')
returns table (rate numeric, min_guests integer)
language sql
stable
security definer
set search_path = ''
as $$
  select case when p.is_custom then null else r.rate end,
         coalesce(r.min_guests, public.min_guest_count())
    from public.packages p
    left join lateral (
      select pr.rate, pr.min_guests from public.package_rates pr
       where pr.package_id = p.id and pr.food_preference = p_preference
         and pr.segment in (coalesce(p_segment, 'standard'), 'standard')
       order by (pr.segment = coalesce(p_segment, 'standard')) desc
       limit 1) r on true
   where p.id = p_package_id;
$$;

-- -----------------------------------------------------------------------------
-- Public catalogue: the ONLY way anonymous visitors read menu and price data.
-- Public fields of active rows only; no dish prices, no internal tier labels.
-- -----------------------------------------------------------------------------

create or replace function public.get_public_catalogue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'min_guest_count', public.min_guest_count(),
    'rates_include_gst', true,
    'packages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'code', p.code, 'name', p.name, 'description', p.description, 'is_custom', p.is_custom,
               'rates', coalesce((select jsonb_agg(jsonb_build_object('food_preference', r.food_preference, 'rate', r.rate,
                                                                      'min_guests', coalesce(r.min_guests, public.min_guest_count())))
                                    from public.package_rates r
                                   where r.package_id = p.id and r.segment = 'standard' and r.is_public), '[]'::jsonb),
               'courses', coalesce((select jsonb_agg(jsonb_build_object('label', c.label, 'choices', c.choices,
                                                                        'category_ids', c.category_ids) order by c.sort_order)
                                      from public.package_courses c where c.package_id = p.id and c.choices > 0), '[]'::jsonb))
             order by p.sort_order)
        from public.packages p where p.is_active), '[]'::jsonb),
    'addon_categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', ac.id, 'code', ac.code, 'name', ac.name,
               'addons', coalesce((select jsonb_agg(jsonb_build_object(
                          'id', a.id, 'name', a.name, 'description', a.description, 'pricing_method', a.pricing_method,
                          'price', case when a.pricing_method in ('free') or a.is_included or a.is_dietary then 0 else a.price end,
                          'is_included', a.is_included, 'is_dietary', a.is_dietary,
                          'free_when_confirmed', a.free_when_confirmed, 'dish_category_id', a.dish_category_id)
                          order by a.sort_order, a.name)
                    from public.addons a where a.category_id = ac.id and a.is_active), '[]'::jsonb))
             order by ac.sort_order)
        from public.addon_categories ac where ac.is_active), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.sort_order, c.name)
        from public.categories c where c.is_active), '[]'::jsonb),
    'dishes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'name', d.name, 'description', d.description, 'category_id', d.category_id,
               'cuisine', cu.name, 'dietary_labels', d.dietary_labels, 'image_path', d.image_path,
               'base_ingredients', d.base_ingredients, 'taste_profile', d.taste_profile)
             order by d.name)
        from public.dishes d
        join public.categories c on c.id = d.category_id and c.is_active
        join public.cuisines cu on cu.id = d.cuisine_id
       where d.is_available), '[]'::jsonb)
  );
$$;

-- -----------------------------------------------------------------------------
-- Audit: catalogue price / settings changes
-- -----------------------------------------------------------------------------

create or replace function public.catalogue_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  keep text[] := case tg_table_name
                   when 'package_rates' then array['package_id', 'food_preference', 'segment', 'rate', 'min_guests', 'is_public']
                   when 'addons' then array['name', 'pricing_method', 'price', 'is_active', 'is_included']
                   when 'packages' then array['code', 'name', 'is_active', 'is_custom']
                   when 'app_settings' then array['key', 'value']
                   else array['label', 'choices', 'category_ids']
                 end;
  slim_o jsonb;
  slim_n jsonb;
begin
  select jsonb_object_agg(k, o -> k) into slim_o from unnest(keep) k where o ? k;
  select jsonb_object_agg(k, n -> k) into slim_n from unnest(keep) k where n ? k;
  if tg_op = 'UPDATE' and slim_o is not distinct from slim_n then
    return null;
  end if;
  perform public.write_audit(
    'pricing.' || tg_table_name || '_' || lower(tg_op), tg_table_name,
    coalesce(n ->> 'id', o ->> 'id', n ->> 'key', o ->> 'key'), slim_o, slim_n,
    jsonb_build_object('package', (select p.name from public.packages p
                                    where p.id = coalesce((n ->> 'package_id')::uuid, (o ->> 'package_id')::uuid))));
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['app_settings', 'packages', 'package_rates', 'package_courses', 'addons'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.catalogue_audit()', t || '_audit', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS and grants. Explicit: nothing for anon; signed-in users read; admins write.
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['app_settings', 'packages', 'package_rates', 'package_courses', 'addon_categories', 'addons'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);

    execute format('drop policy if exists "%s: signed-in read" on public.%I', t, t);
    execute format('drop policy if exists "%s: admin insert" on public.%I', t, t);
    execute format('drop policy if exists "%s: admin update" on public.%I', t, t);
    execute format('drop policy if exists "%s: admin delete" on public.%I', t, t);
    execute format('drop policy if exists "deny deactivated users" on public.%I', t);

    execute format('create policy "%s: admin insert" on public.%I for insert to authenticated with check ((select public.is_admin()))', t, t);
    execute format('create policy "%s: admin update" on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t, t);
    execute format('create policy "%s: admin delete" on public.%I for delete to authenticated using ((select public.is_admin()))', t, t);
    execute format('create policy "deny deactivated users" on public.%I as restrictive for all to authenticated '
                   'using ((select public.is_not_deactivated())) with check ((select public.is_not_deactivated()))', t);
  end loop;
end;
$$;

-- Reads: staff see everything (including inactive rows and unset rates); customers only active rows.
create policy "app_settings: signed-in read" on public.app_settings for select to authenticated using (true);
create policy "packages: signed-in read" on public.packages for select to authenticated
  using (is_active or (select public.is_staff()));
create policy "package_rates: signed-in read" on public.package_rates for select to authenticated
  using ((select public.is_staff()) or (is_public and segment = 'standard'));
create policy "package_courses: signed-in read" on public.package_courses for select to authenticated using (true);
create policy "addon_categories: signed-in read" on public.addon_categories for select to authenticated
  using (is_active or (select public.is_staff()));
create policy "addons: signed-in read" on public.addons for select to authenticated
  using (is_active or (select public.is_staff()));

-- Execute rights
revoke execute on function public.min_guest_count() from public, anon;
revoke execute on function public.package_rate(uuid, text, text) from public, anon;
revoke execute on function public.catalogue_audit() from public, anon, authenticated;
grant execute on function public.min_guest_count() to authenticated;
grant execute on function public.package_rate(uuid, text, text) to authenticated;
revoke execute on function public.get_public_catalogue() from public;
grant execute on function public.get_public_catalogue() to anon, authenticated;

notify pgrst, 'reload schema';
