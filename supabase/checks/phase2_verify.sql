-- Phase 2 VERIFY (read-only). Run in the SQL editor AFTER the migration.
-- Changes nothing. Every row should show ok = true.
select check_name, ok, detail from (
  select 1 as n, 'new columns present' as check_name,
         (select count(*) from information_schema.columns where table_schema='public'
            and ((table_name='profiles' and column_name in ('is_active','deactivated_at','created_by'))
              or (table_name='enquiries' and column_name in ('assigned_to','assigned_at')))) = 5 as ok, '' as detail
  union all select 2, 'every profile active, roles unchanged',
         not exists (select 1 from public.profiles where not is_active),
         (select string_agg(role || '=' || n, ', ') from (select role, count(*) n from public.profiles group by role) r)
  union all select 3, 'no enquiry assigned yet',
         not exists (select 1 from public.enquiries where assigned_to is not null), ''
  union all select 4, 'audit_log exists with RLS',
         coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.audit_log')), false), ''
  union all select 5, 'anon has no table privileges in public',
         not exists (select 1 from information_schema.role_table_grants where table_schema='public' and grantee='anon'), ''
  union all select 6, 'no TRUNCATE/TRIGGER/REFERENCES for API roles',
         not exists (select 1 from information_schema.role_table_grants where table_schema='public'
                      and grantee in ('anon','authenticated') and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')), ''
  union all select 7, 'audit_log: no write grants for API or service roles',
         not exists (select 1 from information_schema.role_table_grants where table_schema='public' and table_name='audit_log'
                      and grantee in ('anon','authenticated','service_role') and privilege_type <> 'SELECT'), ''
  union all select 8, 'deny-deactivated policy on every table',
         (select count(*) from pg_policies where schemaname='public' and policyname='deny deactivated users')
           -- public_enquiry_attempts (upgrade) has no grants and no policies at all: server-only.
           = (select count(*) from pg_tables where schemaname='public' and tablename <> 'public_enquiry_attempts'),
         (select count(*)::text from pg_policies where schemaname='public' and policyname='deny deactivated users') || ' policies'
  union all select 9, 'internal audit writer not callable by API roles',
         not has_function_privilege('authenticated', 'public.write_audit(text,text,text,jsonb,jsonb,jsonb)', 'execute')
         and not has_function_privilege('anon', 'public.write_audit(text,text,text,jsonb,jsonb,jsonb)', 'execute'), ''
  union all select 10, 'admin functions not callable by anon',
         not has_function_privilege('anon', 'public.assign_enquiry(uuid,uuid)', 'execute')
         and not has_function_privilege('anon', 'public.admin_register_staff(uuid,text)', 'execute'), ''
) c order by n;
