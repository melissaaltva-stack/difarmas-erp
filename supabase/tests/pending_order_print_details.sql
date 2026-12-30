-- CI/disposable PostgreSQL only. The subtransaction always rolls back fixtures.
do $test$
declare inv jsonb; catalog_before jsonb; ledger_before jsonb; old_order jsonb; next_order jsonb; detail jsonb; next_detail jsonb; product jsonb; movement jsonb; prior jsonb; good jsonb; attempt jsonb; meta jsonb; scenario text; ok boolean;
begin
 product:='{"id":99730235,"name":"Audit product","code":"AUDIT","stock":10,"cost":10,"retail":20}';
 select state into inv from private.farmi_shared_inventory where singleton;
 if inv is null or exists(select 1 from jsonb_array_elements(coalesce(inv->'products','[]')) p where p->'id'='99730235'::jsonb) then raise exception 'Expected disposable inventory without fixture product';end if;
 catalog_before:=coalesce(inv->'products','[]'::jsonb);ledger_before:=coalesce(inv->'inventoryMovements','[]'::jsonb);
 inv:=inv||jsonb_build_object('products',catalog_before||jsonb_build_array(product));
 detail:='{"priceList":"Precio de venta 1","date":"2026-12-30","due":"2026-12-30","payment":"Efectivo","seller":"General","notes":"","includeNotes":true}';
 old_order:=jsonb_build_object('id',997302352,'number','PED-997352','date','2026-12-30T10:00:00Z','updatedAt','2026-12-30T10:00:00Z','status','Pendiente','total',100,'items',jsonb_build_array(product||'{"qty":5,"price":20}'),'lotAllocations','[]'::jsonb,'printDetails',detail);
 next_detail:=detail||'{"notes":"Updated note","includeNotes":false,"customerPhone":"","customerAddress":""}';
 next_order:=old_order||jsonb_build_object('updatedAt','2026-12-30T11:00:00Z','total',120,'items',jsonb_build_array(product||'{"qty":6,"price":20}'),'printDetails',next_detail);
 movement:='{"id":997302353,"productId":99730235,"type":"Ajuste","quantity":1,"stockBefore":10,"stockAfter":9,"referenceId":997302352}';
 prior:=jsonb_build_object('orders',jsonb_build_array(old_order));
 good:=jsonb_build_object('orders',jsonb_build_array(next_order),'products',catalog_before||jsonb_build_array(product||'{"stock":9}'),'inventoryMovements',ledger_before||jsonb_build_array(movement));
 begin
  update private.farmi_shared_inventory set state=inv where singleton;
  if not found then raise exception 'Expected disposable inventory';end if;
  -- A real prior reservation of five is extended by exactly one unit.
  perform private.farmi_validate_order_transfer(prior,good,'{"farmi_active":true,"farmi_role":"Administrador"}');
  perform private.farmi_validate_order_transfer(prior,good,'{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}');
  perform private.farmi_validate_order_transfer(prior,jsonb_build_object('orders',jsonb_build_array(old_order||jsonb_build_object('printDetails',next_detail))),'{"farmi_active":true,"farmi_role":"Administrador"}');
  foreach scenario in array array['read_only','number','id','date','web_reference','status','print_date','unknown_metadata','nonboolean','oversize_notes','bad_payment','bad_shape','removed_details','stock','movement','reference','total','invoiced'] loop
   meta:='{"farmi_active":true,"farmi_role":"Administrador"}';
   attempt:=case scenario
    when 'number' then jsonb_set(good,'{orders,0,number}','"PED-000099"')
    when 'id' then jsonb_set(good,'{orders,0,id}','99')
    when 'date' then jsonb_set(good,'{orders,0,date}','"2026-12-29T00:00:00Z"')
    when 'web_reference' then jsonb_set(good,'{orders,0,webRequestId}','"forged"')
    when 'status' then jsonb_set(good,'{orders,0,status}','"Facturado"')
    when 'print_date' then jsonb_set(good,'{orders,0,printDetails,date}','"2026-12-29"')
    when 'unknown_metadata' then jsonb_set(good,'{orders,0,printDetails,invoiceId}','44')
    when 'nonboolean' then jsonb_set(good,'{orders,0,printDetails,includeNotes}','"true"')
    when 'oversize_notes' then jsonb_set(good,'{orders,0,printDetails,notes}',to_jsonb(repeat('x',501)))
    when 'bad_payment' then jsonb_set(good,'{orders,0,printDetails,payment}','{"name":"Cash"}')
    when 'bad_shape' then jsonb_set(good,'{orders,0,printDetails}','[]')
    when 'removed_details' then jsonb_set(good,'{orders,0,printDetails}','null')
    when 'stock' then good||jsonb_build_object('products',inv->'products')
    when 'movement' then good-'inventoryMovements'
    when 'reference' then good||jsonb_build_object('inventoryMovements',ledger_before||jsonb_build_array(movement||'{"referenceId":99}'))
    when 'total' then jsonb_set(good,'{orders,0,total}','9999')
    else good end;
   if scenario='read_only' then meta:='{"farmi_active":true,"farmi_role":"Solo lectura","farmi_permissions":["ventas"]}';end if;
   ok:=false;
   begin
    perform private.farmi_validate_order_transfer(case when scenario='invoiced' then jsonb_build_object('orders',jsonb_build_array(old_order||'{"status":"Facturado","invoiceId":123}')) else prior end,attempt,meta);
    ok:=true;
   exception when insufficient_privilege or invalid_parameter_value or unique_violation or invalid_datetime_format or datetime_field_overflow then null;
   end;
   if ok then raise exception 'Unsafe order change accepted: %',scenario;end if;
  end loop;
  raise exception using errcode='P7777',message='Rollback synthetic order fixture';
 exception when sqlstate 'P7777' then null;
 end;
end $test$;
select '21 pending-order print details cases passed (3 permitted, 18 rejected)' as result;
