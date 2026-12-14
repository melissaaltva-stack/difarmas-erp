-- N03.2d: physical count corrections to an existing lot only.
-- No purchase, sale, financial posting, new lot or change of lot identity.
create function farmi_native_auth.lot_adjust(p_digest text,p_id bigint,p_revision uuid,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; p jsonb; l jsonb; qty numeric; delta numeric; reason text; direction text; lid text; before_lot numeric; after_lot numeric; before_stock numeric; after_stock numeric; cst numeric; stamp text; mid bigint; products jsonb; lots jsonb; ledger jsonb; movement jsonb; patch jsonb; own_revision timestamptz; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>2048 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) k where k not in ('lotId','quantity','direction','reason')) or jsonb_typeof(p_fields->'quantity') is distinct from 'number' or jsonb_typeof(p_fields->'lotId') is distinct from 'string' or jsonb_typeof(p_fields->'direction') is distinct from 'string' or jsonb_typeof(p_fields->'reason') is distinct from 'string' then return '{"invalid":true}';end if;
 qty:=(p_fields->>'quantity')::numeric;lid:=p_fields->>'lotId';direction:=p_fields->>'direction';reason:=btrim(p_fields->>'reason');
 if qty<1 or qty>100000000 or qty<>trunc(qty) or char_length(lid) not between 1 and 120 or direction not in ('increase','decrease') or char_length(reason) not between 3 and 240 then return '{"invalid":true}';end if;
 delta:=case when direction='increase' then qty else -qty end;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 if inv.revision is distinct from p_revision then return '{"conflict":true}';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(p_id);
 if p is null then return '{"missing":true}';end if;
 if nullif(p->>'archivedAt','') is not null or coalesce(p->>'itemType','Producto')<>'Producto' or p?'fractionParentId' or not coalesce(inv.state->'fefoProductIds','[]') @> jsonb_build_array(p_id) then return '{"notEligible":true}';end if;
 select x into l from jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]')) x where x->>'id'=lid and x->'productId'=to_jsonb(p_id);
 if l is null then return '{"missing":true}';end if;
 before_lot:=(l->>'quantityRemaining')::numeric;before_stock:=(p->>'stock')::numeric;cst:=(l->>'unitCost')::numeric;
 if before_stock is distinct from (select coalesce(sum((x->>'quantityRemaining')::numeric),0) from jsonb_array_elements(inv.state->'inventoryLots') x where x->'productId'=to_jsonb(p_id)) then return '{"unreconciled":true}';end if;
 if delta>0 and (l->>'expiry')::date<(clock_timestamp() at time zone 'UTC')::date then return '{"expired":true}';end if;
 -- Pilot supports count corrections only; differing valuation needs an accounting workflow.
 if cst is distinct from (p->>'cost')::numeric then return '{"valuation":true}';end if;
 after_lot:=before_lot+delta;after_stock:=before_stock+delta;
 if after_lot<0 or after_stock<0 then return '{"insufficient":true}';end if;
 if after_stock>9007199254740991 or (l->>'quantityReceived')::numeric+greatest(delta,0)>9007199254740991 then return '{"invalid":true}';end if;
 stamp:=clock_timestamp()::text;
 select greatest(coalesce(max((x->>'id')::bigint),0),floor(extract(epoch from clock_timestamp())*1000)::bigint)+1 into mid from jsonb_array_elements(coalesce(inv.state->'inventoryMovements','[]')) x;
 if mid>9007199254740991 then return '{"invalid":true}';end if;
 ledger:=jsonb_build_object('id',gen_random_uuid()::text,'lotId',lid,'productId',p_id,'productName',p->>'name','lotCode',l->>'lotCode','expiry',l->>'expiry','type','Ajuste','quantity',qty,'stockBefore',before_lot,'stockAfter',after_lot,'unitCost',cst,'reference','AJUSTE MANUAL','date',stamp,'note',reason);
 movement:=jsonb_build_object('id',mid,'productId',p_id,'productName',p->>'name','type','Ajuste','quantity',qty,'stockBefore',before_stock,'stockAfter',after_stock,'unitCost',cst,'date',stamp,'note','Ajuste de lote '||(l->>'lotCode')||': '||reason);
 select jsonb_agg(case when x->'id'=to_jsonb(p_id) then x||jsonb_build_object('stock',after_stock) else x end order by ord) into products from jsonb_array_elements(inv.state->'products') with ordinality t(x,ord);
 select jsonb_agg(case when x->>'id'=lid then x||jsonb_build_object('quantityRemaining',after_lot,'quantityReceived',(l->>'quantityReceived')::numeric+greatest(delta,0)) else x end order by ord) into lots from jsonb_array_elements(inv.state->'inventoryLots') with ordinality t(x,ord);
 patch:=jsonb_build_object('products',products,'inventoryLots',lots,'lotKardex',coalesce(inv.state->'lotKardex','[]')||jsonb_build_array(ledger),'inventoryMovements',coalesce(inv.state->'inventoryMovements','[]')||jsonb_build_array(movement));
 select updated_at into own_revision from public.erp_state where user_id=(u->>'id')::uuid;
 prev_claims:=current_setting('request.jwt.claims',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin
  result:=public.farmi_shared_inventory_commit(inv.revision,own_revision,patch);
 exception when serialization_failure then
  perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';
 end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',lid,'stock',after_stock,'lotStock',after_lot,'revision',result->'inventory_revision');
end $$;
revoke all on function farmi_native_auth.lot_adjust(text,bigint,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.lot_adjust(text,bigint,uuid,jsonb) to farmi_native_auth_gateway;
