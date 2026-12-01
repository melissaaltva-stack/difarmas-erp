\set ON_ERROR_STOP on
-- Disposable fixtures, with every attempted write rolled back.
do $test$
declare actor uuid:='11111111-1111-4111-8111-111111111111';r jsonb;p jsonb; pid bigint;qty numeric;cst numeric;total numeric;prods jsonb;moves jsonb;rec jsonb;debt jsonb;hist jsonb;good jsonb;attempt jsonb;testname text;accepted boolean;old_inv jsonb;
begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Compras","farmi_permissions":["compras","proveedores"]}' where id=actor;
 -- In CI the early synthetic product has no cost. Only populate the missing field inside the rollback.
 update private.farmi_shared_inventory set state=jsonb_set(state,'{products,0,cost}','10') where singleton and (state->'products'->0->'cost') is null;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();
 select x into p from jsonb_array_elements(r->'state'->'products') x where (x->>'stock')::numeric>=1 and (x->>'cost')::numeric>0 order by (x->>'id')::bigint limit 1;
 if p is null then raise exception 'Missing fixture product';end if;
 pid:=(p->>'id')::bigint;qty:=(p->>'stock')::numeric;cst:=(p->>'cost')::numeric;total:=2*cst;
 select jsonb_agg(case when (x->>'id')::bigint=pid then jsonb_set(x,'{stock}',to_jsonb(qty+2)) else x end order by i) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,i);
 moves:=jsonb_build_array(jsonb_build_object('id',99001,'productId',pid,'type','Compra','quantity',2,'stockBefore',qty,'stockAfter',qty+2,'unitCost',cst,'referenceId',99002));
 rec:=jsonb_build_object('id',99002,'supplier','Audit supplier','total',total,'paymentMethod','Crédito','invoiceNumber','AUDIT-99002','dueDate','2099-12-31');
 debt:=jsonb_build_object('id',99003,'purchaseId',99002,'supplier','Audit supplier','total',total,'paid',0,'dueDate','2099-12-31','invoiceNumber','AUDIT-99002');
 hist:=jsonb_build_array(jsonb_build_object('id',99004,'purchaseId',99002,'productId',pid,'supplier','Audit supplier','unitCost',cst,'quantity',2));
 good:=jsonb_build_object('products',prods,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||moves,'purchases',coalesce(r->'state'->'purchases','[]')||jsonb_build_array(rec),'payables',coalesce(r->'state'->'payables','[]')||jsonb_build_array(debt),'purchaseCostHistory',coalesce(r->'state'->'purchaseCostHistory','[]')||hist);
 foreach testname in array array['valid_purchase','missing_stock','missing_movement','missing_cost_history','missing_payable','wrong_payable_total','wrong_cost_history_quantity','wrong_cost_history_value','wrong_movement_reference','duplicate_supplier_invoice','wrong_weighted_cost'] loop
 attempt:=case testname
 when 'missing_stock' then good-array['products','inventoryMovements']
 when 'missing_movement' then good-'inventoryMovements'
 when 'missing_cost_history' then good-'purchaseCostHistory'
 when 'missing_payable' then good-'payables'
 when 'wrong_payable_total' then good||jsonb_build_object('payables',coalesce(r->'state'->'payables','[]')||jsonb_build_array(debt||jsonb_build_object('total',total+100)))
 when 'wrong_cost_history_quantity' then good||jsonb_build_object('purchaseCostHistory',coalesce(r->'state'->'purchaseCostHistory','[]')||jsonb_build_array(hist->0||'{"quantity":999}'))
 when 'wrong_cost_history_value' then good||jsonb_build_object('purchaseCostHistory',coalesce(r->'state'->'purchaseCostHistory','[]')||jsonb_build_array(hist->0||'{"unitCost":999999}'))
 when 'wrong_movement_reference' then good||jsonb_build_object('inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(moves->0||'{"referenceId":999999}'))
 when 'duplicate_supplier_invoice' then good||jsonb_build_object('purchases',coalesce(r->'state'->'purchases','[]')||jsonb_build_array(rec,rec||'{"id":99099}'))
 when 'wrong_weighted_cost' then good||jsonb_build_object('products',(select jsonb_agg(case when (x->>'id')::bigint=pid then x||jsonb_build_object('cost',cst+100) else x end order by i) from jsonb_array_elements(prods) with ordinality z(x,i)))
 else good end;
 accepted:=false;
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);
 raise exception using errcode='P7778',message='Rollback single case';
 exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then accepted:=false;end;
 if accepted is distinct from (testname='valid_purchase') then raise exception 'Unexpected purchase result: % accepted=%',testname,accepted;end if;
 end loop;
 -- Commit a valid fixture, verify same invoice cannot be issued again with fresh IDs.
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'payables' @> jsonb_build_array(debt)) or not (r->'state'->'purchaseCostHistory' @> hist) then raise exception 'Valid purchase incomplete';end if;
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('purchases',r->'state'->'purchases'||jsonb_build_array(rec||'{"id":99100}')));
 raise exception 'Duplicate supplier invoice accepted';exception when unique_violation then null;end;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback fixtures';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select 'Purchase integrity: valid receipt, stock, costs, payables, references and duplicate invoice passed' as result;
