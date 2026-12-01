-- Reconcile physical lot balances, the append-only ledger and invoice allocations.
-- No invented opening lots or dates, no catalog backfill. Runs inside the shared lock.
create or replace function private.farmi_validate_fefo(p_old jsonb,p_patch jsonb,p_meta jsonb)
returns void language plpgsql set search_path='' as $$
declare
 inv jsonb; old_lots jsonb; next_lots jsonb; old_kardex jsonb; next_kardex jsonb; old_active jsonb; next_active jsonb; next_products jsonb;
 working jsonb; new_moves jsonb; lot_row jsonb; original_lot jsonb; movement_row jsonb; current_lot jsonb; new_balance numeric; delta numeric;
 today date:=(clock_timestamp() at time zone 'UTC')::date; expiry_date date; next_sales jsonb; old_sales jsonb:=coalesce(p_old->'sales','[]');
 sale_row jsonb; prior_sale jsonb; order_row jsonb; previous_order jsonb; reserved_order jsonb; allocations jsonb; old_allocations jsonb;
 expected_ref text; expected_release_ref text; sale_count int; total_alloc numeric;
begin
 select state into inv from private.farmi_shared_inventory where singleton;
 old_lots:=coalesce(inv->'inventoryLots','[]');next_lots:=coalesce(p_patch->'inventoryLots',old_lots);
 old_kardex:=coalesce(inv->'lotKardex','[]');next_kardex:=coalesce(p_patch->'lotKardex',old_kardex);
 old_active:=coalesce(inv->'fefoProductIds','[]');next_active:=coalesce(p_patch->'fefoProductIds',old_active);
 next_products:=coalesce(p_patch->'products',inv->'products','[]');
 if not (p_patch ?| array['products','inventoryLots','lotKardex','fefoProductIds','sales','orders']) then return;end if;
 if jsonb_typeof(next_lots) is distinct from 'array' or jsonb_typeof(next_kardex) is distinct from 'array' or jsonb_typeof(next_active) is distinct from 'array' or jsonb_typeof(next_products) is distinct from 'array' then raise exception 'Invalid FEFO arrays' using errcode='22023';end if;
 if jsonb_array_length(old_lots)=0 and jsonb_array_length(next_lots)=0 and jsonb_array_length(old_active)=0 and jsonb_array_length(next_active)=0 and next_kardex=old_kardex then return;end if;
 if exists(select 1 from jsonb_array_elements(old_active) f where not next_active @> jsonb_build_array(f)) then raise exception 'Cannot deactivate reconciled FEFO' using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(next_active) f where jsonb_typeof(f)<>'number' or not exists(select 1 from jsonb_array_elements(next_products) p where p->'id'=f)) or exists(select 1 from jsonb_array_elements(next_active) f group by f having count(*)>1) then raise exception 'Invalid FEFO product identifiers' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(next_lots) l group by l->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(next_kardex) m group by m->>'id' having count(*)>1) then raise exception 'Duplicate lot or Kardex identifier' using errcode='23505';end if;
 if exists(select 1 from jsonb_array_elements(old_lots) o where not exists(select 1 from jsonb_array_elements(next_lots) n where n->'id'=o->'id')) or exists(select 1 from jsonb_array_elements(old_kardex) with ordinality z(v,i) where v is distinct from next_kardex->((i-1)::int)) then raise exception 'Lot and Kardex history is immutable' using errcode='42501';end if;
 for lot_row in select value from jsonb_array_elements(next_lots) loop
  if jsonb_typeof(lot_row->'id') is distinct from 'string' or nullif(btrim(lot_row->>'id'),'') is null or jsonb_typeof(lot_row->'productId') is distinct from 'number' or nullif(btrim(lot_row->>'lotCode'),'') is null or coalesce(lot_row->>'expiry','')!~'^\d{4}-\d{2}-\d{2}$' or nullif(btrim(lot_row->>'receivedAt'),'') is null or jsonb_typeof(lot_row->'opening') is distinct from 'boolean' or jsonb_typeof(lot_row->'unitCost') is distinct from 'number' or jsonb_typeof(lot_row->'quantityReceived') is distinct from 'number' or jsonb_typeof(lot_row->'quantityRemaining') is distinct from 'number' then raise exception 'Invalid lot record' using errcode='22023';end if;
  begin expiry_date:=(lot_row->>'expiry')::date;perform (lot_row->>'receivedAt')::timestamptz;exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Invalid lot date' using errcode='22023';end;
  if (lot_row->>'unitCost')::numeric<0 or (lot_row->>'quantityReceived')::numeric<=0 or (lot_row->>'quantityReceived')::numeric>9007199254740991 or (lot_row->>'quantityRemaining')::numeric<0 or (lot_row->>'quantityRemaining')::numeric>(lot_row->>'quantityReceived')::numeric or (lot_row->>'quantityReceived')::numeric<>trunc((lot_row->>'quantityReceived')::numeric) or (lot_row->>'quantityRemaining')::numeric<>trunc((lot_row->>'quantityRemaining')::numeric) or not exists(select 1 from jsonb_array_elements(next_products) p where p->'id'=lot_row->'productId') then raise exception 'Invalid lot quantity or product' using errcode='22023';end if;
  select o into original_lot from jsonb_array_elements(old_lots) o where o->'id'=lot_row->'id';
  if original_lot is not null and (lot_row-array['quantityRemaining','quantityReceived']) is distinct from (original_lot-array['quantityRemaining','quantityReceived']) then raise exception 'Lot identity and expiry are immutable' using errcode='42501';end if;
  if original_lot is null then
   if lot_row->'opening'='true'::jsonb then
    if not private.farmi_has_module(p_meta,array['inventario']) or old_active @> jsonb_build_array(lot_row->'productId') or lot_row->>'sourceReference' is distinct from 'APERTURA' then raise exception 'Invalid opening lot' using errcode='22023';end if;
   else
    if not old_active @> jsonb_build_array(lot_row->'productId') or expiry_date<(today+interval '6 months')::date or not private.farmi_has_module(p_meta,array['compras']) or (coalesce(p_patch->'purchaseCostHistory',p_old->'purchaseCostHistory','[]') is not distinct from coalesce(p_old->'purchaseCostHistory','[]')) then raise exception 'New purchase lot requires receipt and valid expiry' using errcode='22023';end if;
   end if;
  end if;
 end loop;
 -- Replay new movements in append order. New lots begin at zero.
 select coalesce(jsonb_agg(case when o is null then n||'{"quantityRemaining":0,"quantityReceived":0}'::jsonb else o end order by i),'[]') into working from jsonb_array_elements(next_lots) with ordinality z(n,i) left join jsonb_array_elements(old_lots) o on o->'id'=n->'id';
 select coalesce(jsonb_agg(v order by i),'[]') into new_moves from jsonb_array_elements(next_kardex) with ordinality z(v,i) where i>jsonb_array_length(old_kardex);
 for movement_row in select value from jsonb_array_elements(new_moves) loop
  select l into current_lot from jsonb_array_elements(working) l where l->'id'=movement_row->'lotId';
  if current_lot is null or jsonb_typeof(movement_row->'id') is distinct from 'string' or nullif(btrim(movement_row->>'id'),'') is null or movement_row->'productId' is distinct from current_lot->'productId' or movement_row->'lotCode' is distinct from current_lot->'lotCode' or movement_row->'expiry' is distinct from current_lot->'expiry' or movement_row->'unitCost' is distinct from current_lot->'unitCost' or nullif(btrim(movement_row->>'reference'),'') is null or jsonb_typeof(movement_row->'quantity') is distinct from 'number' or jsonb_typeof(movement_row->'stockBefore') is distinct from 'number' or jsonb_typeof(movement_row->'stockAfter') is distinct from 'number' or movement_row->'stockBefore' is distinct from current_lot->'quantityRemaining' then raise exception 'Invalid Kardex reference or balance' using errcode='22023';end if;
  new_balance:=(movement_row->>'stockAfter')::numeric;delta:=new_balance-(current_lot->>'quantityRemaining')::numeric;
  if delta=0 or abs(delta)<>(movement_row->>'quantity')::numeric or new_balance<0 or new_balance<>trunc(new_balance) then raise exception 'Invalid Kardex quantity' using errcode='22023';end if;
  if movement_row->>'type' in ('Venta','Reserva','Devolución a proveedor') then
   if delta>=0 or not old_active @> jsonb_build_array(current_lot->'productId') then raise exception 'Invalid lot consumption' using errcode='22023';end if;
   if movement_row->>'type' in ('Venta','Reserva') and (current_lot->>'expiry')::date<today then raise exception 'Expired lots cannot be sold or reserved' using errcode='22023';end if;
   if exists(select 1 from jsonb_array_elements(working) l where l->'productId'=current_lot->'productId' and (l->>'quantityRemaining')::numeric>0 and (movement_row->>'type'='Devolución a proveedor' or (l->>'expiry')::date>=today) and ((l->>'expiry')::date,(l->>'receivedAt')::timestamptz)<((current_lot->>'expiry')::date,(current_lot->>'receivedAt')::timestamptz)) then raise exception 'FEFO requires earliest eligible lot' using errcode='22023';end if;
  elsif movement_row->>'type' in ('Apertura','Compra') then
   if delta<=0 or current_lot->'quantityReceived'<>'0'::jsonb or (movement_row->>'type'='Apertura') is distinct from (current_lot->'opening'='true'::jsonb) then raise exception 'Invalid initial lot movement' using errcode='22023';end if;
  elsif movement_row->>'type' in ('Liberación','Devolución') then
   if delta<=0 or new_balance>(current_lot->>'quantityReceived')::numeric or not old_active @> jsonb_build_array(current_lot->'productId') then raise exception 'Invalid lot restoration' using errcode='22023';end if;
  elsif movement_row->>'type'='Ajuste' then
   if not private.farmi_has_module(p_meta,array['inventario']) or nullif(btrim(movement_row->>'note'),'') is null then raise exception 'Lot adjustment requires inventory authorization and reason' using errcode='42501';end if;
  else raise exception 'Unknown lot movement type' using errcode='22023';end if;
  select coalesce(jsonb_agg(case when l->'id'=current_lot->'id' then l||jsonb_build_object('quantityRemaining',new_balance,'quantityReceived',(l->>'quantityReceived')::numeric+case when movement_row->>'type' in ('Apertura','Compra') or (movement_row->>'type'='Ajuste' and delta>0 and movement_row->>'reference'='AJUSTE MANUAL') then delta else 0 end) else l end order by i),'[]') into working from jsonb_array_elements(working) with ordinality z(l,i);
 end loop;
 if working is distinct from next_lots then raise exception 'Lot balances do not reconcile with Kardex' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(next_active) f join jsonb_array_elements(next_products) p on p->'id'=f where (p->>'stock')::numeric is distinct from coalesce((select sum((l->>'quantityRemaining')::numeric) from jsonb_array_elements(next_lots) l where l->'productId'=f),0) or (not old_active @> jsonb_build_array(f) and not exists(select 1 from jsonb_array_elements(next_lots) l where l->'productId'=f and l->'opening'='true'::jsonb))) then raise exception 'FEFO stock is not reconciled with lots' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(next_active) f where not old_active @> jsonb_build_array(f) and exists(select 1 from public.erp_state e cross join lateral jsonb_array_elements(coalesce(e.state->'orders','[]')) o cross join lateral jsonb_array_elements(coalesce(o->'items','[]')) i where o->>'status'='Pendiente' and i->'id'=f)) then raise exception 'Pending orders prevent FEFO activation' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(next_products) p where not next_active @> jsonb_build_array(p->'id') and (p->>'stock')::numeric<coalesce((select sum((l->>'quantityRemaining')::numeric) from jsonb_array_elements(next_lots) l where l->'productId'=p->'id'),0)) then raise exception 'Opening lots exceed current stock' using errcode='22023';end if;
 -- Each new or edited FEFO invoice must contain exact, current lot allocations.
 -- Reserved orders were deducted earlier and must reuse the original allocations.
 next_sales:=coalesce(p_patch->'sales',old_sales);
 if p_patch?'sales' and next_sales is distinct from old_sales then
  for sale_row in select n from jsonb_array_elements(next_sales) n where not old_sales @> jsonb_build_array(n) loop
   select o into prior_sale from jsonb_array_elements(old_sales) o where o->'id'=sale_row->'id';
   if not exists(select 1 from jsonb_array_elements(coalesce(sale_row->'items','[]')) i where next_active @> jsonb_build_array(i->'productId')) and not exists(select 1 from jsonb_array_elements(coalesce(prior_sale->'items','[]')) i where old_active @> jsonb_build_array(i->'productId')) then continue;end if;
   allocations:=coalesce(sale_row->'lotAllocations','[]');old_allocations:=coalesce(prior_sale->'lotAllocations','[]');
   if jsonb_typeof(allocations) is distinct from 'array' or exists(select 1 from jsonb_array_elements(allocations) a where jsonb_typeof(a->'quantity') is distinct from 'number' or (a->>'quantity')::numeric<=0 or (a->>'quantity')::numeric<>trunc((a->>'quantity')::numeric) or not exists(select 1 from jsonb_array_elements(next_lots) l where l->'id'=a->'lotId' and l->'lotCode'=a->'lotCode' and l->'expiry'=a->'expiry' and l->'unitCost'=a->'unitCost' and next_active @> jsonb_build_array(l->'productId') and (l->>'expiry')::date>=today)) then raise exception 'Invoice contains invalid or expired lot allocation' using errcode='22023';end if;
   if exists(with requested as (select i->>'productId' pid,sum((i->>'qty')::numeric*coalesce((i->>'baseUnitsPerSale')::numeric,1)) qty from jsonb_array_elements(sale_row->'items') i where next_active @> jsonb_build_array(i->'productId') group by 1),
    allocated as (select l->>'productId' pid,sum((a->>'quantity')::numeric) qty from jsonb_array_elements(allocations) a join jsonb_array_elements(next_lots) l on l->'id'=a->'lotId' group by 1)
    select 1 from requested r full join allocated a using(pid) where r.qty is distinct from a.qty) then raise exception 'Invoice quantities and lot allocations do not reconcile' using errcode='22023';end if;
   reserved_order:=null;
   if prior_sale is null and p_patch?'orders' then
    select o into reserved_order from jsonb_array_elements(coalesce(p_old->'orders','[]')) o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id' where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=sale_row->'id';
   end if;
   if reserved_order is not null then
    if allocations is distinct from coalesce(reserved_order->'lotAllocations','[]') or jsonb_array_length(new_moves)<>0 then raise exception 'Invoice must reuse valid reserved lots' using errcode='22023';end if;
   else
    expected_ref:=case when prior_sale is null then sale_row->>'invoiceNumber' else 'FACTURA-'||coalesce(prior_sale->>'invoiceNumber',prior_sale->>'id') end;
    if exists(select 1 from jsonb_array_elements(new_moves) m where m->>'type' not in ('Venta','Liberación') or m->>'reference' is distinct from expected_ref) then raise exception 'Unrelated lot movements in invoice' using errcode='22023';end if;
    if exists(with wanted as (select a->>'lotId' lid,sum((a->>'quantity')::numeric) q from jsonb_array_elements(allocations) a group by 1), actual as (select m->>'lotId' lid,sum((m->>'quantity')::numeric) q from jsonb_array_elements(new_moves) m where m->>'type'='Venta' group by 1) select 1 from wanted w full join actual a using(lid) where w.q is distinct from a.q) or exists(with wanted as (select a->>'lotId' lid,sum((a->>'quantity')::numeric) q from jsonb_array_elements(old_allocations) a group by 1), actual as (select m->>'lotId' lid,sum((m->>'quantity')::numeric) q from jsonb_array_elements(new_moves) m where m->>'type'='Liberación' group by 1) select 1 from wanted w full join actual a using(lid) where w.q is distinct from a.q) then raise exception 'Invoice lot movement and allocation mismatch' using errcode='22023';end if;
   end if;
  end loop;
 end if;
 -- A sales role may not consume or restore lots by an unlinked standalone patch.
 if exists(select 1 from jsonb_array_elements(new_moves) m where m->>'type'='Venta') and next_sales is not distinct from old_sales then raise exception 'Lot sale requires invoice' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(new_moves) m where m->>'type'='Reserva') and coalesce(p_patch->'orders',p_old->'orders','[]') is not distinct from coalesce(p_old->'orders','[]') then raise exception 'Lot reserve requires order' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(new_moves) m where m->>'type'='Liberación') and next_sales is not distinct from old_sales and coalesce(p_patch->'orders',p_old->'orders','[]') is not distinct from coalesce(p_old->'orders','[]') then raise exception 'Lot release requires original invoice or order' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(new_moves) m where m->>'type'='Devolución') and coalesce(p_patch->'saleAdjustments',p_old->'saleAdjustments','[]') is not distinct from coalesce(p_old->'saleAdjustments','[]') then raise exception 'Lot return requires sale adjustment' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(new_moves) m where m->>'type'='Devolución a proveedor') and coalesce(p_patch->'supplierReturns',p_old->'supplierReturns','[]') is not distinct from coalesce(p_old->'supplierReturns','[]') then raise exception 'Lot return requires supplier dispatch' using errcode='22023';end if;
end $$;
revoke all on function private.farmi_validate_fefo(jsonb,jsonb,jsonb) from public,anon,authenticated;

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
 perform private.farmi_validate_fefo(personal_state,p_patch,meta);
 perform private.farmi_validate_supplier_return(personal_state,p_patch,meta);
 perform private.farmi_validate_purchase(personal_state,p_patch,meta);
 perform private.farmi_validate_settlements(personal_state,p_patch);
 return private.farmi_shared_inventory_commit_core(p_inventory_revision,p_personal_revision,p_patch);
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;
