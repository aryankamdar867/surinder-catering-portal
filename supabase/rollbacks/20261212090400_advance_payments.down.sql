-- Rollback of 20261212090400_advance_payments.sql. DESTROYS recorded payments: export
-- public.advance_payments first. Run in one transaction.
begin;
drop view if exists public.event_payment_summary;
drop function if exists public.record_advance_payment(uuid, text, date, text, text, text);
drop function if exists public.void_advance_payment(uuid, text);
drop function if exists public.event_quotation_total(uuid);
drop table if exists public.advance_payments;
drop function if exists public.advance_payments_guard();
delete from supabase_migrations.schema_migrations where version = '20261212090400';
commit;
