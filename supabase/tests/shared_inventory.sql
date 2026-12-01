\set ON_ERROR_STOP on
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id='11111111-1111-4111-8111-111111111111';
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id='22222222-2222-4222-8222-222222222222';
insert into private.farmi_shared_inventory(state) values ('{"products":[{"id":1,"name":"Test","stock":5}],"inventoryMovements":[],"inventoryLots":[],"lotKardex":[],"inventoryTransfers":[],"fefoProductIds":[]}');
set role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',false);
do $$ declare r jsonb; result jsonb; begin
 r:=public.farmi_shared_inventory_read();
 if (r->'state'->'products'->0->>'stock')::int<>5 then raise exception 'Shared read failed';end if;
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"expenses":[{"id":1}]}');
 raise exception 'Unauthorized finance mutation';exception when insufficient_privilege then null;end;
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"products":[{"id":1,"name":"Test","stock":4}]}');
 raise exception 'Unlinked stock write';exception when insufficient_privilege then null;end;
 result:=public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"products":[{"id":1,"name":"Test","stock":4}],"inventoryMovements":[{"id":1,"productId":1,"type":"Ajuste","quantity":1,"stockBefore":5,"stockAfter":4,"referenceId":1}],"orders":[{"id":1,"number":"PED-000001","status":"Pendiente","date":"2026-01-01T12:00:00Z","updatedAt":"2026-01-01T12:00:00Z","total":20,"items":[{"id":1,"name":"Test","qty":1,"price":20,"baseUnitsPerSale":1}],"lotAllocations":[]}]}');
 if result->>'inventory_revision'=r->>'inventory_revision' then raise exception 'Revision not updated';end if;
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"orders":[]}');
 raise exception 'Stale revision accepted';exception when serialization_failure then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',false);
do $$ begin
 if (public.farmi_shared_inventory_read()->'state'->'products'->0->>'stock')::int<>4 then raise exception 'Second account did not see stock';end if;
end $$;
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id='22222222-2222-4222-8222-222222222222';
set role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","app_metadata":{"farmi_active":true,"farmi_role":"Ventas"}}',false);
do $$ begin
 begin perform public.farmi_shared_inventory_read();raise exception 'Disabled account allowed by stale token';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'Shared inventory security tests passed' as result;
