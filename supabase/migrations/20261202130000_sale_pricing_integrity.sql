-- Validate current catalog and recorded arithmetic; never rewrite imported prices or tax classification.
-- Internal documents only; this does not establish fiscal exemption or discount authorization.
create or replace function private.farmi_pricing_number(v jsonb)
returns numeric language plpgsql immutable set search_path='' as $$
declare n numeric;
begin
 if jsonb_typeof(v) is distinct from 'number' then raise exception 'Missing or invalid pricing number' using errcode='22023';end if;
 n:=(v#>>'{}')::numeric;
 if abs(n)>90071992547409.91 then raise exception 'Pricing number out of range' using errcode='22023';end if;
 return n;
end $$;
revoke all on function private.farmi_pricing_number(jsonb) from public,anon,authenticated,service_role;

create or replace function private.farmi_validate_sale_pricing(p_products jsonb,p_sale jsonb)
returns void language plpgsql stable set search_path='' as $$
declare l jsonb;p jsonb;opt jsonb;q numeric;mult numeric;expected_price numeric;expected_cost numeric;base_price numeric;unit_price numeric;unit_cost numeric;disc numeric;rate numeric;net numeric;discount numeric;tax numeric;gross numeric;line_cost numeric;profit numeric;sum_gross numeric:=0;sum_cost numeric:=0;sum_profit numeric:=0;sum_tax numeric:=0;sum_discount numeric:=0;wholesale boolean;standard boolean;price_field text;
begin
 standard:=p_sale->>'type'='factura_estandar';
 if p_sale->>'type' is null or p_sale->>'type' not in ('factura_estandar','minorista','mayorista') then raise exception 'Invalid sale price list' using errcode='22023';end if;
 if standard and coalesce(p_sale->>'priceList','') not in ('Precio de venta 1','Precio de venta mayoreo') then raise exception 'Invalid standard price list' using errcode='22023';end if;
 wholesale:=p_sale->>'type'='mayorista' or (standard and p_sale->>'priceList'='Precio de venta mayoreo');
 price_field:=case when wholesale then 'wholesale' else 'retail' end;
 if jsonb_typeof(p_sale->'items') is distinct from 'array' or jsonb_array_length(p_sale->'items')=0 then raise exception 'Sale pricing lines required' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_sale->'items') x group by x->'productId' having count(*)>1) then raise exception 'Duplicate product pricing lines' using errcode='22023';end if;
 for l in select value from jsonb_array_elements(p_sale->'items') loop
  select x into p from jsonb_array_elements(p_products) x where x->'id'=l->'productId';
  if not found then raise exception 'Sale product unavailable' using errcode='22023';end if;
  q:=private.farmi_pricing_number(l->'qty');mult:=private.farmi_pricing_number(coalesce(l->'baseUnitsPerSale','1'));
  if q<1 or q<>trunc(q) or mult<1 or mult<>trunc(mult) or mult>1000000 then raise exception 'Invalid sale multiplier' using errcode='22023';end if;
  expected_price:=private.farmi_pricing_number(p->price_field);
  expected_cost:=private.farmi_pricing_number(p->'cost')*mult;
  if mult>1 then
   if p->'unitInventoryEnabled' is distinct from 'true'::jsonb then raise exception 'Presentation not enabled' using errcode='22023';end if;
   if (select count(*) from jsonb_array_elements(coalesce(p->'unitPresentations','[]')) x where x->'unitsPerPresentation'=to_jsonb(mult) and x->>'name'=l->>'unit')<>1 then raise exception 'Unknown or ambiguous sale presentation' using errcode='22023';end if;
   select x into opt from jsonb_array_elements(p->'unitPresentations') x where x->'unitsPerPresentation'=to_jsonb(mult) and x->>'name'=l->>'unit';
   expected_price:=private.farmi_pricing_number(opt->(case when wholesale then 'wholesalePrice' else 'retailPrice' end));
  end if;
  base_price:=private.farmi_pricing_number(l->'baseUnitPrice');unit_price:=private.farmi_pricing_number(l->'unitPrice');unit_cost:=private.farmi_pricing_number(l->'unitCost');
  disc:=private.farmi_pricing_number(l->'discountPercent');rate:=private.farmi_pricing_number(l->'taxPercent');
  net:=private.farmi_pricing_number(l->'revenue');discount:=private.farmi_pricing_number(l->'discountAmount');tax:=private.farmi_pricing_number(l->'taxAmount');gross:=private.farmi_pricing_number(l->'lineTotal');line_cost:=private.farmi_pricing_number(l->'cost');profit:=private.farmi_pricing_number(l->'profit');
  if expected_price<=0 or expected_cost<0 or base_price<0 or unit_price<0 or unit_cost<0 or net<0 or tax<0 or discount<0 or gross<0 or line_cost<0 or disc<0 or disc>100 or rate not in (0,15,18) then raise exception 'Invalid sale price, cost, discount or tax' using errcode='22023';end if;
  if abs(base_price-expected_price)>0.000001 or abs(unit_cost-expected_cost)>0.000001 then raise exception 'Sale price or cost differs from current catalog' using errcode='22023';end if;
  -- Do not silently interpret a tax-inclusive catalog as a tax-exclusive price.
  if p->'priceIncludesTax'='true'::jsonb then raise exception 'Tax-inclusive catalog pricing requires review' using errcode='22023';end if;
  if p->'taxEnabled'='true'::jsonb then
   if not standard then raise exception 'Taxable product requires standard invoice' using errcode='22023';end if;
   if coalesce(p->>'taxRate','') not in ('15','18') or rate is distinct from (p->>'taxRate')::numeric then raise exception 'Sale tax differs from catalog' using errcode='22023';end if;
  elsif p->'taxEnabled'='false'::jsonb and rate<>0 then raise exception 'Tax applied to catalog exempt product' using errcode='22023';
  end if;
  if not standard and rate<>0 then raise exception 'POS tax not implemented' using errcode='22023';end if;
  -- Match the existing client precision policy to one millionth for floating arithmetic.
  if abs(discount-base_price*q*disc/100)>0.000001 or abs(net-(base_price*q-discount))>0.000001 or abs(net-unit_price*q)>0.000001 or abs(tax-net*rate/100)>0.000001 or abs(gross-net-tax)>0.000001 or abs(line_cost-unit_cost*q)>0.000001 or abs(profit-net+line_cost)>0.000001 then raise exception 'Sale line pricing does not reconcile' using errcode='22023';end if;
  sum_gross:=sum_gross+gross;sum_cost:=sum_cost+line_cost;sum_profit:=sum_profit+profit;sum_tax:=sum_tax+tax;sum_discount:=sum_discount+discount;
 end loop;
 if abs(private.farmi_pricing_number(p_sale->'total')-sum_gross)>0.000001 or abs(private.farmi_pricing_number(p_sale->'cost')-sum_cost)>0.000001 or abs(private.farmi_pricing_number(p_sale->'profit')-sum_profit)>0.000001 or abs(private.farmi_pricing_number(p_sale->'taxTotal')-sum_tax)>0.000001 or abs(private.farmi_pricing_number(p_sale->'discountTotal')-sum_discount)>0.000001 then raise exception 'Sale pricing totals do not reconcile' using errcode='22023';end if;
end $$;
revoke all on function private.farmi_validate_sale_pricing(jsonb,jsonb) from public,anon,authenticated,service_role;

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
  select sum(case when l?'netAmount' or l?'taxAmount' then coalesce((l->>'netAmount')::numeric,0)+coalesce((l->>'taxAmount')::numeric,0) else (l->>'quantity')::numeric*(l->>'unitPrice')::numeric end) into calculated_amount from jsonb_array_elements(adjustment->'items') l;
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
  -- Older clients may only submit fully reconciled cash or unpaid-credit returns.
  if adjustment ?| array['debtReduction','cashRefund','refundPending'] then
   if adjusted_sale->>'payment'='Crédito' then
    if old_debt is null or coalesce((old_debt->>'creditNotes')::numeric,0)<>0 or coalesce((old_debt->>'debitNotes')::numeric,0)<>0 or (old_debt->>'paid')::numeric<0 or (old_debt->>'paid')::numeric>(old_debt->>'total')::numeric then raise exception 'Credit refund requires reconciled receivable' using errcode='22023';end if;
   elsif coalesce(adjusted_sale->>'payment','') not in ('Efectivo','Transferencia') or old_debt is not null then raise exception 'Unsupported refund method' using errcode='22023';end if;
  elsif (coalesce((adjustment->>'taxAmount')::numeric,0)>0 or adjusted_sale->>'payment' in ('Crédito','Transferencia')) and adjusted_sale->>'payment' is distinct from 'Efectivo' then
   if adjusted_sale->>'payment' is distinct from 'Crédito' or old_debt is null or coalesce((old_debt->>'creditNotes')::numeric,0)<>0 or coalesce((old_debt->>'debitNotes')::numeric,0)<>0 or (old_debt->>'total')::numeric-(old_debt->>'paid')::numeric<calculated_amount then raise exception 'Tax refund requires a supported payment and sufficient outstanding credit or explicit refund allocation' using errcode='22023';end if;
  end if;
  if old_debt is not null then
   debt_reduction:=least(calculated_amount,greatest(0,(old_debt->>'total')::numeric-(old_debt->>'paid')::numeric));
   select coalesce(jsonb_agg(case when d->'saleId'=adjustment->'saleId' and debt_reduction>0 then jsonb_set(d,'{total}',to_jsonb(greatest((d->>'paid')::numeric,(d->>'total')::numeric-debt_reduction))) else d end order by ord),'[]'::jsonb) into expected_receivables from jsonb_array_elements(expected_receivables) with ordinality x(d,ord);
  end if;
  if coalesce(p_patch->'receivables',personal_state->'receivables','[]'::jsonb) is distinct from expected_receivables then raise exception 'Refund receivable mismatch' using errcode='22023';end if;
  old_cash:=coalesce(personal_state->'cashMovements','[]'::jsonb);
  next_cash:=coalesce(p_patch->'cashMovements',old_cash);
  if lower(coalesce(adjusted_sale->>'payment','')) like '%efectivo%' then cash_refund:=greatest(0,calculated_amount-debt_reduction); end if;
  if adjustment ?| array['debtReduction','cashRefund','refundPending'] then
   if jsonb_typeof(adjustment->'debtReduction') is distinct from 'number' or jsonb_typeof(adjustment->'cashRefund') is distinct from 'number' or jsonb_typeof(adjustment->'refundPending') is distinct from 'number' or
      (adjustment->>'debtReduction')::numeric<>round(debt_reduction,2) or (adjustment->>'cashRefund')::numeric<>round(cash_refund,2) or (adjustment->>'refundPending')::numeric<>round(calculated_amount-debt_reduction-cash_refund,2) or (adjustment->>'refundPending')::numeric<0 then raise exception 'Refund allocation does not reconcile' using errcode='22023';end if;
  end if;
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
   perform private.farmi_validate_sale_pricing(current_products,new_sale);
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
