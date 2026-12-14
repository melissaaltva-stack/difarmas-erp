-- Native-only migration: permit FEFO activation by an actual first direct receipt.
-- No session flag or client-provided bypass; prove eligibility and exact receipt linkage.
create function private.farmi_native_first_receipt_ok(p_inv jsonb,p_old jsonb,p_patch jsonb,p_meta jsonb,p_id jsonb)
returns boolean language plpgsql stable set search_path='' as $$
declare p jsonb; next_p jsonb; purchases jsonb; history jsonb; lots jsonb; moves jsonb; doc jsonb; ref text; q numeric;
begin
 if not private.farmi_has_module(p_meta,array['compras']) or not private.farmi_has_module(p_meta,array['inventario']) then return false;end if;
 if not coalesce(p_patch->'fefoProductIds','[]') @> jsonb_build_array(p_id) or coalesce(p_inv->'fefoProductIds','[]') @> jsonb_build_array(p_id) then return false;end if;
 select x into p from jsonb_array_elements(coalesce(p_inv->'products','[]')) x where x->'id'=p_id;
 select x into next_p from jsonb_array_elements(coalesce(p_patch->'products','[]')) x where x->'id'=p_id;
 if p is null or next_p is null or p->'stock' is distinct from '0'::jsonb or nullif(p->>'archivedAt','') is not null or coalesce(p->>'itemType','Producto')<>'Producto' or p?'fractionParentId' or p->'unitInventoryEnabled'='true'::jsonb or p->'priceIncludesTax'='true'::jsonb then return false;end if;
 if private.farmi_product_has_history(p_inv,p_id) or exists(select 1 from public.erp_state w where private.farmi_product_has_history(w.state,p_id)) then return false;end if;
 if coalesce(p_patch->'purchaseLogistics',p_old->'purchaseLogistics','[]') is distinct from coalesce(p_old->'purchaseLogistics','[]') then return false;end if;
 select coalesce(jsonb_agg(x),'[]') into purchases from jsonb_array_elements(coalesce(p_patch->'purchases','[]')) x where not coalesce(p_old->'purchases','[]') @> jsonb_build_array(x);
 if jsonb_array_length(purchases)<>1 then return false;end if;
 doc:=purchases->0;ref:=doc->>'id';
 if jsonb_typeof(doc->'id') is distinct from 'number' or nullif(btrim(doc->>'invoiceNumber'),'') is null or nullif(btrim(doc->>'supplier'),'') is null then return false;end if;
 select coalesce(jsonb_agg(x),'[]') into lots from jsonb_array_elements(coalesce(p_patch->'inventoryLots','[]')) x where x->'productId'=p_id;
 select coalesce(jsonb_agg(x),'[]') into history from jsonb_array_elements(coalesce(p_patch->'purchaseCostHistory','[]')) x where x->'productId'=p_id and not coalesce(p_old->'purchaseCostHistory','[]') @> jsonb_build_array(x);
 select coalesce(jsonb_agg(x),'[]') into moves from jsonb_array_elements(coalesce(p_patch->'lotKardex','[]')) x where x->'productId'=p_id and not coalesce(p_inv->'lotKardex','[]') @> jsonb_build_array(x);
 if jsonb_array_length(lots)=0 or jsonb_array_length(history)=0 or jsonb_array_length(lots)<>jsonb_array_length(moves) then return false;end if;
 if exists(select 1 from jsonb_array_elements(lots) l where l->'opening' is distinct from 'false'::jsonb or l->>'sourceReference' is distinct from ref or l->>'supplier' is distinct from doc->>'supplier' or (l->>'expiry')::date<(clock_timestamp() at time zone 'UTC')::date or l->'quantityRemaining' is distinct from l->'quantityReceived' or jsonb_typeof(l->'quantityReceived') is distinct from 'number' or (l->>'quantityReceived')::numeric<=0 or not exists(select 1 from jsonb_array_elements(moves) m where m->'lotId'=l->'id' and m->>'type'='Compra' and m->>'reference'=ref and m->'stockBefore'='0'::jsonb and m->'quantity'=l->'quantityReceived' and m->'stockAfter'=l->'quantityReceived' and m->'unitCost'=l->'unitCost')) then return false;end if;
 if exists(select 1 from jsonb_array_elements(history) h where h->'purchaseId' is distinct from doc->'id' or h->>'supplier' is distinct from doc->>'supplier') then return false;end if;
 if exists(with l as (select (x->>'unitCost')::numeric c,sum((x->>'quantityReceived')::numeric) q from jsonb_array_elements(lots) x group by 1), h as (select (x->>'unitCost')::numeric c,sum((x->>'quantity')::numeric) q from jsonb_array_elements(history) x group by 1) select 1 from l full join h using(c) where l.q is distinct from h.q) then return false;end if;
 select sum((x->>'quantityReceived')::numeric) into q from jsonb_array_elements(lots) x;
 return coalesce(next_p->'stock'=to_jsonb(q),false);
end $$;
revoke all on function private.farmi_native_first_receipt_ok(jsonb,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
-- Exact anchors in the already installed local FEFO function. Preserve every other rule.
do $migration$
declare definition text:=pg_get_functiondef('private.farmi_validate_fefo(jsonb,jsonb,jsonb)'::regprocedure);
 old_lot constant text:=$a$not old_active @> jsonb_build_array(lot_row->'productId') or (coalesce(p_patch->'purchaseLogistics',p_old->'purchaseLogistics','[]')$a$;
 new_lot constant text:=$a$(not old_active @> jsonb_build_array(lot_row->'productId') and not private.farmi_native_first_receipt_ok(inv,p_old,p_patch,p_meta,lot_row->'productId')) or (coalesce(p_patch->'purchaseLogistics',p_old->'purchaseLogistics','[]')$a$;
 old_activation constant text:=$a$not exists(select 1 from jsonb_array_elements(next_lots) l where l->'productId'=f and l->'opening'='true'::jsonb)))$a$;
 new_activation constant text:=$a$not exists(select 1 from jsonb_array_elements(next_lots) l where l->'productId'=f and l->'opening'='true'::jsonb) and not private.farmi_native_first_receipt_ok(inv,p_old,p_patch,p_meta,f)))$a$;
begin
 if length(definition)-length(replace(definition,old_lot,''))<>length(old_lot) or length(definition)-length(replace(definition,old_activation,''))<>length(old_activation) then raise exception 'Unexpected native FEFO definition';end if;
 execute replace(replace(definition,old_lot,new_lot),old_activation,new_activation);
end $migration$;

-- Priced purchase pilot: fixed per-unit discount, purchase ISV separate from net inventory cost.
-- Native-only first receipt or later receipt, no fabricated opening.
-- One invoice, distinct products, one shared inventory lock, one central commit.
create function farmi_native_auth.purchase_receive_initial(p_digest text,p_revision uuid,p_personal_revision timestamptz,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 p jsonb; p_id bigint; item jsonb; supplier jsonb; supplier_id bigint; supplier_name text; invoice text; method text; due text; due_date date; today date:=(clock_timestamp() at time zone 'UTC')::date;
 cst numeric; total_qty numeric:=0; qty numeric; expiry date; line jsonb; lot_code text; stamp text; lot_id text;
 before_stock numeric; after_stock numeric; average_cost numeric; total numeric:=0; product_total numeric; gross_unit numeric; discount_unit numeric; tax_rate numeric; line_gross numeric; line_discount numeric; line_tax numeric; gross_total numeric:=0; discount_total numeric:=0; net_total numeric:=0; tax_total numeric:=0; lot_count integer:=0;
 purchase_id bigint; next_id bigint; products jsonb; new_lots jsonb:='[]'; new_ledger jsonb:='[]'; new_history jsonb:='[]'; purchase jsonb; new_movements jsonb:='[]'; product_results jsonb:='[]'; active_ids jsonb; patch jsonb; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>7500 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('supplierId','invoiceNumber','paymentMethod','dueDate','items')) or jsonb_typeof(p_fields->'supplierId') is distinct from 'number' or jsonb_typeof(p_fields->'invoiceNumber') is distinct from 'string' or jsonb_typeof(p_fields->'paymentMethod') is distinct from 'string' or jsonb_typeof(p_fields->'dueDate') is distinct from 'string' or jsonb_typeof(p_fields->'items') is distinct from 'array' then return '{"invalid":true}';end if;
 if (p_fields->>'supplierId')::numeric not between 1 and 9007199254740991 or (p_fields->>'supplierId')::numeric<>trunc((p_fields->>'supplierId')::numeric) then return '{"invalid":true}';end if;
 supplier_id:=(p_fields->>'supplierId')::bigint;invoice:=btrim(p_fields->>'invoiceNumber');method:=p_fields->>'paymentMethod';due:=p_fields->>'dueDate';
 if char_length(invoice) not between 1 and 100 or method not in ('Efectivo','Transferencia','Crédito') or jsonb_array_length(p_fields->'items') not between 1 and 5 then return '{"invalid":true}';end if;
 if method='Crédito' then
  if due !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true}';end if;
  begin due_date:=due::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
  if due_date<today then return '{"invalid":true}';end if;
 elsif due<>'' then return '{"invalid":true}';end if;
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
  if expiry<today then return '{"expired":true}';end if;
  total_qty:=total_qty+qty;
 end loop;
 if exists(select 1 from jsonb_array_elements(item->'lots') x group by lower(btrim(x->>'lotCode')),x->>'expiry' having count(*)>1) then return '{"duplicateLot":true}';end if;
  line_gross:=total_qty*gross_unit;line_discount:=total_qty*discount_unit;product_total:=total_qty*cst;
  line_tax:=round(product_total*tax_rate/100,2);
  gross_total:=gross_total+line_gross;discount_total:=discount_total+line_discount;net_total:=net_total+product_total;tax_total:=tax_total+line_tax;
  total:=total+product_total+line_tax;
 end loop;
 if lot_count>10 or total>1000000000000 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_array_elements(p_fields->'items') x group by x->'productId' having count(*)>1) then return '{"duplicateProduct":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 if inv.revision is distinct from p_revision then return '{"conflict":true}';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid for update;
 if own.updated_at is distinct from p_personal_revision then return '{"conflict":true}';end if;
 select x into supplier from jsonb_array_elements(coalesce(own.state->'suppliers','[]')) x where x->'id'=to_jsonb(supplier_id) and x->'active'='true'::jsonb;
 if supplier is null then return '{"supplierMissing":true}';end if;
 supplier_name:=btrim(supplier->>'name');
 if nullif(supplier_name,'') is null then return '{"supplierMissing":true}';end if;
 if exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'purchases','[]')) x where lower(btrim(x->>'invoiceNumber'))=lower(invoice) and (lower(btrim(x->>'supplier'))=lower(supplier_name) or (w.user_id=(u->>'id')::uuid and x->'supplierId'=to_jsonb(supplier_id)))) then return '{"duplicate":true}';end if;
 stamp:=clock_timestamp()::text;
 select greatest(coalesce(max((x->>'id')::bigint),0),floor(extract(epoch from clock_timestamp())*1000)::bigint)+1 into purchase_id from jsonb_array_elements(coalesce(own.state->'purchases','[]')||coalesce(own.state->'purchaseCostHistory','[]')||coalesce(own.state->'payables','[]')||coalesce(inv.state->'inventoryMovements','[]')) x;
 if purchase_id>9007199254740970 then return '{"invalid":true}';end if;
 next_id:=purchase_id+1;
 products:=inv.state->'products';active_ids:=coalesce(inv.state->'fefoProductIds','[]');
 for item in select value from jsonb_array_elements(p_fields->'items') loop
  p_id:=(item->>'productId')::bigint;gross_unit:=(item->>'unitCost')::numeric;discount_unit:=(item->>'discountPerUnit')::numeric;tax_rate:=(item->>'purchaseTaxRate')::numeric;cst:=gross_unit-discount_unit;
  select sum((x->>'quantity')::numeric) into total_qty from jsonb_array_elements(item->'lots') x;
  product_total:=total_qty*cst;line_gross:=total_qty*gross_unit;line_discount:=total_qty*discount_unit;line_tax:=round(product_total*tax_rate/100,2);
 select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(p_id);
 if p is null then return '{"missing":true}';end if;
 if nullif(p->>'archivedAt','') is not null or coalesce(p->>'itemType','Producto')<>'Producto' or p?'fractionParentId' or p->'unitInventoryEnabled'='true'::jsonb or p->'priceIncludesTax'='true'::jsonb then return '{"notEligible":true}';end if;
 if not active_ids @> jsonb_build_array(p_id) then
  if p->'stock' is distinct from '0'::jsonb or private.farmi_product_has_history(inv.state,to_jsonb(p_id)) or exists(select 1 from public.erp_state w where private.farmi_product_has_history(w.state,to_jsonb(p_id))) then return '{"notEligible":true}';end if;
  active_ids:=active_ids||jsonb_build_array(p_id);
 end if;
 if jsonb_typeof(p->'cost') is distinct from 'number' or jsonb_typeof(p->'stock') is distinct from 'number' then return '{"invalid":true}';end if;
 before_stock:=(p->>'stock')::numeric;
 if before_stock<0 or (p->>'cost')::numeric<0 or before_stock is distinct from (select coalesce(sum((x->>'quantityRemaining')::numeric),0) from jsonb_array_elements(inv.state->'inventoryLots') x where x->'productId'=to_jsonb(p_id)) then return '{"unreconciled":true}';end if;
 after_stock:=before_stock+total_qty;
 if after_stock>9007199254740991 then return '{"invalid":true}';end if;
 average_cost:=round((before_stock*(p->>'cost')::numeric+product_total)/after_stock,2);
 for line in select value from jsonb_array_elements(item->'lots') loop
  qty:=(line->>'quantity')::numeric;lot_code:=btrim(line->>'lotCode');expiry:=(line->>'expiry')::date;lot_id:=gen_random_uuid()::text;
  new_lots:=new_lots||jsonb_build_array(jsonb_build_object('id',lot_id,'productId',p_id,'lotCode',lot_code,'expiry',expiry::text,'receivedAt',stamp,'supplier',supplier_name,'unitCost',cst,'quantityReceived',qty,'quantityRemaining',qty,'sourceReference',purchase_id::text,'opening',false));
  new_ledger:=new_ledger||jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'lotId',lot_id,'productId',p_id,'productName',p->>'name','lotCode',lot_code,'expiry',expiry::text,'type','Compra','quantity',qty,'stockBefore',0,'stockAfter',qty,'unitCost',cst,'reference',purchase_id::text,'date',stamp,'note','Recepción directa'));
  new_history:=new_history||jsonb_build_array(jsonb_build_object('id',next_id,'purchaseId',purchase_id,'productId',p_id,'productCode',p->>'code','productName',p->>'name','supplier',supplier_name,'unitCost',cst,'quantity',qty,'date',stamp,'grossUnitCost',gross_unit,'discountPerUnit',discount_unit,'purchaseTaxRate',tax_rate));next_id:=next_id+1;
 end loop;
 new_movements:=new_movements||jsonb_build_array(jsonb_build_object('id',next_id,'productId',p_id,'productName',p->>'name','type','Compra','quantity',total_qty,'stockBefore',before_stock,'stockAfter',after_stock,'unitCost',cst,'referenceId',purchase_id,'date',stamp));next_id:=next_id+1;
 select jsonb_agg(case when x->'id'=to_jsonb(p_id) then x||jsonb_build_object('stock',after_stock,'cost',average_cost) else x end order by ord) into products from jsonb_array_elements(products) with ordinality t(x,ord);
  product_results:=product_results||jsonb_build_array(jsonb_build_object('productId',p_id,'stock',after_stock,'averageCost',average_cost,'quantity',total_qty,'grossUnitCost',gross_unit,'discountPerUnit',discount_unit,'unitCost',cst,'purchaseTaxRate',tax_rate,'grossSubtotal',line_gross,'discountTotal',line_discount,'subtotal',product_total,'taxTotal',line_tax,'total',product_total+line_tax));
 end loop;
 purchase:=jsonb_build_object('id',purchase_id,'supplierId',supplier_id,'supplier',supplier_name,'total',total,'paymentMethod',method,'date',stamp,'invoiceNumber',invoice,'invoiceDate',today::text,'dueDate',due,'paymentTerms',case when method='Crédito' then 'Crédito' else 'Contado' end,'notes','Recepción directa piloto con ISV y descuento','grossSubtotal',gross_total,'discountTotal',discount_total,'subtotal',net_total,'taxTotal',tax_total,'pricedItems',product_results);
 patch:=jsonb_build_object('fefoProductIds',active_ids,'products',products,'inventoryLots',inv.state->'inventoryLots'||new_lots,'lotKardex',coalesce(inv.state->'lotKardex','[]')||new_ledger,'inventoryMovements',coalesce(inv.state->'inventoryMovements','[]')||new_movements,'purchases',coalesce(own.state->'purchases','[]')||jsonb_build_array(purchase),'purchaseCostHistory',coalesce(own.state->'purchaseCostHistory','[]')||new_history);
 if method='Crédito' then
  patch:=patch||jsonb_build_object('payables',coalesce(own.state->'payables','[]')||jsonb_build_array(jsonb_build_object('id',next_id+1,'purchaseId',purchase_id,'supplier',supplier_name,'total',total,'paid',0,'dueDate',due,'date',stamp,'invoiceNumber',invoice)));
 end if;
 prev_claims:=current_setting('request.jwt.claims',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin
  result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
 exception when serialization_failure then
  perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';
 end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',purchase_id,'products',product_results,'grossSubtotal',gross_total,'discountTotal',discount_total,'subtotal',net_total,'taxTotal',tax_total,'total',total,'revision',result->'inventory_revision','personalRevision',result->'personal_revision');
end $$;
revoke all on function farmi_native_auth.purchase_receive_initial(text,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_receive_initial(text,uuid,timestamptz,jsonb) to farmi_native_auth_gateway;
