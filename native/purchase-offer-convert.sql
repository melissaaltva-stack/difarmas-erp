-- Convert one native request in place, preserving its original lines and offers.
-- No invoice, stock movement or payable until the actual receipt.
create function farmi_native_auth.purchase_offer_convert(p_digest text,p_id uuid,p_personal_revision timestamptz,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 doc jsonb; offer jsonb; summary jsonb; supplier jsonb; supplier_id bigint; supplier_name text;
 offer_id uuid; line jsonb; q jsonb; p jsonb; product_id bigint; unit_name text;
 qty numeric; cst numeric; rate numeric; expected text; expected_date date; today date:=(clock_timestamp() at time zone 'UTC')::date;
 method text; order_number text; items jsonb:='[]'; next_doc jsonb; rows jsonb; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>1800 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('offerId','expectedDate','paymentMethod')) or jsonb_typeof(p_fields->'offerId') is distinct from 'string' or (p_fields->>'offerId') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' or jsonb_typeof(p_fields->'expectedDate') is distinct from 'string' or jsonb_typeof(p_fields->'paymentMethod') is distinct from 'string' then return '{"invalid":true}';end if;
 offer_id:=(p_fields->>'offerId')::uuid;expected:=p_fields->>'expectedDate';method:=p_fields->>'paymentMethod';
 if method not in ('Efectivo','Transferencia','Crédito') then return '{"invalid":true}';end if;
 if expected<>'' then
  if expected !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true}';end if;
  begin expected_date:=expected::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
  if expected_date<today then return '{"invalid":true}';end if;
 end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid for update;
 if own.updated_at is distinct from p_personal_revision then return '{"conflict":true}';end if;
 select x into doc from jsonb_array_elements(coalesce(own.state->'purchaseLogistics','[]')) x where x->>'id'=p_id::text;
 if doc is null then return '{"missing":true}';end if;
 if doc->'nativeRequestVersion' is distinct from '1'::jsonb or doc#>>'{procurement,kind}' is distinct from 'solicitud' or doc->>'status' is distinct from 'Solicitada' or doc->'items' is distinct from '[]'::jsonb or doc->'total' is distinct from '0'::jsonb or doc->>'supplier' is distinct from '' or doc->'purchaseId' is not null or coalesce((doc->>'purchaseRegistered')::boolean,false) or jsonb_array_length(coalesce(doc->'receivedItems','[]'))<>0 or nullif(doc->>'receivedAt','') is not null or nullif(doc#>>'{procurement,orderNumber}','') is not null or doc#>'{procurement,selectedOfferId}' is not null then return '{"notEligible":true}';end if;
 select x into offer from jsonb_array_elements(coalesce(doc#>'{procurement,offers}','[]')) x where x->>'id'=offer_id::text;
 if offer is null then return '{"offerMissing":true}';end if;
 summary:=private.farmi_native_offer_summary(doc#>'{procurement,lines}',offer);
 if summary->'complete' is distinct from 'true'::jsonb or (summary->>'total')::numeric not between 0.01 and 1000000000000 then return '{"incomplete":true}';end if;
 supplier_id:=(offer->>'supplierId')::bigint;
 select x into supplier from jsonb_array_elements(coalesce(own.state->'suppliers','[]')) x where x->'id'=to_jsonb(supplier_id) and x->'active'='true'::jsonb;
 supplier_name:=btrim(supplier->>'name');
 if nullif(supplier_name,'') is null or supplier_name is distinct from offer->>'supplier' then return '{"supplierMissing":true}';end if;
 if jsonb_array_length(doc#>'{procurement,lines}') not between 1 and 20 or exists(select 1 from jsonb_array_elements(doc#>'{procurement,lines}') x group by x->'productId' having count(*)>1) then return '{"notEligible":true}';end if;
 for line in select value from jsonb_array_elements(doc#>'{procurement,lines}') loop
  if jsonb_typeof(line->'productId') is distinct from 'number' then return '{"notEligible":true}';end if;
  product_id:=(line->>'productId')::bigint;
  select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(product_id);
  if p is null or nullif(p->>'archivedAt','') is not null or coalesce(p->>'itemType','Producto')<>'Producto' or p?'fractionParentId' or p->'unitInventoryEnabled'='true'::jsonb or p->'priceIncludesTax'='true'::jsonb then return '{"productChanged":true}';end if;
  unit_name:=coalesce(nullif(btrim(p->>'baseUnitName'),''),'Unidad');
  if unit_name is distinct from line->>'unit' or p->>'name' is distinct from line->>'name' or coalesce(p->>'presentation','') is distinct from line->>'presentation' or coalesce(p->>'laboratory','') is distinct from line->>'laboratory' then return '{"productChanged":true}';end if;
  select x into q from jsonb_array_elements(offer->'lines') x where x->'lineId'=line->'id';
  qty:=(line->>'quantity')::numeric;cst:=(q->>'unitCost')::numeric;rate:=(line->>'purchaseTaxRate')::numeric;
  if qty is null or qty not between 1 and 1000000 or qty<>trunc(qty) or cst is null or cst not between 0.01 and 100000000 or cst<>round(cst,2) or rate is null or rate not in (0,15,18) then return '{"notEligible":true}';end if;
  items:=items||jsonb_build_array(jsonb_build_object('id',product_id,'name',p->>'name','code',p->>'code','category',p->>'category','laboratory',p->>'laboratory','presentation',p->>'presentation','cost',p->'cost','retail',p->'retail','wholesale',p->'wholesale','stock',p->'stock','minStock',p->'minStock','lot','','expiry','','supplier',supplier_name,'purchaseLineId',line->'id','qty',qty,'unitCost',cst,'purchaseUnit',unit_name,'baseUnitsPerPurchase',1,'purchaseTaxRate',rate));
 end loop;
 order_number:='OC-'||to_char(today,'YYYYMMDD')||'-'||upper(replace(p_id::text,'-',''));
 next_doc:=doc||jsonb_build_object('nativeOrderVersion',1,'nativeConvertedAt',clock_timestamp()::text,'nativeRequestExpectedDate',doc->>'expectedDate','supplierId',supplier_id,'supplier',supplier_name,'status','Confirmada','expectedDate',expected,'paymentMethod',method,'paymentTerms',case when method='Crédito' then 'Crédito' else 'Contado - '||method end,'items',items,'subtotal',summary->'subtotal','taxTotal',summary->'taxTotal','total',summary->'total','procurement',(doc->'procurement')||jsonb_build_object('kind','orden','orderNumber',order_number,'selectedOfferId',offer_id));
 select jsonb_agg(case when x->>'id'=p_id::text then next_doc else x end order by ord) into rows from jsonb_array_elements(own.state->'purchaseLogistics') with ordinality t(x,ord);
 prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('purchaseLogistics',rows));
 exception when serialization_failure then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',p_id,'number',order_number,'requestNumber',doc#>>'{procurement,requestNumber}','status','Confirmada','supplier',supplier_name,'selectedOfferId',offer_id,'subtotal',summary->'subtotal','taxTotal',summary->'taxTotal','total',summary->'total','personalRevision',result->'personal_revision','revision',result->'inventory_revision');
end $$;

create function farmi_native_auth.purchase_order_detail_v2(p_digest text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own public.erp_state%rowtype; row_data jsonb; lines jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid;
 select x into row_data from jsonb_array_elements(coalesce(own.state->'purchaseLogistics','[]')) x where x->>'id'=p_id::text and x#>>'{procurement,kind}'='orden';
 if row_data is null then return '{"missing":true}';end if;
 select coalesce(jsonb_agg(jsonb_build_object('productId',l->'productId','name',l->>'name','quantity',l->'quantity','unit',l->>'unit','unitCost',coalesce((select i->'unitCost' from jsonb_array_elements(coalesce(row_data->'items','[]')) i where i->'purchaseLineId'=l->'id' limit 1),l->'estimatedCost'),'purchaseTaxRate',l->'purchaseTaxRate') order by ord),'[]') into lines from jsonb_array_elements(coalesce(row_data#>'{procurement,lines}','[]')) with ordinality t(l,ord);
 return jsonb_build_object('revision',own.updated_at,'order',jsonb_build_object('id',row_data->'id','number',row_data#>>'{procurement,orderNumber}','supplier',row_data->>'supplier','status',row_data->>'status','date',row_data->>'createdAt','expectedDate',row_data->>'expectedDate','notes',row_data->>'notes','paymentMethod',row_data->>'paymentMethod','total',row_data->'total','lines',lines,'requestNumber',row_data#>>'{procurement,requestNumber}','selectedOfferId',row_data#>'{procurement,selectedOfferId}','convertedAt',row_data->>'nativeConvertedAt','offerHistory',case when row_data->'nativeRequestVersion'='1'::jsonb then coalesce((select jsonb_agg(private.farmi_native_offer_summary(row_data#>'{procurement,lines}',o) order by ord) from jsonb_array_elements(coalesce(row_data#>'{procurement,offers}','[]')) with ordinality t(o,ord)),'[]') else '[]'::jsonb end));
end $$;


revoke all on function farmi_native_auth.purchase_offer_convert(text,uuid,timestamptz,jsonb),farmi_native_auth.purchase_order_detail_v2(text,uuid) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_offer_convert(text,uuid,timestamptz,jsonb),farmi_native_auth.purchase_order_detail_v2(text,uuid) to farmi_native_auth_gateway;
