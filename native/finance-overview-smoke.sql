do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000050';b uuid:='a6500000-0000-4000-8000-000000000051';d text:=repeat('b0',32);other text:=repeat('b1',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);today date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;r jsonb;original jsonb;inv jsonb;
begin
 begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-finance@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-finance-other@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
 original:=jsonb_build_object('sales',jsonb_build_array(
 jsonb_build_object('id',1,'invoiceNumber','FINANCE-FIXTURE-00000001','nativeTrial',true,'total',115,'taxTotal',15,'payment','Efectivo','date',today::text),
 jsonb_build_object('id',2,'invoiceNumber','FINANCE-FIXTURE-00000002','nativeTrial',true,'total',50,'taxTotal',0,'payment','Transferencia','date',today::text),
 jsonb_build_object('id',3,'invoiceNumber','FINANCE-FIXTURE-00000003','nativeTrial',true,'total',999,'payment','Efectivo','date',(today-2)::text),
 jsonb_build_object('id',4,'invoiceNumber','FINANCE-FIXTURE-00000004','total',900,'payment','Efectivo','date',today::text),
 jsonb_build_object('id',5,'invoiceNumber','FINANCE-FIXTURE-00000005','nativeTrial',true,'status','Anulada','total',500,'payment','Efectivo','date',today::text)),
 'purchases',jsonb_build_array(jsonb_build_object('id',1,'total',40,'paymentMethod','Efectivo','date',today::text),jsonb_build_object('id',2,'total',80,'paymentMethod','Crédito','date',today::text)),
 'payables',jsonb_build_array(jsonb_build_object('id',1,'total',80,'paid',20,'dueDate',(today-1)::text),jsonb_build_object('id',2,'total',100,'paid',0,'dueDate',(today+5)::text),jsonb_build_object('id',3,'total',10,'paid',10,'dueDate',(today-1)::text)));
 insert into public.erp_state(user_id,state) values(a,original),(b,'{}');
 select state into inv from private.farmi_shared_inventory where singleton;
 execute 'set local role farmi_native_auth_gateway';
 perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,other);
 if farmi_native_auth.finance_overview(repeat('00',32),today,today) is not null then raise exception 'Unauthenticated finance accepted';end if;
 if farmi_native_auth.finance_overview(d,today,today+1) is distinct from '{"invalid":true}'::jsonb then raise exception 'Future range accepted';end if;
 r:=farmi_native_auth.finance_overview(d,today,today);
 if r#>'{salesTrial,count}' is distinct from '2'::jsonb or r#>'{salesTrial,total}' is distinct from '165'::jsonb or r#>'{salesTrial,tax}' is distinct from '15'::jsonb or r#>'{salesTrial,cash}' is distinct from '115'::jsonb or r#>'{salesTrial,transfer}' is distinct from '50'::jsonb then raise exception 'Trial sales summary mismatch';end if;
 if r#>'{purchases,total}' is distinct from '120'::jsonb or r#>'{purchases,creditMethod}' is distinct from '80'::jsonb or r#>'{payables,outstanding}' is distinct from '160'::jsonb or r#>'{payables,overdue}' is distinct from '60'::jsonb or r#>'{payables,openCount}' is distinct from '2'::jsonb or r->'cashBalance' is distinct from 'null'::jsonb or r->'cashReconciled' is distinct from 'false'::jsonb then raise exception 'Recorded amounts mismatch';end if;
 r:=farmi_native_auth.finance_overview(other,today,today);
 if r#>'{salesTrial,total}' is distinct from '0'::jsonb or r#>'{purchases,total}' is distinct from '0'::jsonb or r#>'{payables,outstanding}' is distinct from '0'::jsonb then raise exception 'Finance isolation failed';end if;
 execute 'reset role';
 if (select state from public.erp_state where user_id=a) is distinct from original or (select state from private.farmi_shared_inventory where singleton) is distinct from inv then raise exception 'Finance mutated records';end if;
 raise exception using errcode='P7777',message='Rollback finance fixtures';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id in (a,b)) then raise exception 'Finance fixture persisted';end if;
end $test$;
