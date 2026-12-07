CREATE TABLE private.farmi_catalog_image_assets (
 product_id text NOT NULL, content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 image_source text NOT NULL, PRIMARY KEY(product_id,content_hash)
);
ALTER TABLE private.farmi_catalog_image_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.farmi_catalog_image_assets FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.farmi_resolve_product_image(p jsonb) RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN p->>'imageUrl' LIKE 'farmi-image:v1:%'
 THEN (SELECT a.image_source FROM private.farmi_catalog_image_assets a WHERE a.product_id=p->>'id' AND a.content_hash=split_part(p->>'imageUrl',':',3))
 ELSE p->>'imageUrl' END
$$;
CREATE FUNCTION private.farmi_expand_inventory_images(p_state jsonb) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN jsonb_typeof(p_state->'products')='array' THEN jsonb_set(p_state,'{products}',coalesce((
 SELECT jsonb_agg(CASE WHEN a.image_source IS NOT NULL THEN jsonb_set(p,'{imageUrl}',to_jsonb(a.image_source)) ELSE p END ORDER BY ord)
 FROM jsonb_array_elements(p_state->'products') WITH ORDINALITY t(p,ord)
 LEFT JOIN private.farmi_catalog_image_assets a ON p->>'imageUrl' LIKE 'farmi-image:v1:%' AND a.product_id=p->>'id' AND a.content_hash=split_part(p->>'imageUrl',':',3)
 ),'[]'::jsonb)) ELSE p_state END
$$;
CREATE FUNCTION private.farmi_pack_catalog_images(p_products jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' SET work_mem TO '16MB' AS $$
DECLARE packed jsonb;
BEGIN
 IF jsonb_typeof(p_products) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid product array' USING ERRCODE='22023';END IF;
 INSERT INTO private.farmi_catalog_image_assets(product_id,content_hash,image_source)
 SELECT DISTINCT p->>'id',encode(extensions.digest(convert_to(p->>'imageUrl','UTF8'),'sha256'),'hex'),p->>'imageUrl'
 FROM jsonb_array_elements(p_products) p
 WHERE jsonb_typeof(p->'id')='number' AND jsonb_typeof(p->'imageUrl')='string' AND p->>'imageUrl' LIKE 'data:image/%'
 ON CONFLICT DO NOTHING;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_products) p WHERE p->>'imageUrl' LIKE 'farmi-image:v1:%' AND NOT EXISTS(
 SELECT 1 FROM private.farmi_catalog_image_assets a WHERE a.product_id=p->>'id' AND a.content_hash=split_part(p->>'imageUrl',':',3) AND p->>'imageUrl'='farmi-image:v1:'||a.content_hash))
 THEN RAISE EXCEPTION 'Invalid or missing image reference' USING ERRCODE='22023';END IF;
 SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(p->'id')='number' AND jsonb_typeof(p->'imageUrl')='string' AND p->>'imageUrl' LIKE 'data:image/%'
 THEN jsonb_set(p,'{imageUrl}',to_jsonb('farmi-image:v1:'||encode(extensions.digest(convert_to(p->>'imageUrl','UTF8'),'sha256'),'hex'))) ELSE p END ORDER BY ord),'[]'::jsonb)
 INTO packed FROM jsonb_array_elements(p_products) WITH ORDINALITY t(p,ord);
 RETURN packed;
END $$;
REVOKE ALL ON FUNCTION private.farmi_resolve_product_image(jsonb),private.farmi_expand_inventory_images(jsonb),private.farmi_pack_catalog_images(jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.farmi_shared_inventory_read()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare meta jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
begin
 meta:=private.farmi_current_erp_access();
 -- Only these roles need the common product catalog. A restricted custom role with
 -- no relevant module is denied the pilot rather than silently receiving stock.
 if meta->>'farmi_role'<>'Solo lectura' and not private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) then
  raise exception 'Inventory read permission required' using errcode='42501';
 end if;
 select * into inv from private.farmi_shared_inventory where singleton;
 if not found then raise exception 'Shared inventory not initialized' using errcode='55000'; end if;
 select * into own from public.erp_state where user_id=auth.uid();
 return jsonb_build_object('state',coalesce(own.state,'{}'::jsonb)||private.farmi_expand_inventory_images(inv.state),
   'inventory_revision',inv.revision,'personal_revision',own.updated_at);
end; $function$
;
CREATE OR REPLACE FUNCTION public.farmi_shared_inventory_commit(p_inventory_revision uuid, p_personal_revision timestamp with time zone, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '25s'
 SET work_mem TO '16MB'
AS $function$
declare meta jsonb; current_rev uuid; old_sales jsonb; own_rev timestamptz; new_sale jsonb; old_sale jsonb; candidate jsonb; kind text; additions int; changes int; sale_delta jsonb; previous_sale jsonb; current_products jsonb; next_products jsonb; personal_state jsonb; reserved_order jsonb; converted_order jsonb; matched_orders int; line_total numeric; line_cost numeric; old_adjustments jsonb; adjustment jsonb; adjusted_sale jsonb; adjustment_count int; prior_amount numeric; calculated_amount numeric; expected_receivables jsonb; old_cash jsonb; next_cash jsonb; debt_reduction numeric:=0; cash_refund numeric:=0; old_debt jsonb; cash_entry jsonb;
begin
 meta:=private.farmi_current_erp_access();
 -- The shared lock serializes candidate verification and invoice registry insertion.
 select revision,state->'products' into current_rev,current_products from private.farmi_shared_inventory where singleton for update;
 if not found or current_rev is distinct from p_inventory_revision then raise exception 'Inventory revision conflict' using errcode='40001';end if;
 select updated_at,coalesce(state->'sales','[]'::jsonb),state into own_rev,old_sales,personal_state from public.erp_state where user_id=auth.uid() for update;
 if own_rev is distinct from p_personal_revision then raise exception 'Personal revision conflict' using errcode='40001';end if;
 if p_patch?'products' then p_patch:=jsonb_set(p_patch,'{products}',private.farmi_pack_catalog_images(p_patch->'products'));end if;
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
  if exists(with before_rows as materialized (select p->'id' id,p-'stock' metadata from jsonb_array_elements(current_products) p), after_rows as materialized (select n->'id' id,n-'stock' metadata from jsonb_array_elements(next_products) n) select 1 from before_rows b left join after_rows a on a.id=b.id where a.id is null or a.metadata is distinct from b.metadata) then raise exception 'Return cannot modify catalog' using errcode='42501';end if;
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
   if exists(with before_rows as materialized (select p->'id' id,p-'stock' metadata from jsonb_array_elements(current_products) p), after_rows as materialized (select n->'id' id,n-'stock' metadata from jsonb_array_elements(next_products) n) select 1 from before_rows b left join after_rows a on a.id=b.id where a.id is null or a.metadata is distinct from b.metadata) then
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
end $function$
;
CREATE OR REPLACE FUNCTION public.farmi_public_store_image(p_product_id text, p_version text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '5s'
AS $function$
 select photo from (
 select private.farmi_store_raster_photo(private.farmi_resolve_product_image(p)) photo
 from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p
 join private.farmi_store_publication a on a.product_id=p->>'id'
 cross join private.farmi_store_settings s
 where i.singleton and s.singleton and s.enabled and p->>'id'=p_product_id
 and p_product_id ~ '^[0-9]{1,16}$' and p_version ~ '^[a-f0-9]{32}$'
 and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio' and a.manually_confirmed
 ) approved where md5(photo)=p_version limit 1
$function$
;
CREATE OR REPLACE FUNCTION public.farmi_public_store_catalog()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '5s'
AS $function$
 select jsonb_build_object('enabled',s.enabled,'products',case when not s.enabled then '[]'::jsonb else coalesce((
 select jsonb_agg(jsonb_build_object('id',p->>'id','name',left(p->>'name',180),'category',left(coalesce(p->>'category','Otros'),100),'description',left(coalesce(p->>'presentation',''),180),'price',case when jsonb_typeof(p->'retail')='number' and (p->>'retail')::numeric>0 then round((p->>'retail')::numeric,2) else null end,'wholesaleOffer',case when s.wholesale_enabled and a.wholesale_min_qty is not null and jsonb_typeof(p->'wholesale')='number' and jsonb_typeof(p->'retail')='number' and (p->>'wholesale')::numeric>0 and round((p->>'wholesale')::numeric,2)>0 and (p->>'wholesale')::numeric<(p->>'retail')::numeric then jsonb_build_object('price',round((p->>'wholesale')::numeric,2),'minQty',a.wholesale_min_qty) else null end,'promotionOffer',case when s.promotions_enabled and a.promotion_version=private.farmi_store_promotion_version(p) then private.farmi_store_promotion_offer(p,(now() at time zone 'America/Tegucigalpa')::date,true) else null end,'imageVersion',md5(private.farmi_store_raster_photo(private.farmi_resolve_product_image(p))),'available',case when jsonb_typeof(p->'stock')='number' then (p->>'stock')::numeric>0 else false end) order by p->>'name',p->>'id')
 from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p join private.farmi_store_publication a on a.product_id=p->>'id'
 where i.singleton and a.manually_confirmed and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'
 ),'[]'::jsonb) end)
 from private.farmi_store_settings s where s.singleton
$function$
;
CREATE OR REPLACE FUNCTION private.farmi_store_sanitary_version(p jsonb)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select md5(jsonb_build_array(p->'id',p->'name',p->'code',p->'category',p->'presentation',p->'laboratory',p->'itemType',p->'activeIngredients',p->'activeIngredientDetails',p->'unitPresentations',md5(coalesce(private.farmi_resolve_product_image(p),'')))::text)
$function$
;
CREATE OR REPLACE FUNCTION private.farmi_make_backup(p_kind text, p_actor uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '120s'
AS $function$
declare v_payload jsonb; v_bytes bigint; v_total bigint; v_id uuid;
begin
 if p_kind not in ('automatic','manual') or (p_kind='manual' and p_actor is null) then raise exception 'Invalid backup type';end if;
 if not pg_try_advisory_xact_lock(823041,1) then raise exception 'Ya se está creando un respaldo. Intenta más tarde.' using errcode='55P03';end if;
 if p_kind='manual' and exists(select 1 from private.farmi_backups where kind='manual' and created_at>now()-interval '5 minutes') then
 raise exception 'Espera cinco minutos entre respaldos manuales' using errcode='55000';end if;
 -- All data reads share one statement snapshot. Authentication secrets and tokens are intentionally excluded.
 select jsonb_build_object(
 'format','farmi-logical-backup-v1','createdAt',now(),
 'erp_state',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.erp_state t),
 'shared_inventory',(select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('state',private.farmi_expand_inventory_images(t.state))),'[]') from private.farmi_shared_inventory t),
 'account_workspaces',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.farmi_account_workspaces t),
 'invoice_registry',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_invoice_registry t),
 'inventory_audit',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_inventory_audit t),
 'commercial_audit',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_commercial_audit t),
 'collection_receipts',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_company_collection_receipts t),
 'hr_employees',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_employees t),
 'hr_attendance',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_attendance t),
 'hr_leave_requests',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_leave_requests t),
 'account_roles',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'role',u.raw_app_meta_data->'farmi_role','active',u.raw_app_meta_data->'farmi_active','permissions',u.raw_app_meta_data->'farmi_permissions')),'[]') from auth.users u where u.raw_app_meta_data?'farmi_role')
 ) into v_payload;
 v_bytes:=pg_column_size(v_payload);
 delete from private.farmi_backups where expires_at<=now();
 select coalesce(sum(bytes),0) into v_total from private.farmi_backups;
 if v_total+v_bytes>314572800 or pg_database_size(current_database())+v_bytes>419430400 then
 raise exception 'Límite preventivo de almacenamiento alcanzado. Descarga los respaldos y configura almacenamiento independiente.' using errcode='54000';end if;
 insert into private.farmi_backups(kind,created_by,expires_at,bytes,checksum,payload)
 values(p_kind,p_actor,now()+case when p_kind='automatic' then interval '7 days' else interval '30 days' end,v_bytes,encode(extensions.digest(convert_to(v_payload::text,'UTF8'),'sha256'),'hex'),v_payload) returning id into v_id;
 if p_actor is not null then insert into private.farmi_backup_access_log(backup_id,actor_id,action) values(v_id,p_actor,'create');end if;
 return v_id;
end $function$
;
DO $migration$
DECLARE old_state jsonb; compact_state jsonb; expanded jsonb;
BEGIN
 SELECT state INTO old_state FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
 IF NOT FOUND THEN RETURN;END IF;
 compact_state:=jsonb_set(old_state,'{products}',private.farmi_pack_catalog_images(old_state->'products'));
 expanded:=private.farmi_expand_inventory_images(compact_state);
 IF expanded IS DISTINCT FROM old_state THEN RAISE EXCEPTION 'Image migration roundtrip mismatch';END IF;
 IF compact_state IS DISTINCT FROM old_state THEN
 UPDATE private.farmi_shared_inventory SET state=compact_state,revision=gen_random_uuid(),updated_at=clock_timestamp() WHERE singleton;
 END IF;
END $migration$;
