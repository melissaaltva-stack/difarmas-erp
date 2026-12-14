-- Native-only offer revision; no stock, invoice or debt changes.
create or replace function private.farmi_native_offer_summary(p_lines jsonb,p_offer jsonb)
returns jsonb language sql immutable set search_path='' as $$
 with lines as (
  select l, q, coalesce((q->>'quoted')::boolean,false) and (q->>'unitCost')::numeric>0 and (q->>'availableQty')::numeric >= (l->>'quantity')::numeric as covered
  from jsonb_array_elements(p_lines) l
  left join lateral (select x from jsonb_array_elements(p_offer->'lines') x where x->'lineId'=l->'id' limit 1) offer(q) on true
 ), amounts as (
  select count(*) n,count(*) filter(where covered) ncovered,
   coalesce(sum((l->>'quantity')::numeric*(q->>'unitCost')::numeric) filter(where covered),0) subtotal,
   coalesce(sum(round((l->>'quantity')::numeric*(q->>'unitCost')::numeric*(l->>'purchaseTaxRate')::numeric/100,2)) filter(where covered),0) tax,
   coalesce(jsonb_agg(jsonb_build_object('lineId',l->'id','name',l->>'name','quantity',l->'quantity','unit',l->>'unit','purchaseTaxRate',l->'purchaseTaxRate','quoted',coalesce(q->'quoted','false'),'unitCost',q->'unitCost','availableQty',coalesce(q->'availableQty','0'),'covered',coalesce(covered,false),'lineTotal',case when covered then (l->>'quantity')::numeric*(q->>'unitCost')::numeric+round((l->>'quantity')::numeric*(q->>'unitCost')::numeric*(l->>'purchaseTaxRate')::numeric/100,2) else null end)),'[]') lines
  from lines
 )
 select jsonb_build_object('id',p_offer->'id','version',coalesce(p_offer->'nativeVersion','1'::jsonb),'revisionCount',jsonb_array_length(coalesce(p_offer->'nativeRevisions','[]')),'supplierId',p_offer->'supplierId','supplier',p_offer->>'supplier','date',p_offer->>'date','notes',p_offer->>'notes','complete',n>0 and n=ncovered,'coveredLines',ncovered,'requestedLines',n,'subtotal',case when n>0 and n=ncovered then subtotal end,'taxTotal',case when n>0 and n=ncovered then tax end,'total',case when n>0 and n=ncovered then subtotal+tax end,'lines',lines) from amounts;
$$;
revoke all on function private.farmi_native_offer_summary(jsonb,jsonb) from public,anon,authenticated,service_role,farmi_native_auth_gateway;

create function farmi_native_auth.purchase_offer_edit(p_digest text,p_id uuid,p_personal_revision timestamptz,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 doc jsonb; supplier jsonb; supplier_id bigint; supplier_name text; quoted_day date; date_text text; notes text;
 entry jsonb; line jsonb; qty numeric; cst numeric; offer_id uuid; prior jsonb; history jsonb; reason text; offer jsonb; lines jsonb:='[]'; offers jsonb; rows jsonb; summary jsonb; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>7500 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('offerId','supplierId','date','notes','lines','reason')) or jsonb_typeof(p_fields->'supplierId') is distinct from 'number' or jsonb_typeof(p_fields->'date') is distinct from 'string' or jsonb_typeof(p_fields->'notes') is distinct from 'string' or jsonb_typeof(p_fields->'lines') is distinct from 'array' then return '{"invalid":true}';end if;
 if (p_fields->>'supplierId')::numeric not between 1 and 9007199254740991 or (p_fields->>'supplierId')::numeric<>trunc((p_fields->>'supplierId')::numeric) or jsonb_array_length(p_fields->'lines') not between 1 and 20 then return '{"invalid":true}';end if;
 if jsonb_typeof(p_fields->'offerId') is distinct from 'string' or (p_fields->>'offerId') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' or jsonb_typeof(p_fields->'reason') is distinct from 'string' then return '{"invalid":true}';end if;
 offer_id:=(p_fields->>'offerId')::uuid;reason:=btrim(p_fields->>'reason');
 if char_length(reason) not between 3 and 240 then return '{"invalid":true}';end if;
 supplier_id:=((p_fields->>'supplierId')::numeric)::bigint;date_text:=p_fields->>'date';notes:=btrim(p_fields->>'notes');
 if char_length(notes)>500 or date_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true}';end if;
 begin quoted_day:=date_text::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
 if quoted_day>(clock_timestamp() at time zone 'UTC')::date then return '{"invalid":true}';end if;
 for entry in select value from jsonb_array_elements(p_fields->'lines') loop
  if jsonb_typeof(entry) is distinct from 'object' then return '{"invalid":true}';end if;
  if exists(select 1 from jsonb_object_keys(entry) k where k not in ('lineId','quoted','unitCost','availableQty')) or jsonb_typeof(entry->'lineId') is distinct from 'string' or (entry->>'lineId') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' or jsonb_typeof(entry->'quoted') is distinct from 'boolean' or jsonb_typeof(entry->'availableQty') is distinct from 'number' then return '{"invalid":true}';end if;
  qty:=(entry->>'availableQty')::numeric;
  if qty<0 or qty>1000000 or qty<>trunc(qty) then return '{"invalid":true}';end if;
  if entry->'quoted'='true'::jsonb then
   if jsonb_typeof(entry->'unitCost') is distinct from 'number' then return '{"invalid":true}';end if;
   cst:=(entry->>'unitCost')::numeric;
   if cst<=0 or cst>100000000 or cst<>round(cst,2) then return '{"invalid":true}';end if;
  elsif entry->'unitCost' is distinct from 'null'::jsonb or qty<>0 then return '{"invalid":true}';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_fields->'lines') x group by x->'lineId' having count(*)>1) then return '{"duplicateLine":true}';end if;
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
 offers:=coalesce(doc#>'{procurement,offers}','[]');
 select x into prior from jsonb_array_elements(offers) x where x->>'id'=offer_id::text;
 if prior is null then return '{"offerMissing":true}';end if;
 if prior->'supplierId' is distinct from to_jsonb(supplier_id) then return '{"invalid":true}';end if;
 history:=coalesce(prior->'nativeRevisions','[]');
 if jsonb_typeof(history) is distinct from 'array' or jsonb_array_length(history)>=10 then return '{"revisionLimit":true}';end if;
 select x into supplier from jsonb_array_elements(coalesce(own.state->'suppliers','[]')) x where x->'id'=to_jsonb(supplier_id) and x->'active'='true'::jsonb;
 supplier_name:=btrim(supplier->>'name');
 if nullif(supplier_name,'') is null or supplier_name is distinct from prior->>'supplier' then return '{"supplierMissing":true}';end if;
 if jsonb_array_length(doc#>'{procurement,lines}')<>jsonb_array_length(p_fields->'lines') then return '{"lineMismatch":true}';end if;
 for line in select value from jsonb_array_elements(doc#>'{procurement,lines}') loop
  select x into entry from jsonb_array_elements(p_fields->'lines') x where x->'lineId'=line->'id';
  if entry is null then return '{"lineMismatch":true}';end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('lineId',line->'id','quoted',entry->'quoted','unitCost',entry->'unitCost','availableQty',entry->'availableQty'));
 end loop;
 if not exists(select 1 from jsonb_array_elements(lines) x where x->'quoted'='true'::jsonb) then return '{"invalid":true}';end if;
 -- Bound even incomplete quoted lines, to keep all monetary projections in safe range.
 if (select coalesce(sum((l->>'quantity')::numeric*(q->>'unitCost')::numeric+round((l->>'quantity')::numeric*(q->>'unitCost')::numeric*(l->>'purchaseTaxRate')::numeric/100,2)),0) from jsonb_array_elements(doc#>'{procurement,lines}') l join jsonb_array_elements(lines) q on q->'lineId'=l->'id' where q->'quoted'='true'::jsonb)>1000000000000 then return '{"invalid":true}';end if;
 if prior->'lines' is not distinct from lines and prior->>'date'=date_text and prior->>'notes'=notes then return '{"unchanged":true}';end if;
 -- Store the complete previous snapshot, excluding recursive history. The supplier and offer ID never change.
 history:=history||jsonb_build_array(jsonb_build_object('version',coalesce(prior->'nativeVersion','1'),'replacedAt',clock_timestamp()::text,'replacedBy',u->>'id','reason',reason,'offer',prior-'nativeRevisions'));
 offer:=prior||jsonb_build_object('date',date_text,'notes',notes,'lines',lines,'nativeVersion',jsonb_array_length(history)+1,'nativeRevisions',history,'nativeEditedAt',clock_timestamp()::text);
 summary:=private.farmi_native_offer_summary(doc#>'{procurement,lines}',offer);
 select jsonb_agg(case when x->>'id'=offer_id::text then offer else x end order by ord) into offers from jsonb_array_elements(offers) with ordinality t(x,ord);
 select jsonb_agg(case when x->>'id'=p_id::text then jsonb_set(x,'{procurement,offers}',offers) else x end order by ord) into rows from jsonb_array_elements(own.state->'purchaseLogistics') with ordinality t(x,ord);
 prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('purchaseLogistics',rows));
 exception when serialization_failure then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',offer_id,'requestId',p_id,'offer',summary,'personalRevision',result->'personal_revision');
end $$;
revoke all on function farmi_native_auth.purchase_offer_edit(text,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_offer_edit(text,uuid,timestamptz,jsonb) to farmi_native_auth_gateway;
