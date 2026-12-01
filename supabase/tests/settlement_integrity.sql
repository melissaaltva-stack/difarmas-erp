\set ON_ERROR_STOP on
-- Synthetic fixtures only; rollback all test mutations.
do $$ declare actor uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; debt jsonb; tx jsonb; accounts jsonb; history jsonb; f text; kind text; k text; debt_id bigint; begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=actor;
 update public.erp_state set state=state||'{"receivables":[{"id":88001,"saleId":88003,"customer":"Audit","total":100,"paid":0}],"payables":[{"id":88002,"purchaseId":88004,"supplier":"Audit","total":100,"paid":0}],"paymentTransactions":[]}'::jsonb where user_id=actor;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 foreach f in array array['receivables','payables'] loop
 r:=public.farmi_shared_inventory_read(); debt:=r->'state'->f->0;debt_id:=(debt->>'id')::bigint;
 kind:=case when f='receivables' then 'Cobro' else 'Pago proveedor' end;k:=case when f='receivables' then 'customer' else 'supplier' end;
 history:=r->'state'->'paymentTransactions';
 tx:=jsonb_build_object('id',debt_id+100,'type',kind,'accountId',debt_id,'party',debt->>k,'amount',40,'paymentMethod','Efectivo','date','2026-12-01');
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object(f,jsonb_build_array(debt||'{"paid":101}')));raise exception 'Overpayment accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object(f,jsonb_build_array(debt||'{"paid":40}')));raise exception 'Unlinked balance change accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object(f,jsonb_build_array(debt||'{"total":1}')));raise exception 'Debt altered without document';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('paymentTransactions',history||jsonb_build_array(tx)));raise exception 'Unlinked ledger accepted';exception when invalid_parameter_value then null;end;
 accounts:=jsonb_build_array(debt||'{"paid":40}');
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object(f,accounts,'paymentTransactions',history||jsonb_build_array(tx)));
 r:=public.farmi_shared_inventory_read();
 if (r->'state'->f->0->>'paid')::numeric<>40 or not (r->'state'->'paymentTransactions' @> jsonb_build_array(tx)) then raise exception 'Valid payment failed';end if;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('paymentTransactions',history));raise exception 'Payment history deletion accepted';exception when insufficient_privilege then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('paymentTransactions',r->'state'->'paymentTransactions'||jsonb_build_array(tx)));raise exception 'Duplicate transaction accepted';exception when unique_violation then null;end;
 end loop;
 execute 'reset role';raise exception using errcode='P7777',message='rollback payment fixtures';
 exception when sqlstate 'P7777' then null;end;
end $$;
select 'Settlement integrity: balances, immutable ledger, valid payments and overpayment protection passed' as result;
