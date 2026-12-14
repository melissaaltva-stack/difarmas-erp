-- Two distinct synthetic administrators; account scope and rollback.
do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000008';b uuid:='a6500000-0000-4000-8000-000000000009';d text:=repeat('3',64);d2 text:=repeat('4',64);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);
 fields jsonb:='{"code":"SYN-001","name":"Cliente ficticio","phone":"0000","rtn":"","email":"","address":"","active":true}'; rev timestamptz; prior_rev timestamptz; record_id bigint; result jsonb; kind text;
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(a,'native-dir-a@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-dir-b@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
  execute 'set local role farmi_native_auth_gateway';
  perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,d2);
  foreach kind in array array['customers','suppliers'] loop
   if farmi_native_auth.directory_page(repeat('0',64),kind,'',0) is not null then raise exception 'Anonymous directory read';end if;
   result:=farmi_native_auth.directory_page(d,kind,'',0);rev:=(result->>'revision')::timestamptz;prior_rev:=rev;
   if result->>'total' is distinct from '0' then raise exception 'Unexpected directory rows';end if;
   if farmi_native_auth.directory_save(d,kind,null,rev,fields||'{"creditLimit":100}') is distinct from '{"invalid":true}'::jsonb then raise exception 'Unexpected field accepted';end if;
   result:=farmi_native_auth.directory_save(d,kind,null,rev,fields);record_id:=(result->>'id')::bigint;rev:=(result->>'revision')::timestamptz;
   if record_id is null or rev is null then raise exception 'Create directory failed';end if;
   if farmi_native_auth.directory_page(d,kind,'cliente',0)->>'total' is distinct from '1' or farmi_native_auth.directory_page(d2,kind,'',0)->>'total' is distinct from '0' then raise exception 'Search or account isolation failed';end if;
   if farmi_native_auth.directory_save(d,kind,null,rev,fields||'{"code":"syn-001"}') is distinct from '{"duplicate":true}'::jsonb then raise exception 'Duplicate code accepted';end if;
   -- An intentionally wrong timestamp avoids relying on clock granularity.
   if farmi_native_auth.directory_save(d,kind,record_id,rev-interval '1 day',fields) is distinct from '{"conflict":true}'::jsonb then raise exception 'Stale revision accepted';end if;
   result:=farmi_native_auth.directory_save(d,kind,record_id,rev,fields||'{"active":false,"name":"Registro inactivo"}');
   result:=farmi_native_auth.directory_page(d,kind,'inactivo',0);
   if result->>'total' is distinct from '1' or result->'records'->0->'active' is distinct from 'false'::jsonb then raise exception 'Deactivate failed';end if;
  end loop;
  execute 'reset role';
  update auth.users as actor_account set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Solo lectura"}' where actor_account.id=a;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.directory_page(d,'customers','',0) is distinct from '{"denied":true}'::jsonb or farmi_native_auth.directory_save(d,'customers',null,null,fields) is distinct from '{"denied":true}'::jsonb then raise exception 'Restricted directory access accepted';end if;
  execute 'reset role';raise exception using errcode='P7777',message='Rollback synthetic data';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users as actor_account where actor_account.id in (a,b)) or exists(select 1 from public.erp_state where user_id in (a,b)) then raise exception 'Synthetic directory persisted';end if;
end $test$;
