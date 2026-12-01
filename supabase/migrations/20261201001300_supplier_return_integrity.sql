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
  if target_status is distinct from 'Pendiente' then raise exception 'Supplier return must begin pending' using errcode='22023';end if;
 else
  if changed_return-'status' is distinct from previous_return-'status' then raise exception 'Supplier return details are immutable' using errcode='42501';end if;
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
 if direction=0 then
  if next_products is distinct from old_products or next_moves is distinct from old_moves or exists(select 1 from unnest(array['inventoryLots','lotKardex','inventoryTransfers','fefoProductIds']) k where p_patch?k and p_patch->k is distinct from inv->k) then raise exception 'Return status cannot change inventory' using errcode='22023';end if;
  return;
 end if;
 if direction=1 and exists(select 1 from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId')) then raise exception 'FEFO replacement requires lot-aware workflow' using errcode='22023';end if;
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
 if direction=1 or not exists(select 1 from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId')) then
  if exists(select 1 from unnest(array['inventoryLots','lotKardex']) k where p_patch?k and p_patch->k is distinct from inv->k) then raise exception 'Unexpected lot change' using errcode='22023';end if;
 else
  if exists(with wanted as (select i->>'productId' pid,sum((i->>'quantity')::numeric) qty from jsonb_array_elements(changed_return->'items') i where coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(i->'productId') group by 1),
   before_lots as (select l->>'productId' pid,sum((l->>'quantityRemaining')::numeric) qty from jsonb_array_elements(coalesce(inv->'inventoryLots','[]')) l group by 1),
   after_lots as (select l->>'productId' pid,sum((l->>'quantityRemaining')::numeric) qty from jsonb_array_elements(coalesce(p_patch->'inventoryLots',inv->'inventoryLots','[]')) l group by 1)
   select 1 from before_lots b full join after_lots a using(pid) full join wanted w using(pid) where coalesce(b.qty,0)-coalesce(a.qty,0)<>coalesce(w.qty,0)) then raise exception 'Return lot quantities do not reconcile' using errcode='22023';end if;
 end if;
end $$;
revoke all on function private.farmi_validate_supplier_return(jsonb,jsonb,jsonb) from public,anon,authenticated;

create or replace function public.farmi_shared_inventory_commit(p_inventory_revision uuid,p_personal_revision timestamptz,p_patch jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare meta jsonb; current_rev uuid; old_sales jsonb; own_rev timestamptz; new_sale jsonb; old_sale jsonb; candidate jsonb; kind text; additions int; changes int; sale_delta jsonb; previous_sale jsonb; current_products jsonb; next_products jsonb; personal_state jsonb; reserved_order jsonb; converted_order jsonb; matched_orders int; line_total numeric; line_cost numeric; old_adjustments jsonb; adjustment jsonb; adjusted_sale jsonb; adjustment_count int; prior_amount numeric; calculated_amount numeric; expected_receivables jsonb; old_cash jsonb; next_cash jsonb; debt_reduction numeric:=0; cash_refund numeric:=0; old_debt jsonb; cash_entry jsonb;
begin
 meta:=private.farmi_current_erp_access();
 -- The shared lock serializes candidate verification and invoice registry insertion.
 select revision,state->'products' into current_rev,current_products from private.farmi_shared_inventory where singleton for update;
 if not found or current_rev is distinct from p_inventory_revision then raise exception 'Inventory revision conflict' using errcode='40001';end if;
 select updated_at,coalesce(state->'sales','[]'::jsonb),state into own_rev,old_sales,personal_state from public.erp_state where user_id=auth.uid() for update;
 if own_rev is distinct from p_personal_revision then raise exception 'Personal revision conflict' using errcode='40001';end if;
 old_sales:=coalesce(old_sales,'[]'::jsonb);
 -- Return records are append-only and must reference a sale belonging to this account.
 old_adjustments:=coalesce(personal_state->'saleAdjustments','[]'::jsonb);
 if p_patch?'saleAdjustments' and p_patch->'saleAdjustments' is distinct from old_adjustments then
  if not private.farmi_has_module(meta,array['ventas','facturacion_estandar']) then raise exception 'Return permission required' using errcode='42501';end if;
  if jsonb_typeof(p_patch->'saleAdjustments') is distinct from 'array' then raise exception 'Invalid returns' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(old_adjustments) o where not exists(select 1 from jsonb_array_elements(p_patch->'saleAdjustments') n where n=o)) then
   raise exception 'Return history cannot be removed or edited' using errcode='42501';
  end if;
  if exists(select 1 from jsonb_array_elements(p_patch->'saleAdjustments') n group by n->>'id' having count(*)>1) then raise exception 'Duplicate return identifier' using errcode='23505';end if;
  select count(*) into adjustment_count from jsonb_array_elements(p_patch->'saleAdjustments') n where not exists(select 1 from jsonb_array_elements(old_adjustments) o where o->'id'=n->'id');
  if adjustment_count<>1 or jsonb_array_length(p_patch->'saleAdjustments')<>jsonb_array_length(old_adjustments)+1 then raise exception 'One new return per transaction' using errcode='22023';end if;
  if exists(select 1 from unnest(array['sales','orders','purchases','purchaseLogistics','supplierReturns','inventoryTransfers']) k where p_patch?k and p_patch->k is distinct from personal_state->k) then raise exception 'Return cannot be combined with other commercial operations' using errcode='22023';end if;
  select n into adjustment from jsonb_array_elements(p_patch->'saleAdjustments') n where not exists(select 1 from jsonb_array_elements(old_adjustments) o where o->'id'=n->'id');
  select o into adjusted_sale from jsonb_array_elements(old_sales) o where o->'id'=adjustment->'saleId';
  if adjusted_sale is null or adjustment->>'invoiceNumber' is distinct from adjusted_sale->>'invoiceNumber' or jsonb_typeof(adjustment->'id') is distinct from 'number'
   or coalesce(adjustment->>'type','') not in ('Devolución parcial','Devolución total','Anulación') or nullif(btrim(adjustment->>'reason'),'') is null
   or jsonb_typeof(adjustment->'items') is distinct from 'array' or jsonb_typeof(adjustment->'amount') is distinct from 'number' then raise exception 'Invalid return record' using errcode='22023';end if;
  if jsonb_array_length(adjustment->'items')=0 or (adjustment->>'amount')::numeric<=0 then raise exception 'Empty return' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(old_adjustments) o where o->'saleId'=adjustment->'saleId' and o->>'type'='Anulación') then raise exception 'Invoice already cancelled' using errcode='42501';end if;
  if exists(select 1 from jsonb_array_elements(adjustment->'items') l where
    jsonb_typeof(l->'productId') is distinct from 'number' or jsonb_typeof(l->'quantity') is distinct from 'number'
    or jsonb_typeof(l->'unitPrice') is distinct from 'number' or jsonb_typeof(l->'returnToStock') is distinct from 'boolean'
    or jsonb_typeof(coalesce(l->'baseUnitsPerSale','1'::jsonb)) is distinct from 'number'
    or (l->>'quantity')::numeric<1 or (l->>'quantity')::numeric<>trunc((l->>'quantity')::numeric)
    or (l->>'unitPrice')::numeric<0 or coalesce((l->>'baseUnitsPerSale')::numeric,1)<1
    or coalesce((l->>'baseUnitsPerSale')::numeric,1)<>trunc(coalesce((l->>'baseUnitsPerSale')::numeric,1))
  ) then raise exception 'Invalid return lines' using errcode='22023';end if;
  select coalesce(sum((o->>'amount')::numeric),0) into prior_amount from jsonb_array_elements(old_adjustments) o where o->'saleId'=adjustment->'saleId';
  select sum((l->>'quantity')::numeric*(l->>'unitPrice')::numeric) into calculated_amount from jsonb_array_elements(adjustment->'items') l;
  if abs(calculated_amount-(adjustment->>'amount')::numeric)>0.011 or prior_amount+calculated_amount>(adjusted_sale->>'total')::numeric+0.011 then raise exception 'Return exceeds invoice amount' using errcode='22023';end if;
  if exists(
   with sold as (select l->>'productId' id,sum((l->>'qty')::numeric*coalesce((l->>'baseUnitsPerSale')::numeric,1)) qty from jsonb_array_elements(coalesce(adjusted_sale->'items','[]')) l group by 1),
   returned as (select l->>'productId' id,sum((l->>'quantity')::numeric*coalesce((l->>'baseUnitsPerSale')::numeric,1)) qty from jsonb_array_elements(p_patch->'saleAdjustments') a cross join lateral jsonb_array_elements(a->'items') l where a->'saleId'=adjustment->'saleId' group by 1)
   select 1 from returned r left join sold s using(id) where s.qty is null or r.qty>s.qty
  ) then raise exception 'Return exceeds sold quantities' using errcode='22023';end if;
  if adjustment->>'paymentMethod' is distinct from adjusted_sale->>'payment' then raise exception 'Refund payment does not match invoice' using errcode='22023'; end if;
  expected_receivables:=coalesce(personal_state->'receivables','[]'::jsonb);
  if (select count(*) from jsonb_array_elements(expected_receivables) d where d->'saleId'=adjustment->'saleId')>1 then raise exception 'Ambiguous receivable' using errcode='22023'; end if;
  select d into old_debt from jsonb_array_elements(expected_receivables) d where d->'saleId'=adjustment->'saleId';
  if old_debt is not null then
   debt_reduction:=least(calculated_amount,greatest(0,(old_debt->>'total')::numeric-(old_debt->>'paid')::numeric));
   select coalesce(jsonb_agg(case when d->'saleId'=adjustment->'saleId' and debt_reduction>0 then jsonb_set(d,'{total}',to_jsonb(greatest((d->>'paid')::numeric,(d->>'total')::numeric-debt_reduction))) else d end order by ord),'[]'::jsonb) into expected_receivables from jsonb_array_elements(expected_receivables) with ordinality x(d,ord);
  end if;
  if coalesce(p_patch->'receivables',personal_state->'receivables','[]'::jsonb) is distinct from expected_receivables then raise exception 'Refund receivable mismatch' using errcode='22023';end if;
  old_cash:=coalesce(personal_state->'cashMovements','[]'::jsonb);
  next_cash:=coalesce(p_patch->'cashMovements',old_cash);
  if lower(coalesce(adjusted_sale->>'payment','')) like '%efectivo%' then cash_refund:=greatest(0,calculated_amount-debt_reduction); end if;
  if cash_refund=0 then
   if next_cash is distinct from old_cash then raise exception 'Unexpected cash movement' using errcode='22023';end if;
  else
   if jsonb_typeof(next_cash) is distinct from 'array' then raise exception 'Invalid cash movement array' using errcode='22023';end if;
   if jsonb_array_length(next_cash)<>jsonb_array_length(old_cash)+1 or exists(select 1 from jsonb_array_elements(old_cash) o where not next_cash @> jsonb_build_array(o)) or exists(select 1 from jsonb_array_elements(old_cash) o where o->'id'=adjustment->'id') then raise exception 'Cash refund history mismatch' using errcode='22023';end if;
   select n into cash_entry from jsonb_array_elements(next_cash) n where n->'id'=adjustment->'id';
   if cash_entry is null or cash_entry->>'type' is distinct from 'Salida' or cash_entry->>'category' is distinct from 'Devoluciones de ventas' or jsonb_typeof(cash_entry->'amount') is distinct from 'number' or abs((cash_entry->>'amount')::numeric-cash_refund)>0.011 then raise exception 'Cash refund amount mismatch' using errcode='22023';end if;
  end if;
  next_products:=coalesce(p_patch->'products',current_products);
  if exists(
   with returned as (select l->>'productId' id,sum((l->>'quantity')::numeric*coalesce((l->>'baseUnitsPerSale')::numeric,1)) qty from jsonb_array_elements(adjustment->'items') l where l->'returnToStock'='true'::jsonb group by 1),
   b as (select p->>'id' id,(p->>'stock')::numeric qty from jsonb_array_elements(current_products) p),
   a as (select p->>'id' id,(p->>'stock')::numeric qty from jsonb_array_elements(next_products) p)
   select 1 from b full join a using(id) full join returned r using(id) where b.qty is null or a.qty is null or a.qty-b.qty<>coalesce(r.qty,0)
  ) then raise exception 'Return and stock do not reconcile' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(current_products) p where not exists(select 1 from jsonb_array_elements(next_products) n where n->'id'=p->'id' and n-'stock'=p-'stock')) then raise exception 'Return cannot modify catalog' using errcode='42501';end if;
 end if;
 if p_patch?'sales' then
  if jsonb_typeof(p_patch->'sales')<>'array' then raise exception 'Invalid sales' using errcode='22023';end if;
  for old_sale in select value from jsonb_array_elements(old_sales) loop
   if not exists(select 1 from jsonb_array_elements(p_patch->'sales') n where n->'id'=old_sale->'id' and n->'invoiceNumber' is not distinct from old_sale->'invoiceNumber') then
    raise exception 'Issued sales cannot be removed or renumbered' using errcode='42501';
   end if;
  end loop;
  select count(*) into additions from jsonb_array_elements(p_patch->'sales') n where not exists(select 1 from jsonb_array_elements(old_sales) o where o->'id'=n->'id');
  select count(*) into changes from jsonb_array_elements(p_patch->'sales') n join jsonb_array_elements(old_sales) o on o->'id'=n->'id' where n is distinct from o;
  if additions+changes>1 then raise exception 'Only one invoice operation per transaction' using errcode='22023';end if;
  if changes=1 then
   select n,o into new_sale,previous_sale from jsonb_array_elements(p_patch->'sales') n join jsonb_array_elements(old_sales) o on o->'id'=n->'id' where n is distinct from o;
   if exists(select 1 from jsonb_array_elements(old_adjustments) a where a->'saleId'=previous_sale->'id') then raise exception 'Invoice with returns cannot be edited' using errcode='42501';end if;
   if previous_sale->>'type' is distinct from 'factura_estandar' or new_sale->>'type' is distinct from 'factura_estandar' or not private.farmi_has_module(meta,array['facturacion_estandar']) then
    raise exception 'Only authorized standard invoice edits are permitted' using errcode='42501';
   end if;
  end if;
  if additions>1 then raise exception 'Only one new sale per invoice transaction' using errcode='22023';end if;
  if additions=1 then
   select n into new_sale from jsonb_array_elements(p_patch->'sales') n where not exists(select 1 from jsonb_array_elements(old_sales) o where o->'id'=n->'id');
   kind:=case new_sale->>'type' when 'factura_estandar' then 'standard' when 'minorista' then 'pos' when 'mayorista' then 'pos' else null end;
   candidate:=private.farmi_invoice_candidate(kind);
   if lower(btrim(new_sale->>'invoiceNumber')) is distinct from lower(candidate->>'number') then
    raise exception 'Invoice number changed; refresh and confirm again' using errcode='40001';
   end if;
   if kind='pos' and (p_patch->'settings'->'documentNumbering'->'factura'->>'nextNumber') is distinct from ((candidate->>'sequence')::bigint+1)::text then
    raise exception 'POS sequence must advance with the sale' using errcode='22023';
   end if;
  end if;
  if additions+changes=1 then
   -- The invoice must describe actual quantities and amounts; the inventory delta
   -- must agree with the sale, not merely a client-supplied movement ledger.
   if jsonb_typeof(new_sale->'items') is distinct from 'array' then raise exception 'Invoice lines required' using errcode='22023';end if;
   if jsonb_array_length(new_sale->'items')=0 then raise exception 'Invoice lines required' using errcode='22023';end if;
   if exists(select 1 from jsonb_array_elements(new_sale->'items') l where
      jsonb_typeof(l->'productId') is distinct from 'number' or jsonb_typeof(l->'qty') is distinct from 'number' or
      jsonb_typeof(coalesce(l->'baseUnitsPerSale','1'::jsonb)) is distinct from 'number' or
      jsonb_typeof(l->'cost') is distinct from 'number' or
      jsonb_typeof(coalesce(l->'lineTotal',l->'revenue')) is distinct from 'number' or
      (l->>'qty')::numeric<1 or (l->>'qty')::numeric<>trunc((l->>'qty')::numeric) or
      coalesce((l->>'baseUnitsPerSale')::numeric,1)<1 or coalesce((l->>'baseUnitsPerSale')::numeric,1)<>trunc(coalesce((l->>'baseUnitsPerSale')::numeric,1)) or
      (l->>'cost')::numeric<0 or coalesce((l->>'lineTotal')::numeric,(l->>'revenue')::numeric)<0 or
      not exists(select 1 from jsonb_array_elements(coalesce(current_products,'[]')) p where p->'id'=l->'productId')
   ) then raise exception 'Invalid invoice line' using errcode='22023';end if;
   select sum(coalesce((l->>'lineTotal')::numeric,(l->>'revenue')::numeric)),sum((l->>'cost')::numeric) into line_total,line_cost from jsonb_array_elements(new_sale->'items') l;
   if jsonb_typeof(new_sale->'total') is distinct from 'number' or jsonb_typeof(new_sale->'cost') is distinct from 'number'
    or abs((new_sale->>'total')::numeric-line_total)>0.011 or abs((new_sale->>'cost')::numeric-line_cost)>0.011 then
    raise exception 'Invoice totals do not reconcile' using errcode='22023';
   end if;
   -- A previously reserved order was already deducted from the shared stock.
   if additions=1 and p_patch?'orders' then
    select count(*) into matched_orders from jsonb_array_elements(coalesce(personal_state->'orders','[]')) o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id'
    where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=new_sale->'id';
    if matched_orders<>1 or new_sale->>'type'<>'factura_estandar' then raise exception 'Invalid reserved order conversion' using errcode='22023';end if;
    select o,n into reserved_order,converted_order from jsonb_array_elements(personal_state->'orders') o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id'
    where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=new_sale->'id';
    if (converted_order-array['status','invoiceId','updatedAt']) is distinct from (reserved_order-array['status','invoiceId','updatedAt']) then raise exception 'Reserved order details changed' using errcode='22023';end if;
    if exists(select 1 from jsonb_array_elements(personal_state->'orders') o where o->'id'<>reserved_order->'id' and not (p_patch->'orders') @> jsonb_build_array(o))
       or jsonb_array_length(p_patch->'orders')<>jsonb_array_length(personal_state->'orders') then raise exception 'Unrelated order change' using errcode='22023';end if;
   end if;
   next_products:=coalesce(p_patch->'products',current_products);
   if exists(
    with sold as (select l->>'productId' id,sum((l->>'qty')::numeric*coalesce((l->>'baseUnitsPerSale')::numeric,1)) qty from jsonb_array_elements(new_sale->'items') l group by 1),
    prior as (select l->>'productId' id,sum((l->>'qty')::numeric*coalesce((l->>'baseUnitsPerSale')::numeric,1)) qty from jsonb_array_elements(coalesce(previous_sale->'items','[]')) l group by 1),
    reserved as (select l->>'id' id,sum((l->>'qty')::numeric*coalesce((l->>'baseUnitsPerSale')::numeric,1)) qty from jsonb_array_elements(coalesce(reserved_order->'items','[]')) l group by 1),
    stock_before as (select p->>'id' id,(p->>'stock')::numeric qty from jsonb_array_elements(current_products) p),
    stock_after as (select p->>'id' id,(p->>'stock')::numeric qty from jsonb_array_elements(next_products) p)
    select 1 from stock_before b full join stock_after a using(id) full join sold s using(id) full join prior p using(id) full join reserved r using(id)
    where b.qty is null or a.qty is null or a.qty<0
    or a.qty-b.qty<>coalesce(p.qty,0)+coalesce(r.qty,0)-coalesce(s.qty,0)
    or (reserved_order is not null and coalesce(r.qty,0)<>coalesce(s.qty,0))
   ) then raise exception 'Invoice quantities and stock do not reconcile' using errcode='22023';end if;
   if exists(select 1 from jsonb_array_elements(current_products) p where not exists(select 1 from jsonb_array_elements(next_products) n where n->'id'=p->'id' and n-'stock'=p-'stock')) then
    raise exception 'Invoice cannot alter product catalog' using errcode='42501';end if;
  end if;
 end if;
 perform private.farmi_validate_supplier_return(personal_state,p_patch,meta);
 perform private.farmi_validate_purchase(personal_state,p_patch,meta);
 perform private.farmi_validate_settlements(personal_state,p_patch);
 return private.farmi_shared_inventory_commit_core(p_inventory_revision,p_personal_revision,p_patch);
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;
