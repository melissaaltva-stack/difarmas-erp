\set ON_ERROR_STOP on
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111';p jsonb:='{"id":99701001,"code":"AUDIT-PRICE","name":"Synthetic pricing product","stock":4,"cost":60,"retail":100,"wholesale":85,"taxEnabled":true,"taxRate":15}';s jsonb:='{"id":99701002,"type":"factura_estandar","priceList":"Precio de venta 1","total":103.5,"cost":60,"profit":30,"taxTotal":13.5,"discountTotal":10,"items":[{"productId":99701001,"qty":1,"baseUnitsPerSale":1,"baseUnitPrice":100,"unitPrice":90,"unitCost":60,"revenue":90,"cost":60,"profit":30,"discountPercent":10,"discountAmount":10,"taxPercent":15,"taxAmount":13.5,"lineTotal":103.5}]}';bad jsonb; r jsonb;c jsonb;prods jsonb;movs jsonb;patch jsonb;stamp timestamptz:=clock_timestamp();
begin
 perform private.farmi_validate_sale_pricing(jsonb_build_array(p),s);
 foreach bad in array array[
  jsonb_set(s,'{items,0,baseUnitPrice}','99'),
  jsonb_set(s,'{items,0,unitCost}','1'),
  jsonb_set(s,'{items,0,discountAmount}','11'),
  jsonb_set(s,'{items,0,taxPercent}','0'),
  jsonb_set(s,'{items,0,taxAmount}','0'),
  jsonb_set(s,'{items,0,profit}','100'),
  jsonb_set(s,'{profit}','31'),
  jsonb_set(s,'{discountTotal}','0'),
  jsonb_set(s,'{items,0,baseUnitsPerSale}','2'),
  s-'taxTotal',
  s||'{"type":"minorista"}'
 ] loop
  begin perform private.farmi_validate_sale_pricing(jsonb_build_array(p),bad);raise exception 'Invalid sale pricing accepted: %',bad;exception when invalid_parameter_value then null;end;
 end loop;
 begin perform private.farmi_validate_sale_pricing(jsonb_build_array(p||'{"taxEnabled":false}'),s);raise exception 'Tax on exempt catalog accepted';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_validate_sale_pricing(jsonb_build_array(p||'{"priceIncludesTax":true}'),s);raise exception 'Tax-inclusive price silently accepted';exception when invalid_parameter_value then null;end;
 if has_function_privilege('authenticated','private.farmi_validate_sale_pricing(jsonb,jsonb)','EXECUTE') then raise exception 'Private pricing helper exposed';end if;
 begin
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
  execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
  r:=public.farmi_shared_inventory_read();
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
  r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');
  s:=s||jsonb_build_object('invoiceNumber',c->>'number','date',stamp,'payment','Efectivo');
  select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}','3') else x end order by ord) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
  movs:=coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(jsonb_build_object('id',99701003,'productId',99701001,'type','Venta','quantity',1,'stockBefore',4,'stockAfter',3,'unitCost',60,'referenceId',99701002,'date',stamp));
  patch:=jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s),'products',prods,'inventoryMovements',movs);
  bad:=jsonb_set(s,'{items,0,unitCost}','1');
  begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(bad)));raise exception 'Forged cost accepted by public RPC';exception when invalid_parameter_value then if SQLERRM not like '%current catalog%' then raise;end if;end;
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  r:=public.farmi_shared_inventory_read();
  if not(r->'state'->'sales' @> jsonb_build_array(s)) then raise exception 'Valid priced sale missing';end if;
  execute 'reset role';raise exception using errcode='P7786',message='Rollback pricing fixtures';
 exception when sqlstate 'P7786' then null;end;
end $test$;
select 'Sale catalog price, cost, discount, tax and RPC integrity scenarios passed' as result;
