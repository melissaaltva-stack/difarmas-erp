do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000060';b uuid:='a6500000-0000-4000-8000-000000000061';d text:=repeat('ca',32);other text:=repeat('cb',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);
 op uuid:='a6500000-0000-4000-8000-000000000062';op2 uuid:='a6500000-0000-4000-8000-000000000063';op3 uuid:='a6500000-0000-4000-8000-000000000064';r jsonb;rev text;old_rev text;original jsonb;inv jsonb;cash_count bigint;today date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
begin
 begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-debt-trial@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-debt-trial-other@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
 original:=jsonb_build_object('receivables',jsonb_build_array(jsonb_build_object('id',1,'saleId',10,'customer','Cliente ficticio','total',100,'paid',30,'creditNotes',10,'debitNotes',5,'dueDate',today::text)),
 'payables',jsonb_build_array(jsonb_build_object('id',1,'purchaseId',20,'supplier','Proveedor ficticio','total',80,'paid',0),jsonb_build_object('id',2,'purchaseId',21,'supplier','Proveedor sin documento','total',40,'paid',0)),
 'sales',jsonb_build_array(jsonb_build_object('id',10,'invoiceNumber','VENTA-FICTICIA')),'purchases',jsonb_build_array(jsonb_build_object('id',20,'invoiceNumber','COMPRA-FICTICIA')),
 'paymentTransactions',jsonb_build_array(jsonb_build_object('id',1,'type','Cobro','accountId',1,'party','Cliente ficticio','amount',30,'date',today::text,'paymentMethod','Efectivo')));
 insert into public.erp_state(user_id,state) values(a,original),(b,'{}');
 select state into inv from private.farmi_shared_inventory where singleton;
 select count(*) into cash_count from private.farmi_native_cash_entries;
 execute 'set local role farmi_native_auth_gateway';perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,other);
 if farmi_native_auth.debt_trial_payment(repeat('00',32),'receivable',1,true,null,null,null,null,null) is not null then raise exception 'Anonymous trial accepted';end if;
 if farmi_native_auth.debt_trial_payment(d,'receivable',1,false,null,null,null,null,null) is distinct from '{"invalid":true}'::jsonb then raise exception 'Real payment accepted';end if;
 if farmi_native_auth.debt_trial_payment(other,'receivable',1,true,null,null,null,null,null) is distinct from '{"missing":true}'::jsonb then raise exception 'Trial isolation mismatch';end if;
 if farmi_native_auth.debt_trial_payment(d,'payable',2,true,null,null,null,null,null) is distinct from '{"review":true}'::jsonb then raise exception 'Unlinked debt accepted';end if;
 r:=farmi_native_auth.debt_trial_payment(d,'receivable',1,true,null,null,null,null,null);rev:=r->>'revision';old_rev:=rev;
 if r->'balance' is distinct from '65'::jsonb or r->'realPaymentsEnabled' is distinct from 'false'::jsonb then raise exception 'Initial trial balance mismatch';end if;
 if farmi_native_auth.debt_trial_payment(d,'receivable',1,true,op,rev,66,'Efectivo','') is distinct from '{"exceedsBalance":true}'::jsonb then raise exception 'Overpayment accepted';end if;
 r:=farmi_native_auth.debt_trial_payment(d,'receivable',1,true,op,rev,25,'Efectivo','');
 if r#>'{payment,balanceAfter}' is distinct from '40'::jsonb or r->'duplicate' is distinct from 'false'::jsonb then raise exception 'Partial trial mismatch';end if;
 r:=farmi_native_auth.debt_trial_payment(d,'receivable',1,true,op,rev,25,'Efectivo','');
 if r->'duplicate' is distinct from 'true'::jsonb or r#>'{payment,balanceAfter}' is distinct from '40'::jsonb then raise exception 'Replay mismatch';end if;
 if farmi_native_auth.debt_trial_payment(d,'receivable',1,true,op,rev,26,'Efectivo','') is distinct from '{"duplicateConflict":true}'::jsonb then raise exception 'Changed replay accepted';end if;
 if farmi_native_auth.debt_trial_payment(d,'receivable',1,true,op2,old_rev,40,'Efectivo','') is distinct from '{"conflict":true}'::jsonb then raise exception 'Stale revision accepted';end if;
 r:=farmi_native_auth.debt_trial_payment(d,'receivable',1,true,null,null,null,null,null);rev:=r->>'revision';
 if r->'paymentCount' is distinct from '1'::jsonb or r->'simulatedPaid' is distinct from '25'::jsonb then raise exception 'Trial totals mismatch';end if;
 r:=farmi_native_auth.debt_trial_payment(d,'receivable',1,true,op2,rev,40,'Transferencia','FICTICIO');
 if r#>'{payment,balanceAfter}' is distinct from '0'::jsonb then raise exception 'Full settlement mismatch';end if;
 r:=farmi_native_auth.debt_trial_payment(d,'payable',1,true,null,null,null,null,null);rev:=r->>'revision';
 if r->'balance' is distinct from '80'::jsonb then raise exception 'Trial debt kinds crossed';end if;
 r:=farmi_native_auth.debt_trial_payment(d,'payable',1,true,op3,rev,20,'Transferencia','PILOTO');
 if r#>'{payment,balanceAfter}' is distinct from '60'::jsonb then raise exception 'Supplier trial mismatch';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_native_debt_trial_payments where owner_id=a)<>3 or (select state from public.erp_state where user_id=a) is distinct from original or (select state from private.farmi_shared_inventory where singleton) is distinct from inv or (select count(*) from private.farmi_native_cash_entries)<>cash_count then raise exception 'Trial changed operational records';end if;
 update public.erp_state set state=jsonb_set(state,'{receivables,0,total}','101'::jsonb) where user_id=a;
 execute 'set local role farmi_native_auth_gateway';
 if farmi_native_auth.debt_trial_payment(d,'receivable',1,true,null,null,null,null,null) is distinct from '{"sourceChanged":true}'::jsonb then raise exception 'Changed source accepted';end if;
 execute 'reset role';
 raise exception using errcode='P7777',message='Rollback debt trial fixtures';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id in (a,b)) or exists(select 1 from private.farmi_native_debt_trial_payments where owner_id=a) then raise exception 'Trial fixture persisted';end if;
end $test$;
