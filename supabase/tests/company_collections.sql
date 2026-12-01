\set ON_ERROR_STOP on
do $test$
declare a uuid;b uuid; owner_before jsonb; actor_before jsonb; shared_before jsonb; sale jsonb; debt jsonb; result jsonb; again jsonb; lookup jsonb; r jsonb; rev timestamptz; request_id uuid:='99470000-0000-4000-8000-000000000001'; second_id uuid:='99470000-0000-4000-8000-000000000002'; stamp text:=clock_timestamp()::text; marker bigint:=99470001; ref text:='AUDIT-CROSS-TRANSFER-1'; events int;
begin
 select id into a from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id into b from auth.users where id<>a order by id limit 1;
 if a is null or b is null then raise exception 'Two test accounts required';end if;
 if has_function_privilege('anon','public.farmi_company_collect(uuid,uuid,bigint,text,timestamptz,numeric,text)','EXECUTE') or has_table_privilege('authenticated','private.farmi_company_collection_receipts','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Unsafe collection privileges';end if;
 begin
 -- Seed debt/document markers as postgres solely for this cross-workspace settlement test.
 sale:=jsonb_build_object('id',marker,'invoiceNumber','AUDIT-CROSS-CREDIT','payment','Crédito','total',100,'profit',40,'date',stamp,'customer','Audit customer');
 debt:=jsonb_build_object('id',marker,'saleId',marker,'total',100,'paid',0,'customer','Audit customer','date',stamp,'dueDate','2026-12-31');
 update public.erp_state set state=state||jsonb_build_object('sales',coalesce(state->'sales','[]')||jsonb_build_array(sale),'receivables',coalesce(state->'receivables','[]')||jsonb_build_array(debt)) where user_id=b;
 if not found then raise exception 'Missing test workspace';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=b;
 select state,updated_at into owner_before,rev from public.erp_state where user_id=b;
 select state into actor_before from public.erp_state where user_id=a;
 select to_jsonb(i) into shared_before from private.farmi_shared_inventory i where singleton;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 lookup:=public.farmi_company_receivable(' audit-cross-credit ');
 if lookup->>'ownerId'<>b::text or lookup->'balance'<>'100'::jsonb then raise exception 'Cross debt lookup failed';end if;
 begin perform public.farmi_company_collect(request_id,b,marker,'AUDIT-CROSS-CREDIT',rev,101,ref);raise exception 'Overpayment accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_collect(request_id,b,marker,'AUDIT-CROSS-CREDIT',rev,1.001,ref);raise exception 'Subcent accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_collect(request_id,b,marker,'AUDIT-CROSS-CREDIT',rev,1,' ');raise exception 'Empty reference accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_collect(request_id,b,marker+1,'AUDIT-CROSS-CREDIT',rev,1,ref);raise exception 'Wrong debt accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_collect(request_id,b,marker,'AUDIT-CROSS-CREDIT',rev-interval '1 second',1,ref);raise exception 'Stale revision accepted';exception when serialization_failure then null;end;
 result:=public.farmi_company_collect(request_id,b,marker,'AUDIT-CROSS-CREDIT',rev,40,ref);
 if result->'balance'<>'60'::jsonb or result->'paid'<>'40'::jsonb then raise exception 'Partial settlement mismatch';end if;
 again:=public.farmi_company_collect(request_id,b,marker,'AUDIT-CROSS-CREDIT',rev,40,ref);
 if again is distinct from result then raise exception 'Idempotent retry changed receipt';end if;
 begin perform public.farmi_company_collect(request_id,b,marker,'AUDIT-CROSS-CREDIT',rev,41,ref);raise exception 'Changed retry accepted';exception when unique_violation then null;end;
 lookup:=public.farmi_company_receivable('AUDIT-CROSS-CREDIT');rev:=(lookup->>'revision')::timestamptz;
 begin perform public.farmi_company_collect(second_id,b,marker,'AUDIT-CROSS-CREDIT',rev,1,' audit-cross-transfer-1 ');raise exception 'Duplicate reference accepted';exception when unique_violation then null;end;
 result:=public.farmi_company_collect(second_id,b,marker,'AUDIT-CROSS-CREDIT',rev,60,'AUDIT-CROSS-TRANSFER-2');
 if result->'balance'<>'0'::jsonb then raise exception 'Full settlement mismatch';end if;
 execute 'reset role';
 select state into r from public.erp_state where user_id=b;
 if r-array['receivables','paymentTransactions'] is distinct from owner_before-array['receivables','paymentTransactions'] or (select state from public.erp_state where user_id=a) is distinct from actor_before or (select to_jsonb(i) from private.farmi_shared_inventory i where singleton) is distinct from shared_before then raise exception 'Unrelated cash, invoice or inventory changed';end if;
 if not(r->'receivables' @> jsonb_build_array(debt||jsonb_build_object('paid',100))) or (select count(*) from jsonb_array_elements(r->'paymentTransactions') t where t->'accountId'=to_jsonb(marker) and t->>'paymentMethod'='Transferencia')<>2 then raise exception 'Owner debt or ledger mismatch';end if;
 select count(*) into events from private.farmi_commercial_audit where workspace_id=b and actor_id=a and field='paymentTransactions' and operation='created';
 if events<>2 then raise exception 'Incorrect cross-account actor audit: %',events;end if;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata','{"farmi_active":true,"farmi_role":"Administrador"}'::jsonb)::text,true);
 begin perform public.farmi_company_receivable('AUDIT-CROSS-CREDIT');raise exception 'Sales accessed company receivable';exception when insufficient_privilege then null;end;
 execute 'reset role';
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Finanzas","farmi_permissions":["finanzas","reportes"]}' where id=b;
 execute 'set local role authenticated';
 begin perform public.farmi_company_collect(request_id,b,marker,'AUDIT-CROSS-CREDIT',rev,40,ref);raise exception 'Finance without receivables grant accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';
 raise exception using errcode='P7796',message='Rollback cross-account fixtures';
 exception when sqlstate 'P7796' then null;end;
end $test$;
select 'Company collection authorization, reconciliation, idempotency and audit scenarios passed; fixtures rolled back' as result;
