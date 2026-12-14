do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000058';b uuid:='a6500000-0000-4000-8000-000000000059';d text:=repeat('b8',32);other text:=repeat('b9',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);today date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;r jsonb;original jsonb;inv jsonb;
begin
 begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-debt@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-debt-other@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
 original:=jsonb_build_object('receivables',jsonb_build_array(
 jsonb_build_object('id',1,'saleId',10,'customer','Cliente ficticio','total',100,'paid',30,'creditNotes',10,'debitNotes',5,'dueDate',(today-1)::text),
 jsonb_build_object('id',2,'saleId',11,'customer','Cliente pagado','total',50,'paid',50,'dueDate',today::text),
 jsonb_build_object('id',3,'saleId',12,'customer','Cliente revision','total',20,'paid',21,'dueDate',today::text)),
 'payables',jsonb_build_array(jsonb_build_object('id',1,'purchaseId',20,'supplier','Proveedor ficticio','invoiceNumber','DEUDA-FICTICIA','total',80,'paid',20,'dueDate',(today+5)::text)),
 'paymentTransactions',jsonb_build_array(jsonb_build_object('id',1,'type','Cobro','accountId',1,'party','Cliente ficticio','amount',30,'date',today::text,'paymentMethod','Efectivo'),jsonb_build_object('id',2,'type','Pago proveedor','accountId',1,'party','Proveedor ficticio','amount',20,'date',today::text,'paymentMethod','Transferencia')));
 insert into public.erp_state(user_id,state) values(a,original),(b,'{}');
 select state into inv from private.farmi_shared_inventory where singleton;
 execute 'set local role farmi_native_auth_gateway';
 perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,other);
 if farmi_native_auth.debt_accounts(repeat('00',32),'receivable','','all',0,null,0) is not null then raise exception 'Anonymous debt access accepted';end if;
 r:=farmi_native_auth.debt_accounts(d,'receivable','','all',0,null,0);
 if r->'total' is distinct from '3'::jsonb or r#>'{summary,outstanding}' is distinct from '65'::jsonb or r#>'{summary,overdue}' is distinct from '65'::jsonb or r#>'{summary,reviewCount}' is distinct from '1'::jsonb or r->'writesEnabled' is distinct from 'false'::jsonb then raise exception 'Receivable summary mismatch';end if;
 r:=farmi_native_auth.debt_accounts(d,'receivable','CLIENTE FICTICIO','overdue',0,null,0);
 if r->'total' is distinct from '1'::jsonb or r#>'{records,0,balance}' is distinct from '65'::jsonb then raise exception 'Debt search mismatch';end if;
 r:=farmi_native_auth.debt_accounts(d,'receivable','','all',0,1,0);
 if r#>'{account,balance}' is distinct from '65'::jsonb or r->'historyTotal' is distinct from '1'::jsonb or r->'recordedPayments' is distinct from '30'::jsonb or r->'paymentHistoryMatches' is distinct from 'true'::jsonb or r#>>'{history,0,type}' is distinct from 'Cobro' then raise exception 'Receivable detail mismatch';end if;
 r:=farmi_native_auth.debt_accounts(d,'payable','deuda-ficticia','all',0,null,0);
 if r->'total' is distinct from '1'::jsonb or r#>'{summary,outstanding}' is distinct from '60'::jsonb then raise exception 'Payable projection mismatch';end if;
 r:=farmi_native_auth.debt_accounts(d,'payable','','all',0,1,0);
 if r#>>'{history,0,type}' is distinct from 'Pago proveedor' or r->'recordedPayments' is distinct from '20'::jsonb then raise exception 'Payment history crossed kinds';end if;
 if farmi_native_auth.debt_accounts(other,'receivable','','all',0,1,0) is distinct from '{"missing":true}'::jsonb or farmi_native_auth.debt_accounts(d,'receivable','','all',50,null,0)->'records' is distinct from '[]'::jsonb then raise exception 'Debt isolation or paging mismatch';end if;
 execute 'reset role';
 if (select state from public.erp_state where user_id=a) is distinct from original or (select state from private.farmi_shared_inventory where singleton) is distinct from inv then raise exception 'Debt projection mutated ERP';end if;
 raise exception using errcode='P7777',message='Rollback debt fixtures';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id in (a,b)) then raise exception 'Debt fixture persisted';end if;
end $test$;
