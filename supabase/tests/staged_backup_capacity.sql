\set ON_ERROR_STOP on
savepoint backup_capacity_test;
do $test$
declare r jsonb; before_rows bigint; a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='22222222-2222-4222-8222-222222222222'; t timestamptz:='2026-12-13T20:15:00Z';
begin
 r:=private.farmi_backup_capacity_model(312213854,18786012,357078707,16035568,t-interval '30 hours',t);
 if r->>'status' is distinct from 'low' or r->'backupHeadroomAfterExpiryBytes' is distinct from '5109390'::jsonb or r->'databaseHeadroomBytes' is distinct from '46316125'::jsonb or r->'stale' is distinct from 'true'::jsonb then raise exception 'Capacity projection mismatch';end if;
 r:=private.farmi_backup_capacity_model(312213854,0,357078707,16035568,t,t);
 if r->>'status' is distinct from 'blocked' then raise exception 'Capacity block missed';end if;
 -- Regression from aggregated Testing metadata, not real payloads.
 r:=private.farmi_backup_capacity_model(307064574,0,401946291,16036364,t,t);
 if r->>'status' is distinct from 'blocked' or r->'backupHeadroomAfterExpiryBytes' is distinct from '-8528138'::jsonb or r->'databaseHeadroomBytes' is distinct from '1447745'::jsonb then raise exception 'Current capacity regression';end if;
 r:=private.farmi_backup_capacity_model(307064574,9655304,401946291,16036364,t,t);
 if r->>'status' is distinct from 'low' or r->'backupHeadroomAfterExpiryBytes' is distinct from '1127166'::jsonb then raise exception 'Expiry projection regression';end if;
 r:=private.farmi_backup_capacity_model(100,0,419430400,100,t,t);
 if r->>'status' is distinct from 'blocked' then raise exception 'Database capacity block missed';end if;
 r:=private.farmi_backup_capacity_model(0,0,100,null,null,t);
 if r->>'status' is distinct from 'unknown' or r->'backupHeadroomAfterExpiryBytes' is distinct from 'null'::jsonb or r->'stale' is distinct from 'true'::jsonb then raise exception 'Missing estimate treated as safe';end if;
 r:=private.farmi_backup_capacity_model(100,0,100,100,t,t);
 if r->>'status' is distinct from 'estimated-fit' or r->'independentCopyVerified' is distinct from 'false'::jsonb then raise exception 'Capacity incorrectly confirms external backup';end if;
 begin perform private.farmi_backup_capacity_model(100,101,100,100,t,t);raise exception 'Invalid expired bytes accepted';exception when invalid_parameter_value then null;end;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas"}' where id=b;
 select count(*) into before_rows from private.farmi_backups;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_backup_capacity();
 if r->>'scope' is distinct from 'backup-capacity-estimate' or r->'independentCopyVerified' is distinct from 'false'::jsonb then raise exception 'Admin capacity response invalid';end if;
 if (r->>'nextScheduledSlotEstimate')::timestamptz<=now() or (r->>'nextScheduledSlotEstimate')::timestamptz>now()+interval '6 hours' or extract(hour from (r->>'nextScheduledSlotEstimate')::timestamptz at time zone 'UTC')::int%6<>0 or r->'nextSlotProjection'->>'scope' is distinct from 'backup-capacity-estimate' or (r->>'expiredAtNextSlotBytes')::bigint<(r->>'expiredBytes')::bigint then raise exception 'Next slot projection invalid';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_backup_capacity();raise exception 'Seller received capacity data';exception when insufficient_privilege then null;end;
 execute 'reset role';
 if (select count(*) from private.farmi_backups)<>before_rows then raise exception 'Capacity check modified backups';end if;
 if has_function_privilege('anon','public.farmi_backup_capacity()','EXECUTE') or has_function_privilege('service_role','public.farmi_backup_capacity()','EXECUTE') or has_function_privilege('authenticated','private.farmi_backup_capacity_model(bigint,bigint,bigint,bigint,timestamptz,timestamptz)','EXECUTE') then raise exception 'Capacity grants leak';end if;
end $test$;
rollback to savepoint backup_capacity_test;
release savepoint backup_capacity_test;
select 'Read-only backup capacity projection checks passed' as result;
