\set ON_ERROR_STOP on
-- Disposable CI fixtures only. The entire scenario rolls back.
do $test$
declare a uuid;b uuid; origin_before jsonb; collector_before jsonb; shared_before jsonb; origin_after jsonb; collector_after jsonb; sale jsonb; debt jsonb; txn jsonb; mv jsonb; result jsonb; again jsonb; lookup jsonb; r jsonb; rev timestamptz; cash_rev timestamptz; request_id uuid:='99492000-0000-4000-8000-000000000001'; second_id uuid:='99492000-0000-4000-8000-000000000002'; stamp timestamptz:=clock_timestamp(); d date:=(stamp at time zone 'America/Tegucigalpa')::date; marker bigint:=99492001; ref text:='AUDIT-CASH-RECEIPT-1'; opening jsonb; closure jsonb;
begin
 select id into a from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id into b from auth.users where id<>a order by id limit 1;
 if a is null or b is null then raise exception 'Two accounts required';end if;
 if has_function_privilege('anon','public.farmi_company_collect_cash(uuid,uuid,bigint,text,timestamptz,timestamptz,numeric,text)','EXECUTE') or has_function_privilege('anon','public.farmi_company_cash_lookup(text)','EXECUTE') then raise exception 'Unsafe cash grants';end if;
 begin
 sale:=jsonb_build_object('id',marker,'invoiceNumber','AUDIT-CROSS-CASH','payment','Crédito','total',100,'profit',40,'date',stamp,'customer','Audit customer');
 debt:=jsonb_build_object('id',marker,'saleId',marker,'total',100,'paid',0,'customer','Audit customer','date',stamp,'dueDate','2099-12-31');
 update public.erp_state set state=state||jsonb_build_object('sales',coalesce(state->'sales','[]')||jsonb_build_array(sale),'receivables',coalesce(state->'receivables','[]')||jsonb_build_array(debt)) where user_id=b;
 if not found then raise exception 'Missing origin workspace';end if;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 opening:=jsonb_build_object('date',d,'amount',100,'updatedAt',stamp);
 if not exists(select 1 from jsonb_array_elements(coalesce(r->'state'->'cashOpenings','[]')) o where o->>'date'=d::text) then
  begin perform public.farmi_company_cash_lookup('AUDIT-CROSS-CASH');raise exception 'Unopened drawer accepted';exception when object_not_in_prerequisite_state then null;end;
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashOpenings',coalesce(r->'state'->'cashOpenings','[]')||jsonb_build_array(opening)));
 end if;
 execute 'reset role';
 select state into origin_before from public.erp_state where user_id=b;
 select state into collector_before from public.erp_state where user_id=a;
 select to_jsonb(i) into shared_before from private.farmi_shared_inventory i where singleton;
 execute 'set local role authenticated';
 lookup:=public.farmi_company_cash_lookup('AUDIT-CROSS-CASH');rev:=(lookup->>'revision')::timestamptz;cash_rev:=(lookup->>'cashRevision')::timestamptz;
 if lookup->>'ownerId'<>b::text or lookup->>'cashCollectorId'<>a::text or lookup->'balance'<>'100'::jsonb then raise exception 'Incorrect lookup attribution';end if;
 begin perform public.farmi_company_collect_cash(request_id,b,marker,'AUDIT-CROSS-CASH',rev,cash_rev,101,ref);raise exception 'Overpayment accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_collect_cash(request_id,b,marker,'AUDIT-CROSS-CASH',rev,cash_rev,1.001,ref);raise exception 'Subcent accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_collect_cash(request_id,b,marker,'AUDIT-CROSS-CASH',rev-interval '1 second',cash_rev,40,ref);raise exception 'Stale origin accepted';exception when serialization_failure then null;end;
 begin perform public.farmi_company_collect_cash(request_id,b,marker,'AUDIT-CROSS-CASH',rev,cash_rev-interval '1 second',40,ref);raise exception 'Stale collector accepted';exception when serialization_failure then null;end;
 result:=public.farmi_company_collect_cash(request_id,b,marker,'AUDIT-CROSS-CASH',rev,cash_rev,40,ref);
 if result->'balance'<>'60'::jsonb then raise exception 'Balance incorrect';end if;
 again:=public.farmi_company_collect_cash(request_id,b,marker,'AUDIT-CROSS-CASH',rev,cash_rev,40,ref);
 if result is distinct from again then raise exception 'Retry changed receipt';end if;
 lookup:=public.farmi_company_cash_lookup('AUDIT-CROSS-CASH');rev:=(lookup->>'revision')::timestamptz;cash_rev:=(lookup->>'cashRevision')::timestamptz;
 begin perform public.farmi_company_collect_cash(second_id,b,marker,'AUDIT-CROSS-CASH',rev,cash_rev,1,' audit-cash-receipt-1 ');raise exception 'Duplicate receipt accepted';exception when unique_violation then null;end;
 begin perform public.farmi_company_collect(second_id,b,marker,'AUDIT-CROSS-CASH',rev,1,ref);raise exception 'Bank reference reuse accepted';exception when unique_violation then null;end;
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashMovements',coalesce(r->'state'->'cashMovements','[]')||jsonb_build_array(jsonb_build_object('id',99492004,'type','Entrada','category','Cobros de otras cuentas','description','Audit invalid','amount',40,'date',stamp))));raise exception 'Forged receiving cash entry accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';
 select state into origin_after from public.erp_state where user_id=b;
 select state into collector_after from public.erp_state where user_id=a;
 if origin_after-array['receivables','paymentTransactions'] is distinct from origin_before-array['receivables','paymentTransactions'] or collector_after-'cashMovements' is distinct from collector_before-'cashMovements' or (select to_jsonb(i) from private.farmi_shared_inventory i where singleton) is distinct from shared_before then raise exception 'Unrelated state changed';end if;
 select t into txn from jsonb_array_elements(origin_after->'paymentTransactions') t where t->'id'=result->'transactionId';
 select m into mv from jsonb_array_elements(collector_after->'cashMovements') m where m->'id'=result->'cashMovementId';
 if txn is null or mv is null or txn->'cashCollectorId' is distinct from to_jsonb(a) or txn->'companyCashRequestId' is distinct from to_jsonb(request_id) or mv->'companyCashRequestId' is distinct from to_jsonb(request_id) or txn->'amount' is distinct from '40'::jsonb or mv->'amount' is distinct from '40'::jsonb or not(origin_after->'receivables' @> jsonb_build_array(debt||'{"paid":40}')) then raise exception 'Paired receipt or debt mismatch';end if;
 if (select count(*) from private.farmi_commercial_audit where actor_id=a and ((workspace_id=b and field='paymentTransactions' and record_key=result->>'transactionId') or (workspace_id=a and field='cashMovements' and record_key=result->>'cashMovementId')) and operation='created')<>2 then raise exception 'Both events must be attributed to collector';end if;
 -- Independent close probes in a temporary state table: origin must count zero, collector exactly 40.
 create temporary table farmi_cash_pair_close_probe(state jsonb) on commit drop;
 create trigger farmi_cash_pair_close_probe before insert or update of state on farmi_cash_pair_close_probe for each row execute function private.farmi_guard_cash();
 insert into farmi_cash_pair_close_probe values(jsonb_build_object('cashOpenings',jsonb_build_array(opening),'receivables',jsonb_build_array(debt||jsonb_build_object('paid',40,'lastPaymentDate',stamp)),'paymentTransactions',jsonb_build_array(txn)));
 closure:=jsonb_build_object('id',99492005,'date',stamp,'opening',100,'cashSales',0,'collections',0,'expenses',0,'supplierPayments',0,'purchasesCash',0,'expected',100,'counted',100,'difference',0,'note','Audit origin');
 begin update farmi_cash_pair_close_probe set state=state||jsonb_build_object('cashClosures',jsonb_build_array(closure||'{"collections":40,"expected":140,"difference":-40}'));raise exception 'Origin double counted cash';exception when invalid_parameter_value then null;end;
 update farmi_cash_pair_close_probe set state=state||jsonb_build_object('cashClosures',jsonb_build_array(closure));
 insert into farmi_cash_pair_close_probe values(jsonb_build_object('cashOpenings',jsonb_build_array(opening),'cashMovements',jsonb_build_array(mv)));
 update farmi_cash_pair_close_probe set state=state||jsonb_build_object('cashClosures',jsonb_build_array(closure||'{"id":99492006,"expected":140,"counted":140}')) where state?'cashMovements';
 begin perform private.farmi_require_open_collection_cash(jsonb_build_object('cashOpenings',jsonb_build_array(opening),'cashClosures',jsonb_build_array(closure)),d);raise exception 'Closed drawer accepted';exception when insufficient_privilege then null;end;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_company_cash_lookup('AUDIT-CROSS-CASH');raise exception 'Unapproved role allowed';exception when insufficient_privilege then null;end;
 execute 'reset role';raise exception using errcode='P7799',message='Rollback cash collection fixtures';
 exception when sqlstate 'P7799' then null;end;
end $test$;
select 'Company cash collection, paired cash attribution, close and idempotency scenarios passed; fixtures rolled back' as result;
