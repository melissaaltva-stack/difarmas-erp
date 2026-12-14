-- Rollback-only: 53 synthetic products, permissions and filters.
do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000004';d text:=repeat('8',64);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);result jsonb;
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(a,'native-search-smoke@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h);
  update private.farmi_shared_inventory set state=jsonb_set(state,'{products}',(select jsonb_agg(jsonb_build_object('id',765100+i,'code','SYN-'||lpad(i::text,3,'0'),'name','Producto '||lpad(i::text,3,'0'),'laboratory',case when i<=2 then 'Laboratorio A' else 'Laboratorio B' end,'category','Prueba','presentation','Caja','stock',case when i=1 then 0 when i=2 then 2 else 10 end,'minStock',3,'archivedAt',case when i=53 then '2026-01-01' else null end,'cost',999,'internalNote','PRIVATE') order by i) from generate_series(1,53) i)) where singleton;
  if exists(select 1 from unnest(array['anon','authenticated','service_role','farmi_native_auth_service']) x(role_name) where has_function_privilege(x.role_name,'farmi_native_auth.inventory_search(text,integer,text,text)','EXECUTE') or has_table_privilege(x.role_name,'private.farmi_shared_inventory','UPDATE')) then raise exception 'Unexpected direct grants';end if;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.inventory_search(repeat('0',64),0,'','all') is not null then raise exception 'Anonymous read accepted';end if;
  perform farmi_native_auth.issue_session(a,h,d);
  result:=farmi_native_auth.inventory_search(d,0,'','all');
  if result->>'total' is distinct from '52' or jsonb_array_length(result->'products')<>50 or result->'products'->0 ? 'cost' or result->'products'->0 ? 'internalNote' then raise exception 'Invalid catalog page/projection';end if;
  if jsonb_array_length(farmi_native_auth.inventory_search(d,50,'','all')->'products')<>2 then raise exception 'Second page mismatch';end if;
  if farmi_native_auth.inventory_search(d,0,'laboratorio a','all')->>'total' is distinct from '2' then raise exception 'Laboratory search failed';end if;
  if farmi_native_auth.inventory_search(d,0,'SYN-002','low')->>'total' is distinct from '1' then raise exception 'Low stock filter failed';end if;
  if farmi_native_auth.inventory_search(d,0,'','zero')->>'total' is distinct from '1' then raise exception 'Zero stock filter failed';end if;
  if farmi_native_auth.inventory_search(d,0,'','available')->>'total' is distinct from '51' then raise exception 'Available stock filter failed';end if;
  if farmi_native_auth.inventory_search(d,0,'','archived')->>'total' is distinct from '1' then raise exception 'Archived filter failed';end if;
  if farmi_native_auth.inventory_search(d,0,'%','all')->>'total' is distinct from '0' then raise exception 'Wildcard interpreted';end if;
  begin perform farmi_native_auth.inventory_search(d,1,'','all');raise exception 'Invalid offset accepted';exception when invalid_parameter_value then null;end;
  execute 'reset role';
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=a;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.inventory_search(d,0,'','all') is distinct from '{"denied":true}'::jsonb then raise exception 'Restricted role accepted';end if;
  perform farmi_native_auth.revoke_session(d);
  if farmi_native_auth.inventory_search(d,0,'','all') is not null then raise exception 'Revoked session accepted';end if;
  execute 'reset role';raise exception using errcode='P7777',message='Rollback synthetic data';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=a) then raise exception 'Synthetic search account persisted';end if;
end $test$;
