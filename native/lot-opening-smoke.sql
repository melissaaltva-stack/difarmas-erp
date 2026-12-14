-- Synthetic opening and invalid operations, all rolled back.
do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000006';d text:=repeat('6',64);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);
 fields jsonb:='{"code":"LOT-TEST","name":"Producto ficticio","laboratory":"Lab","category":"Prueba","presentation":"Caja","minStock":2,"cost":10,"retail":16.67,"wholesale":12.5,"taxRate":0}';
 opening jsonb; id bigint; v uuid; v2 uuid; r jsonb; snapshot jsonb; old_audit bigint;
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(a,'native-lot-smoke@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h);
  execute 'set local role farmi_native_auth_gateway';
  perform farmi_native_auth.issue_session(a,h,d);
  v:=(farmi_native_auth.catalog_detail(d,null)->>'revision')::uuid;
  r:=farmi_native_auth.catalog_save(d,null,v,fields);id:=(r->>'id')::bigint;v:=(r->>'revision')::uuid;
  opening:=jsonb_build_object('quantity',7,'lotCode','SYN-LOT','expiry',((clock_timestamp() at time zone 'UTC')::date+180)::text,'reason','Conteo inicial ficticio');
  if farmi_native_auth.lot_detail(d,id)->'eligible' is distinct from 'true'::jsonb then raise exception 'Fresh product not eligible';end if;
  if farmi_native_auth.lot_open(d,id,v,opening||'{"quantity":0.5}') is distinct from '{"invalid":true}'::jsonb then raise exception 'Fractional opening accepted';end if;
  if farmi_native_auth.lot_open(d,id,v,opening||'{"expiry":"2000-01-01"}') is distinct from '{"expired":true}'::jsonb then raise exception 'Expired opening accepted';end if;
  if farmi_native_auth.lot_open(d,id,v,opening||'{"cost":0}') is distinct from '{"invalid":true}'::jsonb then raise exception 'Cost injection accepted';end if;
  execute 'reset role';
  select count(*) into old_audit from private.farmi_inventory_audit;
  execute 'set local role farmi_native_auth_gateway';
  r:=farmi_native_auth.lot_open(d,id,v,opening);v2:=(r->>'revision')::uuid;
  if r->>'stock' is distinct from '7' or v2 is null or v2=v then raise exception 'Opening failed';end if;
  r:=farmi_native_auth.lot_detail(d,id);
  if r->>'stock' is distinct from '7' or r->'enabled' is distinct from 'true'::jsonb or r->'eligible' is distinct from 'false'::jsonb or jsonb_array_length(r->'lots')<>1 or r->'lots'->0->>'quantityRemaining' is distinct from '7' or r->'kardex'->0->>'type' is distinct from 'Apertura' then raise exception 'Opening reconciliation failed';end if;
  if farmi_native_auth.lot_open(d,id,v,opening) is distinct from '{"conflict":true}'::jsonb or farmi_native_auth.lot_open(d,id,v2,opening) is distinct from '{"notEligible":true}'::jsonb then raise exception 'Duplicate opening accepted';end if;
  execute 'reset role';
  select state into snapshot from private.farmi_shared_inventory where singleton;
  if not (snapshot->'fefoProductIds' @> jsonb_build_array(id)) or not exists(select 1 from jsonb_array_elements(snapshot->'inventoryMovements') x where x->'productId'=to_jsonb(id) and x->>'stockAfter'='7' and x->>'stockBefore'='0') or (select count(*) from private.farmi_inventory_audit)<>old_audit+1 then raise exception 'Stock ledger or audit missing';end if;
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Solo lectura"}' where id=a;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.lot_open(d,id,v2,opening) is distinct from '{"denied":true}'::jsonb then raise exception 'Read-only opening accepted';end if;
  execute 'reset role';
  if (select state from private.farmi_shared_inventory where singleton) is distinct from snapshot then raise exception 'Rejected operations mutated data';end if;
  raise exception using errcode='P7777',message='Rollback synthetic data';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=a) then raise exception 'Synthetic account persisted';end if;
end $test$;
