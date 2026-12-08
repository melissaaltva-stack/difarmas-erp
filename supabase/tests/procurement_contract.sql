-- Isolated synthetic fixtures only. Uses the existing locked purchase receipt contract.
do $test$
declare actor uuid:='11111111-1111-4111-8111-111111111111';r jsonb;initial jsonb;p jsonb;pid bigint;qty numeric;cst numeric;orders_before jsonb;req jsonb;ord jsonb;line jsonb;offer jsonb;details jsonb;next_ord jsonb;prods jsonb;patch jsonb;history jsonb;movement jsonb;purchase_doc jsonb;debt jsonb;receipts jsonb:='[]';n int;
begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Compras","farmi_permissions":["compras","proveedores"]}' where id=actor;
 update private.farmi_shared_inventory set state=jsonb_set(state,'{products,0,cost}','10') where singleton and (state->'products'->0->'cost') is null;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();initial:=r->'state';
 select x into p from jsonb_array_elements(initial->'products') x where (x->>'stock')::numeric>=1 and (x->>'cost')::numeric>0 order by (x->>'id')::bigint limit 1;
 if p is null then raise exception 'Missing procurement fixture';end if;
 pid:=(p->>'id')::bigint;qty:=(p->>'stock')::numeric;cst:=(p->>'cost')::numeric;orders_before:=coalesce(initial->'purchaseLogistics','[]');
 line:=jsonb_build_object('id','rfq-line','name','Unregistered item','quantity',2,'unit','Unidad','presentation','Caja');
 offer:=jsonb_build_object('id','offer-1','supplierId',1,'supplier','Audit procurement supplier','lines',jsonb_build_array(jsonb_build_object('lineId','rfq-line','quoted',true,'unitCost',cst,'availableQty',2)));
 details:=jsonb_build_object('kind','solicitud','requestNumber','SC-AUDIT-99300','lines',jsonb_build_array(line),'offers',jsonb_build_array(offer));
 req:=jsonb_build_object('id','PROCUREMENT-AUDIT-99300','supplier','','status','Solicitada','items','[]'::jsonb,'paymentMethod','Efectivo','total',0,'invoiceNumber','','procurement',details);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('purchaseLogistics',orders_before||jsonb_build_array(req)));
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'purchaseLogistics' @> jsonb_build_array(req)) or ((r->'state')-'purchaseLogistics'::text) is distinct from (initial-'purchaseLogistics'::text) then raise exception 'RFQ changed commercial data';end if;
 details:=details||jsonb_build_object('kind','orden','orderNumber','OC-AUDIT-99300','selectedOfferId','offer-1');
 ord:=req||jsonb_build_object('procurement',details,'status','Confirmada','supplier','Audit procurement supplier','total',2*cst);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('purchaseLogistics',orders_before||jsonb_build_array(ord)));
 r:=public.farmi_shared_inventory_read();
 if ((r->'state')-'purchaseLogistics'::text) is distinct from (initial-'purchaseLogistics'::text) then raise exception 'Order changed commercial data';end if;
 details:=jsonb_set(details,'{lines,0,productId}',to_jsonb(pid),true);
 ord:=ord||jsonb_build_object('procurement',details,'items',jsonb_build_array(jsonb_build_object('id',pid,'qty',2,'unitCost',cst,'baseUnitsPerPurchase',1,'purchaseLineId','rfq-line')),'invoiceNumber','AUDIT-OC-99300','paymentMethod','Crédito','dueDate','2099-12-31');
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('purchaseLogistics',orders_before||jsonb_build_array(ord)));
 r:=public.farmi_shared_inventory_read();
 if ((r->'state')-'purchaseLogistics'::text) is distinct from (initial-'purchaseLogistics'::text) then raise exception 'Link or invoice caused early inventory or debt';end if;
 purchase_doc:=jsonb_build_object('id',99300,'supplier','Audit procurement supplier','total',2*cst,'paymentMethod','Crédito','invoiceNumber','AUDIT-OC-99300','dueDate','2099-12-31');
 debt:=jsonb_build_object('id',99330,'purchaseId',99300,'supplier','Audit procurement supplier','total',2*cst,'paid',0,'dueDate','2099-12-31','invoiceNumber','AUDIT-OC-99300');
 for n in 1..2 loop
  receipts:=receipts||jsonb_build_array(jsonb_build_object('id',pid,'qty',1,'unitCost',cst,'baseUnitsPerPurchase',1,'purchaseLineId','rfq-line','expiry','2099-12-31'));
  next_ord:=ord||jsonb_build_object('purchaseId',99300,'purchaseRegistered',true,'receivedItems',receipts,'status',case when n=1 then 'Recepción parcial' else 'Recibida' end,'receivedAt','2026-12-08');
  select jsonb_agg(case when (x->>'id')::bigint=pid then jsonb_set(x,'{stock}',to_jsonb(qty+1)) else x end order by i) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,i);
  history:=jsonb_build_object('id',99310+n,'purchaseId',99300,'productId',pid,'supplier','Audit procurement supplier','unitCost',cst,'quantity',1);
  movement:=jsonb_build_object('id',99320+n,'productId',pid,'type','Compra','quantity',1,'stockBefore',qty,'stockAfter',qty+1,'unitCost',cst,'referenceId',99300);
  patch:=jsonb_build_object('products',prods,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(movement),'purchaseCostHistory',coalesce(r->'state'->'purchaseCostHistory','[]')||jsonb_build_array(history),'purchaseLogistics',orders_before||jsonb_build_array(next_ord));
  if n=1 then patch:=patch||jsonb_build_object('purchases',coalesce(r->'state'->'purchases','[]')||jsonb_build_array(purchase_doc),'payables',coalesce(r->'state'->'payables','[]')||jsonb_build_array(debt));end if;
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  r:=public.farmi_shared_inventory_read();
  if not (r->'state'->'purchaseLogistics' @> jsonb_build_array(next_ord)) or (select count(*) from jsonb_array_elements(r->'state'->'purchases') d where d->'id'='99300'::jsonb)<>1 or (select count(*) from jsonb_array_elements(r->'state'->'payables') d where d->'id'='99330'::jsonb)<>1 then raise exception 'Receipt missing or invoice duplicated';end if;
  qty:=qty+1;ord:=next_ord;
 end loop;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback procurement fixtures';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select 'FARMI_PROCUREMENT_SQL: request, conversion and invoice preparation have no financial or stock effects; two receipts register one invoice and one payable' as result;
