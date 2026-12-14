-- Narrow administrator-only catalog operations, no direct stock or ledger changes.
create function farmi_native_auth.catalog_detail(p_digest text,p_id bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; p jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton;
 if not found then raise exception 'Inventory unavailable';end if;
 if p_id is not null then
  select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(p_id);
  if p is null then return '{"missing":true}';end if;
  if nullif(p->>'archivedAt','') is not null then return '{"denied":true}';end if;
 end if;
 return jsonb_build_object('revision',inv.revision,'product',case when p is null then null else jsonb_build_object('id',p->'id','code',p->'code','name',p->'name','laboratory',p->'laboratory','category',p->'category','presentation',p->'presentation','minStock',p->'minStock','stock',p->'stock','cost',p->'cost','retail',p->'retail','wholesale',p->'wholesale','taxRate',case when p->'taxEnabled'='true'::jsonb then coalesce(p->'taxRate','0') else '0'::jsonb end) end);
end $$;
create function farmi_native_auth.catalog_save(p_digest text,p_id bigint,p_revision uuid,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; p jsonb; next_p jsonb; next_rows jsonb; k text; n numeric; ident bigint; prev_claims text; own_revision timestamptz; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>4096 or exists(select 1 from jsonb_object_keys(p_fields) x where x not in ('code','name','laboratory','category','presentation','minStock','cost','retail','wholesale','taxRate')) then return '{"invalid":true}';end if;
 foreach k in array array['code','name','laboratory','category','presentation'] loop
  if jsonb_typeof(p_fields->k) is distinct from 'string' or char_length(btrim(p_fields->>k))>120 or (k in ('code','name') and btrim(p_fields->>k)='') then return '{"invalid":true}';end if;
  p_fields:=jsonb_set(p_fields,array[k],to_jsonb(btrim(p_fields->>k)));
 end loop;
 foreach k in array array['minStock','cost','retail','wholesale','taxRate'] loop
  if jsonb_typeof(p_fields->k) is distinct from 'number' then return '{"invalid":true}';end if;
  n:=(p_fields->>k)::numeric;
  if n<0 or n>100000000 or (k='minStock' and n<>trunc(n)) or (k='taxRate' and n not in (0,15,18)) or (k in ('cost','retail','wholesale') and n<>round(n,2)) then return '{"invalid":true}';end if;
 end loop;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 if p_revision is distinct from inv.revision then return '{"conflict":true}';end if;
 -- Recheck current permissions after obtaining the shared lock.
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if exists(select 1 from jsonb_array_elements(inv.state->'products') x where lower(btrim(x->>'code'))=lower(p_fields->>'code') and (p_id is null or x->'id'<>to_jsonb(p_id))) then return '{"duplicate":true}';end if;
 if p_id is null then
  select greatest(coalesce(max((x->>'id')::bigint),0),floor(extract(epoch from clock_timestamp())*1000)::bigint)+1 into ident from jsonb_array_elements(inv.state->'products') x;
  if ident>9007199254740991 then return '{"invalid":true}';end if;
  p:=jsonb_build_object('id',ident,'itemType','Producto','stock',0,'lot','','expiry','','supplier','','priceIncludesTax',false);
 else
  ident:=p_id;
  select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(ident);
  if p is null then return '{"missing":true}';end if;
  if nullif(p->>'archivedAt','') is not null or p->'priceIncludesTax'='true'::jsonb then return '{"denied":true}';end if;
  -- Weighted-average cost of stocked products changes only through purchase flow.
  if p->'stock' is distinct from '0'::jsonb and p->'cost' is distinct from p_fields->'cost' then return '{"stockCost":true}';end if;
 end if;
 next_p:=p||p_fields||jsonb_build_object('taxEnabled',(p_fields->>'taxRate')::numeric>0);
 if p_id is null then next_rows:=inv.state->'products'||jsonb_build_array(next_p);
 else select jsonb_agg(case when x->'id'=to_jsonb(ident) then next_p else x end order by ord) into next_rows from jsonb_array_elements(inv.state->'products') with ordinality t(x,ord);
 end if;
 select updated_at into own_revision from public.erp_state where user_id=(u->>'id')::uuid;
 prev_claims:=current_setting('request.jwt.claims',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin
  result:=public.farmi_shared_inventory_commit(inv.revision,own_revision,jsonb_build_object('products',next_rows));
 exception when serialization_failure then
  perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';
 end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',ident,'revision',result->'inventory_revision');
end $$;
revoke all on function farmi_native_auth.catalog_detail(text,bigint),farmi_native_auth.catalog_save(text,bigint,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.catalog_detail(text,bigint),farmi_native_auth.catalog_save(text,bigint,uuid,jsonb) to farmi_native_auth_gateway;
