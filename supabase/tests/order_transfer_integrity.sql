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
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback scenario';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then if scenario in ('valid_reservation','valid_dispatch','valid_receipt') then raise;end if;end;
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
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback scenario';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then if scenario in ('valid_reservation','valid_dispatch','valid_receipt') then raise;end if;end;
 if accepted is distinct from (scenario='valid_dispatch') then raise exception 'Unexpected result: %',scenario;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();ledger:=r->'state'->'inventoryMovements';rec:=tr||jsonb_build_object('status','Recibido','receivedAt',stamp);
 mv:=jsonb_build_object('id',996007,'productId',pid,'type','Ajuste','quantity',2,'stockBefore',qty-2,'stockAfter',qty,'unitCost',cst,'date',stamp,'note','Traslado TR-996005 · recepción Audit B');
 good:=jsonb_build_object('inventoryTransfers',jsonb_build_array(rec),'products',orig_products,'inventoryMovements',ledger||jsonb_build_array(mv));
 foreach scenario in array array['valid_receipt','receipt_without_stock','receipt_wrong_quantity','delete_transfer'] loop
 attempt:=case scenario when 'receipt_without_stock' then good-array['products','inventoryMovements'] when 'receipt_wrong_quantity' then jsonb_set(good,'{inventoryTransfers,0,quantity}','3') when 'delete_transfer' then '{"inventoryTransfers":[]}'::jsonb else good end;
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback scenario';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then if scenario in ('valid_reservation','valid_dispatch','valid_receipt') then raise;end if;end;
 if accepted is distinct from (scenario='valid_receipt') then raise exception 'Unexpected result: %',scenario;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('inventoryTransfers',jsonb_build_array(tr)));raise exception 'Received transfer reopened';exception when invalid_parameter_value then null;end;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback all fixtures';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select '23 order and transfer scenarios passed' as result;

-- Full FEFO reservation, conversion and transfer using disposable stock.
do $test$
declare seller uuid; admin_id uuid; r jsonb; product_row jsonb; pid bigint:=99600011; qty numeric:=8; price numeric:=20; cst numeric:=10; orig_products jsonb; next_products jsonb; ledger jsonb; mv jsonb; ord jsonb; tr jsonb; sale jsonb; candidate jsonb; lot1 jsonb; lot2 jsonb; lots jsonb; new_lots jsonb; kardex jsonb; lm jsonb; alloc jsonb; good jsonb; stamp text:=clock_timestamp()::text; today date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 select u.id into seller from auth.users u where u.raw_app_meta_data->>'farmi_role'='Ventas' and u.raw_app_meta_data->'farmi_active'='true'::jsonb order by u.id limit 1;
 select u.id into admin_id from auth.users u where u.raw_app_meta_data->>'farmi_role'='Administrador' and u.raw_app_meta_data->'farmi_active'='true'::jsonb order by u.id limit 1;
 if seller is null or admin_id is null then raise exception 'Missing test accounts';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 r:=public.farmi_shared_inventory_read();
 product_row:=jsonb_build_object('id',pid,'code','AUDIT-FEFO-LOGISTICS','name','Audit product','stock',qty,'cost',cst,'retail',price,'wholesale',15);
 orig_products:=r->'state'->'products'||jsonb_build_array(product_row);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',orig_products));
 r:=public.farmi_shared_inventory_read();
 lot1:=jsonb_build_object('id','audit-logistics-early','productId',pid,'lotCode','EARLY','expiry',(today+180)::text,'receivedAt',stamp,'supplier','Audit','unitCost',cst,'quantityReceived',4,'quantityRemaining',4,'sourceReference','APERTURA','opening',true);
 lot2:=lot1||jsonb_build_object('id','audit-logistics-late','lotCode','LATE','expiry',(today+360)::text);
 lots:=coalesce(r->'state'->'inventoryLots','[]')||jsonb_build_array(lot1,lot2);
 select coalesce(r->'state'->'lotKardex','[]')||jsonb_agg(jsonb_build_object('id','open-'||(x->>'id'),'lotId',x->>'id','productId',pid,'productName','Audit product','lotCode',x->>'lotCode','expiry',x->>'expiry','type','Apertura','quantity',4,'stockBefore',0,'stockAfter',4,'unitCost',cst,'reference','APERTURA','date',stamp) order by i) into kardex from jsonb_array_elements(jsonb_build_array(lot1,lot2)) with ordinality z(x,i);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('inventoryLots',lots,'lotKardex',kardex,'fefoProductIds',coalesce(r->'state'->'fefoProductIds','[]')||jsonb_build_array(pid)));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller)::text,true);r:=public.farmi_shared_inventory_read();
 alloc:=jsonb_build_object('lotId',lot1->>'id','lotCode',lot1->>'lotCode','expiry',lot1->>'expiry','quantity',2,'unitCost',cst);
 ord:=jsonb_build_object('id',996011,'number','PED-996011','status','Pendiente','date',stamp,'updatedAt',stamp,'total',2*price,'items',jsonb_build_array(product_row||jsonb_build_object('qty',2,'price',price,'baseUnitsPerSale',1)),'lotAllocations',jsonb_build_array(alloc));
 select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}','6') else x end order by i) into next_products from jsonb_array_elements(orig_products) with ordinality z(x,i);
 select jsonb_agg(case when x->'id'=lot1->'id' then jsonb_set(x,'{quantityRemaining}','2') else x end order by i) into new_lots from jsonb_array_elements(lots) with ordinality z(x,i);
 mv:=jsonb_build_object('id',996012,'productId',pid,'type','Ajuste','quantity',2,'stockBefore',8,'stockAfter',6,'unitCost',cst,'referenceId',996011,'date',stamp);
 lm:=jsonb_build_object('id','audit-order-reserve','lotId',lot1->>'id','productId',pid,'lotCode',lot1->>'lotCode','expiry',lot1->>'expiry','type','Reserva','quantity',2,'stockBefore',4,'stockAfter',2,'unitCost',cst,'reference','PED-996011','date',stamp);
 good:=jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(ord),'products',next_products,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(mv),'inventoryLots',new_lots,'lotKardex',kardex||jsonb_build_array(lm));
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good||jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(ord||'{"lotAllocations":[]}')));raise exception 'Reservation without allocation accepted';exception when invalid_parameter_value then null;end;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();candidate:=public.farmi_next_invoice_number('standard');
 sale:=jsonb_build_object('id',996013,'type','factura_estandar','invoiceNumber',candidate->>'number','payment','Efectivo','total',2*price,'cost',2*cst,'profit',2*(price-cst),'date',stamp,'items',jsonb_build_array(jsonb_build_object('productId',pid,'qty',2,'baseUnitsPerSale',1,'revenue',2*price,'cost',2*cst)),'lotAllocations',jsonb_build_array(alloc));
 good:=jsonb_build_object('orders',(select jsonb_agg(case when x->'id'='996011'::jsonb then x||'{"status":"Facturado","invoiceId":996013}' else x end) from jsonb_array_elements(r->'state'->'orders') x),'sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(sale));
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 if not exists(select 1 from jsonb_array_elements(r->'state'->'products') x where x->'id'=to_jsonb(pid) and x->'stock'='6'::jsonb) or r->'state'->'inventoryLots' is distinct from new_lots then raise exception 'Order conversion deducted stock twice';end if;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('orders',(select jsonb_agg(case when x->'id'='996011'::jsonb then ord else x end) from jsonb_array_elements(r->'state'->'orders') x)));raise exception 'Invoiced order reopened';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);r:=public.farmi_shared_inventory_read();
 lots:=r->'state'->'inventoryLots';kardex:=r->'state'->'lotKardex';ledger:=r->'state'->'inventoryMovements';orig_products:=r->'state'->'products';
 tr:=jsonb_build_object('id','audit-logistics-transfer','number','TR-996014','origin','Audit A','destination','Audit B','productId',pid,'quantity',1,'lotAllocations',jsonb_build_array(jsonb_build_object('lotId',lot1->>'id','quantity',1)),'status','En tránsito','createdAt',stamp);
 select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}','5') else x end order by i) into next_products from jsonb_array_elements(orig_products) with ordinality z(x,i);
 select jsonb_agg(case when x->'id'=lot1->'id' then jsonb_set(x,'{quantityRemaining}','1') else x end order by i) into new_lots from jsonb_array_elements(lots) with ordinality z(x,i);
 mv:=jsonb_build_object('id',996015,'productId',pid,'type','Ajuste','quantity',1,'stockBefore',6,'stockAfter',5,'unitCost',cst,'date',stamp,'note','Traslado TR-996014 · salida Audit A');
 lm:=jsonb_build_object('id','audit-transfer-out','lotId',lot1->>'id','productId',pid,'lotCode',lot1->>'lotCode','expiry',lot1->>'expiry','type','Ajuste','quantity',1,'stockBefore',2,'stockAfter',1,'unitCost',cst,'reference','TR-996014','date',stamp,'note','Despacho de traslado');
 good:=jsonb_build_object('inventoryTransfers',coalesce(r->'state'->'inventoryTransfers','[]')||jsonb_build_array(tr),'products',next_products,'inventoryMovements',ledger||jsonb_build_array(mv),'inventoryLots',new_lots,'lotKardex',kardex||jsonb_build_array(lm));
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good-array['inventoryLots','lotKardex']);raise exception 'FEFO transfer without lot movements accepted';exception when invalid_parameter_value then null;end;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 mv:=jsonb_build_object('id',996016,'productId',pid,'type','Ajuste','quantity',1,'stockBefore',5,'stockAfter',6,'unitCost',cst,'date',stamp,'note','Traslado TR-996014 · recepción Audit B');
 lm:=lm||'{"id":"audit-transfer-in","stockBefore":1,"stockAfter":2,"note":"Recepción de traslado"}';
 good:=jsonb_build_object('inventoryTransfers',(select jsonb_agg(case when x->>'id'='audit-logistics-transfer' then x||jsonb_build_object('status','Recibido','receivedAt',stamp) else x end) from jsonb_array_elements(r->'state'->'inventoryTransfers') x),'products',orig_products,'inventoryMovements',r->'state'->'inventoryMovements'||jsonb_build_array(mv),'inventoryLots',lots,'lotKardex',r->'state'->'lotKardex'||jsonb_build_array(lm));
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 if r->'state'->'products' is distinct from orig_products or r->'state'->'inventoryLots' is distinct from lots then raise exception 'Transfer receipt did not restore stock and lot';end if;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback FEFO logistics fixtures';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select 'FEFO reservation, invoice conversion and transfer receipt passed' as result;
