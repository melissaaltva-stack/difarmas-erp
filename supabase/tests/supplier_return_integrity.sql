\set ON_ERROR_STOP on
-- All fixture data and role changes are rolled back.
do $test$
declare actor uuid:='11111111-1111-4111-8111-111111111111'; r jsonb;p jsonb;pid bigint;qty numeric;cst numeric;total numeric;prods jsonb;down_prods jsonb;up_prods jsonb;doc jsonb;debt jsonb;hist jsonb;mov jsonb;ret jsonb;sent jsonb;credited jsonb;replaced jsonb;old_returns jsonb;send_patch jsonb;credit_patch jsonb;replace_patch jsonb;attempt jsonb;testname text;accepted boolean;expected boolean;
begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Compras","farmi_permissions":["compras","proveedores"]}' where id=actor;
 update private.farmi_shared_inventory set state=jsonb_set(state,'{products,0,cost}','10') where singleton and state->'products'->0->'cost' is null;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();
 select x into p from jsonb_array_elements(r->'state'->'products') x where (x->>'stock')::numeric>=1 and (x->>'cost')::numeric>0 and not coalesce(r->'state'->'fefoProductIds','[]') @> jsonb_build_array(x->'id') order by (x->>'id')::bigint limit 1;
 if p is null then raise exception 'Missing fixture product';end if;
 pid:=(p->>'id')::bigint;qty:=(p->>'stock')::numeric;cst:=(p->>'cost')::numeric;total:=4*cst;
 select jsonb_agg(case when (x->>'id')::bigint=pid then jsonb_set(x,'{stock}',to_jsonb(qty+4)) else x end order by i) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,i);
 doc:=jsonb_build_object('id',993001,'supplier','AUDIT supplier returns','total',total,'paymentMethod','Crédito','invoiceNumber','AUDIT-993001','dueDate','2099-12-31');
 debt:=jsonb_build_object('id',993002,'purchaseId',993001,'supplier','AUDIT supplier returns','total',total,'paid',0,'invoiceNumber','AUDIT-993001','dueDate','2099-12-31');
 hist:=jsonb_build_object('id',993003,'purchaseId',993001,'productId',pid,'supplier','AUDIT supplier returns','unitCost',cst,'quantity',4);
 mov:=jsonb_build_object('id',993004,'productId',pid,'type','Compra','quantity',4,'stockBefore',qty,'stockAfter',qty+4,'unitCost',cst,'referenceId',993001);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',prods,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(mov),'purchases',coalesce(r->'state'->'purchases','[]')||jsonb_build_array(doc),'payables',coalesce(r->'state'->'payables','[]')||jsonb_build_array(debt),'purchaseCostHistory',coalesce(r->'state'->'purchaseCostHistory','[]')||jsonb_build_array(hist)));
 qty:=qty+4;r:=public.farmi_shared_inventory_read();old_returns:=coalesce(r->'state'->'supplierReturns','[]');
 ret:=jsonb_build_object('id',993010,'supplier','AUDIT supplier returns','purchaseReference','993001','status','Pendiente','items',jsonb_build_array(jsonb_build_object('productId',pid,'quantity',2,'unitCost',cst,'reason','Audit')),'totalCost',2*cst,'reason','Audit','notes','');
 foreach testname in array array['valid_pending','unknown_purchase','over_purchase_quantity','inflated_total','inflated_unit_cost','direct_terminal_status'] loop
 attempt:=jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(case testname
 when 'unknown_purchase' then ret||'{"purchaseReference":"999999"}'
 when 'over_purchase_quantity' then jsonb_set(ret,'{items,0,quantity}','5')||jsonb_build_object('totalCost',5*cst)
 when 'inflated_total' then ret||jsonb_build_object('totalCost',100*cst)
 when 'inflated_unit_cost' then jsonb_set(ret,'{items,0,unitCost}',to_jsonb(cst+10))||jsonb_build_object('totalCost',2*(cst+10))
 when 'direct_terminal_status' then ret||'{"status":"Cambio recibido"}' else ret end));
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback case';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
 if accepted is distinct from (testname='valid_pending') then raise exception 'Unexpected return result: %',testname;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(ret)));
 r:=public.farmi_shared_inventory_read();sent:=ret||'{"status":"Enviado al proveedor"}';
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(ret,jsonb_set(ret||'{"id":993019}','{items,0,quantity}','3')||jsonb_build_object('totalCost',3*cst))));raise exception 'Cumulative return overflow accepted';exception when invalid_parameter_value then null;end;
 select jsonb_agg(case when (x->>'id')::bigint=pid then jsonb_set(x,'{stock}',to_jsonb(qty-2)) else x end order by i) into down_prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,i);
 mov:=jsonb_build_object('id',993011,'productId',pid,'type','Ajuste','quantity',2,'stockBefore',qty,'stockAfter',qty-2,'unitCost',cst,'referenceId',993010);
 send_patch:=jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(sent),'products',down_prods,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(mov));
 foreach testname in array array['valid_dispatch','dispatch_without_stock','dispatch_wrong_reference','delete_pending'] loop
 attempt:=case testname when 'dispatch_without_stock' then send_patch-array['products','inventoryMovements'] when 'dispatch_wrong_reference' then send_patch||jsonb_build_object('inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(mov||'{"referenceId":999999}')) when 'delete_pending' then jsonb_build_object('supplierReturns',old_returns) else send_patch end;
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback case';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
 if accepted is distinct from (testname='valid_dispatch') then raise exception 'Unexpected return result: %',testname;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,send_patch);
 r:=public.farmi_shared_inventory_read();qty:=qty-2;
 credited:=sent||'{"status":"Nota de crédito recibida"}';replaced:=sent||'{"status":"Cambio recibido"}';
 credit_patch:=jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(credited),'payables',(select jsonb_agg(case when x->'id'='993002'::jsonb then x||jsonb_build_object('total',total-2*cst) else x end order by i) from jsonb_array_elements(r->'state'->'payables') with ordinality z(x,i)));
 select jsonb_agg(case when (x->>'id')::bigint=pid then jsonb_set(x,'{stock}',to_jsonb(qty+2)) else x end order by i) into up_prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,i);
 mov:=jsonb_build_object('id',993012,'productId',pid,'type','Compra','quantity',2,'stockBefore',qty,'stockAfter',qty+2,'unitCost',cst,'referenceId',993010);
 replace_patch:=jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(replaced),'products',up_prods,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(mov));
 foreach testname in array array['valid_credit','credit_without_reduction','credit_wrong_reduction','valid_replacement','replacement_without_stock','edit_dispatched_total','delete_dispatched','valid_rejected'] loop
 attempt:=case testname when 'valid_credit' then credit_patch when 'credit_without_reduction' then credit_patch-'payables' when 'credit_wrong_reduction' then credit_patch||jsonb_build_object('payables',(select jsonb_agg(case when x->'id'='993002'::jsonb then x||jsonb_build_object('total',total-3*cst) else x end order by i) from jsonb_array_elements(r->'state'->'payables') with ordinality z(x,i))) when 'valid_replacement' then replace_patch when 'replacement_without_stock' then replace_patch-array['products','inventoryMovements'] when 'edit_dispatched_total' then jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(sent||jsonb_build_object('totalCost',3*cst))) when 'delete_dispatched' then jsonb_build_object('supplierReturns',old_returns) when 'valid_rejected' then jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(sent||'{"status":"Rechazado"}')) end;
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback case';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
 if accepted is distinct from (testname in ('valid_credit','valid_replacement','valid_rejected')) then raise exception 'Unexpected return result: %',testname;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,credit_patch);
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'payables' @> jsonb_build_array(debt||jsonb_build_object('total',total-2*cst))) then raise exception 'Credit not persisted';end if;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('supplierReturns',old_returns||jsonb_build_array(sent)));raise exception 'Credited return reopened';exception when invalid_parameter_value then null;end;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback fixtures';exception when sqlstate 'P7777' then null;end;
end $test$;
select 'Supplier return integrity: 20 scenarios passed' as result;
