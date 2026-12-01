-- A purchase/receipt must reconcile its cost history, shared stock, movement ledger and debt.
-- Called inside the existing locked invoice/settlement transaction. No data backfill.
create or replace function private.farmi_validate_purchase(p_old jsonb,p_patch jsonb,p_meta jsonb)
returns void language plpgsql set search_path='' as $$
declare
 old_purchases jsonb:=coalesce(p_old->'purchases','[]'); new_purchases jsonb:=coalesce(p_patch->'purchases',old_purchases);
 old_history jsonb:=coalesce(p_old->'purchaseCostHistory','[]'); new_history jsonb:=coalesce(p_patch->'purchaseCostHistory',old_history);
 old_orders jsonb:=coalesce(p_old->'purchaseLogistics','[]'); new_orders jsonb:=coalesce(p_patch->'purchaseLogistics',old_orders);
 old_payables jsonb:=coalesce(p_old->'payables','[]'); new_payables jsonb:=coalesce(p_patch->'payables',old_payables);
 inv jsonb; old_products jsonb; new_products jsonb; old_moves jsonb; new_moves jsonb;
 purchases_added jsonb; history_added jsonb; moves_added jsonb; purchase jsonb; receipt_order jsonb; prior_order jsonb; ord jsonb; prev jsonb; batch jsonb:='[]'; receipt_line jsonb; movement_row jsonb; before_product jsonb; after_product jsonb;
 receipt_count int:=0; purchase_count int; purchase_id jsonb; supplier text; received_quantity numeric; received_value numeric; expected_cost numeric; expected_register boolean; remaining boolean; paid_count int;
begin
 if new_purchases is not distinct from old_purchases and new_history is not distinct from old_history and new_orders is not distinct from old_orders then return;end if;
 if not private.farmi_has_module(p_meta,array['compras']) then raise exception 'Purchase permission required' using errcode='42501';end if;
 if jsonb_typeof(new_purchases) is distinct from 'array' or jsonb_typeof(new_history) is distinct from 'array' or jsonb_typeof(new_orders) is distinct from 'array' then raise exception 'Invalid purchase arrays' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_purchases) o where not new_purchases @> jsonb_build_array(o)) or exists(select 1 from jsonb_array_elements(old_history) o where not new_history @> jsonb_build_array(o)) then raise exception 'Purchase and cost history are immutable' using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(new_purchases) n group by n->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(new_history) n group by n->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(new_orders) n group by n->>'id' having count(*)>1) then raise exception 'Duplicate purchase identifier' using errcode='23505';end if;
 select coalesce(jsonb_agg(n),'[]') into purchases_added from jsonb_array_elements(new_purchases) n where not old_purchases @> jsonb_build_array(n);
 select coalesce(jsonb_agg(n),'[]') into history_added from jsonb_array_elements(new_history) n where not old_history @> jsonb_build_array(n);
 purchase_count:=jsonb_array_length(purchases_added);
 if purchase_count>1 then raise exception 'One purchase per transaction' using errcode='22023';end if;
 purchase:=purchases_added->0;
 -- A partial delivery may precede invoice registration or follow it. Only an existing
 -- logistics order can explain cost-history rows without a new purchase.
 for ord in select value from jsonb_array_elements(new_orders) loop
  select o into prev from jsonb_array_elements(old_orders) o where o->'id'=ord->'id';
  if coalesce(ord->'receivedItems','[]') is distinct from coalesce(prev->'receivedItems','[]') then
   receipt_count:=receipt_count+1;receipt_order:=ord;prior_order:=prev;
  elsif (ord->'purchaseId' is distinct from prev->'purchaseId' or coalesce(ord->'purchaseRegistered','false') is distinct from coalesce(prev->'purchaseRegistered','false')) and (ord->'purchaseId' is not null or prev->'purchaseId' is not null or coalesce(ord->'purchaseRegistered','false')='true') then
   raise exception 'Purchase registration requires receipt' using errcode='22023';
  end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(old_orders) o where (jsonb_array_length(coalesce(o->'receivedItems','[]'))>0 or coalesce(o->'purchaseRegistered','false')='true') and not exists(select 1 from jsonb_array_elements(new_orders) n where n->'id'=o->'id')) then raise exception 'Received order history cannot be removed' using errcode='42501';end if;
 if receipt_count>1 then raise exception 'One receiving order per transaction' using errcode='22023';end if;
 if receipt_count=1 then
  if prior_order is null or prior_order->>'status'='Recibida' or jsonb_typeof(receipt_order->'receivedItems') is distinct from 'array' or jsonb_typeof(receipt_order->'purchaseId') is distinct from 'number' or jsonb_typeof(prior_order->'items') is distinct from 'array' or (receipt_order-array['purchaseId','purchaseRegistered','receivedItems','status','receivedAt']) is distinct from (prior_order-array['purchaseId','purchaseRegistered','receivedItems','status','receivedAt']) or (prior_order->'purchaseId' is not null and prior_order->'purchaseId' is distinct from receipt_order->'purchaseId') then raise exception 'Invalid logistics receipt' using errcode='22023';end if;
  if jsonb_array_length(receipt_order->'receivedItems')<=jsonb_array_length(coalesce(prior_order->'receivedItems','[]')) or exists(select 1 from jsonb_array_elements(coalesce(prior_order->'receivedItems','[]')) with ordinality x(v,i) where v is distinct from receipt_order->'receivedItems'->((i-1)::int)) then raise exception 'Receipt history is immutable' using errcode='42501';end if;
  select coalesce(jsonb_agg(v order by i),'[]') into batch from jsonb_array_elements(receipt_order->'receivedItems') with ordinality x(v,i) where i>jsonb_array_length(coalesce(prior_order->'receivedItems','[]'));
  if exists(select 1 from jsonb_array_elements(prior_order->'items') o group by coalesce(o->>'purchaseLineId',o->>'id') having count(*)>1) then raise exception 'Ambiguous order lines' using errcode='22023';end if;
  for receipt_line in select value from jsonb_array_elements(batch) loop
   if jsonb_typeof(receipt_line->'id') is distinct from 'number' or jsonb_typeof(receipt_line->'qty') is distinct from 'number' or jsonb_typeof(receipt_line->'unitCost') is distinct from 'number' or (receipt_line->>'qty')::numeric<=0 or (receipt_line->>'unitCost')::numeric<0 or coalesce((receipt_line->>'baseUnitsPerPurchase')::numeric,1)<1 or coalesce((receipt_line->>'baseUnitsPerPurchase')::numeric,1)>1000000 or coalesce((receipt_line->>'baseUnitsPerPurchase')::numeric,1)<>trunc(coalesce((receipt_line->>'baseUnitsPerPurchase')::numeric,1)) or not exists(select 1 from jsonb_array_elements(prior_order->'items') o where coalesce(o->>'purchaseLineId',o->>'id')=coalesce(receipt_line->>'purchaseLineId',receipt_line->>'id') and o->'id'=receipt_line->'id' and coalesce((o->>'baseUnitsPerPurchase')::numeric,1)=coalesce((receipt_line->>'baseUnitsPerPurchase')::numeric,1)) then raise exception 'Invalid received order line' using errcode='22023';end if;
  end loop;
  if exists(with received as (select coalesce(l->>'purchaseLineId',l->>'id') k,sum((l->>'qty')::numeric) q from jsonb_array_elements(receipt_order->'receivedItems') l group by 1) select 1 from received r left join jsonb_array_elements(prior_order->'items') o on coalesce(o->>'purchaseLineId',o->>'id')=r.k where o is null or r.q>(o->>'qty')::numeric+0.000001) then raise exception 'Receipt exceeds ordered quantity' using errcode='22023';end if;
  select exists(select 1 from jsonb_array_elements(prior_order->'items') o where (o->>'qty')::numeric>coalesce((select sum((l->>'qty')::numeric) from jsonb_array_elements(receipt_order->'receivedItems') l where coalesce(l->>'purchaseLineId',l->>'id')=coalesce(o->>'purchaseLineId',o->>'id')),0)+0.000001) into remaining;
  expected_register:=not coalesce((prior_order->>'purchaseRegistered')::boolean,false) and (nullif(btrim(prior_order->>'invoiceNumber'),'') is not null or not remaining);
  if receipt_order->>'status' is distinct from (case when remaining then 'Recepción parcial' else 'Recibida' end) or coalesce((receipt_order->>'purchaseRegistered')::boolean,false) is distinct from (coalesce((prior_order->>'purchaseRegistered')::boolean,false) or expected_register) or purchase_count<>(case when expected_register then 1 else 0 end) then raise exception 'Logistics invoice or receipt status mismatch' using errcode='22023';end if;
  purchase_id:=receipt_order->'purchaseId';supplier:=receipt_order->>'supplier';
  if expected_register and (purchase->'id' is distinct from purchase_id or purchase->>'supplier' is distinct from supplier or purchase->'total' is distinct from prior_order->'total' or purchase->>'paymentMethod' is distinct from prior_order->>'paymentMethod' or coalesce(purchase->>'invoiceNumber','') is distinct from coalesce(prior_order->>'invoiceNumber','')) then raise exception 'Logistics invoice mismatch' using errcode='22023';end if;
  if coalesce((prior_order->>'purchaseRegistered')::boolean,false) and not exists(select 1 from jsonb_array_elements(old_purchases) o where o->'id'=purchase_id and o->>'supplier'=supplier) then raise exception 'Registered logistics purchase missing' using errcode='22023';end if;
 elsif purchase_count=1 then
  purchase_id:=purchase->'id';supplier:=purchase->>'supplier';
 elsif jsonb_array_length(history_added)>0 then raise exception 'Cost history requires purchase or receipt' using errcode='22023';
 else return;
 end if;
 if purchase_count=1 then
  if jsonb_typeof(purchase->'id') is distinct from 'number' or nullif(btrim(supplier),'') is null or jsonb_typeof(purchase->'total') is distinct from 'number' or (purchase->>'total')::numeric<0 or coalesce(purchase->>'paymentMethod','') not in ('Efectivo','Transferencia','Crédito') then raise exception 'Invalid purchase document' using errcode='22023';end if;
  -- The outer shared inventory lock serializes this check across accounts.
  if nullif(btrim(purchase->>'invoiceNumber'),'') is not null and exists(select 1 from public.erp_state e cross join lateral jsonb_array_elements(coalesce(e.state->'purchases','[]')) o where lower(btrim(o->>'supplier'))=lower(btrim(supplier)) and lower(btrim(o->>'invoiceNumber'))=lower(btrim(purchase->>'invoiceNumber'))) then raise exception 'Supplier invoice already registered' using errcode='23505';end if;
  select count(*) into paid_count from jsonb_array_elements(new_payables) d where d->'purchaseId'=purchase_id and not old_payables @> jsonb_build_array(d);
  if purchase->>'paymentMethod'='Crédito' then
   if paid_count<>1 or not exists(select 1 from jsonb_array_elements(new_payables) d where d->'purchaseId'=purchase_id and d->>'supplier'=supplier and d->'total'=purchase->'total' and d->'paid'='0'::jsonb and coalesce(d->>'dueDate','')=coalesce(purchase->>'dueDate','') and coalesce(d->>'invoiceNumber','')=coalesce(purchase->>'invoiceNumber','')) then raise exception 'Credit purchase requires matching payable' using errcode='22023';end if;
  elsif paid_count<>0 then raise exception 'Cash purchase cannot create payable' using errcode='22023';end if;
 end if;
 if jsonb_array_length(history_added)=0 or exists(select 1 from jsonb_array_elements(history_added) h where jsonb_typeof(h->'id') is distinct from 'number' or h->'purchaseId' is distinct from purchase_id or h->>'supplier' is distinct from supplier or jsonb_typeof(h->'productId') is distinct from 'number' or jsonb_typeof(h->'quantity') is distinct from 'number' or jsonb_typeof(h->'unitCost') is distinct from 'number' or (h->>'quantity')::numeric<=0 or (h->>'quantity')::numeric<>trunc((h->>'quantity')::numeric) or (h->>'unitCost')::numeric<0) then raise exception 'Missing or invalid purchase cost history' using errcode='22023';end if;
 if receipt_count=1 and exists(
  with received as (select l->>'id' id,sum((l->>'qty')::numeric*coalesce((l->>'baseUnitsPerPurchase')::numeric,1)) q,sum((l->>'qty')::numeric*(l->>'unitCost')::numeric) v from jsonb_array_elements(batch) l group by 1),
  costs as (select h->>'productId' id,sum((h->>'quantity')::numeric) q,sum((h->>'quantity')::numeric*(h->>'unitCost')::numeric) v from jsonb_array_elements(history_added) h group by 1)
  select 1 from received r full join costs c using(id) where r.q is distinct from c.q or r.v is null or c.v is null or abs(r.v-c.v)>0.00001
 ) then raise exception 'Receipt and cost history do not reconcile' using errcode='22023';end if;
 select state into inv from private.farmi_shared_inventory where singleton;
 old_products:=coalesce(inv->'products','[]');new_products:=coalesce(p_patch->'products',old_products);
 old_moves:=coalesce(inv->'inventoryMovements','[]');new_moves:=coalesce(p_patch->'inventoryMovements',old_moves);
 select coalesce(jsonb_agg(n),'[]') into moves_added from jsonb_array_elements(new_moves) n where not old_moves @> jsonb_build_array(n);
 if jsonb_array_length(moves_added)=0 or exists(select 1 from jsonb_array_elements(moves_added) n where jsonb_typeof(n->'id') is distinct from 'number' or n->>'type' is distinct from 'Compra' or n->'referenceId' is distinct from purchase_id or jsonb_typeof(n->'productId') is distinct from 'number' or jsonb_typeof(n->'quantity') is distinct from 'number' or jsonb_typeof(n->'unitCost') is distinct from 'number' or jsonb_typeof(n->'stockBefore') is distinct from 'number' or jsonb_typeof(n->'stockAfter') is distinct from 'number' or (n->>'quantity')::numeric<=0 or (n->>'unitCost')::numeric<0 or (n->>'stockAfter')::numeric-(n->>'stockBefore')::numeric<>(n->>'quantity')::numeric) then raise exception 'Purchase requires linked inventory movements' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(new_moves) n group by n->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(moves_added) n group by n->>'productId' having count(*)>1) then raise exception 'Duplicate purchase movement' using errcode='23505';end if;
 if exists(
  with costs as (select h->>'productId' id,sum((h->>'quantity')::numeric) q,sum((h->>'quantity')::numeric*(h->>'unitCost')::numeric) v from jsonb_array_elements(history_added) h group by 1),
  movements as (select m->>'productId' id,(m->>'quantity')::numeric q,(m->>'quantity')::numeric*(m->>'unitCost')::numeric v from jsonb_array_elements(moves_added) m)
  select 1 from costs c full join movements m using(id) where c.q is distinct from m.q or c.v is null or m.v is null or abs(c.v-m.v)>0.00001
 ) then raise exception 'Purchase quantities or costs do not reconcile' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_products) o where not exists(select 1 from jsonb_array_elements(new_products) n where n->'id'=o->'id')) or exists(select 1 from jsonb_array_elements(new_products) n where not exists(select 1 from jsonb_array_elements(old_products) o where n->'id'=o->'id')) then raise exception 'Purchase cannot add or remove catalog products' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_products) o join jsonb_array_elements(new_products) n on n->'id'=o->'id' where not exists(select 1 from jsonb_array_elements(moves_added) m where m->'productId'=o->'id') and n is distinct from o) then raise exception 'Purchase cannot modify unrelated products' using errcode='22023';end if;
 for movement_row in select value from jsonb_array_elements(moves_added) loop
  select o into before_product from jsonb_array_elements(old_products) o where o->'id'=movement_row->'productId';
  select n into after_product from jsonb_array_elements(new_products) n where n->'id'=movement_row->'productId';
  if before_product is null or after_product is null or before_product->'stock' is distinct from movement_row->'stockBefore' or after_product->'stock' is distinct from movement_row->'stockAfter' or jsonb_typeof(before_product->'cost') is distinct from 'number' or jsonb_typeof(after_product->'cost') is distinct from 'number' or (before_product->>'cost')::numeric<0 or (after_product->>'cost')::numeric<0 or (after_product->>'stock')::numeric<=0 then raise exception 'Purchase stock does not reconcile' using errcode='22023';end if;
  select sum((h->>'quantity')::numeric),sum((h->>'quantity')::numeric*(h->>'unitCost')::numeric) into received_quantity,received_value from jsonb_array_elements(history_added) h where h->'productId'=movement_row->'productId';
  expected_cost:=((before_product->>'stock')::numeric*(before_product->>'cost')::numeric+received_value)/((after_product->>'stock')::numeric);
  -- Tolerate JavaScript's binary rounding at half cents, not after_product different cost.
  if abs((after_product->>'cost')::numeric-expected_cost)>0.00500001 or (after_product->>'cost')::numeric<>round((after_product->>'cost')::numeric,2) then raise exception 'Weighted average purchase cost mismatch' using errcode='22023';end if;
 end loop;
end $$;
revoke all on function private.farmi_validate_purchase(jsonb,jsonb,jsonb) from public,anon,authenticated;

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
 perform private.farmi_validate_purchase(personal_state,p_patch,meta);
 perform private.farmi_validate_settlements(personal_state,p_patch);
 return private.farmi_shared_inventory_commit_core(p_inventory_revision,p_personal_revision,p_patch);
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;
