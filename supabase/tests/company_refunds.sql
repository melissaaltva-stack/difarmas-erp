\set ON_ERROR_STOP on
do $test$
declare a uuid;b uuid; owner_before jsonb; actor_before jsonb; shared_before jsonb; sale jsonb; adj jsonb; result jsonb; again jsonb; lookup jsonb; r jsonb; rev timestamptz; request_id uuid:='99490000-0000-4000-8000-000000000001'; second_id uuid:='99490000-0000-4000-8000-000000000002'; stamp text:=clock_timestamp()::text; marker bigint:=99491001; ref text:='AUDIT-COMPANY-REFUND-1'; events int;
begin
 select id into a from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id into b from auth.users where id<>a order by id limit 1;
 if a is null or b is null then raise exception 'Two accounts required';end if;
 if has_function_privilege('anon','public.farmi_company_refund(uuid,uuid,bigint,text,timestamptz,numeric,text)','EXECUTE') or has_function_privilege('anon','public.farmi_company_refund_lookup(text,bigint)','EXECUTE') then raise exception 'Unsafe refund privileges';end if;
 begin
 -- Seed historical obligation markers, not a new sale or return; earlier tests cover issuance.
 sale:=jsonb_build_object('id',marker,'invoiceNumber','AUDIT-CROSS-REFUND','payment','Transferencia','total',100,'profit',40,'date',stamp,'customer','Audit customer','items',jsonb_build_array(jsonb_build_object('productId',99491003,'qty',1,'unitPrice',100,'unitCost',60,'baseUnitsPerSale',1,'revenue',100,'cost',60,'lineTotal',100,'taxAmount',0,'taxPercent',0)));
 adj:=jsonb_build_object('id',marker+1,'saleId',marker,'invoiceNumber','AUDIT-CROSS-REFUND','paymentMethod','Transferencia','type','Devolución total','reason','Audit','date',stamp,'amount',100,'netAmount',100,'taxAmount',0,'debtReduction',0,'cashRefund',0,'refundPending',100,'items',jsonb_build_array(jsonb_build_object('productId',99491003,'quantity',1,'unitPrice',100,'unitCost',60,'baseUnitsPerSale',1,'returnToStock',false,'netAmount',100,'taxAmount',0)));
 update public.erp_state set state=state||jsonb_build_object('sales',coalesce(state->'sales','[]')||jsonb_build_array(sale)) where user_id=b;
 if not found then raise exception 'Missing test workspace';end if;
 -- Install the original invoice first: the return guard resolves against OLD.state.
 update public.erp_state set state=state||jsonb_build_object('saleAdjustments',coalesce(state->'saleAdjustments','[]')||jsonb_build_array(adj)) where user_id=b;
 if not found then raise exception 'Missing test workspace';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=b;
 select state,updated_at into owner_before,rev from public.erp_state where user_id=b;
 select state into actor_before from public.erp_state where user_id=a;
 select to_jsonb(i) into shared_before from private.farmi_shared_inventory i where singleton;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 lookup:=public.farmi_company_refund_lookup(' audit-cross-refund ',marker+1);
 if lookup->>'ownerId'<>b::text or lookup->'balance'<>'100'::jsonb then raise exception 'Cross refund lookup failed';end if;
 begin perform public.farmi_company_refund_lookup('AUDIT-CROSS-REFUND',marker);raise exception 'Wrong adjustment accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_refund(request_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,101,ref);raise exception 'Overpayment accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_refund(request_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,1.001,ref);raise exception 'Subcent accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_refund(request_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,1,' ');raise exception 'Empty reference accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_refund(request_id,b,marker+1,'AUDIT-CROSS-REFUND',rev-interval '1 second',1,ref);raise exception 'Stale revision accepted';exception when serialization_failure then null;end;
 result:=public.farmi_company_refund(request_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,40,ref);
 if result->'balance'<>'60'::jsonb or result->'paid'<>'40'::jsonb then raise exception 'Partial refund mismatch';end if;
 again:=public.farmi_company_refund(request_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,40,ref);
 if again is distinct from result then raise exception 'Idempotent retry changed receipt';end if;
 begin perform public.farmi_company_collect(request_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,40,ref);raise exception 'Cross-kind replay accepted';exception when unique_violation then null;end;
 lookup:=public.farmi_company_refund_lookup('AUDIT-CROSS-REFUND',marker+1);rev:=(lookup->>'revision')::timestamptz;
 begin perform public.farmi_company_refund(second_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,1,' audit-company-refund-1 ');raise exception 'Duplicate reference accepted';exception when unique_violation then null;end;
 begin perform public.farmi_company_collect(second_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,1,ref);raise exception 'Cross-kind reference accepted';exception when unique_violation then null;end;
 result:=public.farmi_company_refund(second_id,b,marker+1,'AUDIT-CROSS-REFUND',rev,60,'AUDIT-COMPANY-REFUND-2');
 if result->'balance'<>'0'::jsonb then raise exception 'Full refund mismatch';end if;
 lookup:=public.farmi_company_refund_lookup('AUDIT-CROSS-REFUND',marker+1);rev:=(lookup->>'revision')::timestamptz;
 begin perform public.farmi_company_refund('99490000-0000-4000-8000-000000000003',b,marker+1,'AUDIT-CROSS-REFUND',rev,1,'AUDIT-COMPANY-REFUND-3');raise exception 'Paid obligation accepted another payment';exception when invalid_parameter_value then null;end;
 execute 'reset role';
 select state into r from public.erp_state where user_id=b;
 if r-'cashMovements' is distinct from owner_before-'cashMovements' or (select state from public.erp_state where user_id=a) is distinct from actor_before or (select to_jsonb(i) from private.farmi_shared_inventory i where singleton) is distinct from shared_before then raise exception 'Unrelated commercial state changed';end if;
 if (select count(*) from jsonb_array_elements(r->'cashMovements') m where m->'refundAdjustmentId'=to_jsonb(marker+1) and m->>'refundPaymentMethod'='Transferencia' and m->>'category'='Banco' and m->>'type'='Salida')<>2 then raise exception 'Refund movement ledger mismatch';end if;
 select count(*) into events from private.farmi_commercial_audit where workspace_id=b and actor_id=a and field='cashMovements' and operation='created';
 if events<>2 then raise exception 'Incorrect actor audit';end if;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata','{"farmi_active":true,"farmi_role":"Administrador"}'::jsonb)::text,true);
 begin perform public.farmi_company_refund_lookup('AUDIT-CROSS-REFUND',marker+1);raise exception 'Sales accessed company refund';exception when insufficient_privilege then null;end;
 execute 'reset role';raise exception using errcode='P7798',message='Rollback refund fixtures';
 exception when sqlstate 'P7798' then null;end;
end $test$;
select 'Company refund authorization, reconciliation, idempotency and audit scenarios passed; fixtures rolled back' as result;
