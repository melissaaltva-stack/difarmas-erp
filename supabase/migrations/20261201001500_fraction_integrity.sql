-- Reconcile the two structured fraction movements inside the locked inventory transaction.
create or replace function private.farmi_validate_fraction(p_patch jsonb,p_meta jsonb)
returns void language plpgsql set search_path='' as $$
declare inv jsonb; old_products jsonb; new_products jsonb; old_moves jsonb; new_moves jsonb; added jsonb; pairs jsonb;
 out_move jsonb; in_move jsonb; f jsonb; source_before jsonb; source_after jsonb; child_before jsonb; child_after jsonb;
 packs numeric; content numeric; per_child numeric; output_qty numeric; incoming_cost numeric; child_stock numeric; child_cost numeric; old_child_stock numeric; old_child_cost numeric; known numeric; matches int; expiry date;
begin
 if not (p_patch ?| array['products','inventoryMovements']) then return;end if;
 select state into inv from private.farmi_shared_inventory where singleton;
 old_products:=coalesce(inv->'products','[]');new_products:=coalesce(p_patch->'products',old_products);
 old_moves:=coalesce(inv->'inventoryMovements','[]');new_moves:=coalesce(p_patch->'inventoryMovements',old_moves);
 if jsonb_typeof(new_products) is distinct from 'array' or jsonb_typeof(new_moves) is distinct from 'array' then raise exception 'Invalid inventory arrays' using errcode='22023';end if;
 select coalesce(jsonb_agg(n),'[]') into added from jsonb_array_elements(new_moves) n where not old_moves @> jsonb_build_array(n);
 select coalesce(jsonb_agg(n),'[]') into pairs from jsonb_array_elements(added) n where n?'fraction' or coalesce(n->>'note','') like 'Fraccionamiento:%' or coalesce(n->>'note','') like 'Ingreso por fraccionamiento%';
 if exists(select 1 from jsonb_array_elements(old_products) o join jsonb_array_elements(new_products) n on n->'id'=o->'id'
 where o->'fractionParentId' is distinct from n->'fractionParentId' or o->'fractionUnitsPerPresentation' is distinct from n->'fractionUnitsPerPresentation'
 or o->'fractionBaseUnitName' is distinct from n->'fractionBaseUnitName' or o->'fractionPresentationName' is distinct from n->'fractionPresentationName'
 or (o?'fractionPackageUnits' and o->'fractionPackageUnits' is distinct from n->'fractionPackageUnits')) then raise exception 'Fraction identity or confirmed content cannot be changed' using errcode='22023';end if;
 if jsonb_array_length(pairs)=0 then
  if exists(select 1 from jsonb_array_elements(new_products) n where (n?'fractionParentId' and not exists(select 1 from jsonb_array_elements(old_products) o where o->'id'=n->'id')) or (n?'fractionPackageUnits' and not exists(select 1 from jsonb_array_elements(old_products) o where o->'id'=n->'id' and o?'fractionPackageUnits'))) then raise exception 'Fraction metadata requires paired conversion' using errcode='22023';end if;
  return;
 end if;
 if not private.farmi_has_module(p_meta,array['inventario']) then raise exception 'Fraction requires inventory permission' using errcode='42501';end if;
 if jsonb_array_length(pairs)<>2 or jsonb_array_length(added)<>2 or exists(select 1 from jsonb_array_elements(new_moves) m group by m->>'id' having count(*)>1) then raise exception 'Fraction requires exactly two distinct movements' using errcode='22023';end if;
 select m into out_move from jsonb_array_elements(pairs) m where m->'fraction'->>'role'='source';
 select m into in_move from jsonb_array_elements(pairs) m where m->'fraction'->>'role'='child';
 if out_move is null or in_move is null or jsonb_typeof(out_move->'id') is distinct from 'number' or jsonb_typeof(in_move->'id') is distinct from 'number' or out_move->'referenceId' is distinct from out_move->'id' or in_move->'referenceId' is distinct from out_move->'id' or out_move->>'type' is distinct from 'Ajuste' or in_move->>'type' is distinct from 'Ajuste' or ((out_move->'fraction')-'role') is distinct from ((in_move->'fraction')-'role') then raise exception 'Unlinked fraction movements' using errcode='22023';end if;
 f:=out_move->'fraction';
 if jsonb_typeof(f->'sourceId') is distinct from 'number' or jsonb_typeof(f->'childId') is distinct from 'number' or f->'sourceId'=f->'childId' or jsonb_typeof(f->'packages') is distinct from 'number' or jsonb_typeof(f->'unitsPerPackage') is distinct from 'number' or jsonb_typeof(f->'unitsPerPresentation') is distinct from 'number' or out_move->'productId' is distinct from f->'sourceId' or in_move->'productId' is distinct from f->'childId' then raise exception 'Invalid fraction identifiers' using errcode='22023';end if;
 packs:=(f->>'packages')::numeric;content:=(f->>'unitsPerPackage')::numeric;per_child:=(f->>'unitsPerPresentation')::numeric;
 if packs<1 or content<2 or content>1000000 or per_child<1 or per_child>=content or packs<>trunc(packs) or content<>trunc(content) or per_child<>trunc(per_child) or packs*content>9007199254740991 or mod(packs*content,per_child)<>0 then raise exception 'Invalid fraction quantities' using errcode='22023';end if;
 output_qty:=packs*content/per_child;
 select p into source_before from jsonb_array_elements(old_products) p where p->'id'=f->'sourceId';
 select p into source_after from jsonb_array_elements(new_products) p where p->'id'=f->'sourceId';
 select p into child_before from jsonb_array_elements(old_products) p where p->'id'=f->'childId';
 select p into child_after from jsonb_array_elements(new_products) p where p->'id'=f->'childId';
 if source_before is null or source_after is null or child_after is null or source_before->>'itemType'='Servicio' or coalesce(source_before->'unitInventoryEnabled','false')='true' or coalesce(child_after->'unitInventoryEnabled','false')='true' or coalesce(child_before->'unitInventoryEnabled','false')='true' or exists(select 1 from jsonb_array_elements(coalesce(inv->'fefoProductIds','[]')) i where i in (f->'sourceId',f->'childId')) or exists(select 1 from jsonb_array_elements(coalesce(inv->'inventoryLots','[]')) l where l->'productId' in (f->'sourceId',f->'childId')) then raise exception 'Fraction cannot bypass base-unit or lot control' using errcode='22023';end if;
 if coalesce(source_before->>'expiry','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Fraction requires recorded expiry' using errcode='22023';end if;
 begin expiry:=(source_before->>'expiry')::date;exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Invalid fraction expiry' using errcode='22023';end;
 if expiry<(clock_timestamp() at time zone 'America/Tegucigalpa')::date then raise exception 'Expired product cannot be fractioned' using errcode='22023';end if;
 known:=coalesce((source_before->>'fractionPackageUnits')::numeric,(source_before->>'fractionUnitsPerPresentation')::numeric);
 if known is null then
  select count(*),min((m[1])::numeric) into matches,known from regexp_matches(coalesce(source_before->>'presentation',''),'(?:^|[[:space:]])[x×][[:space:]]*([0-9]+)(?=[[:space:]]|$)','gi') m;
  if matches=0 then select count(*),min((m[1])::numeric) into matches,known from regexp_matches(coalesce(source_before->>'presentation',''),'(?:^|[[:space:]])([0-9]+)[[:space:]]*(?:tabletas?|cápsulas?|capsulas?|unidades?|blísteres|blisteres)\y','gi') m;end if;
  if matches<>1 then known:=null;end if;
 end if;
 if known is not null and known<>content then raise exception 'Package content differs from catalog' using errcode='22023';end if;
 if source_after->'fractionPackageUnits' is distinct from to_jsonb(content) or (source_before-array['stock','fractionPackageUnits']) is distinct from (source_after-array['stock','fractionPackageUnits']) or jsonb_typeof(source_before->'cost') is distinct from 'number' or (source_before->>'cost')::numeric<0 or (source_before->>'stock')::numeric<packs or source_after->'stock' is distinct from to_jsonb((source_before->>'stock')::numeric-packs) then raise exception 'Original package stock mismatch' using errcode='22023';end if;
 if child_after->'fractionParentId' is distinct from f->'sourceId' or child_after->'fractionUnitsPerPresentation' is distinct from to_jsonb(per_child) or nullif(btrim(child_after->>'fractionPresentationName'),'') is null or nullif(btrim(child_after->>'fractionBaseUnitName'),'') is null or coalesce(child_after->>'expiry','') is distinct from coalesce(source_before->>'expiry','') or coalesce(child_after->>'lot','') is distinct from coalesce(source_before->>'lot','') then raise exception 'Derived product identity mismatch' using errcode='22023';end if;
 if child_before is null then
  if child_after->'fractionPackageUnits' is distinct from to_jsonb(per_child) or child_after?'promotion' or coalesce(child_after->'additionalPrices','[]')<>'[]'::jsonb or coalesce(child_after->'costHistory','[]')<>'[]'::jsonb or child_after?'retailUnits' or child_after?'wholesaleUnits' or coalesce(child_after->'unitPresentations','[]')<>'[]'::jsonb or child_after->'minStock' is distinct from '0'::jsonb then raise exception 'Derived product inherited package-specific fields' using errcode='22023';end if;
  if nullif(btrim(child_after->>'code'),'') is null or exists(select 1 from jsonb_array_elements(old_products) p where lower(btrim(p->>'code'))=lower(btrim(child_after->>'code'))) then raise exception 'Duplicate derived code' using errcode='23505';end if;
 else
  if (child_after-array['stock','cost','retail','wholesale','name','presentation']) is distinct from (child_before-array['stock','cost','retail','wholesale','name','presentation']) then raise exception 'Fraction cannot rewrite existing derived product identity' using errcode='22023';end if;
 end if;
 old_child_stock:=coalesce((child_before->>'stock')::numeric,0);old_child_cost:=coalesce((child_before->>'cost')::numeric,0);
 if old_child_stock<0 or old_child_cost<0 then raise exception 'Invalid existing derived inventory' using errcode='22023';end if;
 child_stock:=old_child_stock+output_qty;incoming_cost:=(source_before->>'cost')::numeric/content*per_child;child_cost:=(old_child_stock*old_child_cost+output_qty*incoming_cost)/child_stock;
 if child_stock>9007199254740991 or child_after->'stock' is distinct from to_jsonb(child_stock) or jsonb_typeof(child_after->'cost') is distinct from 'number' or jsonb_typeof(child_after->'retail') is distinct from 'number' or jsonb_typeof(child_after->'wholesale') is distinct from 'number' or abs((child_after->>'cost')::numeric-child_cost)>0.000001 or abs((child_after->>'retail')::numeric-child_cost/0.6)>0.000001 or abs((child_after->>'wholesale')::numeric-child_cost/0.8)>0.000001 then raise exception 'Fraction value or margin mismatch' using errcode='22023';end if;
 if out_move->'quantity' is distinct from to_jsonb(packs) or out_move->'stockBefore' is distinct from source_before->'stock' or out_move->'stockAfter' is distinct from source_after->'stock' or out_move->'unitCost' is distinct from source_before->'cost' or in_move->'quantity' is distinct from to_jsonb(output_qty) or in_move->'stockBefore' is distinct from to_jsonb(old_child_stock) or in_move->'stockAfter' is distinct from child_after->'stock' or jsonb_typeof(in_move->'unitCost') is distinct from 'number' or abs((in_move->>'unitCost')::numeric-incoming_cost)>0.000001 then raise exception 'Fraction movement does not reconcile' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_products) o where not exists(select 1 from jsonb_array_elements(new_products) n where n->'id'=o->'id')) or exists(select 1 from jsonb_array_elements(new_products) n where n->'id' not in (f->'sourceId',f->'childId') and not old_products @> jsonb_build_array(n)) or exists(select 1 from jsonb_array_elements(old_products) o where o->'id' not in (f->'sourceId',f->'childId') and not new_products @> jsonb_build_array(o)) then raise exception 'Fraction cannot modify unrelated catalog records' using errcode='22023';end if;
end $$;
revoke all on function private.farmi_validate_fraction(jsonb,jsonb) from public,anon,authenticated;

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
 perform private.farmi_validate_fraction(p_patch,meta);
 perform private.farmi_validate_fefo(personal_state,p_patch,meta);
 perform private.farmi_validate_supplier_return(personal_state,p_patch,meta);
 perform private.farmi_validate_purchase(personal_state,p_patch,meta);
 perform private.farmi_validate_settlements(personal_state,p_patch);
 return private.farmi_shared_inventory_commit_core(p_inventory_revision,p_personal_revision,p_patch);
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;
