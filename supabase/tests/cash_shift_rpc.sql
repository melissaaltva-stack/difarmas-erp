-- Run in the disposable unified-invoice/ISV transaction, then roll back.
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; sh uuid:='c1111111-1111-4111-8111-111111111111';sh2 uuid:='c2222222-2222-4222-8222-222222222222';
 r jsonb;c jsonb;p jsonb;s jsonb;m jsonb;cfg jsonb;prods jsonb;patch jsonb;status jsonb;stamp timestamptz:=clock_timestamp();
begin
 update private.farmi_cash_shift_control set enabled=true where singleton;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 p:='{"id":99730239,"code":"AUDIT-SHIFT","name":"Synthetic shift product","stock":4,"cost":10,"retail":20,"wholesale":15,"taxEnabled":true,"taxRate":15,"priceIncludesTax":false}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('pos');
 s:=jsonb_build_object('id',997302391,'type','minorista','posPricingVersion',1,'invoiceNumber',c->>'number','date',stamp,'payment','Efectivo','total',20.7,'cost',10,'profit',8,'taxTotal',2.7,'discountTotal',2,'items',jsonb_build_array(jsonb_build_object('productId',99730239,'qty',1,'baseUnitsPerSale',1,'baseUnitPrice',20,'unitPrice',18,'unitCost',10,'revenue',18,'cost',10,'profit',8,'discountPercent',10,'discountAmount',2,'taxPercent',15,'taxAmount',2.7,'lineTotal',20.7)));
 m:=jsonb_build_object('id',997302392,'productId',99730239,'productName','Synthetic shift product','type','Venta','quantity',1,'stockBefore',4,'stockAfter',3,'unitCost',10,'referenceId',997302391,'date',stamp);
 begin
  perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
  raise exception 'Sale without shift accepted by optimized route';
 exception when insufficient_privilege then null;end;
 if (public.farmi_shared_inventory_read()->>'inventory_revision') is distinct from (r->>'inventory_revision') then raise exception 'Stock changed despite rejected sale';end if;
 status:=public.farmi_open_cash_shift(sh,100);
 s:=s||jsonb_build_object('cashShiftId',sh);
 perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
 status:=public.farmi_cash_shift_status(false);
 if (status->'current'->>'expected')::numeric<>120.7 or (status->'current'->>'posSales')::integer<>1 then raise exception 'Optimized sale not linked to shift';end if;
 status:=public.farmi_close_cash_shift(sh,120.7,'');
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('pos');
 s:=s||jsonb_build_object('id',997302393,'invoiceNumber',c->>'number');
 m:=m||'{"id":997302394,"referenceId":997302393,"stockBefore":3,"stockAfter":2}'::jsonb;
 select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}','2') else x end order by ord) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
 cfg:=jsonb_set(r->'state'->'settings','{documentNumbering,factura,nextNumber}',to_jsonb((c->>'sequence')::bigint+1));
 patch:=jsonb_build_object('sales',r->'state'->'sales'||jsonb_build_array(s),'products',prods,'inventoryMovements',r->'state'->'inventoryMovements'||jsonb_build_array(m),'settings',cfg);
 begin
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  raise exception 'Sale with closed shift accepted by full snapshot route';
 exception when insufficient_privilege then null;end;
 status:=public.farmi_open_cash_shift(sh2,50);
 begin
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  raise exception 'Stale shift accepted after reopening';
 exception when insufficient_privilege then null;end;
 s:=s||jsonb_build_object('cashShiftId',sh2);
 patch:=jsonb_set(patch,'{sales}',r->'state'->'sales'||jsonb_build_array(s));
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 status:=public.farmi_cash_shift_status(false);
 if (status->'current'->>'expected')::numeric<>70.7 or not(public.farmi_shared_inventory_read()->'state'->'sales' @> jsonb_build_array(s)) then raise exception 'New shift full snapshot sale not persisted';end if;
 execute 'reset role';
 update private.farmi_cash_shift_control set enabled=false where singleton;
end $test$;
select 'Cash shift guard verified in optimized POS and shared snapshot routes' as result;
