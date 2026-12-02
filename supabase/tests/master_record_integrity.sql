\set ON_ERROR_STOP on
-- Isolated CI only, all fixtures rolled back.
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111';b uuid:='22222222-2222-4222-8222-222222222222';r jsonb;p jsonb;pid bigint:=99601001; unused bigint:=99601002; stocked bigint:=99601003; refs jsonb; k text; rows jsonb; probe jsonb; target bigint; after_products jsonb;
begin
 if has_function_privilege('authenticated','private.farmi_product_has_history(jsonb,jsonb)','EXECUTE') then raise exception 'Private history helper exposed';end if;
 foreach refs in array array[
 '{"sales":[{"items":[{"productId":99601001}]}]}',
 '{"saleAdjustments":[{"items":[{"productId":99601001}]}]}',
 '{"orders":[{"items":[{"id":99601001}]}]}',
 '{"quotes":[{"lines":[{"id":99601001}]}]}',
 '{"supplierReturns":[{"items":[{"productId":99601001}]}]}',
 '{"purchaseLogistics":[{"receivedItems":[{"id":99601001}]}]}',
 '{"products":[{"fractionParentId":99601001}]}',
 '{"inventoryMovements":[{"fraction":{"sourceId":99601001}}]}',
 '{"fefoProductIds":[99601001]}',
 '{"inventoryLots":[{"productId":99601001}]}',
 '{"inventoryTransfers":[{"productId":"99601001"}]}'
 ]::jsonb[] loop
 if not private.farmi_product_has_history(refs,to_jsonb(pid)) then raise exception 'Missing reference detection: %',refs;end if;
 end loop;
 if private.farmi_product_has_history('{"products":[{"id":99601001}],"sales":[{"items":[{"productId":1}]}]}',to_jsonb(pid)) then raise exception 'Catalog identity confused with history';end if;
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 p:=jsonb_build_object('id',pid,'code','AUDIT-MASTER-REF','name','Referenced product','stock',0,'cost',10,'retail',20,'wholesale',15);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p,p||jsonb_build_object('id',unused,'code','AUDIT-MASTER-UNUSED'),p||jsonb_build_object('id',stocked,'code','AUDIT-MASTER-STOCK','stock',1))));
 execute 'reset role';
 update public.erp_state set state=state||jsonb_build_object('quotes',coalesce(state->'quotes','[]')||jsonb_build_array(jsonb_build_object('id',99601101,'lines',jsonb_build_array(jsonb_build_object('id',pid))))) where user_id=b;
 execute 'set local role authenticated';
 r:=public.farmi_shared_inventory_read();
 foreach target in array array[pid,stocked] loop
 select coalesce(jsonb_agg(x order by ord),'[]') into after_products from jsonb_array_elements(r->'state'->'products') with ordinality t(x,ord) where x->'id'<>to_jsonb(target);
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',after_products));raise exception 'Protected product deletion succeeded';exception when insufficient_privilege then null;end;
 end loop;
 select coalesce(jsonb_agg(x order by ord),'[]') into after_products from jsonb_array_elements(r->'state'->'products') with ordinality t(x,ord) where x->'id'<>to_jsonb(unused);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',after_products));
 r:=public.farmi_shared_inventory_read();
 if exists(select 1 from jsonb_array_elements(r->'state'->'products') x where x->'id'=to_jsonb(unused)) or not(r->'state'->'products' @> jsonb_build_array(p)) then raise exception 'Unreferenced removal or retained identity failed';end if;
 foreach k in array array['customers','suppliers'] loop
 probe:=jsonb_build_object('id',99601201,'name','Audit directory','active',true);
 rows:=coalesce(r->'state'->k,'[]');
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object(k,rows||jsonb_build_array(probe)));
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object(k,rows));raise exception 'Directory deletion accepted';exception when insufficient_privilege then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object(k,rows||jsonb_build_array(probe,probe)));raise exception 'Duplicate identity accepted';exception when unique_violation then null;end;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object(k,rows||jsonb_build_array(probe||'{"active":false}')));
 r:=public.farmi_shared_inventory_read();
 if not(r->'state'->k @> jsonb_build_array(probe||'{"active":false}')) then raise exception 'Logical deactivation failed';end if;
 end loop;
 execute 'reset role';raise exception using errcode='P7787',message='Rollback master fixtures';
 exception when sqlstate 'P7787' then null;end;
end $test$;
select 'Company product history, cross-account deletion, directory identity and deactivation scenarios passed' as result;
