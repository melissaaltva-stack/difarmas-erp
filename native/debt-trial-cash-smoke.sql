do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000067';b uuid:='a6500000-0000-4000-8000-000000000068';d text:=repeat('ce',32);other text:=repeat('cf',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);
 op uuid:=gen_random_uuid();op2 uuid:=gen_random_uuid();op3 uuid:=gen_random_uuid();shift uuid;sr uuid;sr_old uuid;dr text;pr text;r jsonb;original jsonb;inv jsonb;
begin
 begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-debt-cash@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-debt-cash-other@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
 original:=jsonb_build_object('receivables',jsonb_build_array(jsonb_build_object('id',1,'saleId',10,'customer','Cliente ficticio','total',100,'paid',0)),
 'payables',jsonb_build_array(jsonb_build_object('id',1,'purchaseId',20,'supplier','Proveedor ficticio','total',80,'paid',0)),
 'sales',jsonb_build_array(jsonb_build_object('id',10,'invoiceNumber','VENTA-FICTICIA')),'purchases',jsonb_build_array(jsonb_build_object('id',20,'invoiceNumber','COMPRA-FICTICIA')),'paymentTransactions','[]'::jsonb);
 insert into public.erp_state(user_id,state) values(a,original),(b,'{}');
 select state into inv from private.farmi_shared_inventory where singleton;
 execute 'set local role farmi_native_auth_gateway';perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,other);
 r:=farmi_native_auth.debt_trial_payment(d,'receivable',1,true,null,null,null,null,null);dr:=r->>'revision';
 r:=farmi_native_auth.debt_trial_payment(d,'payable',1,true,null,null,null,null,null);pr:=r->>'revision';
 if farmi_native_auth.debt_trial_cash_pay(d,'receivable',1,true,op,dr,25,'',gen_random_uuid(),gen_random_uuid()) is distinct from '{"missingShift":true}'::jsonb then raise exception 'Missing shift accepted';end if;
 r:=farmi_native_auth.cash_shift_open(d,gen_random_uuid(),10);shift:=(r#>>'{shift,id}')::uuid;sr:=(r#>>'{shift,revision}')::uuid;sr_old:=sr;
 if farmi_native_auth.debt_trial_cash_pay(other,'receivable',1,true,op,dr,25,'',shift,sr) is distinct from '{"missingShift":true}'::jsonb then raise exception 'Foreign shift accepted';end if;
 if farmi_native_auth.debt_trial_cash_pay(d,'payable',1,true,op2,pr,20,'',shift,sr) is distinct from '{"insufficient":true}'::jsonb then raise exception 'Insufficient cash accepted';end if;
 if farmi_native_auth.debt_trial_cash_pay(d,'receivable',1,true,op,dr,101,'',shift,sr) is distinct from '{"exceedsBalance":true}'::jsonb then raise exception 'Excess debt payment accepted';end if;
 r:=farmi_native_auth.debt_trial_cash_pay(d,'receivable',1,true,op,dr,25,'',shift,sr);
 if r#>'{payment,balanceAfter}' is distinct from '75'::jsonb or r#>'{cashEntry,balanceAfter}' is distinct from '35'::jsonb or r->'duplicate' is distinct from 'false'::jsonb then raise exception 'Linked collection mismatch';end if;
 r:=farmi_native_auth.debt_trial_cash_pay(d,'receivable',1,true,op,dr,25,'',shift,sr);
 if r->'duplicate' is distinct from 'true'::jsonb then raise exception 'Linked replay mismatch';end if;
 if farmi_native_auth.debt_trial_cash_pay(d,'payable',1,true,op2,pr,20,'',shift,sr) is distinct from '{"cashConflict":true}'::jsonb then raise exception 'Stale shift accepted';end if;
 r:=farmi_native_auth.cash_shift_current(d);sr:=(r#>>'{shift,revision}')::uuid;
 r:=farmi_native_auth.debt_trial_cash_pay(d,'payable',1,true,op2,pr,20,'',shift,sr);
 if r#>'{payment,balanceAfter}' is distinct from '60'::jsonb or r#>'{cashEntry,balanceAfter}' is distinct from '15'::jsonb then raise exception 'Linked supplier payment mismatch';end if;
 r:=farmi_native_auth.cash_shift_current(d);sr:=(r#>>'{shift,revision}')::uuid;
 r:=farmi_native_auth.cash_shift_close(d,shift,sr,gen_random_uuid(),15,'');
 if r#>'{closure,expected}' is distinct from '15'::jsonb or r#>'{closure,totals,count}' is distinct from '2'::jsonb then raise exception 'Linked closing mismatch';end if;
 r:=farmi_native_auth.debt_trial_cash_pay(d,'receivable',1,true,op,dr,25,'',shift,sr_old);
 if r->'duplicate' is distinct from 'true'::jsonb then raise exception 'Closed shift replay mismatch';end if;
 if farmi_native_auth.debt_trial_cash_pay(d,'receivable',1,true,op3,dr,1,'',shift,sr) is distinct from '{"closed":true}'::jsonb then raise exception 'Closed shift accepted';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_native_debt_trial_payments where owner_id=a)<>2 or (select count(*) from private.farmi_native_cash_entries where shift_id=shift)<>2 or (select count(*) from private.farmi_native_debt_cash_links where shift_id=shift)<>2 or (select state from public.erp_state where user_id=a) is distinct from original or (select state from private.farmi_shared_inventory where singleton) is distinct from inv then raise exception 'Atomic ledger isolation mismatch';end if;
 raise exception using errcode='P7777',message='Rollback linked fixtures';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id in(a,b)) or exists(select 1 from private.farmi_native_debt_cash_links where shift_id=shift) then raise exception 'Linked fixture persisted';end if;
end $test$;
