-- Rollback of 20261212090500: re-run supabase/migrations/20261212090400_advance_payments.sql
-- (it re-creates the stricter advance_payments_guard), then:
delete from supabase_migrations.schema_migrations where version = '20261212090500';
