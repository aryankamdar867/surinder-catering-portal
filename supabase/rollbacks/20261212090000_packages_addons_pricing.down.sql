-- Rollback of 20261212090000_packages_addons_pricing.sql. Roll back 20261212090100 first.
-- DESTROYS package, rate, course and add-on settings (export them first).
begin;
drop function if exists public.get_public_catalogue();
drop function if exists public.package_rate(uuid, text, text);
drop function if exists public.min_guest_count();
drop table if exists public.addons;
drop table if exists public.addon_categories;
drop table if exists public.package_courses;
drop table if exists public.package_rates;
drop table if exists public.packages;
drop table if exists public.app_settings;
drop function if exists public.catalogue_audit();
delete from supabase_migrations.schema_migrations where version = '20261212090000';
commit;
