-- CI only. Run after testing_unified_invoice_sequence.sql in its disposable
-- transaction, before the surrounding rollback. Do not run on live data.
do $test$
declare
 a uuid:='11111111-1111-4111-8111-111111111111'; r jsonb;c jsonb;p jsonb;s jsonb;m jsonb;cfg jsonb;prods jsonb;patch jsonb;stamp timestamptz:=clock_timestamp();
begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 p:='{"id":99709831,"code":"AUDIT-POS-EXTRA","name":"Synthetic POS extra level","stock":4,"cost":10,"retail":20,"wholesale":15,"taxEnabled":true,"taxRate":15,"priceIncludesTax":false,"additionalPrices":[{"id":"extra-rpc","name":"Especial","price":25,"marginPercent":60}]}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('pos');
 s:=jsonb_build_object('id',99709832,'type','minorista','priceList','Especial','posPricingVersion',1,'invoiceNumber',c->>'number','date',stamp,'payment','Efectivo','total',28.75,'cost',10,'profit',15,'taxTotal',3.75,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('productId',99709831,'qty',1,'baseUnitsPerSale',1,'baseUnitPrice',25,'unitPrice',25,'unitCost',10,'revenue',25,'cost',10,'profit',15,'discountPercent',0,'discountAmount',0,'taxPercent',15,'taxAmount',3.75,'lineTotal',28.75)));
 m:=jsonb_build_object('id',99709833,'productId',99709831,'productName','Synthetic POS extra level','type','Venta','quantity',1,'stockBefore',4,'stockAfter',3,'unitCost',10,'referenceId',99709832,'date',stamp);
 begin
  perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s||'{"priceList":"No existe"}',jsonb_build_array(m));
  raise exception 'Unknown level accepted by delta';
 exception when invalid_parameter_value then null;end;
 perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
 r:=public.farmi_shared_inventory_read();
 if not(r->'state'->'sales' @> jsonb_build_array(s)) or not(r->'state'->'products' @> jsonb_build_array(p||'{"stock":3}')) then raise exception 'Custom price POS delta not persisted';end if;
 -- Exercise the full snapshot route used by mixed payments, credit and FEFO.
 c:=public.farmi_next_invoice_number('pos');
 s:=s||jsonb_build_object('id',99709834,'invoiceNumber',c->>'number');
 m:=m||'{"id":99709835,"referenceId":99709834,"stockBefore":3,"stockAfter":2}'::jsonb;
 select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}','2') else x end order by ord) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
 cfg:=jsonb_set(r->'state'->'settings','{documentNumbering,factura,nextNumber}',to_jsonb((c->>'sequence')::bigint+1));
 patch:=jsonb_build_object('sales',r->'state'->'sales'||jsonb_build_array(s),'products',prods,'inventoryMovements',r->'state'->'inventoryMovements'||jsonb_build_array(m),'settings',cfg);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 r:=public.farmi_shared_inventory_read();
 if not(r->'state'->'sales' @> jsonb_build_array(s)) or not(r->'state'->'products' @> jsonb_build_array(p||'{"stock":2}')) then raise exception 'Custom price POS shared commit not persisted';end if;
 execute 'reset role';
end $test$;
select 'Custom price POS delta and shared commit passed' as result;
