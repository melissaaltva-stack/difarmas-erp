-- Preserve product identity across company history and personal directories.
-- No catalog, price, inventory or historical data rewrite.
create or replace function private.farmi_product_has_history(p_state jsonb,p_id jsonb)
returns boolean language sql immutable set search_path='' as $$
 select exists(
  select 1 from unnest(array[
   '$.inventoryMovements[*].productId','$.inventoryMovements[*].fraction.sourceId','$.inventoryMovements[*].fraction.childId',
   '$.inventoryLots[*].productId','$.lotKardex[*].productId','$.inventoryTransfers[*].productId','$.fefoProductIds[*]',
   '$.products[*].fractionParentId','$.purchaseCostHistory[*].productId',
   '$.sales[*].items[*].productId','$.saleAdjustments[*].items[*].productId',
   '$.orders[*].items[*].id','$.quotes[*].lines[*].id','$.supplierReturns[*].items[*].productId',
   '$.purchaseLogistics[*].items[*].id','$.purchaseLogistics[*].receivedItems[*].id',
   '$.purchases[*].items[*].productId','$.purchases[*].items[*].id'
  ]::jsonpath[]) as paths(path)
  cross join lateral jsonb_path_query(p_state,paths.path) v(value)
  where v.value=p_id or v.value=to_jsonb(p_id#>>'{}')
 );
$$;
revoke all on function private.farmi_product_has_history(jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function private.farmi_guard_product_removal()
returns trigger language plpgsql security definer set search_path='' as $$
declare p jsonb;
begin
 if OLD.state->'products' is not distinct from NEW.state->'products' then return NEW;end if;
 if jsonb_typeof(coalesce(OLD.state->'products','[]')) is distinct from 'array' or jsonb_typeof(NEW.state->'products') is distinct from 'array' then raise exception 'Invalid product catalog' using errcode='22023';end if;
 for p in select value from jsonb_array_elements(coalesce(OLD.state->'products','[]')) o
  where not exists(select 1 from jsonb_array_elements(NEW.state->'products') n where n->'id'=o.value->'id')
 loop
  if jsonb_typeof(p->'id') is distinct from 'number' or jsonb_typeof(p->'stock') is distinct from 'number' or (p->>'stock')::numeric<>0 then raise exception 'Cannot remove product with stock or invalid identity' using errcode='42501';end if;
  if private.farmi_product_has_history(OLD.state,p->'id') or private.farmi_product_has_history(NEW.state,p->'id')
   or exists(select 1 from public.erp_state w where private.farmi_product_has_history(w.state,p->'id'))
  then raise exception 'Cannot remove product with company history' using errcode='42501';end if;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_product_removal() from public,anon,authenticated,service_role;
create trigger farmi_guard_product_removal before update of state on private.farmi_shared_inventory for each row execute function private.farmi_guard_product_removal();

create or replace function private.farmi_guard_directory_identity()
returns trigger language plpgsql set search_path='' as $$
declare prior jsonb:='{}'; k text; old_rows jsonb; new_rows jsonb; r jsonb;
begin
 if TG_OP='UPDATE' then prior:=coalesce(OLD.state,'{}');end if;
 foreach k in array array['customers','suppliers'] loop
  old_rows:=coalesce(prior->k,'[]');new_rows:=coalesce(NEW.state->k,'[]');
  if old_rows is not distinct from new_rows then continue;end if;
  if jsonb_typeof(old_rows) is distinct from 'array' or jsonb_typeof(new_rows) is distinct from 'array' then raise exception 'Invalid directory records' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(old_rows) o where not exists(select 1 from jsonb_array_elements(new_rows) n where n->'id'=o->'id')) then raise exception 'Directory records cannot be deleted; deactivate instead' using errcode='42501';end if;
  if exists(select 1 from jsonb_array_elements(new_rows) n group by n->'id' having count(*)>1) then raise exception 'Duplicate directory identifier' using errcode='23505';end if;
  for r in select value from jsonb_array_elements(new_rows) n where not old_rows @> jsonb_build_array(n.value) loop
   if jsonb_typeof(r->'id') is distinct from 'number' or nullif(btrim(r->>'name'),'') is null then raise exception 'Invalid directory identity' using errcode='22023';end if;
   if (r->>'id')::numeric<1 or (r->>'id')::numeric>9007199254740991 or (r->>'id')::numeric<>trunc((r->>'id')::numeric) then raise exception 'Invalid directory identifier' using errcode='22023';end if;
  end loop;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_directory_identity() from public,anon,authenticated,service_role;
create trigger farmi_guard_directory_identity before insert or update of state on public.erp_state for each row execute function private.farmi_guard_directory_identity();
