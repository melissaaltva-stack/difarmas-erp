-- Native full order receipt. All quantities, prices and tax rates are fixed by the saved order.
-- Two central validations inside ONE database transaction and exception subtransaction.
-- Existing FEFO products only; no partial receipt, price changes or discounts.
create function farmi_native_auth.purchase_order_receive(p_digest text,p_revision uuid,p_personal_revision timestamptz,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 p jsonb; p_id bigint; item jsonb; supplier jsonb; supplier_id bigint; supplier_name text; invoice text; method text; due text; due_date date; today date:=(clock_timestamp() at time zone 'UTC')::date;
 cst numeric; total_qty numeric:=0; qty numeric; expiry date; line jsonb; lot_code text; stamp text; lot_id text;
 before_stock numeric; after_stock numeric; average_cost numeric; total numeric:=0; product_total numeric; gross_unit numeric; discount_unit numeric; tax_rate numeric; line_gross numeric; line_discount numeric; line_tax numeric; gross_total numeric:=0; discount_total numeric:=0; net_total numeric:=0; tax_total numeric:=0; lot_count integer:=0;
 purchase_id bigint; next_id bigint; products jsonb; new_lots jsonb:='[]'; new_ledger jsonb:='[]'; new_history jsonb:='[]'; purchase jsonb; new_movements jsonb:='[]'; product_results jsonb:='[]'; patch jsonb; prev_claims text; result jsonb;
 order_id uuid; doc jsonb; ordered jsonb; provided jsonb; normalized jsonb:='[]'; order_rows jsonb; prepared jsonb; prepared_rows jsonb; received jsonb:='[]'; invoice_day date; invoice_day_text text; prepared_result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>12000 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('orderId','invoiceNumber','invoiceDate','dueDate','items')) or jsonb_typeof(p_fields->'orderId') is distinct from 'string' or jsonb_typeof(p_fields->'invoiceNumber') is distinct from 'string' or jsonb_typeof(p_fields->'invoiceDate') is distinct from 'string' or jsonb_typeof(p_fields->'dueDate') is distinct from 'string' or jsonb_typeof(p_fields->'items') is distinct from 'array' then return '{"invalid":true}';end if;
 if (p_fields->>'orderId') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then return '{"invalid":true}';end if;
 order_id:=(p_fields->>'orderId')::uuid;invoice:=btrim(p_fields->>'invoiceNumber');due:=p_fields->>'dueDate';invoice_day_text:=p_fields->>'invoiceDate';
 if char_length(invoice) not between 1 and 100 or invoice_day_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or jsonb_array_length(p_fields->'items') not between 1 and 20 then return '{"invalid":true}';end if;
 begin invoice_day:=invoice_day_text::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
 if invoice_day>today then return '{"invalid":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 if inv.revision is distinct from p_revision then return '{"conflict":true}';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid for update;
 if own.updated_at is distinct from p_personal_revision then return '{"conflict":true}';end if;
 order_rows:=coalesce(own.state->'purchaseLogistics','[]');
 select x into doc from jsonb_array_elements(order_rows) x where x->>'id'=order_id::text;
 if doc is null then return '{"missing":true}';end if;
 if doc->'nativeOrderVersion' is distinct from '1'::jsonb or doc#>>'{procurement,kind}' is distinct from 'orden' or doc->>'status' is distinct from 'Confirmada' or jsonb_array_length(coalesce(doc->'receivedItems','[]'))<>0 or coalesce((doc->>'purchaseRegistered')::boolean,false) or doc->'purchaseId' is not null or nullif(doc->>'receivedAt','') is not null then return '{"notEligible":true}';end if;
 if jsonb_typeof(doc->'items') is distinct from 'array' or jsonb_array_length(doc->'items') not between 1 and 20 or jsonb_array_length(doc->'items')<>jsonb_array_length(p_fields->'items') then return '{"quantityMismatch":true}';end if;
 method:=doc->>'paymentMethod';supplier_id:=(doc->>'supplierId')::bigint;
 if method is null or method not in ('Efectivo','Transferencia','Crédito') then return '{"invalid":true}';end if;
 if method='Crédito' then
  if due !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true}';end if;
  begin due_date:=due::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
  if due_date<invoice_day then return '{"invalid":true}';end if;
 elsif due<>'' then return '{"invalid":true}';end if;
 for provided in select value from jsonb_array_elements(p_fields->'items') loop
  if jsonb_typeof(provided) is distinct from 'object' then return '{"invalid":true}';end if;
  if exists(select 1 from jsonb_object_keys(provided) k where k not in ('productId','lots')) or jsonb_typeof(provided->'productId') is distinct from 'number' or jsonb_typeof(provided->'lots') is distinct from 'array' then return '{"invalid":true}';end if;
  select x into ordered from jsonb_array_elements(doc->'items') x where x->'id'=provided->'productId';
  if ordered is null then return '{"quantityMismatch":true}';end if;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('productId',provided->'productId','unitCost',ordered->'unitCost','discountPerUnit',0,'purchaseTaxRate',ordered->'purchaseTaxRate','lots',provided->'lots'));
 end loop;
 p_fields:=jsonb_build_object('items',normalized);
 for item in select value from jsonb_array_elements(p_fields->'items') loop
  if jsonb_typeof(item) is distinct from 'object' then return '{"invalid":true}';end if;
  if exists(select 1 from jsonb_object_keys(item) k where k not in ('productId','unitCost','discountPerUnit','purchaseTaxRate','lots')) or jsonb_typeof(item->'productId') is distinct from 'number' or jsonb_typeof(item->'unitCost') is distinct from 'number' or jsonb_typeof(item->'discountPerUnit') is distinct from 'number' or jsonb_typeof(item->'purchaseTaxRate') is distinct from 'number' or jsonb_typeof(item->'lots') is distinct from 'array' then return '{"invalid":true}';end if;
  if (item->>'productId')::numeric not between 1 and 9007199254740991 or (item->>'productId')::numeric<>trunc((item->>'productId')::numeric) then return '{"invalid":true}';end if;
  gross_unit:=(item->>'unitCost')::numeric;discount_unit:=(item->>'discountPerUnit')::numeric;tax_rate:=(item->>'purchaseTaxRate')::numeric;
  if gross_unit<=0 or gross_unit>100000000 or gross_unit<>round(gross_unit,2) or discount_unit<0 or discount_unit>=gross_unit or discount_unit<>round(discount_unit,2) or tax_rate not in (0,15,18) or jsonb_array_length(item->'lots') not between 1 and 5 then return '{"invalid":true}';end if;
  cst:=gross_unit-discount_unit;
  lot_count:=lot_count+jsonb_array_length(item->'lots');total_qty:=0;
 for line in select value from jsonb_array_elements(item->'lots') loop
  if jsonb_typeof(line) is distinct from 'object' then return '{"invalid":true}';end if;
  if exists(select 1 from jsonb_object_keys(line) k where k not in ('lotCode','expiry','quantity')) or jsonb_typeof(line->'lotCode') is distinct from 'string' or jsonb_typeof(line->'expiry') is distinct from 'string' or jsonb_typeof(line->'quantity') is distinct from 'number' then return '{"invalid":true}';end if;
  qty:=(line->>'quantity')::numeric;lot_code:=btrim(line->>'lotCode');
  if qty<1 or qty>100000000 or qty<>trunc(qty) or char_length(lot_code) not between 1 and 80 or (line->>'expiry') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true}';end if;
  begin expiry:=(line->>'expiry')::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
  if expiry<(today+interval '6 months')::date then return '{"shortExpiry":true}';end if;
  total_qty:=total_qty+qty;
 end loop;
 if exists(select 1 from jsonb_array_elements(item->'lots') x group by lower(btrim(x->>'lotCode')),x->>'expiry' having count(*)>1) then return '{"duplicateLot":true}';end if;
  select x into ordered from jsonb_array_elements(doc->'items') x where x->'id'=item->'productId';
  if total_qty is distinct from (ordered->>'qty')::numeric or ordered->'baseUnitsPerPurchase' is distinct from '1'::jsonb then return '{"quantityMismatch":true}';end if;
  line_gross:=total_qty*gross_unit;line_discount:=total_qty*discount_unit;product_total:=total_qty*cst;
  line_tax:=round(product_total*tax_rate/100,2);
  gross_total:=gross_total+line_gross;discount_total:=discount_total+line_discount;net_total:=net_total+product_total;tax_total:=tax_total+line_tax;
  total:=total+product_total+line_tax;
 end loop;
 if lot_count>40 or total>1000000000000 or total is distinct from (doc->>'total')::numeric then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_array_elements(p_fields->'items') x group by x->'productId' having count(*)>1) then return '{"duplicateProduct":true}';end if;
 select x into supplier from jsonb_array_elements(coalesce(own.state->'suppliers','[]')) x where x->'id'=to_jsonb(supplier_id) and x->'active'='true'::jsonb;
 if supplier is null then return '{"supplierMissing":true}';end if;
 supplier_name:=btrim(supplier->>'name');
 if nullif(supplier_name,'') is null or supplier_name is distinct from doc->>'supplier' then return '{"supplierMissing":true}';end if;
 if exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'purchases','[]')) x where lower(btrim(x->>'invoiceNumber'))=lower(invoice) and (lower(btrim(x->>'supplier'))=lower(supplier_name) or (w.user_id=(u->>'id')::uuid and x->'supplierId'=to_jsonb(supplier_id)))) then return '{"duplicate":true}';end if;
 stamp:=clock_timestamp()::text;
 select greatest(coalesce(max((x->>'id')::bigint),0),floor(extract(epoch from clock_timestamp())*1000)::bigint)+1 into purchase_id from jsonb_array_elements(coalesce(own.state->'purchases','[]')||coalesce(own.state->'purchaseCostHistory','[]')||coalesce(own.state->'payables','[]')||coalesce(inv.state->'inventoryMovements','[]')) x;
 if purchase_id>9007199254740890 then return '{"invalid":true}';end if;
 next_id:=purchase_id+1;
 products:=inv.state->'products';
 for item in select value from jsonb_array_elements(p_fields->'items') loop
  p_id:=(item->>'productId')::bigint;gross_unit:=(item->>'unitCost')::numeric;discount_unit:=(item->>'discountPerUnit')::numeric;tax_rate:=(item->>'purchaseTaxRate')::numeric;cst:=gross_unit-discount_unit;
  select sum((x->>'quantity')::numeric) into total_qty from jsonb_array_elements(item->'lots') x;
  product_total:=total_qty*cst;line_gross:=total_qty*gross_unit;line_discount:=total_qty*discount_unit;line_tax:=round(product_total*tax_rate/100,2);
 select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(p_id);
 if p is null then return '{"missing":true}';end if;
 if nullif(p->>'archivedAt','') is not null or coalesce(p->>'itemType','Producto')<>'Producto' or p?'fractionParentId' or p->'unitInventoryEnabled'='true'::jsonb or p->'priceIncludesTax'='true'::jsonb or not coalesce(inv.state->'fefoProductIds','[]') @> jsonb_build_array(p_id) then return '{"notEligible":true}';end if;
 if jsonb_typeof(p->'cost') is distinct from 'number' or jsonb_typeof(p->'stock') is distinct from 'number' then return '{"invalid":true}';end if;
 before_stock:=(p->>'stock')::numeric;
 if before_stock<0 or (p->>'cost')::numeric<0 or before_stock is distinct from (select coalesce(sum((x->>'quantityRemaining')::numeric),0) from jsonb_array_elements(inv.state->'inventoryLots') x where x->'productId'=to_jsonb(p_id)) then return '{"unreconciled":true}';end if;
 after_stock:=before_stock+total_qty;
 if after_stock>9007199254740991 then return '{"invalid":true}';end if;
 average_cost:=round((before_stock*(p->>'cost')::numeric+product_total)/after_stock,2);
 for line in select value from jsonb_array_elements(item->'lots') loop
  qty:=(line->>'quantity')::numeric;lot_code:=btrim(line->>'lotCode');expiry:=(line->>'expiry')::date;lot_id:=gen_random_uuid()::text;
  new_lots:=new_lots||jsonb_build_array(jsonb_build_object('id',lot_id,'productId',p_id,'lotCode',lot_code,'expiry',expiry::text,'receivedAt',stamp,'supplier',supplier_name,'unitCost',cst,'quantityReceived',qty,'quantityRemaining',qty,'sourceReference',purchase_id::text,'opening',false));
  new_ledger:=new_ledger||jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'lotId',lot_id,'productId',p_id,'productName',p->>'name','lotCode',lot_code,'expiry',expiry::text,'type','Compra','quantity',qty,'stockBefore',0,'stockAfter',qty,'unitCost',cst,'reference',purchase_id::text,'date',stamp,'note','Recepción de orden'));
  select x into ordered from jsonb_array_elements(doc->'items') x where x->'id'=to_jsonb(p_id);
  received:=received||jsonb_build_array(ordered||jsonb_build_object('qty',qty,'unitCost',cst,'lot',lot_code,'expiry',expiry::text));
  new_history:=new_history||jsonb_build_array(jsonb_build_object('id',next_id,'purchaseId',purchase_id,'productId',p_id,'productCode',p->>'code','productName',p->>'name','supplier',supplier_name,'unitCost',cst,'quantity',qty,'date',stamp,'grossUnitCost',gross_unit,'discountPerUnit',discount_unit,'purchaseTaxRate',tax_rate));next_id:=next_id+1;
 end loop;
 new_movements:=new_movements||jsonb_build_array(jsonb_build_object('id',next_id,'productId',p_id,'productName',p->>'name','type','Compra','quantity',total_qty,'stockBefore',before_stock,'stockAfter',after_stock,'unitCost',cst,'referenceId',purchase_id,'date',stamp));next_id:=next_id+1;
 select jsonb_agg(case when x->'id'=to_jsonb(p_id) then x||jsonb_build_object('stock',after_stock,'cost',average_cost) else x end order by ord) into products from jsonb_array_elements(products) with ordinality t(x,ord);
  product_results:=product_results||jsonb_build_array(jsonb_build_object('productId',p_id,'stock',after_stock,'averageCost',average_cost,'quantity',total_qty,'grossUnitCost',gross_unit,'discountPerUnit',discount_unit,'unitCost',cst,'purchaseTaxRate',tax_rate,'grossSubtotal',line_gross,'discountTotal',line_discount,'subtotal',product_total,'taxTotal',line_tax,'total',product_total+line_tax));
 end loop;
 purchase:=jsonb_build_object('id',purchase_id,'supplierId',supplier_id,'supplier',supplier_name,'total',total,'paymentMethod',method,'date',stamp,'invoiceNumber',invoice,'invoiceDate',invoice_day::text,'dueDate',due,'paymentTerms',case when method='Crédito' then 'Crédito' else 'Contado' end,'notes','Recepción completa de orden','purchaseOrderId',order_id,'grossSubtotal',gross_total,'discountTotal',discount_total,'subtotal',net_total,'taxTotal',tax_total,'pricedItems',product_results);
 patch:=jsonb_build_object('products',products,'inventoryLots',inv.state->'inventoryLots'||new_lots,'lotKardex',coalesce(inv.state->'lotKardex','[]')||new_ledger,'inventoryMovements',coalesce(inv.state->'inventoryMovements','[]')||new_movements,'purchases',coalesce(own.state->'purchases','[]')||jsonb_build_array(purchase),'purchaseCostHistory',coalesce(own.state->'purchaseCostHistory','[]')||new_history);
 if method='Crédito' then
  patch:=patch||jsonb_build_object('payables',coalesce(own.state->'payables','[]')||jsonb_build_array(jsonb_build_object('id',next_id+1,'purchaseId',purchase_id,'supplier',supplier_name,'total',total,'paid',0,'dueDate',due,'date',stamp,'invoiceNumber',invoice)));
 end if;
 -- Preserve the original order; prepare invoice fields, then record the actual receipt.
 prepared:=doc||jsonb_build_object('invoiceNumber',invoice,'invoiceDate',invoice_day::text,'dueDate',due);
 select jsonb_agg(case when x->>'id'=order_id::text then prepared else x end order by ord) into prepared_rows from jsonb_array_elements(order_rows) with ordinality t(x,ord);
 select jsonb_agg(case when x->>'id'=order_id::text then prepared||jsonb_build_object('purchaseId',purchase_id,'purchaseRegistered',true,'receivedItems',received,'status','Recibida','receivedAt',stamp) else x end order by ord) into order_rows from jsonb_array_elements(prepared_rows) with ordinality t(x,ord);
 patch:=patch||jsonb_build_object('purchaseLogistics',order_rows);
 prev_claims:=current_setting('request.jwt.claims',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin
  prepared_result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('purchaseLogistics',prepared_rows));
  result:=public.farmi_shared_inventory_commit((prepared_result->>'inventory_revision')::uuid,(prepared_result->>'personal_revision')::timestamptz,patch);
 exception when serialization_failure then
  perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';
 end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',purchase_id,'orderId',order_id,'status','Recibida','products',product_results,'grossSubtotal',gross_total,'discountTotal',discount_total,'subtotal',net_total,'taxTotal',tax_total,'total',total,'revision',result->'inventory_revision','personalRevision',result->'personal_revision');
end $$;
revoke all on function farmi_native_auth.purchase_order_receive(text,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_order_receive(text,uuid,timestamptz,jsonb) to farmi_native_auth_gateway;
