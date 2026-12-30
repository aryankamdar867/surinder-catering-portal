-- Rollback for 20261230090000_bestseller_dishes.sql: restores get_public_catalogue() without
-- is_bestseller and drops the column (the bestseller marks are lost).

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

revoke execute on function public.get_public_catalogue() from public;
grant execute on function public.get_public_catalogue() to anon, authenticated;

drop index if exists public.dishes_bestseller_idx;
alter table public.dishes drop column if exists is_bestseller;
