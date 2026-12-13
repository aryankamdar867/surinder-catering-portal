-- Rollback of 20261212090200_public_enquiry.sql. Enquiries already submitted stay.
begin;
drop function if exists public.submit_public_enquiry(jsonb, text);
drop function if exists public.claim_public_enquiry_slot(text);
drop function if exists public.prune_public_enquiry_attempts();
drop table if exists public.public_enquiry_attempts;
-- The notification type list is left as is (it only allows more values).
delete from supabase_migrations.schema_migrations where version = '20261212090200';
commit;
