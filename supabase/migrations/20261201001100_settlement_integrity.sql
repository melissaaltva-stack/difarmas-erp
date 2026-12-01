-- Validate settlements against the same locked personal snapshot as the invoice wrapper.
-- No public grants and no data migration. Historical debt records remain untouched.
create or replace function private.farmi_validate_settlements(p_old jsonb,p_patch jsonb)
returns void language plpgsql set search_path='' as $$
declare
 old_tx jsonb:=coalesce(p_old->'paymentTransactions','[]');
 new_tx jsonb:=coalesce(p_patch->'paymentTransactions',old_tx);
 field text; payment_kind text; party_key text; document_key text; document_field text;
 old_accounts jsonb; new_accounts jsonb; previous jsonb; next_account jsonb; txn jsonb; doc jsonb; old_doc jsonb;
 amount numeric; payment_delta numeric; total numeric; paid numeric; credit_amount numeric;
begin
 if not (p_patch ?| array['receivables','payables','paymentTransactions']) then return; end if;
 if jsonb_typeof(old_tx) is distinct from 'array' or jsonb_typeof(new_tx) is distinct from 'array' then raise exception 'Invalid payment history' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_tx) o where not new_tx @> jsonb_build_array(o)) then raise exception 'Payment history is immutable' using errcode='42501';end if;
 if exists(select 1 from jsonb_array_elements(new_tx) n group by n->>'id' having count(*)>1) then raise exception 'Duplicate payment identifier' using errcode='23505';end if;
 for txn in select n from jsonb_array_elements(new_tx) n where not exists(select 1 from jsonb_array_elements(old_tx) o where o->'id'=n->'id') loop
  if jsonb_typeof(txn->'id') is distinct from 'number' or jsonb_typeof(txn->'accountId') is distinct from 'number'
   or coalesce(txn->>'type','') not in ('Cobro','Pago proveedor') or jsonb_typeof(txn->'amount') is distinct from 'number'
   or (txn->>'amount')::numeric<=0 or (txn->>'amount')::numeric<>round((txn->>'amount')::numeric,2)
   or coalesce(txn->>'paymentMethod','') not in ('Efectivo','Transferencia') or nullif(btrim(txn->>'date'),'') is null
   then raise exception 'Invalid payment transaction' using errcode='22023';end if;
  field:=case when txn->>'type'='Cobro' then 'receivables' else 'payables' end;
  party_key:=case when field='receivables' then 'customer' else 'supplier' end;
  if not (p_patch?field) or not exists(select 1 from jsonb_array_elements(coalesce(p_old->field,'[]')) a where a->'id'=txn->'accountId' and a->>party_key=txn->>'party')
   then raise exception 'Payment requires an existing matching account' using errcode='22023';end if;
 end loop;
 foreach field in array array['receivables','payables'] loop
  if not (p_patch?field) then continue;end if;
  payment_kind:=case when field='receivables' then 'Cobro' else 'Pago proveedor' end;
  party_key:=case when field='receivables' then 'customer' else 'supplier' end;
  document_key:=case when field='receivables' then 'saleId' else 'purchaseId' end;
  document_field:=case when field='receivables' then 'sales' else 'purchases' end;
  old_accounts:=coalesce(p_old->field,'[]');new_accounts:=p_patch->field;
  if jsonb_typeof(old_accounts) is distinct from 'array' or jsonb_typeof(new_accounts) is distinct from 'array' then raise exception 'Invalid debt account array' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(old_accounts) o where not exists(select 1 from jsonb_array_elements(new_accounts) n where n->'id'=o->'id')) then raise exception 'Debt accounts cannot be deleted' using errcode='42501';end if;
  if exists(select 1 from jsonb_array_elements(new_accounts) n group by n->>'id' having count(*)>1) then raise exception 'Duplicate debt identifier' using errcode='23505';end if;
  for next_account in select value from jsonb_array_elements(new_accounts) loop
   select o into previous from jsonb_array_elements(old_accounts) o where o->'id'=next_account->'id';
   if next_account is not distinct from previous then
    if exists(select 1 from jsonb_array_elements(new_tx) n where n->>'type'=payment_kind and n->'accountId'=next_account->'id' and not old_tx @> jsonb_build_array(n)) then raise exception 'Payment without balance change' using errcode='22023';end if;
    continue;
   end if;
   if jsonb_typeof(next_account->'id') is distinct from 'number' or jsonb_typeof(next_account->'total') is distinct from 'number' or jsonb_typeof(next_account->'paid') is distinct from 'number' then raise exception 'Invalid debt account' using errcode='22023';end if;
   total:=(next_account->>'total')::numeric;paid:=(next_account->>'paid')::numeric;
   if total<0 or paid<0 or paid>total then raise exception 'Payment exceeds outstanding balance' using errcode='22023';end if;
   select coalesce(sum((n->>'amount')::numeric),0) into amount from jsonb_array_elements(new_tx) n where n->>'type'=payment_kind and n->'accountId'=next_account->'id' and not old_tx @> jsonb_build_array(n);
   if previous is null then
    if paid<>0 or amount<>0 or jsonb_typeof(next_account->document_key) is distinct from 'number' or not (p_patch?document_field) then raise exception 'New debt must start unpaid and link to a new document' using errcode='22023';end if;
    select d into doc from jsonb_array_elements(p_patch->document_field) d where d->'id'=next_account->document_key;
    if doc is null or exists(select 1 from jsonb_array_elements(coalesce(p_old->document_field,'[]')) d where d->'id'=doc->'id') or jsonb_typeof(doc->'total') is distinct from 'number' or abs(total-(doc->>'total')::numeric)>0.000001 or exists(select 1 from jsonb_array_elements(new_accounts) n where n->document_key=next_account->document_key and n->'id'<>next_account->'id') then raise exception 'Debt document mismatch' using errcode='22023';end if;
    if field='payables' and doc->>'paymentMethod' is distinct from 'Crédito' then raise exception 'Payable requires credit purchase' using errcode='22023';end if;
    if field='receivables' and not (coalesce(doc->>'payment','')='Crédito' or exists(select 1 from jsonb_array_elements(coalesce(p_old->'settings'->'paymentMethods','[]')) m where m->>'name'=doc->>'payment' and m->>'kind'='credit')) then raise exception 'Receivable requires credit sale' using errcode='22023';end if;
    continue;
   end if;
   payment_delta:=paid-(previous->>'paid')::numeric;
   if payment_delta<0 or abs(payment_delta-amount)>0.000001 then raise exception 'Payment amount and balance do not reconcile' using errcode='22023';end if;
   if amount>0 then
    if (next_account-array['paid','lastPaymentDate']) is distinct from (previous-array['paid','lastPaymentDate']) then raise exception 'Payment cannot change debt terms' using errcode='22023';end if;
   elsif next_account is distinct from previous then
    -- Existing return wrapper checks the exact refund. Invoice edits may adjust only
    -- their own linked debt. Supplier credit notes require a matching state transition.
    if field='receivables' and p_patch?'saleAdjustments' and p_patch->'saleAdjustments' is distinct from coalesce(p_old->'saleAdjustments','[]') then
     null;
    elsif field='receivables' and p_patch?'sales' then
     select d into doc from jsonb_array_elements(p_patch->'sales') d where d->'id'=previous->'saleId';
     select d into old_doc from jsonb_array_elements(coalesce(p_old->'sales','[]')) d where d->'id'=previous->'saleId';
     if doc is null or old_doc is null or doc is not distinct from old_doc or abs(total-(doc->>'total')::numeric)>0.000001 or (next_account-array['total','customer','dueDate']) is distinct from (previous-array['total','customer','dueDate']) or coalesce(next_account->>'customer','') is distinct from coalesce(nullif(doc->>'customer',''),previous->>'customer','') or coalesce(next_account->>'dueDate','') is distinct from coalesce(nullif(doc->>'dueDate',''),previous->>'dueDate','') then raise exception 'Invoice edit does not reconcile debt' using errcode='22023';end if;
    elsif field='payables' and p_patch?'supplierReturns' then
     select coalesce(sum((n->>'totalCost')::numeric),0) into credit_amount
     from jsonb_array_elements(p_patch->'supplierReturns') n join jsonb_array_elements(coalesce(p_old->'supplierReturns','[]')) o on o->'id'=n->'id'
     join jsonb_array_elements(coalesce(p_old->'purchases','[]')) d on d->'id'=previous->'purchaseId'
     where o->>'status'='Enviado al proveedor' and n->>'status'='Nota de crédito recibida' and n-'status'=o-'status'
     and lower(btrim(n->>'supplier'))=lower(btrim(previous->>'supplier'))
     and lower(btrim(n->>'purchaseReference')) in (d->>'id',lower(btrim(d->>'invoiceNumber')));
     if credit_amount<=0 or abs(total-((previous->>'total')::numeric-credit_amount))>0.000001 or (next_account-'total') is distinct from (previous-'total') then raise exception 'Supplier credit note does not reconcile debt' using errcode='22023';end if;
    else raise exception 'Debt changes require a commercial document or payment' using errcode='22023';end if;
   end if;
  end loop;
 end loop;
end $$;
revoke all on function private.farmi_validate_settlements(jsonb,jsonb) from public,anon,authenticated;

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
 perform private.farmi_validate_settlements(personal_state,p_patch);
 return private.farmi_shared_inventory_commit_core(p_inventory_revision,p_personal_revision,p_patch);
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;
