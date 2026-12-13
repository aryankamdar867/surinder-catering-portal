-- =============================================================================
-- Surinder Caterers – align quotation email logging with the repository (fix)
--
-- The live database had an EARLIER copy of 20261208090000_quotation_emails.sql: its
-- status check and finish_quotation_email() didn't know 'skipped', so a test address
-- (@example.com) could never be recorded as skipped (the row stayed 'sending'). Real
-- emails ('sent') were unaffected. This re-creates exactly the repository version of
-- those two objects. begin_quotation_email() is NOT touched (see 20261212090300).
-- Existing rows all satisfy the new check. Safe to re-run.
-- =============================================================================

alter table public.quotation_emails drop constraint if exists quotation_emails_status_check;
alter table public.quotation_emails add constraint quotation_emails_status_check
  check (status in ('sending', 'sent', 'failed', 'skipped'));

create or replace function public.finish_quotation_email(p_version_id uuid, p_status text, p_message_id text default null,
                                                        p_error text default null, p_definite_failure boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the owner can email quotations.' using errcode = '42501';
  end if;
  if p_status not in ('sent', 'failed', 'skipped') then
    raise exception 'Invalid email status.' using errcode = '22023';
  end if;

  update public.quotation_emails
     set status = p_status,
         resend_message_id = case when p_status = 'sent' then left(p_message_id, 200) else resend_message_id end,
         sent_at = case when p_status = 'sent' then now() else sent_at end,
         last_error = case when p_status = 'failed' then left(coalesce(p_error, 'Unknown error'), 500) end,
         key_generation = key_generation + case when p_status = 'failed' and p_definite_failure then 1 else 0 end
   where version_id = p_version_id
     and status = 'sending';  -- never overwrite a recorded success
end;
$$;

revoke execute on function public.finish_quotation_email(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.finish_quotation_email(uuid, text, text, text, boolean) to authenticated;
