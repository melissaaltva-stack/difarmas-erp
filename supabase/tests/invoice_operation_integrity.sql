\set ON_ERROR_STOP on
set role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',false);
do $$ declare r jsonb;c jsonb; s jsonb; patch jsonb; p jsonb; movements jsonb; begin
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');
 s:=jsonb_build_object('id',95001,'type','factura_estandar','invoiceNumber',c->>'number','total',20,'cost',10,'items',jsonb_build_array(jsonb_build_object('productId',1,'qty',1,'baseUnitsPerSale',1,'revenue',20,'cost',10)));
 patch:=jsonb_build_object('sales',r->'state'->'sales'||jsonb_build_array(s));
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);raise exception 'Invoice without stock change accepted';exception when invalid_parameter_value then null;end;
 p:=jsonb_set(r->'state'->'products','{0,stock}','3');
 movements:=r->'state'->'inventoryMovements'||'[{"id":95002,"productId":1,"stockBefore":4,"stockAfter":3,"quantity":1,"type":"Venta"}]'::jsonb;
 patch:=patch||jsonb_build_object('products',p,'inventoryMovements',movements);
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_set(patch,'{sales}',r->'state'->'sales'||jsonb_build_array(s||'{"total":999}'::jsonb)));raise exception 'Invalid totals accepted';exception when invalid_parameter_value then null;end;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 r:=public.farmi_shared_inventory_read();
 if (r->'state'->'products'->0->>'stock')::int<>3 then raise exception 'Stock not committed';end if;
end $$;
reset role;
select 'Invoice quantity, totals, and operation authorization tests passed' as result;
