-- Staged: exact lot supplier returns. No historical data modifications.
do $preflight$
begin
 if md5((select prosrc from pg_proc where oid='private.farmi_validate_supplier_return(jsonb,jsonb,jsonb)'::regprocedure))<> '73ffb2c91dfc14ae82f898b54726f651' then
  raise exception 'Supplier return validator changed; review before applying exact-lot migration';
 end if;
end $preflight$;
-- Validate supplier return transitions under the existing inventory and account locks.
-- No data backfill. Existing terminal history stays immutable.
create or replace function private.farmi_validate_supplier_return(p_old jsonb,p_patch jsonb,p_meta jsonb)
returns void language plpgsql set search_path='' as $$
declare
 old_returns jsonb:=coalesce(p_old->'supplierReturns','[]'); next_returns jsonb:=coalesce(p_patch->'supplierReturns',old_returns);
 old_debts jsonb:=coalesce(p_old->'payables','[]'); next_debts jsonb:=coalesce(p_patch->'payables',old_debts);
 purchases jsonb:=coalesce(p_old->'purchases','[]'); costs jsonb:=coalesce(p_old->'purchaseCostHistory','[]');
 inv jsonb; old_products jsonb; next_products jsonb; old_moves jsonb; next_moves jsonb; added_moves jsonb;
 changed_return jsonb; previous_return jsonb; purchase_doc jsonb; matched_debt jsonb; expected_debts jsonb;
 change_count int; match_count int; target_status text; direction int:=0; computed_total numeric; old_stock numeric; new_stock numeric; expected_cost numeric;
 movement_row jsonb; before_product jsonb; after_product jsonb;
 lot_item jsonb; original_line jsonb; original_lot jsonb; lot_matches int; line_matches int; prior_quantity numeric; old_kardex jsonb; next_kardex jsonb; added_kardex jsonb;
 replacement jsonb; new_lot jsonb; exact_replacement boolean:=false; replacement_ref text;
begin
 if next_returns is not distinct from old_returns then return;end if;
 if not private.farmi_has_module(p_meta,array['compras','proveedores']) then raise exception 'Supplier return permission required' using errcode='42501';end if;
 if jsonb_typeof(next_returns) is distinct from 'array' or jsonb_typeof(old_returns) is distinct from 'array' then raise exception 'Invalid supplier return array' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_returns) o where not exists(select 1 from jsonb_array_elements(next_returns) n where n->'id'=o->'id')) then raise exception 'Supplier return history is immutable' using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(next_returns) n group by n->>'id' having count(*)>1) then raise exception 'Duplicate supplier return identifier' using errcode='23505';end if;
 select count(*) into change_count from jsonb_array_elements(next_returns) n where not old_returns @> jsonb_build_array(n);
 if change_count<>1 then raise exception 'One supplier return transition per transaction' using errcode='22023';end if;
 select n into changed_return from jsonb_array_elements(next_returns) n where not old_returns @> jsonb_build_array(n);
 select o into previous_return from jsonb_array_elements(old_returns) o where o->'id'=changed_return->'id';
 target_status:=changed_return->>'status';
 if jsonb_typeof(changed_return->'id') is distinct from 'number' or nullif(btrim(changed_return->>'supplier'),'') is null or nullif(btrim(changed_return->>'purchaseReference'),'') is null or nullif(btrim(changed_return->>'reason'),'') is null or jsonb_typeof(changed_return->'items') is distinct from 'array' or jsonb_typeof(changed_return->'totalCost') is distinct from 'number' then raise exception 'Invalid supplier return record' using errcode='22023';end if;
 if previous_return is null then
  if target_status is distinct from 'Pendiente' or changed_return?'replacement' then raise exception 'Supplier return must begin pending' using errcode='22023';end if;
 else
  if previous_return->>'status'='Enviado al proveedor' and target_status='Cambio recibido' and changed_return?'replacement' and not (previous_return?'replacement') then
   if (changed_return-array['status','replacement']) is distinct from (previous_return-'status') then raise exception 'Supplier return details are immutable' using errcode='42501';end if;
  elsif changed_return-'status' is distinct from previous_return-'status' then raise exception 'Supplier return details are immutable' using errcode='42501';end if;
  if previous_return->>'status'='Pendiente' and target_status='Enviado al proveedor' then direction:=-1;
  elsif previous_return->>'status'='Enviado al proveedor' and target_status='Cambio recibido' then direction:=1;
  elsif previous_return->>'status'='Enviado al proveedor' and target_status in ('Nota de crédito recibida','Rechazado') then null;
  else raise exception 'Invalid supplier return transition' using errcode='22023';end if;
 end if;
 if jsonb_array_length(changed_return->'items')=0 or exists(select 1 from jsonb_array_elements(changed_return->'items') i where jsonb_typeof(i->'productId') is distinct from 'number' or jsonb_typeof(i->'quantity') is distinct from 'number' or jsonb_typeof(i->'unitCost') is distinct from 'number' or (i->>'quantity')::numeric<=0 or (i->>'quantity')::numeric<>trunc((i->>'quantity')::numeric) or (i->>'unitCost')::numeric<0) then raise exception 'Invalid return quantities or costs' using errcode='22023';end if;
 select sum((i->>'quantity')::numeric*(i->>'unitCost')::numeric) into computed_total from jsonb_array_elements(changed_return->'items') i;
 if abs(computed_total-(changed_return->>'totalCost')::numeric)>0.00001 then raise exception 'Supplier return total does not reconcile' using errcode='22023';end if;
 select count(*) into match_count from jsonb_array_elements(purchases) d where lower(btrim(d->>'supplier'))=lower(btrim(changed_return->>'supplier')) and lower(btrim(changed_return->>'purchaseReference')) in (d->>'id',lower(btrim(d->>'invoiceNumber')));
 if match_count<>1 then raise exception 'Return requires one original purchase' using errcode='22023';end if;
 select d into purchase_doc from jsonb_array_elements(purchases) d where lower(btrim(d->>'supplier'))=lower(btrim(changed_return->>'supplier')) and lower(btrim(changed_return->>'purchaseReference')) in (d->>'id',lower(btrim(d->>'invoiceNumber')));
 -- Preserve the existing rejected-return policy: rejected requests do not reserve invoice quantities.
 -- Check cumulative quantity at each original historical unit cost, not the current inventory cost.
 if target_status<>'Rechazado' and exists(
  with bought as (select h->>'productId' pid,(h->>'unitCost')::numeric unit_cost,sum((h->>'quantity')::numeric) qty from jsonb_array_elements(costs) h where h->'purchaseId'=purchase_doc->'id' group by 1,2),
  returned as (select i->>'productId' pid,(i->>'unitCost')::numeric unit_cost,sum((i->>'quantity')::numeric) qty from jsonb_array_elements(next_returns) r cross join lateral jsonb_array_elements(r->'items') i where r->>'status'<>'Rechazado' and lower(btrim(r->>'supplier'))=lower(btrim(purchase_doc->>'supplier')) and lower(btrim(r->>'purchaseReference')) in (purchase_doc->>'id',lower(btrim(purchase_doc->>'invoiceNumber'))) group by 1,2)
  select 1 from returned r left join lateral (select sum(b.qty) qty from bought b where b.pid=r.pid and abs(b.unit_cost-r.unit_cost)<=0.00000001) b on true where b.qty is null or r.qty>b.qty
 ) then raise exception 'Return exceeds original purchase quantity or cost' using errcode='22023';end if;
 -- A credit must reduce exactly one linked outstanding balance; no unrelated debt updates.
 expected_debts:=old_debts;
 if target_status='Nota de crédito recibida' then
  select count(*) into match_count from jsonb_array_elements(old_debts) d where d->'purchaseId'=purchase_doc->'id' and lower(btrim(d->>'supplier'))=lower(btrim(purchase_doc->>'supplier'));
  if match_count<>1 or computed_total<=0 then raise exception 'Credit note requires one linked outstanding payable' using errcode='22023';end if;
  select d into matched_debt from jsonb_array_elements(old_debts) d where d->'purchaseId'=purchase_doc->'id' and lower(btrim(d->>'supplier'))=lower(btrim(purchase_doc->>'supplier'));
  if computed_total>(matched_debt->>'total')::numeric-(matched_debt->>'paid')::numeric then raise exception 'Credit note exceeds outstanding debt' using errcode='22023';end if;
  select jsonb_agg(case when d->'id'=matched_debt->'id' then jsonb_set(d,'{total}',to_jsonb((d->>'total')::numeric-computed_total)) else d end order by i) into expected_debts from jsonb_array_elements(old_debts) with ordinality z(d,i);
 end if;
 if next_debts is distinct from expected_debts then raise exception 'Supplier return payable mismatch' using errcode='22023';end if;
 if exists(select 1 from unnest(array['sales','saleAdjustments','orders','purchases','purchaseCostHistory','purchaseLogistics','receivables','paymentTransactions','cashMovements']) k where p_patch?k and p_patch->k is distinct from coalesce(p_old->k,'[]'::jsonb)) then raise exception 'Supplier return cannot combine other financial operations' using errcode='22023';end if;
 select state into inv from private.farmi_shared_inventory where singleton;
 old_products:=coalesce(inv->'products','[]');next_products:=coalesce(p_patch->'products',old_products);
 old_moves:=coalesce(inv->'inventoryMovements','[]');next_moves:=coalesce(p_patch->'inventoryMovements',old_moves);
 -- Supplier dispatch is a physical return to the original supplier, NOT global FEFO sales allocation.
 -- Only exact, uniquely evidenced receipt provenance is eligible. No backfill or inference from opening stock.
 if target_status in ('Pendiente','Enviado al proveedor') and exists(
   select 1 from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId')
 ) then
  if changed_return->>'purchaseReference' is distinct from purchase_doc->>'id' or nullif(btrim(purchase_doc->>'invoiceNumber'),'') is null or
   (select count(*) from jsonb_array_elements(purchases) p where lower(btrim(p->>'supplier'))=lower(btrim(purchase_doc->>'supplier')) and lower(btrim(p->>'invoiceNumber'))=lower(btrim(purchase_doc->>'invoiceNumber')))<>1 then
   raise exception 'Lot return requires a uniquely identified original invoice' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId') group by i->>'lotId' having count(*)>1) then
   raise exception 'Duplicate supplier return lot' using errcode='23505';
  end if;
  for lot_item in select i from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId') loop
   if jsonb_typeof(lot_item->'lotId') is distinct from 'string' or jsonb_typeof(lot_item->'purchaseCostHistoryId') is distinct from 'number' then
    raise exception 'Supplier return needs exact lot and purchase line' using errcode='22023';
   end if;
   select count(*) into line_matches from jsonb_array_elements(costs) h where h->'id'=lot_item->'purchaseCostHistoryId' and h->'purchaseId'=purchase_doc->'id' and h->'productId'=lot_item->'productId' and h->'unitCost'=lot_item->'unitCost' and lower(btrim(h->>'supplier'))=lower(btrim(purchase_doc->>'supplier'));
   if line_matches<>1 then raise exception 'Supplier return purchase line mismatch' using errcode='22023';end if;
   select h into original_line from jsonb_array_elements(costs) h where h->'id'=lot_item->'purchaseCostHistoryId' and h->'purchaseId'=purchase_doc->'id';
   select count(*) into lot_matches from jsonb_array_elements(coalesce(inv->'inventoryLots','[]')) l where l->'productId'=original_line->'productId' and l->'opening'='false'::jsonb
    and lower(btrim(l->>'supplier'))=lower(btrim(purchase_doc->>'supplier')) and lower(btrim(l->>'sourceReference'))=lower(btrim(purchase_doc->>'invoiceNumber'))
    and nullif(btrim(original_line->>'lotCode'),'') is not null and l->'lotCode'=original_line->'lotCode' and l->'expiry'=original_line->'expiry'
    and (l->>'receivedAt')::timestamptz=(original_line->>'date')::timestamptz and l->'unitCost'=original_line->'unitCost' and l->'quantityReceived'=original_line->'quantity';
   if lot_matches<>1 then raise exception 'Supplier return lot provenance not unique' using errcode='22023';end if;
   select l into original_lot from jsonb_array_elements(coalesce(inv->'inventoryLots','[]')) l where l->'id'=lot_item->'lotId' and l->'productId'=original_line->'productId' and l->'opening'='false'::jsonb
    and lower(btrim(l->>'supplier'))=lower(btrim(purchase_doc->>'supplier')) and lower(btrim(l->>'sourceReference'))=lower(btrim(purchase_doc->>'invoiceNumber'))
    and l->'lotCode'=original_line->'lotCode' and l->'expiry'=original_line->'expiry' and (l->>'receivedAt')::timestamptz=(original_line->>'date')::timestamptz and l->'unitCost'=original_line->'unitCost' and l->'quantityReceived'=original_line->'quantity';
   if original_lot is null then raise exception 'Original supplier lot mismatch' using errcode='22023';end if;
   select count(*) into line_matches from jsonb_array_elements(costs) h where h->'purchaseId'=purchase_doc->'id' and h->'productId'=original_lot->'productId' and lower(btrim(h->>'supplier'))=lower(btrim(purchase_doc->>'supplier')) and h->'lotCode'=original_lot->'lotCode' and h->'expiry'=original_lot->'expiry' and (h->>'date')::timestamptz=(original_lot->>'receivedAt')::timestamptz and h->'unitCost'=original_lot->'unitCost' and h->'quantity'=original_lot->'quantityReceived';
   if line_matches<>1 then raise exception 'Supplier return receipt line not unique' using errcode='22023';end if;
   if exists(select 1 from jsonb_array_elements(old_returns) r cross join lateral jsonb_array_elements(r->'items') i where r->'id'<>changed_return->'id' and lower(btrim(r->>'supplier'))=lower(btrim(purchase_doc->>'supplier')) and lower(btrim(r->>'purchaseReference')) in (purchase_doc->>'id',lower(btrim(purchase_doc->>'invoiceNumber'))) and i->'productId'=lot_item->'productId' and (jsonb_typeof(i->'lotId') is distinct from 'string' or jsonb_typeof(i->'purchaseCostHistoryId') is distinct from 'number')) then raise exception 'Legacy supplier return needs reconciliation' using errcode='22023';end if;
   select coalesce(sum((i->>'quantity')::numeric),0) into prior_quantity from jsonb_array_elements(old_returns) r cross join lateral jsonb_array_elements(r->'items') i where r->'id'<>changed_return->'id' and lower(btrim(r->>'supplier'))=lower(btrim(purchase_doc->>'supplier')) and lower(btrim(r->>'purchaseReference')) in (purchase_doc->>'id',lower(btrim(purchase_doc->>'invoiceNumber'))) and i->'lotId'=lot_item->'lotId' and i->'purchaseCostHistoryId'=lot_item->'purchaseCostHistoryId';
   if (lot_item->>'quantity')::numeric>(original_lot->>'quantityRemaining')::numeric or (lot_item->>'quantity')::numeric+prior_quantity>(original_line->>'quantity')::numeric then raise exception 'Original supplier lot quantity exceeded' using errcode='22023';end if;
  end loop;
  if direction=-1 then
   old_kardex:=coalesce(inv->'lotKardex','[]');next_kardex:=coalesce(p_patch->'lotKardex',old_kardex);
   select coalesce(jsonb_agg(v order by i),'[]') into added_kardex from jsonb_array_elements(next_kardex) with ordinality z(v,i) where i>jsonb_array_length(old_kardex);
   if jsonb_array_length(added_kardex)<>(select count(*) from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId')) or exists(
    select 1 from jsonb_array_elements(added_kardex) m where m->>'type' is distinct from 'Devolución a proveedor' or m->>'reference' is distinct from ('DEV-PROV-'||(changed_return->>'id')) or not exists(
      select 1 from jsonb_array_elements(changed_return->'items') i where i->'lotId'=m->'lotId' and i->'productId'=m->'productId' and i->'unitCost'=m->'unitCost' and i->'quantity'=m->'quantity'
    )
   ) or exists(select 1 from jsonb_array_elements(added_kardex) m group by m->>'lotId' having count(*)>1) then raise exception 'Supplier return requires exact lot movements' using errcode='22023';end if;
  end if;
 end if;
 if direction=0 then
  if next_products is distinct from old_products or next_moves is distinct from old_moves or exists(select 1 from unnest(array['inventoryLots','lotKardex','inventoryTransfers','fefoProductIds']) k where p_patch?k and p_patch->k is distinct from inv->k) then raise exception 'Return status cannot change inventory' using errcode='22023';end if;
  return;
 end if;
 if direction=1 and exists(select 1 from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId')) then
  -- Narrow, documented full replacement of one exact, previously dispatched lot.
  if jsonb_array_length(changed_return->'items')<>1 then raise exception 'Mixed or multiple-lot replacement requires reconciliation' using errcode='22023';end if;
  lot_item:=changed_return->'items'->0;replacement:=changed_return->'replacement';replacement_ref:='DEV-PROV-'||(changed_return->>'id');
  if jsonb_typeof(lot_item->'lotId') is distinct from 'string' or jsonb_typeof(lot_item->'purchaseCostHistoryId') is distinct from 'number' or jsonb_typeof(replacement) is distinct from 'object' or
   jsonb_typeof(replacement->'lotId') is distinct from 'string' or nullif(btrim(replacement->>'lotId'),'') is null or
   jsonb_typeof(replacement->'lotCode') is distinct from 'string' or nullif(btrim(replacement->>'lotCode'),'') is null or length(replacement->>'lotCode')>80 or (replacement->>'lotCode')~'[[:cntrl:]]' or
   jsonb_typeof(replacement->'document') is distinct from 'string' or nullif(btrim(replacement->>'document'),'') is null or length(replacement->>'document')>160 or (replacement->>'document')~'[[:cntrl:]]' or
   jsonb_typeof(replacement->'expiry') is distinct from 'string' or (replacement->>'expiry')!~'^\d{4}-\d{2}-\d{2}$' or (replacement->>'expiry')::date<(clock_timestamp() at time zone 'America/Tegucigalpa')::date or
   nullif(btrim(replacement->>'receivedAt'),'') is null then raise exception 'Replacement requires documented unexpired lot' using errcode='22023';end if;
  old_kardex:=coalesce(inv->'lotKardex','[]');next_kardex:=coalesce(p_patch->'lotKardex',old_kardex);
  if (select count(*) from jsonb_array_elements(old_kardex) m where m->>'reference'=replacement_ref and m->>'type'='Devolución a proveedor')<>1 or not exists(
    select 1 from jsonb_array_elements(old_kardex) m where m->>'reference'=replacement_ref and m->>'type'='Devolución a proveedor' and m->'lotId'=lot_item->'lotId' and m->'productId'=lot_item->'productId' and m->'quantity'=lot_item->'quantity' and m->'unitCost'=lot_item->'unitCost'
  ) then raise exception 'Replacement requires exact original dispatch' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(coalesce(inv->'inventoryLots','[]')) l where l->'id'=replacement->'lotId') then raise exception 'Replacement lot already exists' using errcode='23505';end if;
  if (select count(*) from jsonb_array_elements(coalesce(p_patch->'inventoryLots',inv->'inventoryLots','[]')) l where not exists(select 1 from jsonb_array_elements(coalesce(inv->'inventoryLots','[]')) o where o->'id'=l->'id'))<>1 then raise exception 'Replacement requires exactly one new lot' using errcode='22023';end if;
  select l into new_lot from jsonb_array_elements(coalesce(p_patch->'inventoryLots','[]')) l where l->'id'=replacement->'lotId';
  if new_lot is null or new_lot->'productId' is distinct from lot_item->'productId' or new_lot->'opening' is distinct from 'false'::jsonb or new_lot->'supplier' is distinct from changed_return->'supplier' or new_lot->'sourceReference' is distinct from to_jsonb(replacement_ref) or
   new_lot->'lotCode' is distinct from replacement->'lotCode' or new_lot->'expiry' is distinct from replacement->'expiry' or new_lot->'receivedAt' is distinct from replacement->'receivedAt' or new_lot->'unitCost' is distinct from lot_item->'unitCost' or
   new_lot->'quantityReceived' is distinct from lot_item->'quantity' or new_lot->'quantityRemaining' is distinct from lot_item->'quantity' then raise exception 'Replacement lot must match documented receipt and original cost' using errcode='22023';end if;
  select coalesce(jsonb_agg(v order by i),'[]') into added_kardex from jsonb_array_elements(next_kardex) with ordinality z(v,i) where i>jsonb_array_length(old_kardex);
  if jsonb_array_length(added_kardex)<>1 or not exists(select 1 from jsonb_array_elements(added_kardex) m where m->>'type'='Compra' and m->>'reference'=replacement_ref and m->'lotId'=replacement->'lotId' and m->'productId'=lot_item->'productId' and m->'quantity'=lot_item->'quantity' and m->'unitCost'=lot_item->'unitCost' and m->'stockBefore'='0'::jsonb and m->'stockAfter'=lot_item->'quantity') then raise exception 'Replacement requires exact new lot Kardex' using errcode='22023';end if;
  exact_replacement:=true;
 elsif changed_return?'replacement' and direction=1 then raise exception 'Replacement metadata requires FEFO receipt' using errcode='22023';end if;
 if exists(select 1 from unnest(array['inventoryTransfers','fefoProductIds']) k where p_patch?k and p_patch->k is distinct from inv->k) then raise exception 'Return cannot alter inventory configuration' using errcode='22023';end if;
 select coalesce(jsonb_agg(n),'[]') into added_moves from jsonb_array_elements(next_moves) n where not old_moves @> jsonb_build_array(n);
 if exists(select 1 from jsonb_array_elements(next_moves) n group by n->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(added_moves) n group by n->>'productId' having count(*)>1) then raise exception 'Duplicate return movement' using errcode='23505';end if;
 if jsonb_array_length(added_moves)=0 or exists(select 1 from jsonb_array_elements(added_moves) n where jsonb_typeof(n->'id') is distinct from 'number' or n->'referenceId' is distinct from changed_return->'id' or n->>'type' is distinct from (case when direction=-1 then 'Ajuste' else 'Compra' end) or jsonb_typeof(n->'quantity') is distinct from 'number' or jsonb_typeof(n->'stockBefore') is distinct from 'number' or jsonb_typeof(n->'stockAfter') is distinct from 'number' or jsonb_typeof(n->'unitCost') is distinct from 'number' or (n->>'quantity')::numeric<=0 or (n->>'unitCost')::numeric<0 or (n->>'stockAfter')::numeric-(n->>'stockBefore')::numeric<>direction*(n->>'quantity')::numeric) then raise exception 'Supplier return requires linked stock movement' using errcode='22023';end if;
 if exists(with wanted as (select i->>'productId' pid,sum((i->>'quantity')::numeric) qty,sum((i->>'quantity')::numeric*(i->>'unitCost')::numeric) val from jsonb_array_elements(changed_return->'items') i group by 1),
 actual as (select n->>'productId' pid,(n->>'quantity')::numeric qty,(n->>'quantity')::numeric*(n->>'unitCost')::numeric val from jsonb_array_elements(added_moves) n)
 select 1 from wanted w full join actual a using(pid) where w.qty is distinct from a.qty or w.val is null or a.val is null or abs(w.val-a.val)>0.00001) then raise exception 'Return stock quantity or cost mismatch' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_products) o where not exists(select 1 from jsonb_array_elements(next_products) n where n->'id'=o->'id')) or exists(select 1 from jsonb_array_elements(next_products) n where not exists(select 1 from jsonb_array_elements(old_products) o where o->'id'=n->'id')) or exists(select 1 from jsonb_array_elements(old_products) o join jsonb_array_elements(next_products) n on o->'id'=n->'id' where n is distinct from o and not exists(select 1 from jsonb_array_elements(added_moves) m where m->'productId'=o->'id')) then raise exception 'Return cannot alter unrelated catalog products' using errcode='22023';end if;
 for movement_row in select value from jsonb_array_elements(added_moves) loop
  select o into before_product from jsonb_array_elements(old_products) o where o->'id'=movement_row->'productId';
  select n into after_product from jsonb_array_elements(next_products) n where n->'id'=movement_row->'productId';
  if before_product is null or after_product is null or before_product->'stock' is distinct from movement_row->'stockBefore' or after_product->'stock' is distinct from movement_row->'stockAfter' or (after_product->>'stock')::numeric<0 then raise exception 'Return stock balance mismatch' using errcode='22023';end if;
  if direction=-1 then
   if after_product-'stock' is distinct from before_product-'stock' then raise exception 'Dispatch cannot change catalog details' using errcode='22023';end if;
  else
   if (after_product-array['stock','cost']) is distinct from (before_product-array['stock','cost']) or jsonb_typeof(after_product->'cost') is distinct from 'number' or jsonb_typeof(before_product->'cost') is distinct from 'number' then raise exception 'Replacement catalog mismatch' using errcode='22023';end if;
   old_stock:=(before_product->>'stock')::numeric;new_stock:=(after_product->>'stock')::numeric;
   expected_cost:=(old_stock*(before_product->>'cost')::numeric+(movement_row->>'quantity')::numeric*(movement_row->>'unitCost')::numeric)/new_stock;
   if abs((after_product->>'cost')::numeric-expected_cost)>0.00001 then raise exception 'Replacement weighted cost mismatch' using errcode='22023';end if;
  end if;
 end loop;
 -- FEFO dispatch must preserve lot identities and reconcile quantities; full FEFO
 -- ordering and lot-level audit are separately validated by the inventory workflow.
 if exact_replacement then null;
 elsif direction=1 or not exists(select 1 from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId')) then
  if exists(select 1 from unnest(array['inventoryLots','lotKardex']) k where p_patch?k and p_patch->k is distinct from inv->k) then raise exception 'Unexpected lot change' using errcode='22023';end if;
 else
  if exists(with wanted as (select i->>'productId' pid,sum((i->>'quantity')::numeric) qty from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId') group by 1),
   before_lots as (select l->>'productId' pid,sum((l->>'quantityRemaining')::numeric) qty from jsonb_array_elements(coalesce(inv->'inventoryLots','[]')) l group by 1),
   after_lots as (select l->>'productId' pid,sum((l->>'quantityRemaining')::numeric) qty from jsonb_array_elements(coalesce(p_patch->'inventoryLots',inv->'inventoryLots','[]')) l group by 1)
   select 1 from before_lots b full join after_lots a using(pid) full join wanted w using(pid) where coalesce(b.qty,0)-coalesce(a.qty,0)<>coalesce(w.qty,0)) then raise exception 'Return lot quantities do not reconcile' using errcode='22023';end if;
 end if;
end $$;
revoke all on function private.farmi_validate_supplier_return(jsonb,jsonb,jsonb) from public,anon,authenticated;

-- Preserve installed purchase-expiry and manual-entry rules. Only two preflighted anchors change.
do $migration$
declare body text:=pg_get_functiondef('private.farmi_validate_fefo(jsonb,jsonb,jsonb)'::regprocedure);
 anchor text:=$anchor$   else
    if not old_active @> jsonb_build_array(lot_row->'productId')$anchor$;
 ordering_anchor text:=$anchor$   if exists(select 1 from jsonb_array_elements(working) l where l->'productId'=current_lot->'productId'$anchor$;
begin
 if (length(body)-length(replace(body,anchor,'')))<>length(anchor) or (length(body)-length(replace(body,ordering_anchor,'')))<>length(ordering_anchor) then
  raise exception 'FEFO validator version not recognized; review before exact-lot migration';
 end if;
 body:=replace(body,anchor,$replacement$   elsif exists(select 1 from jsonb_array_elements(coalesce(p_patch->'supplierReturns','[]')) r join jsonb_array_elements(coalesce(p_old->'supplierReturns','[]')) o on o->'id'=r->'id' where r->>'status'='Cambio recibido' and o->>'status'='Enviado al proveedor' and r->'replacement'->'lotId'=lot_row->'id' and lot_row->>'sourceReference'='DEV-PROV-'||(r->>'id')) then
      -- The supplier-return validator checks all receipt fields, immutable origin, exact movement and debt.
      if not old_active @> jsonb_build_array(lot_row->'productId') or expiry_date<(clock_timestamp() at time zone 'America/Tegucigalpa')::date or not private.farmi_has_module(p_meta,array['compras','proveedores']) then raise exception 'Invalid replacement lot' using errcode='22023';end if;
   else
    if not old_active @> jsonb_build_array(lot_row->'productId')$replacement$);
 body:=replace(body,ordering_anchor,$replacement$   if movement_row->>'type' in ('Venta','Reserva') and exists(select 1 from jsonb_array_elements(working) l where l->'productId'=current_lot->'productId'$replacement$);
 execute body;
end $migration$;

create or replace function public.farmi_supplier_lot_returns_capability()
returns integer language plpgsql security definer set search_path='' as $$
declare meta jsonb;
begin
 meta:=private.farmi_current_erp_access();
 if not private.farmi_has_module(meta,array['compras','proveedores']) then raise exception 'Supplier return permission required' using errcode='42501';end if;
 return 1;
end $$;
revoke all on function public.farmi_supplier_lot_returns_capability() from public,anon;
grant execute on function public.farmi_supplier_lot_returns_capability() to authenticated;
