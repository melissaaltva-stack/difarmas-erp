\set ON_ERROR_STOP on
set role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',false);
do $$ declare r jsonb; original jsonb; adj jsonb; patch jsonb; begin
 r:=public.farmi_shared_inventory_read();
 select s into original from jsonb_array_elements(r->'state'->'sales') s where s->>'id'='95001';
 adj:=jsonb_build_object('id',96001,'saleId',95001,'invoiceNumber',original->>'invoiceNumber','type','Devolución total','reason','Audit','amount',20,'items',jsonb_build_array(jsonb_build_object('productId',1,'quantity',1,'unitPrice',20,'returnToStock',true)));
 patch:=jsonb_build_object('saleAdjustments',jsonb_build_array(adj));
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);raise exception 'Unreconciled return accepted';exception when invalid_parameter_value then null;end;
 patch:=patch||jsonb_build_object('products',jsonb_set(r->'state'->'products','{0,stock}','4'),'inventoryMovements',r->'state'->'inventoryMovements'||'[{"id":96002,"productId":1,"stockBefore":3,"stockAfter":4,"quantity":1,"type":"Ajuste"}]'::jsonb);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('saleAdjustments',r->'state'->'saleAdjustments'||jsonb_build_array(adj||'{"id":96003}'::jsonb)));raise exception 'Duplicate refund accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"saleAdjustments":[]}');raise exception 'Return deleted';exception when insufficient_privilege then null;end;
 if (r->'state'->'products'->0->>'stock')::int<>4 then raise exception 'Return stock not saved';end if;
end $$;
reset role;
select 'Return integrity, duplicate refund and immutable history tests passed' as result;
