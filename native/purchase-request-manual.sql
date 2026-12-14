-- Mixed catalogue/manual quotation requests. Manual lines have no product identity or inventory cost.
create function farmi_native_auth.purchase_request_detail_v2(p_digest text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own public.erp_state%rowtype; row_data jsonb; lines jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid;
 select x into row_data from jsonb_array_elements(coalesce(own.state->'purchaseLogistics','[]')) x where x->>'id'=p_id::text and x#>>'{procurement,kind}'='solicitud';
 if row_data is null then return '{"missing":true}';end if;
 select coalesce(jsonb_agg(jsonb_build_object('lineId',l->'id','productId',l->'productId','name',l->>'name','strength',coalesce(l->>'strength',''),'presentation',coalesce(l->>'presentation',''),'laboratory',coalesce(l->>'laboratory',''),'manual',l->'productId' is null,'quantity',l->'quantity','unit',l->>'unit','unitCost',l->'estimatedCost','purchaseTaxRate',l->'purchaseTaxRate') order by ord),'[]') into lines from jsonb_array_elements(coalesce(row_data#>'{procurement,lines}','[]')) with ordinality t(l,ord);
 return jsonb_build_object('revision',own.updated_at,'request',jsonb_build_object('id',row_data->'id','number',row_data#>>'{procurement,requestNumber}','offerCount',jsonb_array_length(coalesce(row_data#>'{procurement,offers}','[]')),'status',row_data->>'status','date',row_data->>'createdAt','expectedDate',row_data->>'expectedDate','notes',row_data->>'notes','paymentMethod',row_data->>'paymentMethod','total',row_data->'total','lines',lines));
end $$;


create function farmi_native_auth.purchase_request_create_v2(p_digest text,p_revision uuid,p_personal_revision timestamptz,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 expected text; expected_date date; today date:=(clock_timestamp() at time zone 'UTC')::date; notes text;
 entry jsonb; p jsonb; manual jsonb; product_id bigint; qty numeric; cst numeric; rate numeric;
 ident uuid; request_number text; line_id uuid; stamp text; unit_name text;
 lines jsonb:='[]'; doc jsonb; rows jsonb; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>12000 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('expectedDate','notes','items')) or jsonb_typeof(p_fields->'expectedDate') is distinct from 'string' or jsonb_typeof(p_fields->'notes') is distinct from 'string' or jsonb_typeof(p_fields->'items') is distinct from 'array' then return '{"invalid":true}';end if;
 if jsonb_array_length(p_fields->'items') not between 1 and 20 then return '{"invalid":true}';end if;
 expected:=p_fields->>'expectedDate';notes:=btrim(p_fields->>'notes');
 if char_length(notes)>500 then return '{"invalid":true}';end if;
 if expected<>'' then
  if expected !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true}';end if;
  begin expected_date:=expected::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
  if expected_date<today then return '{"invalid":true}';end if;
 end if;
 for entry in select value from jsonb_array_elements(p_fields->'items') loop
  if jsonb_typeof(entry) is distinct from 'object' then return '{"invalid":true}';end if;
  if exists(select 1 from jsonb_object_keys(entry) k where k not in ('productId','manual','quantity','purchaseTaxRate')) or jsonb_typeof(entry->'quantity') is distinct from 'number' or jsonb_typeof(entry->'purchaseTaxRate') is distinct from 'number' then return '{"invalid":true}';end if;
  qty:=(entry->>'quantity')::numeric;rate:=(entry->>'purchaseTaxRate')::numeric;
  if qty<1 or qty>1000000 or qty<>trunc(qty) or rate not in (0,15,18) then return '{"invalid":true}';end if;
  if entry?'manual' then
   if entry?'productId' or jsonb_typeof(entry->'manual') is distinct from 'object' then return '{"invalid":true}';end if;
   manual:=entry->'manual';
   if exists(select 1 from jsonb_object_keys(manual) k where k not in ('name','strength','presentation','laboratory','unit')) or exists(select 1 from unnest(array['name','strength','presentation','laboratory','unit']) k where jsonb_typeof(manual->k) is distinct from 'string') then return '{"invalid":true}';end if;
   if char_length(btrim(manual->>'name')) not between 1 and 120 or char_length(btrim(manual->>'unit')) not between 1 and 60 or char_length(btrim(manual->>'strength'))>80 or char_length(btrim(manual->>'presentation'))>120 or char_length(btrim(manual->>'laboratory'))>120 then return '{"invalid":true}';end if;
  else
   if jsonb_typeof(entry->'productId') is distinct from 'number' then return '{"invalid":true}';end if;
   if (entry->>'productId')::numeric not between 1 and 9007199254740991 or (entry->>'productId')::numeric<>trunc((entry->>'productId')::numeric) then return '{"invalid":true}';end if;
  end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_fields->'items') x where x?'productId' group by x->'productId' having count(*)>1) then return '{"duplicateProduct":true}';end if;
 if exists(select 1 from jsonb_array_elements(p_fields->'items') x where x?'manual' group by lower(btrim(x#>>'{manual,name}')),lower(btrim(x#>>'{manual,strength}')),lower(btrim(x#>>'{manual,presentation}')),lower(btrim(x#>>'{manual,laboratory}')),lower(btrim(x#>>'{manual,unit}')) having count(*)>1) then return '{"duplicateProduct":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 if inv.revision is distinct from p_revision then return '{"conflict":true}';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid for update;
 if own.updated_at is distinct from p_personal_revision then return '{"conflict":true}';end if;
 ident:=gen_random_uuid();stamp:=clock_timestamp()::text;
 request_number:='SC-'||to_char(today,'YYYYMMDD')||'-'||upper(replace(ident::text,'-',''));
 for entry in select value from jsonb_array_elements(p_fields->'items') loop
  qty:=(entry->>'quantity')::numeric;rate:=(entry->>'purchaseTaxRate')::numeric;
  if entry?'manual' then
   manual:=entry->'manual';line_id:=gen_random_uuid();
   lines:=lines||jsonb_build_array(jsonb_build_object('id',line_id,'name',btrim(manual->>'name'),'strength',btrim(manual->>'strength'),'presentation',btrim(manual->>'presentation'),'laboratory',btrim(manual->>'laboratory'),'quantity',qty,'unit',btrim(manual->>'unit'),'estimatedCost',null,'purchaseTaxRate',rate,'notes','','nativeManual',true));
   continue;
  end if;
  product_id:=((entry->>'productId')::numeric)::bigint;
  select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(product_id);
  if p is null then return '{"missing":true}';end if;
  if nullif(p->>'archivedAt','') is not null or coalesce(p->>'itemType','Producto')<>'Producto' or p?'fractionParentId' or p->'unitInventoryEnabled'='true'::jsonb or p->'priceIncludesTax'='true'::jsonb then return '{"notEligible":true}';end if;
  if jsonb_typeof(p->'cost') is distinct from 'number' then return '{"notEligible":true}';end if;
  cst:=(p->>'cost')::numeric;if cst<0 or cst>100000000 or cst<>round(cst,2) then return '{"notEligible":true}';end if;
  unit_name:=coalesce(nullif(btrim(p->>'baseUnitName'),''),'Unidad');line_id:=gen_random_uuid();
  lines:=lines||jsonb_build_array(jsonb_build_object('id',line_id,'productId',product_id,'name',p->>'name','strength','','presentation',coalesce(p->>'presentation',''),'laboratory',coalesce(p->>'laboratory',''),'quantity',qty,'unit',unit_name,'estimatedCost',cst,'purchaseTaxRate',rate,'notes',''));
 end loop;
 doc:=jsonb_build_object('id',ident,'nativeRequestVersion',1,'supplier','','createdAt',stamp,'expectedDate',expected,'carrier','','trackingNumber','','status','Solicitada','items','[]'::jsonb,'paymentMethod','Efectivo','dueDate','','invoiceNumber','','invoiceDate','','notes',notes,'total',0,'paymentTerms','Contado - Efectivo','incident','','procurement',jsonb_build_object('kind','solicitud','requestNumber',request_number,'lines',lines,'offers','[]'::jsonb));
 rows:=coalesce(own.state->'purchaseLogistics','[]')||jsonb_build_array(doc);
 prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('purchaseLogistics',rows));
 exception when serialization_failure then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',ident,'number',request_number,'status','Solicitada','personalRevision',result->'personal_revision','revision',result->'inventory_revision');
end $$;


revoke all on function farmi_native_auth.purchase_request_detail_v2(text,uuid),farmi_native_auth.purchase_request_create_v2(text,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_request_detail_v2(text,uuid),farmi_native_auth.purchase_request_create_v2(text,uuid,timestamptz,jsonb) to farmi_native_auth_gateway;
