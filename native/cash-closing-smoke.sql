do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000056';b uuid:='a6500000-0000-4000-8000-000000000057';d text:=repeat('b6',32);other text:=repeat('b7',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);sid uuid;rev uuid;old_rev uuid;op uuid:=gen_random_uuid();r jsonb;original jsonb;inv jsonb;
begin
 begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-cash-close@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-cash-close-other@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
 insert into public.erp_state(user_id,state) values(a,'{"sales":[],"settings":{}}') on conflict(user_id) do nothing;
 select state into original from public.erp_state where user_id=a;select state into inv from private.farmi_shared_inventory where singleton;
 execute 'set local role farmi_native_auth_gateway';
 perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,other);
 r:=farmi_native_auth.cash_shift_open(d,gen_random_uuid(),250.50);sid:=(r#>>'{shift,id}')::uuid;old_rev:=(r#>>'{shift,revision}')::uuid;
 r:=farmi_native_auth.cash_entry_add(d,sid,old_rev,gen_random_uuid(),'income',100,'Ingreso ficticio');rev:=(r#>>'{shift,revision}')::uuid;
 if farmi_native_auth.cash_shift_close(d,sid,old_rev,op,350.50,'') is distinct from '{"conflict":true}'::jsonb then raise exception 'Stale close accepted';end if;
 if farmi_native_auth.cash_shift_close(d,sid,rev,op,345.50,'') is distinct from '{"reasonRequired":true}'::jsonb then raise exception 'Unexplained difference accepted';end if;
 if farmi_native_auth.cash_shift_close(other,sid,rev,op,350.50,'') is distinct from '{"missing":true}'::jsonb or farmi_native_auth.cash_shift_close(repeat('00',32),sid,rev,op,350.50,'') is not null then raise exception 'Close permission failed';end if;
 r:=farmi_native_auth.cash_shift_close(d,sid,rev,op,345.50,'Faltante ficticio');
 if r#>>'{shift,status}' is distinct from 'closed' or r#>'{closure,expected}' is distinct from '350.50'::jsonb or r#>'{closure,counted}' is distinct from '345.50'::jsonb or r#>'{closure,difference}' is distinct from '-5'::jsonb or r->'duplicate' is distinct from 'false'::jsonb then raise exception 'Close amounts mismatch';end if;
 r:=farmi_native_auth.cash_shift_close(d,sid,rev,op,345.50,'Faltante ficticio');
 if r->'duplicate' is distinct from 'true'::jsonb then raise exception 'Closing retry mismatch';end if;
 if farmi_native_auth.cash_shift_close(d,sid,rev,op,346,'Faltante ficticio') is distinct from '{"duplicateConflict":true}'::jsonb or farmi_native_auth.cash_shift_close(d,sid,rev,gen_random_uuid(),345.50,'Faltante ficticio') is distinct from '{"closed":true}'::jsonb then raise exception 'Duplicate closing accepted';end if;
 if farmi_native_auth.cash_entry_add(d,sid,rev,gen_random_uuid(),'income',1,'Despues del cierre') is distinct from '{"closed":true}'::jsonb then raise exception 'Closed shift modified';end if;
 if farmi_native_auth.cash_shift_current(d)->'shift' is distinct from 'null'::jsonb then raise exception 'Closed shift remains active';end if;
 r:=farmi_native_auth.cash_closures(d,0);
 if r->'total' is distinct from '1'::jsonb or r#>>'{records,0,shift,id}' is distinct from sid::text or r#>'{records,0,closure,difference}' is distinct from '-5'::jsonb or farmi_native_auth.cash_closures(other,0)->'total' is distinct from '0'::jsonb or farmi_native_auth.cash_closures(d,50)->'records' is distinct from '[]'::jsonb then raise exception 'Closing history mismatch';end if;
 r:=farmi_native_auth.cash_shift_open(d,gen_random_uuid(),0);sid:=(r#>>'{shift,id}')::uuid;rev:=(r#>>'{shift,revision}')::uuid;
 r:=farmi_native_auth.cash_shift_close(d,sid,rev,gen_random_uuid(),0,'');
 if r#>'{closure,difference}' is distinct from '0'::jsonb then raise exception 'Exact closing failed';end if;
 execute 'reset role';
 if has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_closures','SELECT') or has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_closures','UPDATE') or has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_closures','INSERT') or has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_closures','DELETE') then raise exception 'Closing table exposed';end if;
 if (select state from public.erp_state where user_id=a) is distinct from original or (select state from private.farmi_shared_inventory where singleton) is distinct from inv then raise exception 'Cash closing mutated ERP';end if;
 raise exception using errcode='P7777',message='Rollback synthetic cash closing';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id in (a,b)) then raise exception 'Closing fixture persisted';end if;
end $test$;
