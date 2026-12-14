-- All synthetic rows and sessions rolled back.
do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000003'; d text:=repeat('7',64); h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128); page jsonb;
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(a,'native-ui-smoke@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h);
  update private.farmi_shared_inventory set state=jsonb_set(state,'{products}','[{"id":765001,"code":"TEST","name":"Producto ficticio","stock":7,"cost":99,"internalNote":"PRIVATE"}]') where singleton;
  if exists(select 1 from unnest(array['anon','authenticated','service_role','farmi_native_auth_service']) x(role_name) where has_function_privilege(x.role_name,'farmi_native_auth.inventory_page(text,integer)','EXECUTE') or has_table_privilege(x.role_name,'private.farmi_shared_inventory','UPDATE')) then raise exception 'Untrusted direct inventory privilege';end if;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.inventory_page(repeat('0',64),0) is not null then raise exception 'Anonymous inventory read';end if;
  perform farmi_native_auth.issue_session(a,h,d);
  page:=farmi_native_auth.inventory_page(d,0);
  if page->'products' is distinct from '[{"id":765001,"code":"TEST","name":"Producto ficticio","stock":7}]'::jsonb or page->>'total' is distinct from '1' then raise exception 'Unexpected product projection';end if;
  if farmi_native_auth.inventory_page(d,50)->'products' is distinct from '[]'::jsonb then raise exception 'Invalid end page';end if;
  execute 'reset role';
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=a;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.inventory_page(d,0) is distinct from '{"denied":true}'::jsonb then raise exception 'Restricted role received inventory';end if;
  perform farmi_native_auth.revoke_session(d);
  if farmi_native_auth.inventory_page(d,0) is not null then raise exception 'Revoked session accepted';end if;
  execute 'reset role';
  raise exception using errcode='P7777',message='Rollback synthetic data';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=a) then raise exception 'Synthetic UI account persisted';end if;
end $test$;
