-- STAGED: protect the same linked commercial document regardless of the RPC
-- that updates erp_state. No new fiscal numbering or writes while disabled.
-- Existing settlements and adjustments that leave the issued sale unchanged
-- continue to use their existing validation and authorization.
create function private.farmi_guard_linked_fiscal_sale()
returns trigger language plpgsql security definer set search_path='' as $guard$
begin
 if not private.farmi_fiscal_runtime_enabled() then
  if tg_op='DELETE' then return old;end if;
  return new;
 end if;
 if tg_op='DELETE' then
  if exists(select 1 from private.farmi_invoice_registry r join private.farmi_internal_fiscal_snapshots f using(invoice_number) where r.owner_id=old.user_id) then
   raise exception 'Linked fiscal documents cannot be deleted' using errcode='42501';
  end if;
  return old;
 end if;
 if new.user_id is distinct from old.user_id and exists(select 1 from private.farmi_invoice_registry r join private.farmi_internal_fiscal_snapshots f using(invoice_number) where r.owner_id=old.user_id) then
  raise exception 'Linked fiscal owner is immutable' using errcode='42501';
 end if;
 if new.state->'sales' is not distinct from old.state->'sales' then return new;end if;
 if exists(
  select 1 from private.farmi_invoice_registry r join private.farmi_internal_fiscal_snapshots f using(invoice_number)
  where r.owner_id=old.user_id and not exists(
   select 1 from jsonb_array_elements(coalesce(old.state->'sales','[]')) o
   join jsonb_array_elements(case when jsonb_typeof(new.state->'sales')='array' then new.state->'sales' else '[]'::jsonb end) n on n=o
   where o->>'id'=r.sale_id and lower(btrim(o->>'invoiceNumber'))=r.invoice_number
  )
 ) then raise exception 'Linked fiscal document is immutable; use authorized adjustment' using errcode='42501';end if;
 return new;
end $guard$;
revoke all on function private.farmi_guard_linked_fiscal_sale() from public,anon,authenticated,service_role;
create trigger farmi_guard_linked_fiscal_sale before update or delete on public.erp_state
for each row execute function private.farmi_guard_linked_fiscal_sale();

-- TRUNCATE has no OLD rows and bypasses row triggers.
create function private.farmi_guard_linked_fiscal_truncate()
returns trigger language plpgsql security definer set search_path='' as $guard$
begin
 if private.farmi_fiscal_runtime_enabled() and exists(select 1 from private.farmi_internal_fiscal_snapshots) then
  raise exception 'Linked fiscal documents cannot be truncated' using errcode='42501';
 end if;
 return null;
end $guard$;
revoke all on function private.farmi_guard_linked_fiscal_truncate() from public,anon,authenticated,service_role;
create trigger farmi_guard_linked_fiscal_truncate before truncate on public.erp_state
for each statement execute function private.farmi_guard_linked_fiscal_truncate();
