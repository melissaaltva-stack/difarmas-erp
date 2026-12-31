-- Validate accounting at the storage boundary, including legacy and RPC writes.
-- Existing rows remain untouched; posted history and account classifications cannot be rewritten.
create or replace function private.farmi_guard_accounting()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
 prior jsonb:='{}'; old_accounts jsonb; accounts jsonb; old_entries jsonb; entries jsonb; a jsonb; e jsonb; l jsonb; deb numeric; cre numeric;
begin
 if TG_OP='UPDATE' then prior:=coalesce(OLD.state,'{}'::jsonb);end if;
 old_accounts:=coalesce(prior->'accountingAccounts','[]'::jsonb);
 old_entries:=coalesce(prior->'accountingEntries','[]'::jsonb);
 accounts:=coalesce(NEW.state->'accountingAccounts','[]'::jsonb);
 entries:=coalesce(NEW.state->'accountingEntries','[]'::jsonb);
 if accounts is not distinct from old_accounts and entries is not distinct from old_entries then return NEW;end if;
 if not private.farmi_has_module(private.farmi_current_erp_access(),array['contabilidad']) then raise exception 'Accounting permission required' using errcode='42501';end if;
 if jsonb_typeof(accounts) is distinct from 'array' or jsonb_typeof(entries) is distinct from 'array' or jsonb_typeof(old_accounts) is distinct from 'array' or jsonb_typeof(old_entries) is distinct from 'array' then raise exception 'Invalid accounting arrays' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_entries) o where not entries @> jsonb_build_array(o)) then raise exception 'Posted accounting history is immutable' using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(old_accounts) o where not exists(select 1 from jsonb_array_elements(accounts) n where n->'id'=o->'id' and (n-'active')=(o-'active'))) then raise exception 'Accounting account identity is immutable' using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(accounts) x group by x->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(accounts) x group by x->>'code' having count(*)>1) or exists(select 1 from jsonb_array_elements(accounts) x group by lower(btrim(x->>'name')) having count(*)>1) or exists(select 1 from jsonb_array_elements(entries) x group by x->>'id' having count(*)>1) then raise exception 'Duplicate accounting identifier' using errcode='23505';end if;
 for a in select value from jsonb_array_elements(accounts) loop
  if jsonb_typeof(a->'id') is distinct from 'string' or coalesce(a->>'code','')!~'^[0-9]{3,8}$' or a->>'id' is distinct from a->>'code' or nullif(btrim(a->>'name'),'') is null or coalesce(a->>'type','') not in ('Activo','Pasivo','Patrimonio','Ingreso','Costo','Gasto') or a->>'nature' is distinct from (case when a->>'type' in ('Activo','Costo','Gasto') then 'Deudora' else 'Acreedora' end) or jsonb_typeof(a->'active') is distinct from 'boolean' then raise exception 'Invalid accounting account' using errcode='22023';end if;
 end loop;
 for e in select value from jsonb_array_elements(entries) where not old_entries @> jsonb_build_array(value) loop
  if jsonb_typeof(e->'id') is distinct from 'string' or nullif(btrim(e->>'id'),'') is null or nullif(btrim(e->>'description'),'') is null or coalesce(e->>'date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or e->>'status' is distinct from 'Contabilizado' or jsonb_typeof(e->'lines') is distinct from 'array' then raise exception 'Invalid accounting entry' using errcode='22023';end if;
  begin perform (e->>'date')::date; exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Invalid accounting date' using errcode='22023';end;
  if jsonb_array_length(e->'lines')<2 then raise exception 'Accounting entry requires two lines' using errcode='22023';end if;
  deb:=0;cre:=0;
  for l in select value from jsonb_array_elements(e->'lines') loop
   if jsonb_typeof(l->'accountId') is distinct from 'string' or not exists(select 1 from jsonb_array_elements(accounts) x where x->'id'=l->'accountId' and x->'active'='true'::jsonb) or jsonb_typeof(l->'debit') is distinct from 'number' or jsonb_typeof(l->'credit') is distinct from 'number' then raise exception 'Invalid accounting line' using errcode='22023';end if;
   if (l->>'debit')::numeric<0 or (l->>'credit')::numeric<0 or ((l->>'debit')::numeric>0) = ((l->>'credit')::numeric>0) or (l->>'debit')::numeric<>round((l->>'debit')::numeric,2) or (l->>'credit')::numeric<>round((l->>'credit')::numeric,2) then raise exception 'Invalid accounting amounts' using errcode='22023';end if;
   deb:=deb+(l->>'debit')::numeric;cre:=cre+(l->>'credit')::numeric;
  end loop;
  if deb<>cre or deb<=0 or deb*100>9007199254740991 then raise exception 'Accounting entry is not balanced' using errcode='22023';end if;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_accounting() from public,anon,authenticated;
create trigger farmi_guard_accounting before insert or update of state on public.erp_state for each row execute function private.farmi_guard_accounting();
