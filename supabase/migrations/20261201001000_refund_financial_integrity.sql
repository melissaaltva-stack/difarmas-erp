-- Constrain refund-related cash and receivable changes; keep general finance access denied.
-- Preserve existing settings; authorize first POS sequence using the same defaults as the UI.
create or replace function private.farmi_shared_inventory_commit_core(p_inventory_revision uuid,p_personal_revision timestamptz,p_patch jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 meta jsonb; actor uuid:=auth.uid(); inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 personal jsonb; default_numbering constant jsonb:='{"factura":{"prefix":"FAC-","nextNumber":1},"orden_compra":{"prefix":"OC-","nextNumber":1},"nota_debito":{"prefix":"ND-","nextNumber":1},"nota_credito":{"prefix":"NC-","nextNumber":1},"orden_entrega":{"prefix":"OE-","nextNumber":1}}'; previous_numbering jsonb; inv_patch jsonb:='{}'; own_patch jsonb:='{}'; next_inv jsonb; old_products jsonb; new_products jsonb;
 old_movements jsonb; new_movements jsonb; old_lots jsonb; new_lots jsonb;
 field text; value jsonb; allowed text[]; changed text[]:=array[]::text[]; can_inventory boolean; can_sales boolean; can_purchase boolean; next_rev uuid; own_rev timestamptz;
 inv_keys constant text[]:=array['products','inventoryMovements','inventoryLots','inventoryTransfers','lotKardex','fefoProductIds'];
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'='Solo lectura' then raise exception 'Read-only account' using errcode='42501'; end if;
 if p_patch is null or jsonb_typeof(p_patch)<>'object' or octet_length(p_patch::text)>25000000 then raise exception 'Invalid patch' using errcode='22023'; end if;
 -- All writes acquire locks in the same order. No last-write-wins retry.
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Shared inventory not initialized' using errcode='55000'; end if;
 if p_inventory_revision is distinct from inv.revision then raise exception 'Inventory revision conflict' using errcode='40001'; end if;
 select * into own from public.erp_state where user_id=actor for update;
 if p_personal_revision is distinct from own.updated_at then raise exception 'Personal revision conflict' using errcode='40001'; end if;
 personal:=coalesce(own.state,'{}'::jsonb);
 previous_numbering:=coalesce(personal->'settings'->'documentNumbering',default_numbering);
 can_inventory:=private.farmi_has_module(meta,array['inventario']);
 can_sales:=private.farmi_has_module(meta,array['ventas','facturacion_estandar']);
 can_purchase:=private.farmi_has_module(meta,array['compras','proveedores']);
 for field,value in select key,v from jsonb_each(p_patch) j(key,v) loop
  if field=any(inv_keys) then
   if value is not distinct from inv.state->field then continue; end if;
   if not (can_inventory or can_sales or can_purchase) then raise exception 'Inventory write forbidden' using errcode='42501'; end if;
   if jsonb_typeof(value)<>'array' then raise exception 'Invalid inventory array' using errcode='22023'; end if;
   if field in ('inventoryTransfers','fefoProductIds') and not can_inventory then raise exception 'Inventory configuration forbidden' using errcode='42501'; end if;
   inv_patch:=inv_patch||jsonb_build_object(field,value);
   changed:=array_append(changed,field);
   continue;
  end if;
  if value is not distinct from personal->field then continue; end if;
  allowed:=case field
   when 'customers' then array['clientes','ventas','facturacion_estandar','cotizaciones']
   when 'quotes' then array['cotizaciones']
   when 'sales' then array['ventas','facturacion_estandar']
   when 'orders' then array['ventas','facturacion_estandar']
   when 'saleAdjustments' then array['ventas','facturacion_estandar']
   when 'missingProductRequests' then array['ventas','inventario','compras','reportes']
   when 'suppliers' then array['proveedores','compras']
   when 'purchases' then array['compras']
   when 'purchaseLogistics' then array['compras']
   when 'purchaseCostHistory' then array['compras']
   when 'supplierReturns' then array['proveedores','compras']
   when 'receivables' then array['cuentas_cobrar','finanzas','ventas','facturacion_estandar','clientes']
   when 'payables' then array['cuentas_pagar','finanzas','compras','proveedores']
   when 'paymentTransactions' then array['finanzas','cuentas_cobrar','cuentas_pagar','clientes','ventas']
   when 'expenses' then array['finanzas']
   when 'cashClosures' then array['finanzas']
   when 'cashMovements' then array['finanzas']
   when 'cashOpenings' then array['finanzas']
   when 'monthlyGoal' then array['dashboard','finanzas']
   when 'fixedExpenses' then array['finanzas']
   when 'accountingAccounts' then array['contabilidad']
   when 'accountingEntries' then array['contabilidad']
   when 'settings' then array['configuracion']
   else array[]::text[] end;
  if field='settings' and not private.farmi_has_module(meta,allowed) then
   -- POS increments only its own invoice sequence in the same transaction.
   if not can_sales or not (p_patch?'sales') or jsonb_typeof(personal->'settings') is distinct from 'object'
    or (value-'documentNumbering') is distinct from ((personal->'settings')-'documentNumbering')
    or ((value->'documentNumbering')-'factura') is distinct from (previous_numbering-'factura')
    or ((value->'documentNumbering'->'factura')-'nextNumber') is distinct from ((previous_numbering->'factura')-'nextNumber')
    or jsonb_typeof(value->'documentNumbering'->'factura'->'nextNumber') is distinct from 'number'
    or (value->'documentNumbering'->'factura'->>'nextNumber')::numeric <= coalesce((previous_numbering->'factura'->>'nextNumber')::numeric,1)
   then raise exception 'Settings write forbidden' using errcode='42501'; end if;
  elsif field='cashMovements' and can_sales and p_patch?'saleAdjustments' and p_patch->'saleAdjustments' is distinct from coalesce(personal->'saleAdjustments','[]'::jsonb) then
   -- The public wrapper validates the exact cash refund; this core is not callable by clients.
   null;
  elsif cardinality(allowed)=0 or not private.farmi_has_module(meta,allowed) then
   raise exception 'Module write forbidden: %',field using errcode='42501';
  end if;
  if field in ('monthlyGoal','fixedExpenses') then
   if jsonb_typeof(value)<>'number' then raise exception 'Invalid numeric field' using errcode='22023'; end if;
  elsif field='settings' then
   if jsonb_typeof(value)<>'object' then raise exception 'Invalid settings' using errcode='22023'; end if;
  elsif jsonb_typeof(value)<>'array' then raise exception 'Invalid module array' using errcode='22023';
  end if;
  own_patch:=own_patch||jsonb_build_object(field,value);
 end loop;
 next_inv:=inv.state||inv_patch;
 old_products:=coalesce(inv.state->'products','[]');
 new_products:=coalesce(next_inv->'products','[]');
 old_movements:=coalesce(inv.state->'inventoryMovements','[]');
 new_movements:=coalesce(next_inv->'inventoryMovements','[]');
 old_lots:=coalesce(inv.state->'inventoryLots','[]');
 new_lots:=coalesce(next_inv->'inventoryLots','[]');
 if inv_patch<>'{}'::jsonb then
  if exists(select 1 from jsonb_array_elements(new_products) p where jsonb_typeof(p->'id') is distinct from 'number' or jsonb_typeof(p->'stock') is distinct from 'number' or (p->>'stock')::numeric<0 or (p->>'stock')::numeric>9007199254740991 or (p->>'stock')::numeric<>trunc((p->>'stock')::numeric)) or
     exists(select 1 from jsonb_array_elements(new_products) p group by p->>'id' having count(*)>1) then raise exception 'Invalid product stock or identifier' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(new_lots) l where jsonb_typeof(l->'quantityRemaining') is distinct from 'number' or (l->>'quantityRemaining')::numeric<0) then raise exception 'Invalid lot balance' using errcode='22023'; end if;
  -- Ledger entries cannot be modified or removed.
  if exists(select 1 from jsonb_array_elements(old_movements) m where not new_movements @> jsonb_build_array(m)) or
     exists(select 1 from jsonb_array_elements(coalesce(inv.state->'lotKardex','[]')) m where not coalesce(next_inv->'lotKardex','[]') @> jsonb_build_array(m))
  then raise exception 'Inventory history is immutable' using errcode='42501'; end if;
  if not can_inventory then
   if not ((can_sales and (own_patch?'sales' or own_patch?'orders' or own_patch?'saleAdjustments')) or (can_purchase and (own_patch?'purchases' or own_patch?'purchaseLogistics' or own_patch?'supplierReturns'))) then
    raise exception 'Stock changes require an authorized commercial operation' using errcode='42501';
   end if;
   -- Without inventory permission, a sale can change stock but not catalog data.
   if not can_purchase and (exists(select 1 from jsonb_array_elements(old_products) p where not exists(select 1 from jsonb_array_elements(new_products) n where n->'id'=p->'id' and n-'stock'=p-'stock'))
    or exists(select 1 from jsonb_array_elements(new_products) p where not exists(select 1 from jsonb_array_elements(old_products) n where n->'id'=p->'id' and n-'stock'=p-'stock'))) then
    raise exception 'Product catalog modification forbidden' using errcode='42501';
   end if;
   -- All stock changes must match newly appended movement deltas.
   if exists(
    with before_stock as (select p->>'id' id,(p->>'stock')::numeric qty from jsonb_array_elements(old_products) p),
    after_stock as (select p->>'id' id,(p->>'stock')::numeric qty from jsonb_array_elements(new_products) p),
    deltas as (select m->>'productId' id,sum((m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric) qty from jsonb_array_elements(new_movements) m where not old_movements @> jsonb_build_array(m) group by 1)
    select 1 from before_stock b full join after_stock a using(id) full join deltas d using(id)
    where coalesce(a.qty,0)-coalesce(b.qty,0)<>coalesce(d.qty,0)
   ) then raise exception 'Stock and movements do not reconcile' using errcode='22023'; end if;
  end if;
  next_rev:=gen_random_uuid();
  update private.farmi_shared_inventory set state=next_inv,revision=next_rev,updated_at=clock_timestamp() where singleton;
  insert into private.farmi_inventory_audit(actor_id,old_revision,new_revision,changed_fields) values(actor,inv.revision,next_rev,changed);
 else next_rev:=inv.revision; end if;
 if own_patch<>'{}'::jsonb then
  own_rev:=greatest(clock_timestamp(),coalesce(own.updated_at,'-infinity'::timestamptz)+interval '1 microsecond');
  if own.updated_at is null then
   insert into public.erp_state(user_id,state,updated_at) values(actor,personal||own_patch,own_rev);
  else
   update public.erp_state set state=personal||own_patch,updated_at=own_rev where user_id=actor;
  end if;
 else own_rev:=own.updated_at; end if;
 return jsonb_build_object('inventory_revision',next_rev,'personal_revision',own_rev);
end; $$;
revoke all on function private.farmi_shared_inventory_commit_core(uuid,timestamptz,jsonb) from public,anon,authenticated;


-- Preserve issued return records, prevent over-returns and reconcile stock.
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
 return private.farmi_shared_inventory_commit_core(p_inventory_revision,p_personal_revision,p_patch);
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;
