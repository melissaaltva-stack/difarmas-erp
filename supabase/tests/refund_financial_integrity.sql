\set ON_ERROR_STOP on
set role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',false);
do $$ declare r jsonb;c jsonb;s jsonb; adj jsonb; p jsonb; cash jsonb; patch jsonb; begin
 r:=public.farmi_shared_inventory_read(); c:=public.farmi_next_invoice_number('standard');
 s:=jsonb_build_object('id',97001,'type','factura_estandar','invoiceNumber',c->>'number','payment','Efectivo','total',20,'cost',10,'items',jsonb_build_array(jsonb_build_object('productId',1,'qty',1,'revenue',20,'cost',10)));
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',r->'state'->'sales'||jsonb_build_array(s),'products',jsonb_set(r->'state'->'products','{0,stock}','3'),'inventoryMovements',r->'state'->'inventoryMovements'||'[{"id":97002,"productId":1,"stockBefore":4,"stockAfter":3,"quantity":1,"type":"Venta"}]'::jsonb));
 r:=public.farmi_shared_inventory_read();
 adj:=jsonb_build_object('id',97003,'saleId',97001,'invoiceNumber',c->>'number','paymentMethod','Efectivo','type','Devolución total','reason','Audit','amount',20,'items',jsonb_build_array(jsonb_build_object('productId',1,'quantity',1,'unitPrice',20,'returnToStock',false)));
 patch:=jsonb_build_object('saleAdjustments',r->'state'->'saleAdjustments'||jsonb_build_array(adj));
 cash:=coalesce(r->'state'->'cashMovements','[]')||'[{"id":97003,"type":"Salida","category":"Devoluciones de ventas","amount":20}]'::jsonb;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);raise exception 'Missing cash refund accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashMovements',cash));raise exception 'Unrelated cash movement accepted';exception when insufficient_privilege then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('cashMovements',coalesce(r->'state'->'cashMovements','[]')||'[{"id":97003,"type":"Salida","category":"Devoluciones de ventas","amount":200}]'::jsonb));raise exception 'Inflated cash refund accepted';exception when invalid_parameter_value then null;end;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('cashMovements',cash));
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'cashMovements' @> '[{"id":97003,"amount":20}]'::jsonb) then raise exception 'Authorized refund not saved';end if;
end $$;
reset role;
select 'Financial refund integrity and restricted cash access passed' as result;
