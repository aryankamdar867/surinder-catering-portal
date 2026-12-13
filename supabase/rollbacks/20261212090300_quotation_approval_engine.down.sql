-- Rollback of 20261212090300_quotation_approval_engine.sql.
-- Roll back 20261212090400 first. Package-mode quotation versions are DELETED (export
-- quotation_functions / quotation_addon_lines / quotation_reviews first); itemised and
-- per-person quotations are untouched.
-- AFTER this file, re-run these earlier migrations (all are safe to re-run) to restore the
-- original function bodies: 20261126090000_quotation_workflow.sql,
-- 20261204090000_quotation_negotiation.sql, 20261208090000_quotation_emails.sql,
-- 20261211090000_staff_roles_audit.sql (in that order).
begin;
delete from public.quotation_versions where pricing_mode = 'package';  -- service/owner only
drop table if exists public.quotation_reviews;
alter table public.quotation_items drop column if exists quotation_function_id;
drop table if exists public.quotation_addon_lines;
drop table if exists public.quotation_functions;
drop trigger if exists quotations_approval_audit on public.quotations;
drop function if exists public.quotations_approval_audit();
drop function if exists public.begin_quotation_email(uuid, boolean);
drop function if exists public.mark_event_final(uuid, text);
drop function if exists public.review_quotation(uuid, text, text);
drop function if exists public.submit_quotation_for_approval(uuid, text);
drop function if exists public.save_package_quotation(uuid, jsonb);
drop function if exists public.refresh_package_quotation(uuid);
drop function if exists public.notify_quotation_preparer(uuid, text, text);
drop function if exists public.log_quotation_review(uuid, text, text);
drop function if exists public.copy_package_version(uuid, uuid);
drop function if exists public.build_package_version(uuid);
drop function if exists public.can_view_version(uuid);
drop function if exists public.can_work_on_quotation(uuid);
drop function if exists public.quotation_addon_lines_before_write();
drop function if exists public.quotation_addon_lines_after_write();
drop function if exists public.quotation_functions_before_write();
drop function if exists public.quotation_functions_after_write();
drop function if exists public.quotation_functions_guests_changed();
drop function if exists public.version_is_draft(uuid);
alter table public.quotations drop constraint if exists quotations_approval_status_check;
alter table public.quotations drop column if exists approval_status, drop column if exists submitted_at,
  drop column if exists submitted_by, drop column if exists reviewed_at, drop column if exists reviewed_by,
  drop column if exists review_message;
alter table public.quotation_versions drop column if exists pricing_pending;
alter table public.quotation_versions drop constraint if exists quotation_versions_pricing_mode_check;
alter table public.quotation_versions add constraint quotation_versions_pricing_mode_check
  check (pricing_mode in ('itemised', 'per_person'));
delete from supabase_migrations.schema_migrations where version = '20261212090300';
commit;
