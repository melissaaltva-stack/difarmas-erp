do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000005';d text:=repeat('9',64);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);
 fields jsonb:='{"code":"NATIVE-TEST","name":"Producto ficticio","laboratory":"Lab","category":"Prueba","presentation":"Caja","minStock":2,"cost":10,"retail":16.67,"wholesale":12.5,"taxRate":0}';
 v uuid; v2 uuid; ident bigint; result jsonb; before_state jsonb; before_audit bigint;
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(a,'native-catalog-smoke@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h);
  select state into before_state from private.farmi_shared_inventory where singleton;
  select count(*) into before_audit from private.farmi_inventory_audit;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.catalog_detail(repeat('0',64),null) is not null then raise exception 'Anonymous detail';end if;
  perform farmi_native_auth.issue_session(a,h,d);
  v:=(farmi_native_auth.catalog_detail(d,null)->>'revision')::uuid;
  if farmi_native_auth.catalog_save(d,null,v,fields||'{"stock":10}') is distinct from '{"invalid":true}'::jsonb then raise exception 'Stock injection accepted';end if;
  result:=farmi_native_auth.catalog_save(d,null,v,fields);ident:=(result->>'id')::bigint;v2:=(result->>'revision')::uuid;
  if ident is null or v2 is null or v2=v then raise exception 'Create failed';end if;
  if farmi_native_auth.catalog_save(d,ident,v,fields) is distinct from '{"conflict":true}'::jsonb then raise exception 'Stale revision accepted';end if;
  if farmi_native_auth.catalog_save(d,null,v2,fields||'{"code":"native-test"}') is distinct from '{"duplicate":true}'::jsonb then raise exception 'Duplicate code accepted';end if;
  result:=farmi_native_auth.catalog_save(d,ident,v2,fields||'{"name":"Editado","retail":20}');
  if (farmi_native_auth.catalog_detail(d,ident)->'product'->>'name') is distinct from 'Editado' or (farmi_native_auth.catalog_detail(d,ident)->'product'->>'stock') is distinct from '0' then raise exception 'Edit failed';end if;
  execute 'reset role';
  if (select state-'products' from private.farmi_shared_inventory where singleton) is distinct from before_state-'products' then raise exception 'Unrelated inventory changed';end if;
  if (select count(*) from private.farmi_inventory_audit)<>before_audit+2 then raise exception 'Audit missing';end if;
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Solo lectura"}' where id=a;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.catalog_detail(d,ident) is distinct from '{"denied":true}'::jsonb or farmi_native_auth.catalog_save(d,ident,(result->>'revision')::uuid,fields) is distinct from '{"denied":true}'::jsonb then raise exception 'Read-only can edit';end if;
  execute 'reset role';raise exception using errcode='P7777',message='Rollback synthetic data';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=a) then raise exception 'Synthetic account persisted';end if;
end $test$;
