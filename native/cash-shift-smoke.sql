do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000052';b uuid:='a6500000-0000-4000-8000-000000000053';d text:=repeat('b2',32);other text:=repeat('b3',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);op uuid:=gen_random_uuid();r jsonb;sid uuid;original jsonb;inv jsonb;
begin
 begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-cash@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-cash-other@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
 insert into public.erp_state(user_id,state) values(a,'{"sales":[],"settings":{}}') on conflict(user_id) do nothing;
 select state into original from public.erp_state where user_id=a;select state into inv from private.farmi_shared_inventory where singleton;
 execute 'set local role farmi_native_auth_gateway';
 perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,other);
 if farmi_native_auth.cash_shift_current(repeat('00',32)) is not null or farmi_native_auth.cash_shift_open(repeat('00',32),op,100) is not null then raise exception 'Anonymous cash access accepted';end if;
 if farmi_native_auth.cash_shift_current(d)->'shift' is distinct from 'null'::jsonb then raise exception 'Unexpected open shift';end if;
 if farmi_native_auth.cash_shift_open(d,op,-1) is distinct from '{"invalid":true}'::jsonb or farmi_native_auth.cash_shift_open(d,op,1.001) is distinct from '{"invalid":true}'::jsonb then raise exception 'Invalid opening accepted';end if;
 r:=farmi_native_auth.cash_shift_open(d,op,250.50);sid:=(r#>>'{shift,id}')::uuid;
 if sid is null or r#>'{shift,openingAmount}' is distinct from '250.50'::jsonb or r->'realCashEnabled' is distinct from 'false'::jsonb or r->'duplicate' is distinct from 'false'::jsonb then raise exception 'Opening mismatch';end if;
 r:=farmi_native_auth.cash_shift_open(d,op,250.50);
 if r->'duplicate' is distinct from 'true'::jsonb or r#>>'{shift,id}' is distinct from sid::text then raise exception 'Idempotent opening failed';end if;
 if farmi_native_auth.cash_shift_open(d,op,251) is distinct from '{"duplicateConflict":true}'::jsonb or farmi_native_auth.cash_shift_open(d,gen_random_uuid(),0) is distinct from '{"alreadyOpen":true}'::jsonb then raise exception 'Duplicate shift accepted';end if;
 if farmi_native_auth.cash_shift_current(d)#>>'{shift,id}' is distinct from sid::text or farmi_native_auth.cash_shift_current(other)->'shift' is distinct from 'null'::jsonb then raise exception 'Shift isolation mismatch';end if;
 r:=farmi_native_auth.cash_shift_open(other,op,0);
 if r#>'{shift,openingAmount}' is distinct from '0'::jsonb or r#>>'{shift,id}' is not distinct from sid::text then raise exception 'Independent zero opening failed';end if;
 execute 'reset role';
 if has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_shifts','SELECT') or has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_shifts','INSERT') then raise exception 'Cash table exposed';end if;
 if (select count(*) from private.farmi_native_cash_shifts where owner_id in (a,b))<>2 or (select state from public.erp_state where user_id=a) is distinct from original or (select state from private.farmi_shared_inventory where singleton) is distinct from inv then raise exception 'Cash opening mutated ERP';end if;
 raise exception using errcode='P7777',message='Rollback synthetic cash';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id in (a,b)) then raise exception 'Cash fixture persisted';end if;
end $test$;
