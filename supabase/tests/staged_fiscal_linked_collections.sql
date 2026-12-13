\set ON_ERROR_STOP on
-- Isolated synthetic CI only. Seed a linked credit invoice, then exercise
-- the existing commercial collection RPCs. This does not test credit issuance.
savepoint fiscal_linked_collections;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='22222222-2222-4222-8222-222222222222';
 v uuid; n text:='777-893-0100000001'; day date:=(transaction_timestamp() at time zone 'America/Tegucigalpa')::date;
 stamp timestamptz:=clock_timestamp(); marker bigint:=99719301; s jsonb; d jsonb; snap jsonb; r jsonb; rev timestamptz; result jsonb; tx jsonb; debts jsonb; before_inventory jsonb; before_sales jsonb;
 req uuid:='99719300-0000-4000-8000-000000000001'; next_req uuid:='99719300-0000-4000-8000-000000000002';
begin
 if private.farmi_fiscal_runtime_enabled() then raise exception 'Fixture requires disabled runtime';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas","cuentas_cobrar"]}' where id=b;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 v:=private.farmi_register_fiscal_version('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-91','777-893-01','00000001','00000010',to_char(day+30,'YYYY-MM-DD'));
 s:=jsonb_build_object('id',marker,'invoiceNumber',n,'type','minorista','payment','Crédito','total',100,'profit',40,'date',stamp,'customer','Audit fiscal credit');
 d:=jsonb_build_object('id',marker,'saleId',marker,'total',100,'paid',0,'customer','Audit fiscal credit','date',stamp,'dueDate',day+30);
 update public.erp_state set state=state||jsonb_build_object('sales',coalesce(state->'sales','[]')||jsonb_build_array(s),'receivables',coalesce(state->'receivables','[]')||jsonb_build_array(d)) where user_id=b;
 if not found then raise exception 'Missing credit fixture workspace';end if;
 insert into private.farmi_internal_fiscal_snapshots(invoice_number,authorization_id,sequence,business_day) values(n,v,1,day);
 select to_jsonb(f) into snap from private.farmi_internal_fiscal_snapshots f where invoice_number=n;
 select state->'sales' into before_sales from public.erp_state where user_id=b;
 select to_jsonb(i) into before_inventory from private.farmi_shared_inventory i where singleton;
 update private.farmi_fiscal_runtime set enabled=true where singleton;
 execute 'set local role authenticated';
 r:=public.farmi_company_receivable(n);rev:=(r->>'revision')::timestamptz;
 begin perform public.farmi_company_collect(req,b,marker,n,rev,101,'AUDIT-FISCAL-CREDIT-1');raise exception 'Fiscal credit overpayment accepted';exception when invalid_parameter_value then null;end;
 result:=public.farmi_company_collect(req,b,marker,n,rev,40,'AUDIT-FISCAL-CREDIT-1');
 if result->'balance' is distinct from '60'::jsonb or result->'paid' is distinct from '40'::jsonb then raise exception 'Fiscal partial collection mismatch';end if;
 if public.farmi_company_collect(req,b,marker,n,rev,40,'AUDIT-FISCAL-CREDIT-1') is distinct from result then raise exception 'Fiscal collection retry changed receipt';end if;
 r:=public.farmi_company_receivable(n);rev:=(r->>'revision')::timestamptz;
 begin perform public.farmi_company_collect(next_req,b,marker,n,rev,1,'AUDIT-FISCAL-CREDIT-1');raise exception 'Fiscal duplicate reference accepted';exception when unique_violation then null;end;
 result:=public.farmi_company_collect(next_req,b,marker,n,rev,60,'AUDIT-FISCAL-CREDIT-2');
 if result->'balance' is distinct from '0'::jsonb or result->'paid' is distinct from '100'::jsonb then raise exception 'Fiscal full collection mismatch';end if;
 execute 'reset role';
 if (select state->'sales' from public.erp_state where user_id=b) is distinct from before_sales
 or (select to_jsonb(f) from private.farmi_internal_fiscal_snapshots f where invoice_number=n) is distinct from snap
 or (select to_jsonb(i) from private.farmi_shared_inventory i where singleton) is distinct from before_inventory then raise exception 'Collection changed issued fiscal document or inventory';end if;
 if (select count(*) from private.farmi_company_collection_receipts where request_id in (req,next_req))<>2 then raise exception 'Fiscal collection receipt count mismatch';end if;
 if not exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(w.state->'receivables') x where w.user_id=b and x->'id'=to_jsonb(marker) and x->'paid'='100'::jsonb) then raise exception 'Fiscal debt not settled';end if;
 if (select count(*) from public.erp_state w cross join lateral jsonb_array_elements(w.state->'paymentTransactions') x where w.user_id=b and x->'accountId'=to_jsonb(marker) and x->>'type'='Cobro')<>2 then raise exception 'Fiscal ledger count mismatch';end if;
end $test$;
rollback to savepoint fiscal_linked_collections;
release savepoint fiscal_linked_collections;
select 'Linked credit invoice: partial and full cross-workspace collection, retry, duplicate and overpayment protection passed' as result;
