-- Reconcile reservations and transfers against shared inventory and append-only movements.
create or replace function private.farmi_validate_order_transfer(p_old jsonb,p_patch jsonb,p_meta jsonb)
returns void language plpgsql set search_path='' as $$
declare
 inv jsonb; old_orders jsonb:=coalesce(p_old->'orders','[]'); new_orders jsonb:=coalesce(p_patch->'orders',old_orders);
 old_transfers jsonb; new_transfers jsonb; old_products jsonb; new_products jsonb;
 old_moves jsonb; new_moves jsonb; added_moves jsonb; old_lots jsonb; new_lots jsonb; old_kardex jsonb; new_kardex jsonb; added_kardex jsonb; active jsonb;
 old_doc jsonb; new_doc jsonb; before_items jsonb:='[]'; after_items jsonb:='[]'; old_alloc jsonb:='[]'; new_alloc jsonb:='[]';
 operation text; reference text; document_id jsonb; changed_count int; expected_total numeric; direction int; today date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 if not (p_patch ?| array['orders','inventoryTransfers']) then return;end if;
 select state into inv from private.farmi_shared_inventory where singleton;
 old_transfers:=coalesce(inv->'inventoryTransfers','[]');new_transfers:=coalesce(p_patch->'inventoryTransfers',old_transfers);
 if new_orders is not distinct from old_orders and new_transfers is not distinct from old_transfers then return;end if;
 if jsonb_typeof(new_orders) is distinct from 'array' or jsonb_typeof(new_transfers) is distinct from 'array' then raise exception 'Invalid order or transfer array' using errcode='22023';end if;
 if new_orders is distinct from old_orders and new_transfers is distinct from old_transfers then raise exception 'One logistics operation per transaction' using errcode='22023';end if;
 old_products:=coalesce(inv->'products','[]');new_products:=coalesce(p_patch->'products',old_products);
 old_moves:=coalesce(inv->'inventoryMovements','[]');new_moves:=coalesce(p_patch->'inventoryMovements',old_moves);
 old_lots:=coalesce(inv->'inventoryLots','[]');new_lots:=coalesce(p_patch->'inventoryLots',old_lots);
 active:=coalesce(inv->'fefoProductIds','[]');
 old_kardex:=coalesce(inv->'lotKardex','[]');new_kardex:=coalesce(p_patch->'lotKardex',old_kardex);
 select coalesce(jsonb_agg(n),'[]') into added_moves from jsonb_array_elements(new_moves) n where not old_moves @> jsonb_build_array(n);
 select coalesce(jsonb_agg(n),'[]') into added_kardex from jsonb_array_elements(new_kardex) n where not old_kardex @> jsonb_build_array(n);
 if new_orders is distinct from old_orders then
  operation:='order';
  if not private.farmi_has_module(p_meta,array['ventas','facturacion_estandar']) then raise exception 'Order permission required' using errcode='42501';end if;
  if exists(select 1 from jsonb_array_elements(new_orders) n group by n->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(new_orders) n group by n->>'number' having count(*)>1) then raise exception 'Duplicate order' using errcode='23505';end if;
  select count(*) into changed_count from jsonb_array_elements(old_orders) o full join jsonb_array_elements(new_orders) n on o->'id'=n->'id' where o is distinct from n;
  if changed_count<>1 then raise exception 'One order change per transaction' using errcode='22023';end if;
  select o,n into old_doc,new_doc from jsonb_array_elements(old_orders) o full join jsonb_array_elements(new_orders) n on o->'id'=n->'id' where o is distinct from n;
  document_id:=coalesce(new_doc->'id',old_doc->'id');reference:=coalesce(new_doc->>'number',old_doc->>'number');
  if old_doc is not null and old_doc->>'status' is distinct from 'Pendiente' then raise exception 'Invoiced order is immutable' using errcode='42501';end if;
  if new_doc is not null and new_doc->>'status'='Facturado' then
   -- The outer invoice validator independently checks stock, reserved quantities and the invoice.
   if old_doc is null or not p_patch?'sales' or not exists(select 1 from jsonb_array_elements(p_patch->'sales') s where s->'id'=new_doc->'invoiceId' and s->>'type'='factura_estandar' and not exists(select 1 from jsonb_array_elements(coalesce(p_old->'sales','[]')) o where o->'id'=s->'id')) or (old_doc-array['status','invoiceId','updatedAt']) is distinct from (new_doc-array['status','invoiceId','updatedAt']) or added_moves<>'[]'::jsonb or added_kardex<>'[]'::jsonb then raise exception 'Order conversion requires one new invoice' using errcode='22023';end if;
   return;
  end if;
  if new_doc is not null then
   if jsonb_typeof(new_doc->'id') is distinct from 'number' or coalesce(new_doc->>'number','')!~'^PED-[0-9]{6}$' or new_doc->>'status' is distinct from 'Pendiente' or new_doc?'invoiceId' or jsonb_typeof(new_doc->'items') is distinct from 'array' or jsonb_typeof(new_doc->'total') is distinct from 'number' then raise exception 'Invalid pending order' using errcode='22023';end if;
   if old_doc is not null and (old_doc-array['items','lotAllocations','total','customer','customerRtn','updatedAt']) is distinct from (new_doc-array['items','lotAllocations','total','customer','customerRtn','updatedAt']) then raise exception 'Order identity is immutable' using errcode='42501';end if;
   after_items:=new_doc->'items';new_alloc:=coalesce(new_doc->'lotAllocations','[]');
   if jsonb_array_length(after_items)=0 or exists(select 1 from jsonb_array_elements(after_items) i where jsonb_typeof(i->'id') is distinct from 'number' or jsonb_typeof(i->'qty') is distinct from 'number' or jsonb_typeof(i->'price') is distinct from 'number' or jsonb_typeof(coalesce(i->'baseUnitsPerSale','1')) is distinct from 'number' or (i->>'qty')::numeric<1 or (i->>'qty')::numeric<>trunc((i->>'qty')::numeric) or (i->>'price')::numeric<0 or coalesce((i->>'baseUnitsPerSale')::numeric,1)<1 or coalesce((i->>'baseUnitsPerSale')::numeric,1)<>trunc(coalesce((i->>'baseUnitsPerSale')::numeric,1)) or (i->>'qty')::numeric*coalesce((i->>'baseUnitsPerSale')::numeric,1)>9007199254740991 or not exists(select 1 from jsonb_array_elements(old_products) p where p->'id'=i->'id')) then raise exception 'Invalid order item' using errcode='22023';end if;
   -- Match the current order editor's total calculation (including its configured tax presentation).
   if exists(select 1 from jsonb_array_elements(after_items) i where i->'taxEnabled'='true' and (jsonb_typeof(coalesce(i->'taxRate','15')) is distinct from 'number' or coalesce((i->>'taxRate')::numeric,15)<0 or coalesce((i->>'taxRate')::numeric,15)>100)) then raise exception 'Invalid order tax' using errcode='22023';end if;
   select sum((i->>'qty')::numeric*(i->>'price')::numeric*(1+case when i->'taxEnabled'='true' then coalesce((i->>'taxRate')::numeric,15)/(case when i->'priceIncludesTax'='true' then 100+coalesce((i->>'taxRate')::numeric,15) else 100 end) else 0 end)) into expected_total from jsonb_array_elements(after_items) i;
   if abs((new_doc->>'total')::numeric-expected_total)>0.011 then raise exception 'Order total does not reconcile' using errcode='22023';end if;
  end if;
  if old_doc is not null then before_items:=coalesce(old_doc->'items','[]');old_alloc:=coalesce(old_doc->'lotAllocations','[]');end if;
 else
  operation:='transfer';
  if not private.farmi_has_module(p_meta,array['inventario']) then raise exception 'Transfer permission required' using errcode='42501';end if;
  if exists(select 1 from jsonb_array_elements(old_transfers) o where not exists(select 1 from jsonb_array_elements(new_transfers) n where n->'id'=o->'id')) then raise exception 'Transfer history is immutable' using errcode='42501';end if;
  if exists(select 1 from jsonb_array_elements(new_transfers) n group by n->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(new_transfers) n group by n->>'number' having count(*)>1) then raise exception 'Duplicate transfer' using errcode='23505';end if;
  select count(*) into changed_count from jsonb_array_elements(new_transfers) n where not old_transfers @> jsonb_build_array(n);
  if changed_count<>1 then raise exception 'One transfer change per transaction' using errcode='22023';end if;
  select n into new_doc from jsonb_array_elements(new_transfers) n where not old_transfers @> jsonb_build_array(n);
  select o into old_doc from jsonb_array_elements(old_transfers) o where o->'id'=new_doc->'id';
  if jsonb_typeof(new_doc->'id') is distinct from 'string' or nullif(btrim(new_doc->>'id'),'') is null or coalesce(new_doc->>'number','')!~'^TR-[0-9]+$' or nullif(btrim(new_doc->>'origin'),'') is null or nullif(btrim(new_doc->>'destination'),'') is null or lower(btrim(new_doc->>'origin'))=lower(btrim(new_doc->>'destination')) or jsonb_typeof(new_doc->'productId') is distinct from 'number' or jsonb_typeof(new_doc->'quantity') is distinct from 'number' or (new_doc->>'quantity')::numeric<1 or (new_doc->>'quantity')::numeric<>trunc((new_doc->>'quantity')::numeric) or not exists(select 1 from jsonb_array_elements(old_products) p where p->'id'=new_doc->'productId' and coalesce(p->>'itemType','Producto')<>'Servicio') then raise exception 'Invalid transfer record' using errcode='22023';end if;
  document_id:=new_doc->'id';reference:=new_doc->>'number';
  if old_doc is null then
   if new_doc->>'status' is distinct from 'En tránsito' or new_doc?'receivedAt' then raise exception 'Transfer must begin in transit' using errcode='22023';end if;
   after_items:=jsonb_build_array(jsonb_build_object('id',new_doc->'productId','qty',new_doc->'quantity'));new_alloc:=coalesce(new_doc->'lotAllocations','[]');direction:=-1;
  else
   if old_doc->>'status' is distinct from 'En tránsito' or new_doc->>'status' is distinct from 'Recibido' or nullif(btrim(new_doc->>'receivedAt'),'') is null or (old_doc-array['status','receivedAt']) is distinct from (new_doc-array['status','receivedAt']) then raise exception 'Invalid transfer receipt or immutable history' using errcode='22023';end if;
   before_items:=jsonb_build_array(jsonb_build_object('id',old_doc->'productId','qty',old_doc->'quantity'));old_alloc:=coalesce(old_doc->'lotAllocations','[]');direction:=1;
  end if;
 end if;
 if exists(select 1 from unnest(array['sales','saleAdjustments','purchases','purchaseCostHistory','purchaseLogistics','supplierReturns','payables','receivables','paymentTransactions','cashMovements']) k where p_patch?k and p_patch->k is distinct from coalesce(p_old->k,'[]'::jsonb)) or coalesce(p_patch->'fefoProductIds',active) is distinct from active then raise exception 'Logistics cannot combine other commercial operations' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_products) o where not exists(select 1 from jsonb_array_elements(new_products) n where n->'id'=o->'id' and n-'stock'=o-'stock')) or exists(select 1 from jsonb_array_elements(new_products) n where not exists(select 1 from jsonb_array_elements(old_products) o where o->'id'=n->'id')) then raise exception 'Logistics cannot change catalog' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(new_moves) m group by m->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(added_moves) m group by m->>'productId' having count(*)>1) then raise exception 'Duplicate logistics movement' using errcode='23505';end if;
 if exists(select 1 from jsonb_array_elements(added_moves) m where jsonb_typeof(m->'id') is distinct from 'number' or m->>'type' is distinct from 'Ajuste' or jsonb_typeof(m->'quantity') is distinct from 'number' or jsonb_typeof(m->'stockBefore') is distinct from 'number' or jsonb_typeof(m->'stockAfter') is distinct from 'number' or (m->>'quantity')::numeric<=0 or abs((m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric)<>(m->>'quantity')::numeric or (operation='order' and m->'referenceId' is distinct from document_id) or (operation='transfer' and coalesce(m->>'note','') not like 'Traslado '||reference||' %') or not exists(select 1 from jsonb_array_elements(old_products) o join jsonb_array_elements(new_products) n on n->'id'=o->'id' where o->'id'=m->'productId' and o->'stock'=m->'stockBefore' and n->'stock'=m->'stockAfter')) then raise exception 'Invalid logistics movement reference or balance' using errcode='22023';end if;
 if exists(
  with b as (select i->>'id' pid,sum((i->>'qty')::numeric*coalesce((i->>'baseUnitsPerSale')::numeric,1)) q from jsonb_array_elements(before_items) i group by 1),
  a as (select i->>'id' pid,sum((i->>'qty')::numeric*coalesce((i->>'baseUnitsPerSale')::numeric,1)) q from jsonb_array_elements(after_items) i group by 1),
  expected as (select coalesce(b.pid,a.pid) pid,coalesce(b.q,0)-coalesce(a.q,0) delta from b full join a using(pid)),
  stock as (select o->>'id' pid,(n->>'stock')::numeric-(o->>'stock')::numeric delta from jsonb_array_elements(old_products) o join jsonb_array_elements(new_products) n on n->'id'=o->'id'),
  actual as (select m->>'productId' pid,(m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric delta from jsonb_array_elements(added_moves) m)
  select 1 from expected e full join stock s using(pid) full join actual m using(pid) where coalesce(e.delta,0)<>coalesce(s.delta,0) or coalesce(e.delta,0)<>coalesce(m.delta,0)
 ) then raise exception 'Logistics quantities, stock and ledger do not reconcile' using errcode='22023';end if;
 -- Validate old and new lot allocations against the corresponding product quantities.
 if jsonb_typeof(old_alloc) is distinct from 'array' or jsonb_typeof(new_alloc) is distinct from 'array' then raise exception 'Invalid logistics allocations' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_alloc||new_alloc) a where jsonb_typeof(a->'lotId') is distinct from 'string' or jsonb_typeof(a->'quantity') is distinct from 'number' or (a->>'quantity')::numeric<=0 or (a->>'quantity')::numeric<>trunc((a->>'quantity')::numeric) or not exists(select 1 from jsonb_array_elements(old_lots) l where l->'id'=a->'lotId' and active @> jsonb_build_array(l->'productId') and (operation='transfer' or (l->'lotCode'=a->'lotCode' and l->'expiry'=a->'expiry' and l->'unitCost'=a->'unitCost')))) then raise exception 'Invalid logistics lot allocation' using errcode='22023';end if;
 if exists(
  with wanted as (select i->>'id' pid,sum((i->>'qty')::numeric*coalesce((i->>'baseUnitsPerSale')::numeric,1)) q from jsonb_array_elements(after_items) i where active @> jsonb_build_array(i->'id') group by 1),
  actual as (select l->>'productId' pid,sum((a->>'quantity')::numeric) q from jsonb_array_elements(new_alloc) a join jsonb_array_elements(old_lots) l on l->'id'=a->'lotId' group by 1)
  select 1 from wanted w full join actual a using(pid) where w.q is distinct from a.q
 ) or exists(
  with wanted as (select i->>'id' pid,sum((i->>'qty')::numeric*coalesce((i->>'baseUnitsPerSale')::numeric,1)) q from jsonb_array_elements(before_items) i where active @> jsonb_build_array(i->'id') group by 1),
  actual as (select l->>'productId' pid,sum((a->>'quantity')::numeric) q from jsonb_array_elements(old_alloc) a join jsonb_array_elements(old_lots) l on l->'id'=a->'lotId' group by 1)
  select 1 from wanted w full join actual a using(pid) where w.q is distinct from a.q
 ) then raise exception 'Logistics lot and product quantities do not reconcile' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(new_alloc) a join jsonb_array_elements(old_lots) l on l->'id'=a->'lotId' where (l->>'expiry')::date<today) then raise exception 'Expired lot cannot be dispatched or reserved' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(added_kardex) m where
  (operation='order' and (m->>'type' not in ('Reserva','Liberación') or m->>'reference' not in (reference,'PED-'||reference))) or
  (operation='transfer' and (m->>'type' is distinct from 'Ajuste' or m->>'reference' is distinct from reference or m->>'note' is distinct from (case when direction=-1 then 'Despacho de traslado' else 'Recepción de traslado' end))) or
  jsonb_typeof(m->'quantity') is distinct from 'number' or jsonb_typeof(m->'stockBefore') is distinct from 'number' or jsonb_typeof(m->'stockAfter') is distinct from 'number'
 ) then raise exception 'Unrelated logistics Kardex entry' using errcode='22023';end if;
 if exists(
  with wanted as (select a->>'lotId' lid,sum((a->>'quantity')::numeric) q from jsonb_array_elements(new_alloc) a group by 1),
  actual as (select m->>'lotId' lid,sum((m->>'quantity')::numeric) q from jsonb_array_elements(added_kardex) m where (m->>'stockAfter')::numeric<(m->>'stockBefore')::numeric group by 1)
  select 1 from wanted w full join actual a using(lid) where w.q is distinct from a.q
 ) or exists(
  with wanted as (select a->>'lotId' lid,sum((a->>'quantity')::numeric) q from jsonb_array_elements(old_alloc) a group by 1),
  actual as (select m->>'lotId' lid,sum((m->>'quantity')::numeric) q from jsonb_array_elements(added_kardex) m where (m->>'stockAfter')::numeric>(m->>'stockBefore')::numeric group by 1)
  select 1 from wanted w full join actual a using(lid) where w.q is distinct from a.q
 ) then raise exception 'Logistics lot movements do not reconcile' using errcode='22023';end if;
 if operation='transfer' and direction=-1 and exists(select 1 from jsonb_array_elements(new_alloc) a join jsonb_array_elements(old_lots) l on l->'id'=a->'lotId' join jsonb_array_elements(new_lots) e on e->'productId'=l->'productId' where (e->>'quantityRemaining')::numeric>0 and (e->>'expiry')::date>=today and ((e->>'expiry')::date,(e->>'receivedAt')::timestamptz)<((l->>'expiry')::date,(l->>'receivedAt')::timestamptz)) then raise exception 'Transfer must consume earliest eligible lots first' using errcode='22023';end if;
end $$;
revoke all on function private.farmi_validate_order_transfer(jsonb,jsonb,jsonb) from public,anon,authenticated;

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
 perform private.farmi_validate_order_transfer(personal_state,p_patch,meta);
 perform private.farmi_validate_fraction(p_patch,meta);
 perform private.farmi_validate_fefo(personal_state,p_patch,meta);
 perform private.farmi_validate_supplier_return(personal_state,p_patch,meta);
 perform private.farmi_validate_purchase(personal_state,p_patch,meta);
 perform private.farmi_validate_settlements(personal_state,p_patch);
 return private.farmi_shared_inventory_commit_core(p_inventory_revision,p_personal_revision,p_patch);
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;
