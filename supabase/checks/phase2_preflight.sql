-- Phase 2 PRE-FLIGHT (read-only). Run in the SQL editor BEFORE the migration.
-- Changes nothing. Every row should show ok = true.
select check_name, ok, detail from (
  select 1 as n, 'earlier migrations: whatsapp columns' as check_name,
         exists (select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='whatsapp_opt_in') as ok, '' as detail
  union all select 2, 'earlier migrations: quotation_negotiations',
         to_regclass('public.quotation_negotiations') is not null, ''
  union all select 3, 'earlier migrations: quotation_emails',
         to_regclass('public.quotation_emails') is not null, ''
  union all select 4, 'Phase 2 not applied yet (no audit_log)',
         to_regclass('public.audit_log') is null, 're-running is also safe'
  union all select 5, 'only customer/admin roles exist',
         not exists (select 1 from public.profiles where role not in ('customer','admin')),
         (select string_agg(role || '=' || n, ', ') from (select role, count(*) n from public.profiles group by role) r)
  union all select 6, 'at least one admin exists',
         exists (select 1 from public.profiles where role = 'admin'),
         (select string_agg(email, ', ') from public.profiles where role = 'admin')
  union all select 7, 'no unexpected tables in public',
         (select count(*) from pg_tables where schemaname='public') = 16,
         (select count(*)::text || ' tables' from pg_tables where schemaname='public')
) c order by n;
