\set ON_ERROR_STOP on
-- Use disposable stock and revert all test writes.
do $test$
declare seller uuid; admin_id uuid; r jsonb; product_row jsonb; pid bigint:=99600001; qty numeric:=8; price numeric:=20; cst numeric:=10; orig_products jsonb; before_products jsonb; after_products jsonb; ledger jsonb; mv jsonb; ord jsonb; updated_ord jsonb; tr jsonb; rec jsonb; good jsonb; attempt jsonb; scenario text; accepted boolean; stamp text:=clock_timestamp()::text;
begin
 select u.id into seller from auth.users u where u.raw_app_meta_data->>'farmi_role'='Ventas' and u.raw_app_meta_data->'farmi_active'='true'::jsonb order by u.id limit 1;
 select u.id into admin_id from auth.users u where u.raw_app_meta_data->>'farmi_role'='Administrador' and u.raw_app_meta_data->'farmi_active'='true'::jsonb order by u.id limit 1;
 if seller is null or admin_id is null then raise exception 'Missing test accounts';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 r:=public.farmi_shared_inventory_read();
 product_row:=jsonb_build_object('id',pid,'code','AUDIT-ORDER-TRANSFER','name','Audit product','stock',qty,'cost',cst,'retail',price,'wholesale',15);
 orig_products:=r->'state'->'products'||jsonb_build_array(product_row);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',orig_products));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller)::text,true);r:=public.farmi_shared_inventory_read();
 select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}',to_jsonb(qty-2)) else x end order by i) into after_products from jsonb_array_elements(orig_products) with ordinality z(x,i);
 ledger:=coalesce(r->'state'->'inventoryMovements','[]');
 mv:=jsonb_build_object('id',996001,'productId',pid,'type','Ajuste','quantity',2,'stockBefore',qty,'stockAfter',qty-2,'unitCost',cst,'referenceId',996002,'date',stamp);
 ord:=jsonb_build_object('id',996002,'number','PED-996002','status','Pendiente','date',stamp,'updatedAt',stamp,'total',2*price,'items',jsonb_build_array(product_row||jsonb_build_object('qty',2,'price',price,'baseUnitsPerSale',1)),'lotAllocations','[]'::jsonb);
 good:=jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(ord),'products',after_products,'inventoryMovements',ledger||jsonb_build_array(mv));
 foreach scenario in array array['valid_reservation','reservation_without_stock','reservation_without_ledger','reservation_wrong_quantity','reservation_wrong_total','reservation_unknown_product','reservation_already_invoiced','reservation_wrong_reference'] loop
 attempt:=case scenario when 'reservation_without_stock' then good-array['products','inventoryMovements'] when 'reservation_without_ledger' then good-'inventoryMovements'
 when 'reservation_wrong_quantity' then good||jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(jsonb_set(ord,'{items,0,qty}','3')))
 when 'reservation_wrong_total' then good||jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(ord||'{"total":999999}'))
 when 'reservation_unknown_product' then good||jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(jsonb_set(ord,'{items,0,id}','999999999')))
 when 'reservation_already_invoiced' then good||jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(ord||'{"status":"Facturado"}'))
 when 'reservation_wrong_reference' then good||jsonb_build_object('inventoryMovements',ledger||jsonb_build_array(mv||'{"referenceId":999999}')) else good end;
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback scenario';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
 if accepted is distinct from (scenario='valid_reservation') then raise exception 'Unexpected result: %',scenario;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 before_products:=r->'state'->'products';ledger:=r->'state'->'inventoryMovements';
 updated_ord:=jsonb_set(jsonb_set(ord,'{items,0,qty}','3'),'{total}',to_jsonb(3*price));
 select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}',to_jsonb(qty-3)) else x end order by i) into after_products from jsonb_array_elements(before_products) with ordinality z(x,i);
 mv:=jsonb_build_object('id',996003,'productId',pid,'type','Ajuste','quantity',1,'stockBefore',qty-2,'stockAfter',qty-3,'unitCost',cst,'referenceId',996002,'date',stamp);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('orders',(select jsonb_agg(case when x->'id'='996002'::jsonb then updated_ord else x end) from jsonb_array_elements(r->'state'->'orders') x),'products',after_products,'inventoryMovements',ledger||jsonb_build_array(mv)));
 r:=public.farmi_shared_inventory_read();ledger:=r->'state'->'inventoryMovements';
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('orders',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(r->'state'->'orders') x where x->'id'<>'996002'::jsonb)));raise exception 'Delete without release accepted';exception when invalid_parameter_value then null;end;
 mv:=jsonb_build_object('id',996004,'productId',pid,'type','Ajuste','quantity',3,'stockBefore',qty-3,'stockAfter',qty,'unitCost',cst,'referenceId',996002,'date',stamp);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('orders',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(r->'state'->'orders') x where x->'id'<>'996002'::jsonb),'products',orig_products,'inventoryMovements',ledger||jsonb_build_array(mv)));
 r:=public.farmi_shared_inventory_read();tr:=jsonb_build_object('id','audit-transfer-996005','number','TR-996005','origin','Audit A','destination','Audit B','productId',pid,'quantity',2,'lotAllocations','[]'::jsonb,'status','En tránsito','createdAt',stamp);
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('inventoryTransfers',jsonb_build_array(tr)));raise exception 'Sales transfer accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);r:=public.farmi_shared_inventory_read();ledger:=r->'state'->'inventoryMovements';
 select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}',to_jsonb(qty-2)) else x end order by i) into after_products from jsonb_array_elements(orig_products) with ordinality z(x,i);
 mv:=jsonb_build_object('id',996006,'productId',pid,'type','Ajuste','quantity',2,'stockBefore',qty,'stockAfter',qty-2,'unitCost',cst,'date',stamp,'note','Traslado TR-996005 · salida Audit A');
 good:=jsonb_build_object('inventoryTransfers',jsonb_build_array(tr),'products',after_products,'inventoryMovements',ledger||jsonb_build_array(mv));
 foreach scenario in array array['valid_dispatch','dispatch_without_stock','dispatch_without_ledger','dispatch_same_origin','dispatch_invalid_product','dispatch_received_directly'] loop
 attempt:=case scenario when 'dispatch_without_stock' then good-array['products','inventoryMovements'] when 'dispatch_without_ledger' then good-'inventoryMovements' when 'dispatch_same_origin' then jsonb_set(good,'{inventoryTransfers,0,destination}','"Audit A"') when 'dispatch_invalid_product' then jsonb_set(good,'{inventoryTransfers,0,productId}','999999999') when 'dispatch_received_directly' then jsonb_set(good,'{inventoryTransfers,0,status}','"Recibido"') else good end;
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback scenario';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
 if accepted is distinct from (scenario='valid_dispatch') then raise exception 'Unexpected result: %',scenario;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();ledger:=r->'state'->'inventoryMovements';rec:=tr||jsonb_build_object('status','Recibido','receivedAt',stamp);
 mv:=jsonb_build_object('id',996007,'productId',pid,'type','Ajuste','quantity',2,'stockBefore',qty-2,'stockAfter',qty,'unitCost',cst,'date',stamp,'note','Traslado TR-996005 · recepción Audit B');
 good:=jsonb_build_object('inventoryTransfers',jsonb_build_array(rec),'products',orig_products,'inventoryMovements',ledger||jsonb_build_array(mv));
 foreach scenario in array array['valid_receipt','receipt_without_stock','receipt_wrong_quantity','delete_transfer'] loop
 attempt:=case scenario when 'receipt_without_stock' then good-array['products','inventoryMovements'] when 'receipt_wrong_quantity' then jsonb_set(good,'{inventoryTransfers,0,quantity}','3') when 'delete_transfer' then '{"inventoryTransfers":[]}'::jsonb else good end;
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback scenario';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
 if accepted is distinct from (scenario='valid_receipt') then raise exception 'Unexpected result: %',scenario;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('inventoryTransfers',jsonb_build_array(tr)));raise exception 'Received transfer reopened';exception when invalid_parameter_value then null;end;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback all fixtures';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select '23 order and transfer scenarios passed' as result;
