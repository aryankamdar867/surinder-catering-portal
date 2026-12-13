-- Upgrade (Phases 3–9) VERIFY – read-only. Every row should show ok = true.
select check_name, ok, detail from (
  select 1 n, 'every public table has RLS' check_name,
         not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
                      where s.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity) ok,
         (select count(*)::text from pg_tables where schemaname = 'public') || ' tables' detail
  union all select 2, 'anon has no privilege on any table or view',
         not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon'), ''
  union all select 3, 'anon may execute only the public catalogue',
         coalesce((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
                    where s.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
                      and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype), '{}') <@ array['get_public_catalogue'],
         (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') and p.prorettype <> 'trigger'::regtype)
  union all select 4, 'deny-deactivated policy on every table but the attempts log',
         (select count(*) from pg_policies where schemaname = 'public' and policyname = 'deny deactivated users')
           = (select count(*) from pg_tables where schemaname = 'public' and tablename <> 'public_enquiry_attempts'), ''
  union all select 5, 'no TRUNCATE/TRIGGER/REFERENCES for API roles',
         not exists (select 1 from information_schema.role_table_grants where table_schema = 'public'
                      and grantee in ('anon', 'authenticated') and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')), ''
  union all select 6, 'private tables: no direct writes for signed-in users',
         not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated'
                      and privilege_type in ('INSERT', 'UPDATE', 'DELETE')
                      and table_name in ('customers', 'event_functions', 'function_dishes', 'function_addons', 'quotation_functions',
                                         'quotation_addon_lines', 'quotation_reviews', 'advance_payments', 'audit_log',
                                         'public_enquiry_attempts', 'enquiries', 'quotations', 'quotation_versions')
                      and not (table_name = 'enquiries' and privilege_type = 'UPDATE')), ''
  union all select 7, 'public enquiry functions: service role only',
         not has_function_privilege('authenticated', 'public.submit_public_enquiry(jsonb,text)', 'execute')
         and not has_function_privilege('authenticated', 'public.claim_public_enquiry_slot(text)', 'execute')
         and has_function_privilege('service_role', 'public.submit_public_enquiry(jsonb,text)', 'execute'), ''
  union all select 8, 'internal writers not callable by API roles',
         not has_function_privilege('authenticated', 'public.write_event_functions(uuid,jsonb,boolean)', 'execute')
         and not has_function_privilege('authenticated', 'public.build_package_version(uuid)', 'execute')
         and not has_function_privilege('authenticated', 'public.write_audit(text,text,text,jsonb,jsonb,jsonb)', 'execute'), ''
  union all select 9, 'all 24 migrations recorded',
         (select count(*) from supabase_migrations.schema_migrations) = 24, ''
  union all select 10, 'every enquiry has a customer and at least one function',
         not exists (select 1 from public.enquiries e where e.customer_ref is null
                        or not exists (select 1 from public.event_functions f where f.enquiry_id = e.id)), ''
  union all select 11, 'payment summary view runs as the caller (RLS applies)',
         (select coalesce(reloptions::text, '') like '%security_invoker=true%' from pg_class where oid = 'public.event_payment_summary'::regclass), ''
) c order by n;
