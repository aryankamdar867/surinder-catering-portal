-- Switch off the "Veg" dietary add-on: it duplicates each function's Food preference.
-- Dietary needs are now asked once, in the enquiry's "Dietary needs" box
-- (event_details.dietary_requirements), so the form no longer offers dietary add-ons.
--
-- Deactivated, not deleted: get_public_catalogue() only publishes active add-ons, and the row
-- stays for history (function_addons / quotation_addon_lines keep their own name copies and
-- reference add-ons with ON DELETE SET NULL anyway). On 2026-12-16 no saved function or
-- quotation line used it. Undo: Admin → Add-ons → Veg → Available.

update public.addons a
   set is_active = false
  from public.addon_categories c
 where c.id = a.category_id
   and c.code = 'dietary'
   and a.name = 'Veg'
   and a.is_dietary
   and a.is_active;
