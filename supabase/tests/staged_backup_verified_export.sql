\set ON_ERROR_STOP on
savepoint verified_export_fixture;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='22222222-2222-4222-8222-222222222222'; ident uuid; bad uuid; p jsonb; hash_value text; result jsonb; kind_value text;
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas"}' where id=b;
 foreach kind_value in array array['farmi-logical-backup-v1','farmi-logical-backup-v2'] loop
  p:=jsonb_build_object('format',kind_value,'largeId',9007199254740993::numeric,'precise',1.230000000000000001::numeric,'unicode','Ñ / farmacia');
  hash_value:=encode(extensions.digest(convert_to(p::text,'UTF8'),'sha256'),'hex');
  insert into private.farmi_backups(kind,expires_at,bytes,checksum,payload) values('automatic',now()+interval '1 day',pg_column_size(p),hash_value,p) returning id into ident;
  execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
  result:=public.farmi_download_backup_verified(ident);
  if result->>'payloadText' is distinct from p::text or result->>'checksum' is distinct from hash_value or result->>'payloadFormat' is distinct from kind_value or result->>'format' is distinct from 'farmi-verified-export-v1' then raise exception 'Exact text export mismatch';end if;
  execute 'reset role';
  if not exists(select 1 from private.farmi_backup_access_log l where l.backup_id=ident and l.actor_id=a and l.action='download') then raise exception 'Download not audited';end if;
 end loop;
 insert into private.farmi_backups(kind,expires_at,bytes,checksum,payload) values('automatic',now()+interval '1 day',pg_column_size(p),repeat('0',64),p) returning id into bad;
 execute 'set local role authenticated';
 begin perform public.farmi_download_backup_verified(bad);raise exception 'Corrupt backup exported';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_download_backup_verified(ident);raise exception 'Seller downloaded backup';exception when insufficient_privilege then null;end;
 execute 'reset role';
 if exists(select 1 from private.farmi_backup_access_log where backup_id=bad) then raise exception 'Corrupt backup audit false positive';end if;
 if has_function_privilege('anon','public.farmi_download_backup_verified(uuid)','EXECUTE') or has_function_privilege('service_role','public.farmi_download_backup_verified(uuid)','EXECUTE') then raise exception 'Export privilege leak';end if;
end $test$;
rollback to savepoint verified_export_fixture;
release savepoint verified_export_fixture;
select 'Verified backup export exact text and access checks passed' as result;
