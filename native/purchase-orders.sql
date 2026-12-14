-- Narrow native order lifecycle. Planning only: no purchase, stock movement or debt.
create function farmi_native_auth.purchase_order_page(p_digest text,p_query text,p_status text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own public.erp_state%rowtype; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_query is null or char_length(p_query)>100 or p_status is null or p_status not in ('all','Confirmada','Cancelada','Recepción parcial','Recibida','En tránsito','Incidencia') or p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 then return '{"invalid":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid;
 with filtered as (
  select x,ord from jsonb_array_elements(coalesce(own.state->'purchaseLogistics','[]')) with ordinality t(x,ord)
  where x#>>'{procurement,kind}'='orden' and (p_status='all' or x->>'status'=p_status) and
   (strpos(lower(coalesce(x#>>'{procurement,orderNumber}','')),lower(p_query))>0 or strpos(lower(coalesce(x->>'supplier','')),lower(p_query))>0 or exists(select 1 from jsonb_array_elements(coalesce(x#>'{procurement,lines}','[]')) l where strpos(lower(coalesce(l->>'name','')),lower(p_query))>0))
 ), page as (select * from filtered order by x->>'createdAt' desc,ord desc offset p_offset limit 50)
 select jsonb_build_object('revision',own.updated_at,'total',(select count(*) from filtered),'offset',p_offset,'records',coalesce((select jsonb_agg(jsonb_build_object('id',x->'id','number',x#>>'{procurement,orderNumber}','supplier',x->>'supplier','status',x->>'status','date',x->>'createdAt','expectedDate',x->>'expectedDate','total',x->'total','lineCount',jsonb_array_length(coalesce(x#>'{procurement,lines}','[]')),'canCancel',coalesce(x->>'nativeOrderVersion'='1' and x->>'status'='Confirmada' and jsonb_array_length(coalesce(x->'receivedItems','[]'))=0 and not coalesce((x->>'purchaseRegistered')::boolean,false) and x->'purchaseId' is null,false)) order by x->>'createdAt' desc,ord desc) from page),'[]'::jsonb)) into result;
 return result;
end $$;

create function farmi_native_auth.purchase_order_detail(p_digest text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own public.erp_state%rowtype; row_data jsonb; lines jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid;
 select x into row_data from jsonb_array_elements(coalesce(own.state->'purchaseLogistics','[]')) x where x->>'id'=p_id::text and x#>>'{procurement,kind}'='orden';
 if row_data is null then return '{"missing":true}';end if;
 select coalesce(jsonb_agg(jsonb_build_object('productId',l->'productId','name',l->>'name','quantity',l->'quantity','unit',l->>'unit','unitCost',l->'estimatedCost','purchaseTaxRate',l->'purchaseTaxRate') order by ord),'[]') into lines from jsonb_array_elements(coalesce(row_data#>'{procurement,lines}','[]')) with ordinality t(l,ord);
 return jsonb_build_object('revision',own.updated_at,'order',jsonb_build_object('id',row_data->'id','number',row_data#>>'{procurement,orderNumber}','supplier',row_data->>'supplier','status',row_data->>'status','date',row_data->>'createdAt','expectedDate',row_data->>'expectedDate','notes',row_data->>'notes','paymentMethod',row_data->>'paymentMethod','total',row_data->'total','lines',lines));
end $$;

create function farmi_native_auth.purchase_order_create(p_digest text,p_revision uuid,p_personal_revision timestamptz,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 supplier_id bigint; supplier jsonb; supplier_name text; expected text; expected_date date; today date:=(clock_timestamp() at time zone 'UTC')::date; method text; notes text;
 entry jsonb; p jsonb; product_id bigint; qty numeric; cst numeric; rate numeric; tax numeric; total numeric:=0; gross numeric:=0; tax_total numeric:=0;
 ident uuid; request_number text; order_number text; offer_id uuid; line_id uuid; stamp text; unit_name text;
 lines jsonb:='[]'; offer_lines jsonb:='[]'; items jsonb:='[]'; doc jsonb; rows jsonb; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>7500 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('supplierId','expectedDate','paymentMethod','notes','items')) or jsonb_typeof(p_fields->'supplierId') is distinct from 'number' or jsonb_typeof(p_fields->'expectedDate') is distinct from 'string' or jsonb_typeof(p_fields->'paymentMethod') is distinct from 'string' or jsonb_typeof(p_fields->'notes') is distinct from 'string' or jsonb_typeof(p_fields->'items') is distinct from 'array' then return '{"invalid":true}';end if;
 if (p_fields->>'supplierId')::numeric not between 1 and 9007199254740991 or (p_fields->>'supplierId')::numeric<>trunc((p_fields->>'supplierId')::numeric) or jsonb_array_length(p_fields->'items') not between 1 and 20 then return '{"invalid":true}';end if;
 supplier_id:=(p_fields->>'supplierId')::bigint;expected:=p_fields->>'expectedDate';method:=p_fields->>'paymentMethod';notes:=btrim(p_fields->>'notes');
 if char_length(notes)>500 or method not in ('Efectivo','Transferencia','Crédito') then return '{"invalid":true}';end if;
 if expected<>'' then
  if expected !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true}';end if;
  begin expected_date:=expected::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
  if expected_date<today then return '{"invalid":true}';end if;
 end if;
 for entry in select value from jsonb_array_elements(p_fields->'items') loop
  if jsonb_typeof(entry) is distinct from 'object' then return '{"invalid":true}';end if;
  if exists(select 1 from jsonb_object_keys(entry) k where k not in ('productId','quantity','unitCost','purchaseTaxRate')) or jsonb_typeof(entry->'productId') is distinct from 'number' or jsonb_typeof(entry->'quantity') is distinct from 'number' or jsonb_typeof(entry->'unitCost') is distinct from 'number' or jsonb_typeof(entry->'purchaseTaxRate') is distinct from 'number' then return '{"invalid":true}';end if;
  qty:=(entry->>'quantity')::numeric;cst:=(entry->>'unitCost')::numeric;rate:=(entry->>'purchaseTaxRate')::numeric;
  if (entry->>'productId')::numeric not between 1 and 9007199254740991 or (entry->>'productId')::numeric<>trunc((entry->>'productId')::numeric) or qty<1 or qty>1000000 or qty<>trunc(qty) or cst<=0 or cst>100000000 or cst<>round(cst,2) or rate not in (0,15,18) then return '{"invalid":true}';end if;
  tax:=round(qty*cst*rate/100,2);gross:=gross+qty*cst;tax_total:=tax_total+tax;
 end loop;
 total:=gross+tax_total;
 if total>1000000000000 then return '{"invalid":true}';end if;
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
 supplier_name:=btrim(supplier->>'name');
 if nullif(supplier_name,'') is null then return '{"supplierMissing":true}';end if;
 ident:=gen_random_uuid();offer_id:=gen_random_uuid();stamp:=clock_timestamp()::text;
 request_number:='SC-'||to_char(today,'YYYYMMDD')||'-'||upper(replace(ident::text,'-',''));
 order_number:='OC-'||to_char(today,'YYYYMMDD')||'-'||upper(replace(ident::text,'-',''));
 for entry in select value from jsonb_array_elements(p_fields->'items') loop
  product_id:=(entry->>'productId')::bigint;qty:=(entry->>'quantity')::numeric;cst:=(entry->>'unitCost')::numeric;rate:=(entry->>'purchaseTaxRate')::numeric;
  select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(product_id);
  if p is null then return '{"missing":true}';end if;
  if nullif(p->>'archivedAt','') is not null or coalesce(p->>'itemType','Producto')<>'Producto' or p?'fractionParentId' or p->'unitInventoryEnabled'='true'::jsonb or p->'priceIncludesTax'='true'::jsonb then return '{"notEligible":true}';end if;
  unit_name:=coalesce(nullif(btrim(p->>'baseUnitName'),''),'Unidad');line_id:=gen_random_uuid();
  lines:=lines||jsonb_build_array(jsonb_build_object('id',line_id,'productId',product_id,'name',p->>'name','strength','','presentation',coalesce(p->>'presentation',''),'laboratory',coalesce(p->>'laboratory',''),'quantity',qty,'unit',unit_name,'estimatedCost',cst,'purchaseTaxRate',rate,'notes',''));
  offer_lines:=offer_lines||jsonb_build_array(jsonb_build_object('lineId',line_id,'quoted',true,'unitCost',cst,'availableQty',qty));
  items:=items||jsonb_build_array(jsonb_build_object('id',product_id,'name',p->>'name','code',p->>'code','category',p->>'category','laboratory',p->>'laboratory','presentation',p->>'presentation','cost',p->'cost','retail',p->'retail','wholesale',p->'wholesale','stock',p->'stock','minStock',p->'minStock','lot','','expiry','','supplier',supplier_name,'purchaseLineId',line_id,'qty',qty,'unitCost',cst,'purchaseUnit',unit_name,'baseUnitsPerPurchase',1,'purchaseTaxRate',rate));
 end loop;
 doc:=jsonb_build_object('id',ident,'nativeOrderVersion',1,'supplierId',supplier_id,'supplier',supplier_name,'createdAt',stamp,'expectedDate',expected,'carrier','','trackingNumber','','status','Confirmada','items',items,'paymentMethod',method,'dueDate','','invoiceNumber','','invoiceDate','','notes',notes,'total',total,'subtotal',gross,'taxTotal',tax_total,'paymentTerms',case when method='Crédito' then 'Crédito' else 'Contado - '||method end,'incident','','procurement',jsonb_build_object('kind','orden','requestNumber',request_number,'orderNumber',order_number,'selectedOfferId',offer_id,'lines',lines,'offers',jsonb_build_array(jsonb_build_object('id',offer_id,'supplierId',supplier_id,'supplier',supplier_name,'date',today::text,'notes','Precios indicados en la orden de compra','lines',offer_lines))));
 rows:=coalesce(own.state->'purchaseLogistics','[]')||jsonb_build_array(doc);
 prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('purchaseLogistics',rows));
 exception when serialization_failure then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',ident,'number',order_number,'total',total,'subtotal',gross,'taxTotal',tax_total,'personalRevision',result->'personal_revision','revision',result->'inventory_revision');
end $$;

create function farmi_native_auth.purchase_order_cancel(p_digest text,p_id uuid,p_personal_revision timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; doc jsonb; rows jsonb; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid for update;
 if own.updated_at is distinct from p_personal_revision then return '{"conflict":true}';end if;
 select x into doc from jsonb_array_elements(coalesce(own.state->'purchaseLogistics','[]')) x where x->>'id'=p_id::text;
 if doc is null then return '{"missing":true}';end if;
 if doc->'nativeOrderVersion' is distinct from '1'::jsonb or doc#>>'{procurement,kind}' is distinct from 'orden' or doc->>'status' is distinct from 'Confirmada' or jsonb_array_length(coalesce(doc->'receivedItems','[]'))<>0 or coalesce((doc->>'purchaseRegistered')::boolean,false) or doc->'purchaseId' is not null or nullif(doc->>'receivedAt','') is not null then return '{"notEligible":true}';end if;
 select jsonb_agg(case when x->>'id'=p_id::text then x||'{"status":"Cancelada"}'::jsonb else x end order by ord) into rows from jsonb_array_elements(own.state->'purchaseLogistics') with ordinality t(x,ord);
 prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('purchaseLogistics',rows));
 exception when serialization_failure then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',p_id,'status','Cancelada','personalRevision',result->'personal_revision');
end $$;
revoke all on function farmi_native_auth.purchase_order_page(text,text,text,integer),farmi_native_auth.purchase_order_detail(text,uuid),farmi_native_auth.purchase_order_create(text,uuid,timestamptz,jsonb),farmi_native_auth.purchase_order_cancel(text,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_order_page(text,text,text,integer),farmi_native_auth.purchase_order_detail(text,uuid),farmi_native_auth.purchase_order_create(text,uuid,timestamptz,jsonb),farmi_native_auth.purchase_order_cancel(text,uuid,timestamptz) to farmi_native_auth_gateway;
