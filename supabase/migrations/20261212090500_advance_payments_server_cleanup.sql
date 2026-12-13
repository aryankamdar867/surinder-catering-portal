-- =============================================================================
-- Surinder Caterers – let the server remove test payments (like 20261128090000 does for
-- sent quotation versions).
--
-- Payments still can never be edited, and no app user (admin included) can delete one:
-- mistakes are voided. Only a server-side request may delete a row – the service role
-- (secret key, used by test cleanup) or no API request at all (SQL editor) – so test data
-- can be cleaned up without leaving orphans. The audit entry of the payment remains.
-- Rollback: re-run 20261212090400_advance_payments.sql (restores the stricter guard).
-- Safe to re-run.
-- =============================================================================

create or replace function public.advance_payments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_role   text := 'none';
begin
  if tg_op = 'DELETE' then
    if v_claims is not null then
      begin
        v_role := coalesce(v_claims::jsonb ->> 'role', '');
      exception when others then
        v_role := '';
      end;
    end if;
    if current_user in ('anon', 'authenticated') or v_role not in ('service_role', 'none') then
      raise exception 'Payments can''t be deleted. Void the payment instead.' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.voided_at is not null
     or (to_jsonb(new) - array['voided_at', 'voided_by', 'void_reason']) <> (to_jsonb(old) - array['voided_at', 'voided_by', 'void_reason']) then
    raise exception 'Payments can''t be changed. Void it and record it again.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.advance_payments_guard() from public, anon, authenticated;
