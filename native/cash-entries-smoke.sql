do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000054';b uuid:='a6500000-0000-4000-8000-000000000055';d text:=repeat('b4',32);other text:=repeat('b5',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);sid uuid;rev uuid;old_rev uuid;op uuid:=gen_random_uuid();r jsonb;original jsonb;inv jsonb;
begin
 begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-cash-moves@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-cash-moves-other@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
 insert into public.erp_state(user_id,state) values(a,'{"sales":[],"settings":{}}') on conflict(user_id) do nothing;
 select state into original from public.erp_state where user_id=a;select state into inv from private.farmi_shared_inventory where singleton;
 execute 'set local role farmi_native_auth_gateway';
 perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,other);
 r:=farmi_native_auth.cash_shift_open(d,gen_random_uuid(),250.50);sid:=(r#>>'{shift,id}')::uuid;rev:=(r#>>'{shift,revision}')::uuid;old_rev:=rev;
 if farmi_native_auth.cash_entries(d,sid,0)#>'{totals,balance}' is distinct from '250.50'::jsonb then raise exception 'Initial balance mismatch';end if;
 if farmi_native_auth.cash_entry_add(d,sid,rev,op,'expense',251,'Ficticio') is distinct from '{"insufficient":true}'::jsonb then raise exception 'Overdraft accepted';end if;
 if farmi_native_auth.cash_entry_add(d,sid,rev,op,'income',1.001,'Ficticio') is distinct from '{"invalid":true}'::jsonb then raise exception 'Invalid precision accepted';end if;
 r:=farmi_native_auth.cash_entry_add(d,sid,rev,op,'income',100,'Ingreso ficticio');
 if r#>'{totals,balance}' is distinct from '350.50'::jsonb or r->'duplicate' is distinct from 'false'::jsonb then raise exception 'Income mismatch';end if;
 rev:=(r#>>'{shift,revision}')::uuid;
 if rev is null or rev=old_rev then raise exception 'Revision not changed';end if;
 r:=farmi_native_auth.cash_entry_add(d,sid,old_rev,op,'income',100,'Ingreso ficticio');
 if r->'duplicate' is distinct from 'true'::jsonb or r#>'{totals,count}' is distinct from '1'::jsonb then raise exception 'Idempotency mismatch';end if;
 if farmi_native_auth.cash_entry_add(d,sid,rev,op,'income',101,'Ingreso ficticio') is distinct from '{"duplicateConflict":true}'::jsonb or farmi_native_auth.cash_entry_add(d,sid,old_rev,gen_random_uuid(),'expense',25,'Egreso ficticio') is distinct from '{"conflict":true}'::jsonb then raise exception 'Conflict missed';end if;
 r:=farmi_native_auth.cash_entry_add(d,sid,rev,gen_random_uuid(),'expense',50.25,'Egreso ficticio');
 if r#>'{totals,balance}' is distinct from '300.25'::jsonb or r#>'{totals,income}' is distinct from '100'::jsonb or r#>'{totals,expense}' is distinct from '50.25'::jsonb then raise exception 'Expense mismatch';end if;
 r:=farmi_native_auth.cash_entries(d,sid,0);
 if r#>'{totals,count}' is distinct from '2'::jsonb or r#>>'{records,0,kind}' is distinct from 'expense' or r#>'{records,0,balanceAfter}' is distinct from '300.25'::jsonb or r#>>'{records,1,kind}' is distinct from 'income' then raise exception 'Ledger history mismatch';end if;
 if farmi_native_auth.cash_entries(d,sid,50)->'records' is distinct from '[]'::jsonb or farmi_native_auth.cash_entries(other,sid,0) is distinct from '{"missing":true}'::jsonb or farmi_native_auth.cash_entries(repeat('00',32),sid,0) is not null or farmi_native_auth.cash_entry_add(other,sid,rev,gen_random_uuid(),'income',1,'Otro usuario') is distinct from '{"missing":true}'::jsonb then raise exception 'Ledger isolation or paging mismatch';end if;
 execute 'reset role';
 if has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_entries','SELECT') or has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_entries','INSERT') or has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_entries','UPDATE') or has_table_privilege('farmi_native_auth_gateway','private.farmi_native_cash_entries','DELETE') then raise exception 'Ledger table exposed';end if;
 if (select state from public.erp_state where user_id=a) is distinct from original or (select state from private.farmi_shared_inventory where singleton) is distinct from inv then raise exception 'Cash movement mutated ERP';end if;
 raise exception using errcode='P7777',message='Rollback synthetic cash entries';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id in (a,b)) then raise exception 'Cash entries fixture persisted';end if;
end $test$;
