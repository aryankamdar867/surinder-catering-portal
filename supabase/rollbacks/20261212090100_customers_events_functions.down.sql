-- Rollback of 20261212090100_customers_events_functions.sql.
-- Roll back 20261212090200..0400 first. ONLY possible while every enquiry still has a
-- customer account (customer_id): public / walk-in events would lose their customer.
-- The check below stops the rollback otherwise. Original enquiries, event_details and
-- menu_selections were never changed, so nothing else needs restoring.
-- AFTER this file, re-run 20261126090000_quotation_workflow.sql and
-- 20261211090000_staff_roles_audit.sql to restore notify/withdraw/require-customer bodies.
begin;
do $$
begin
  if exists (select 1 from public.enquiries where customer_id is null) then
    raise exception 'Events without a customer account exist; export and resolve them before rolling back.';
  end if;
end;
$$;
-- Tables first (their policies use the helper functions).
drop table if exists public.function_addons;
drop table if exists public.function_dishes;
drop table if exists public.event_functions;
drop trigger if exists enquiries_link_customer on public.enquiries;
alter table public.enquiries drop column if exists customer_ref, drop column if exists source,
  drop column if exists created_by, drop column if exists idempotency_key;
alter table public.enquiries alter column customer_id set not null;
alter table public.enquiries alter column contact_email set not null;
alter table public.quotations alter column customer_id set not null;
drop table if exists public.customers;
-- Then the functions.
drop function if exists public.staff_save_event(uuid, jsonb);
drop function if exists public.create_customer_record(jsonb, text, boolean);
drop function if exists public.write_event_summary(uuid, jsonb);
drop function if exists public.write_event_functions(uuid, jsonb, boolean);
drop function if exists public.can_view_function(uuid);
drop function if exists public.can_view_enquiry(uuid);
drop function if exists public.can_view_customer(uuid);
drop function if exists public.enquiries_link_customer();
delete from supabase_migrations.schema_migrations where version = '20261212090100';
commit;
