-- Disposable PostgreSQL only, before staged SAR wrappers. Roll back the whole fixture.
do $test$
declare
 a uuid:='11111111-1111-4111-8111-111111111111';
 b uuid:='22222222-2222-4222-8222-222222222222';
 r jsonb; c jsonb; s jsonb; m jsonb; p jsonb; cfg jsonb; next_products jsonb; patch jsonb;
 day date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
 stamp timestamptz:=clock_timestamp(); n text; kind text;
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["facturacion_estandar"]}' where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 cfg:=coalesce(r->'state'->'settings','{}')||jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','invoiceSeries','777-891-01','authorizedRangeStart','00000041','authorizedRangeEnd','00000042','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 cfg:=cfg||jsonb_build_object('documentNumbering',coalesce(cfg->'documentNumbering','{}')||jsonb_build_object('factura',jsonb_build_object('prefix','FAC-','nextNumber',1)));
 p:='{"id":99709801,"code":"AUDIT-FISCAL-SHARED","name":"Synthetic fiscal shared","stock":4,"cost":10,"retail":20,"wholesale":20,"taxEnabled":false}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg,'products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 execute 'reset role';
 update public.erp_state set state=jsonb_set(state,'{settings}',cfg) where user_id=b;
 execute 'set local role authenticated';
 c:=public.farmi_next_invoice_number('pos');
 if c->>'number' is distinct from '777-891-0100000041' then raise exception 'Wrong lower bound';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_next_invoice_number('pos');raise exception 'Standard role obtained POS access';exception when insufficient_privilege then null;end;
 n:=public.farmi_next_invoice_number('standard')->>'number';
 if n is distinct from c->>'number' then raise exception 'Different series'; end if;
 r:=public.farmi_shared_inventory_read();
 s:=jsonb_build_object('id',99709810,'type','factura_estandar','invoiceNumber',n,'payment','Efectivo','date',stamp,'customer','Audit fiscal','priceList','Precio de venta 1','total',20,'cost',10,'profit',10,'taxTotal',0,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('productId',99709801,'qty',1,'baseUnitsPerSale',1,'unitPrice',20,'baseUnitPrice',20,'unitCost',10,'revenue',20,'cost',10,'profit',10,'discountPercent',0,'discountAmount',0,'taxAmount',0,'taxPercent',0,'lineTotal',20)));
 m:=jsonb_build_object('id',99709811,'productId',99709801,'productName','Synthetic fiscal shared','type','Venta','quantity',1,'stockBefore',4,'stockAfter',3,'unitCost',10,'referenceId',99709810,'date',stamp);
 select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}','3') else x end order by ord) into next_products from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
 patch:=jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s),'products',next_products,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(m));
 begin
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  raise exception 'Counter was not advanced';
 exception when invalid_parameter_value then
  if sqlerrm<>'Invoice sequence must advance with the sale' then raise;end if;
 end;
 patch:=patch||jsonb_build_object('settings',jsonb_set(cfg,'{documentNumbering,factura,nextNumber}','42'));
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 s:=(s||jsonb_build_object('id',99709812,'type','minorista'))-'priceList';
 m:=m||'{"id":99709813,"referenceId":99709812,"stockBefore":3,"stockAfter":2}'::jsonb;
 r:=public.farmi_shared_inventory_read();
 begin
  perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
  raise exception 'Stale candidate was accepted';
 exception when serialization_failure then null;
 end;
 n:=public.farmi_next_invoice_number('pos')->>'number';
 if n is distinct from '777-891-0100000042' then raise exception 'Wrong next POS number'; end if;
 s:=s||jsonb_build_object('invoiceNumber',n);
 perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
 foreach kind in array array['standard','pos'] loop
  begin perform public.farmi_next_invoice_number(kind);raise exception 'Range exceeded';exception when invalid_parameter_value then null;end;
 end loop;
 r:=public.farmi_shared_inventory_read();
 cfg:=jsonb_set(r->'state'->'settings','{billingInfo}','{}');
 cfg:=jsonb_set(cfg,'{documentNumbering,factura,prefix}','"QA-UNIFIED-"');
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg));
 foreach kind in array array['standard','pos'] loop
  if public.farmi_next_invoice_number(kind)->>'number' is distinct from 'QA-UNIFIED-00000043' then raise exception 'Wrong internal sequence';end if;
 end loop;
 execute 'reset role';
end $test$;
select 'Unified sequence, roles, stale candidate, range and internal prefix passed' as result;
