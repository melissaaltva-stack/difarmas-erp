-- N03.2c. One initial physical lot for a fresh product, with stock and both ledgers.
-- No purchases, sale allocations, arbitrary adjustments or editing of prior lots.
create function farmi_native_auth.lot_detail(p_digest text,p_id bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; p jsonb; lots jsonb; moves jsonb; enabled boolean; eligible boolean;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton;
 if not found then raise exception 'Inventory unavailable';end if;
 select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(p_id);
 if p is null then return '{"missing":true}';end if;
 enabled:=coalesce(inv.state->'fefoProductIds','[]') @> jsonb_build_array(p_id);
 eligible:=not enabled and p->'stock'='0'::jsonb and nullif(p->>'archivedAt','') is null and coalesce(p->>'itemType','Producto')='Producto' and not (p?'fractionParentId') and not private.farmi_product_has_history(inv.state,to_jsonb(p_id)) and not exists(select 1 from public.erp_state w where private.farmi_product_has_history(w.state,to_jsonb(p_id)));
 select coalesce(jsonb_agg(x order by x->>'expiry',x->>'receivedAt',x->>'id'),'[]') into lots from (select x from jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]')) x where x->'productId'=to_jsonb(p_id) order by x->>'expiry',x->>'receivedAt',x->>'id' limit 100) q;
 select coalesce(jsonb_agg(x order by ord desc),'[]') into moves from (select x,ord from jsonb_array_elements(coalesce(inv.state->'lotKardex','[]')) with ordinality t(x,ord) where x->'productId'=to_jsonb(p_id) order by ord desc limit 100) q;
 return jsonb_build_object('revision',inv.revision,'name',p->>'name','stock',p->'stock','enabled',enabled,'eligible',coalesce(eligible,false),'lots',lots,'kardex',moves);
end $$;
create function farmi_native_auth.lot_open(p_digest text,p_id bigint,p_revision uuid,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; p jsonb; info jsonb; qty numeric; expiry date; code text; reason text; cst numeric; stamp text; lid text; mid bigint; products jsonb; lot jsonb; ledger jsonb; movement jsonb; patch jsonb; own_revision timestamptz; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>2048 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('quantity','lotCode','expiry','reason')) or jsonb_typeof(p_fields->'quantity') is distinct from 'number' or jsonb_typeof(p_fields->'lotCode') is distinct from 'string' or jsonb_typeof(p_fields->'expiry') is distinct from 'string' or jsonb_typeof(p_fields->'reason') is distinct from 'string' then return '{"invalid":true}';end if;
 qty:=(p_fields->>'quantity')::numeric;code:=btrim(p_fields->>'lotCode');reason:=btrim(p_fields->>'reason');
 if qty<1 or qty>100000000 or qty<>trunc(qty) or char_length(code) not between 1 and 80 or char_length(reason) not between 3 and 240 or (p_fields->>'expiry') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true}';end if;
 begin expiry:=(p_fields->>'expiry')::date;exception when invalid_datetime_format or datetime_field_overflow then return '{"invalid":true}';end;
 if expiry<(clock_timestamp() at time zone 'UTC')::date then return '{"expired":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 if inv.revision is distinct from p_revision then return '{"conflict":true}';end if;
 info:=farmi_native_auth.lot_detail(p_digest,p_id);
 if info is null or info?'denied' or info?'missing' then return info;end if;
 if info->'eligible' is distinct from 'true'::jsonb then return '{"notEligible":true}';end if;
 select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(p_id);
 if jsonb_typeof(p->'cost') is distinct from 'number' then return '{"invalid":true}';end if;
 cst:=(p->>'cost')::numeric;
 if cst<0 then return '{"invalid":true}';end if;
 stamp:=clock_timestamp()::text;lid:=gen_random_uuid()::text;
 select greatest(coalesce(max((x->>'id')::bigint),0),floor(extract(epoch from clock_timestamp())*1000)::bigint)+1 into mid from jsonb_array_elements(coalesce(inv.state->'inventoryMovements','[]')) x;
 if mid>9007199254740991 then return '{"invalid":true}';end if;
 lot:=jsonb_build_object('id',lid,'productId',p_id,'lotCode',code,'expiry',expiry::text,'receivedAt',stamp,'supplier','','unitCost',cst,'quantityReceived',qty,'quantityRemaining',qty,'sourceReference','APERTURA','opening',true);
 ledger:=jsonb_build_object('id',gen_random_uuid()::text,'lotId',lid,'productId',p_id,'productName',p->>'name','lotCode',code,'expiry',expiry::text,'type','Apertura','quantity',qty,'stockBefore',0,'stockAfter',qty,'unitCost',cst,'reference','APERTURA','date',stamp,'note',reason);
 movement:=jsonb_build_object('id',mid,'productId',p_id,'productName',p->>'name','type','Ajuste','quantity',qty,'stockBefore',0,'stockAfter',qty,'unitCost',cst,'date',stamp,'note','Apertura de inventario: '||reason);
 select jsonb_agg(case when x->'id'=to_jsonb(p_id) then x||jsonb_build_object('stock',qty,'lot',code,'expiry',expiry::text) else x end order by ord) into products from jsonb_array_elements(inv.state->'products') with ordinality t(x,ord);
 patch:=jsonb_build_object('products',products,'inventoryLots',coalesce(inv.state->'inventoryLots','[]')||jsonb_build_array(lot),'lotKardex',coalesce(inv.state->'lotKardex','[]')||jsonb_build_array(ledger),'inventoryMovements',coalesce(inv.state->'inventoryMovements','[]')||jsonb_build_array(movement),'fefoProductIds',coalesce(inv.state->'fefoProductIds','[]')||jsonb_build_array(p_id));
 select updated_at into own_revision from public.erp_state where user_id=(u->>'id')::uuid;
 prev_claims:=current_setting('request.jwt.claims',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin
  result:=public.farmi_shared_inventory_commit(inv.revision,own_revision,patch);
 exception when serialization_failure then
  perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';
 end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',lid,'stock',qty,'revision',result->'inventory_revision');
end $$;
revoke all on function farmi_native_auth.lot_detail(text,bigint),farmi_native_auth.lot_open(text,bigint,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.lot_detail(text,bigint),farmi_native_auth.lot_open(text,bigint,uuid,jsonb) to farmi_native_auth_gateway;
