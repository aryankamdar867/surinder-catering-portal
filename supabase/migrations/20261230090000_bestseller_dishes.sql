-- =============================================================================
-- Surinder Caterers – Bestseller dishes
-- Adds dishes.is_bestseller and marks the 85 dishes highlighted in yellow in the
-- business's bestseller menu workbook (Veg Menu + Non-Veg Menu sheets, matched by category and
-- dish name). Menus show bestsellers first in their category, with a "Bestseller" badge and
-- their photograph; other dishes are listed compactly without photographs.
--   * Public: get_public_catalogue() now also returns is_bestseller (otherwise unchanged).
--   * Access: unchanged. Signed-in users read dishes; only admins change them (existing RLS),
--     including this flag from the dish form.
--   * Marking only sets the flag on the listed dishes; it never clears one. Fails (and changes
--     nothing) if some listed dishes are missing from the catalogue; a database without the
--     imported menu (a fresh local copy) is left unmarked.
-- Additive only. Rollback: supabase/rollbacks/20261230090000_bestseller_dishes.down.sql
-- Safe to re-run.
-- =============================================================================

alter table public.dishes add column if not exists is_bestseller boolean not null default false;
create index if not exists dishes_bestseller_idx on public.dishes (category_id) where is_bestseller;

do $$
declare
  v_listed  int;
  v_matched int;
  v_missing text;
begin
  create temporary table bestseller_list (category text not null, dish text not null) on commit drop;
  insert into bestseller_list (category, dish) values
    ('Beverages - Mocktails', 'Blush on Ice'),
    ('Beverages - Mocktails', 'Blue Breeze'),
    ('Beverages - Mocktails', 'Peachy Sunrise'),
    ('Beverages - Healthy', 'Rainbow Juice'),
    ('Beverages - Healthy', 'Mango Roser'),
    ('Beverages - Healthy', 'Minty Melon'),
    ('Soups', 'Sweetcorn Vegetable'),
    ('Soups', 'Cream of Broccoli And Almonds'),
    ('Soups', 'Tamatar Dhaniye ka Shorba'),
    ('Starters - Indian', 'Paneer Tikka'),
    ('Starters - Indian', 'Dahi ke Kebab'),
    ('Starters - Indian', 'Paneer ke Sholey'),
    ('Starters - Indian', 'Malai Broccoli'),
    ('Starters - Indian', 'Cocktail Samosa'),
    ('Starters - International', 'Veg Spring Rolls'),
    ('Starters - International', 'Jalapeno Poppers'),
    ('Starters - International', 'Nachos with Cheese & Salsa'),
    ('Starters - International', 'Corn & Cheese Balls'),
    ('Salads', 'Aloo Anar ki Chaat'),
    ('Salads', 'Fresh Garden Green with Honey Mint Yoghurt'),
    ('Salads', 'Broccoli Salad with Roasted Almond Flakes'),
    ('Mains - Indian', 'Paneer Shimlamirch'),
    ('Mains - Indian', 'Palak Paneer'),
    ('Mains - Indian', 'Subj Panchmela'),
    ('Mains - Indian', 'Tawa Subji'),
    ('Mains - International', 'Stir Fried Vegetables'),
    ('Mains - International', 'Pasta Arrabbiata'),
    ('Mains - International', 'Thai Vegetable Red Curry'),
    ('Mains - International', 'Thai Vegetable Green Curry'),
    ('Dal - Indian', 'Rajma Masala'),
    ('Dal - Indian', 'Dal Makhani'),
    ('Dal - Indian', 'Tadka Dal'),
    ('Dal - Indian', 'Pindi Chana'),
    ('Raita', 'Pudina Raita'),
    ('Raita', 'Dahi Bhalla'),
    ('Rice', 'Vegetable Biryani'),
    ('Breads / Roti', 'Laccha Paratha'),
    ('Breads / Roti', 'Adrak Mirch ka Paratha'),
    ('Breads / Roti', 'Amritsari Kulcha'),
    ('Desserts', 'Assorted Ice Cream'),
    ('Desserts', 'Rasmalai'),
    ('Desserts', 'Malpua with Rabri'),
    ('Desserts', 'Moong Dal Halwa'),
    ('Counter - Chaat Bazaar', 'Pani Poori'),
    ('Counter - Chaat Bazaar', 'Moong Chilla with Toppings'),
    ('Counter - Chaat Bazaar', 'Aloo Tikki Chole'),
    ('Counter - Punjabi Fusion', 'Amritsari Kulcha with Chole'),
    ('Counter - Punjabi Fusion', 'Makke ki Roti & Sarson ka Saag'),
    ('Counter - International', 'Burmese Khowsuey Counter'),
    ('Counter - International', 'Italian Pasta Counter'),
    ('Soups', 'Tom Yum Chicken'),
    ('Soups', 'Adraki Gosht Shorba'),
    ('Starters - Indian', 'Murgh Tikka'),
    ('Starters - Indian', 'Kasturi Murgh Tikka'),
    ('Starters - Indian', 'Lasooni Murgh Tikka'),
    ('Starters - Indian', 'Murgh Reshmi Kebab'),
    ('Starters - Indian', 'Murgh Malai Tikka'),
    ('Starters - Indian', 'Chicken Satay'),
    ('Starters - Indian', 'Chicken Spring Rolls'),
    ('Starters - Indian', 'Murgh Kalimiri Tikka'),
    ('Starters - Indian', 'Murgh Tikka Kandahari'),
    ('Starters - International', 'Sesame Chicken Finger'),
    ('Starters - International', 'Chilly Chicken'),
    ('Starters - International', 'Salt and Pepper Chicken'),
    ('Seafood - Indian', 'Mahi Tikka'),
    ('Seafood - Indian', 'Ajwaini Machali Tikka'),
    ('Seafood - Indian', 'Machali Koliwada'),
    ('Seafood - International', 'Fish Finger with Tartare Sauce'),
    ('Seafood - International', 'Tawa Roasted Pepper Butter Fish'),
    ('Salads', 'Smoked Chicken Salad with Green Mayo'),
    ('Salads', 'Chicken Caesar Salad'),
    ('Salads', 'Chicken Tikka Chaat'),
    ('Mains - Indian', 'Murgh Tikka Makhani'),
    ('Mains - Indian', 'Murgh Lababdar'),
    ('Mains - Indian', 'Dhaba Murgh'),
    ('Mains - Indian', 'Rogan Josh'),
    ('Mains - Indian', 'Rara Gosht'),
    ('Mains - Indian', 'Murgh Saagwala'),
    ('Mains - Indian', 'Murgh Tariwala'),
    ('Mains - International', 'Grilled Chicken in Mushroom Sauce'),
    ('Mains - International', 'Chicken in Black Bean Sauce'),
    ('Mains - International', 'Chicken in Black Pepper Sauce'),
    ('Mains - International', 'Szechuan Chicken'),
    ('Rice', 'Murgh Biryani'),
    ('Counter - Live & Tapas', 'Takatak Counter (Soya Kheema & Pav)');

  select count(*) into v_listed from bestseller_list;
  select string_agg(b.category || ' / ' || b.dish, '; ') into v_missing
    from bestseller_list b
   where not exists (select 1 from public.dishes d join public.categories c on c.id = d.category_id
                      where lower(btrim(c.name)) = lower(btrim(b.category)) and lower(btrim(d.name)) = lower(btrim(b.dish)));
  -- A database without the imported menu (a fresh local copy) has none of them: nothing to mark.
  if not exists (select 1 from public.dishes d join public.categories c on c.id = d.category_id join bestseller_list b
                   on lower(btrim(c.name)) = lower(btrim(b.category)) and lower(btrim(d.name)) = lower(btrim(b.dish))) then
    raise notice 'Menu catalogue not imported: no bestseller dishes marked.';
    return;
  end if;
  if v_missing is not null then
    raise exception 'Bestseller dishes not found in the catalogue: %', v_missing;
  end if;

  update public.dishes d set is_bestseller = true
    from public.categories c, bestseller_list b
   where c.id = d.category_id
     and lower(btrim(c.name)) = lower(btrim(b.category)) and lower(btrim(d.name)) = lower(btrim(b.dish))
     and not d.is_bestseller;

  select count(*) into v_matched
    from public.dishes d join public.categories c on c.id = d.category_id join bestseller_list b
      on lower(btrim(c.name)) = lower(btrim(b.category)) and lower(btrim(d.name)) = lower(btrim(b.dish))
   where d.is_bestseller;
  if v_matched <> v_listed then
    raise exception 'Expected % bestseller dishes, marked %', v_listed, v_matched;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Public catalogue: same as 20261212090000_packages_addons_pricing.sql plus is_bestseller.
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
               'base_ingredients', d.base_ingredients, 'taste_profile', d.taste_profile,
               'is_bestseller', d.is_bestseller)
             order by d.name)
        from public.dishes d
        join public.categories c on c.id = d.category_id and c.is_active
        join public.cuisines cu on cu.id = d.cuisine_id
       where d.is_available), '[]'::jsonb)
  );
$$;

revoke execute on function public.get_public_catalogue() from public;
grant execute on function public.get_public_catalogue() to anon, authenticated;
