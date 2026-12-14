\set ON_ERROR_STOP on
-- Isolated synthetic CI. Reproduce the already deployed Testing order
-- consolidation logic before checking the staged fiscal wrapper.
savepoint fiscal_consolidated_orders;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; cfg jsonb; p jsonb; o jsonb; m jsonb; s jsonb; c jsonb; prods jsonb; converted jsonb; patch jsonb; before_products jsonb; before_moves jsonb; before_lots jsonb; before_kardex jsonb; bad jsonb; n text; v uuid; i int; sid bigint:=99719620; pid bigint:=99719601; day date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; stamp timestamptz:=clock_timestamp();
begin
 if private.farmi_fiscal_runtime_enabled() then raise exception 'Fixture requires disabled runtime';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 cfg:=coalesce(r->'state'->'settings','{}')||jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-95','invoiceSeries','777-896-01','authorizedRangeStart','00000001','authorizedRangeEnd','00000010','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 cfg:=cfg||jsonb_build_object('documentNumbering',coalesce(cfg->'documentNumbering','{}')||jsonb_build_object('factura',jsonb_build_object('prefix','FAC-','nextNumber',1)));
 p:='{"id":99719601,"code":"AUDIT-CONSOLIDATED-FISCAL","name":"Synthetic reserved product","stock":4,"cost":10,"retail":20,"wholesale":20,"taxEnabled":false}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg,'products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 v:=public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-95','777-896-01','00000001','00000010',to_char(day+30,'YYYY-MM-DD'));
 for i in 1..2 loop
  r:=public.farmi_shared_inventory_read();
  o:=jsonb_build_object('id',99719610+i,'number','PED-99719'||i,'status','Pendiente','date',stamp,'updatedAt',stamp,'customer','Audit consolidated','customerRtn','00000000000000','total',20,'items',jsonb_build_array(p||'{"qty":1,"price":20,"baseUnitsPerSale":1}'),'lotAllocations','[]'::jsonb);
  m:=jsonb_build_object('id',99719630+i,'productId',pid,'type','Ajuste','quantity',1,'stockBefore',5-i,'stockAfter',4-i,'unitCost',10,'referenceId',99719610+i,'date',stamp);
  select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}',to_jsonb(4-i)) else x end order by ord) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(o),'products',prods,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(m)));
 end loop;
 execute 'reset role';update private.farmi_fiscal_runtime set enabled=true where singleton;execute 'set local role authenticated';
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');n:=c->>'number';
 before_products:=r->'state'->'products';before_moves:=r->'state'->'inventoryMovements';before_lots:=r->'state'->'inventoryLots';before_kardex:=r->'state'->'lotKardex';
 s:=jsonb_build_object('id',sid,'type','factura_estandar','priceList','Precio de venta 1','invoiceNumber',n,'payment','Efectivo','customer','Audit consolidated','customerRtn','00000000000000','date',stamp,'total',40,'cost',20,'profit',20,'taxTotal',0,'discountTotal',0,'lotAllocations','[]'::jsonb,'items',jsonb_build_array(jsonb_build_object('productId',pid,'qty',2,'baseUnitsPerSale',1,'baseUnitPrice',20,'unitPrice',20,'unitCost',10,'revenue',40,'cost',20,'profit',20,'discountPercent',0,'discountAmount',0,'taxPercent',0,'taxAmount',0,'lineTotal',40)));
 select jsonb_agg(case when x->'id' in ('99719611'::jsonb,'99719612'::jsonb) then x||jsonb_build_object('status','Facturado','invoiceId',sid) else x end order by ord) into converted from jsonb_array_elements(r->'state'->'orders') with ordinality z(x,ord);
 patch:=jsonb_build_object('orders',converted,'sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s));
 -- Both reservations must refer to the same customer and fiscal document.
 foreach bad in array array[s||'{"customer":"Different customer"}'::jsonb,s||'{"customerRtn":"11111111111111"}'::jsonb] loop
  begin
   perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(bad)));
   raise exception 'Consolidated customer mismatch accepted';
  exception when invalid_parameter_value then if SQLERRM is distinct from 'Consolidated orders must share the invoice customer and remain unchanged' then raise;end if;end;
  if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected consolidation changed state';end if;
 end loop;
 select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}','0') else x end order by ord) into prods from jsonb_array_elements(before_products) with ordinality z(x,ord);
 begin
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('products',prods));
  raise exception 'Consolidation deducted stock twice';
 exception when invalid_parameter_value then null;end;
 if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected duplicate deduction changed state';end if;
 execute 'reset role';
 if exists(select 1 from private.farmi_invoice_registry where invoice_number=n) or exists(select 1 from private.farmi_internal_fiscal_snapshots where invoice_number=n) then raise exception 'Rejected consolidation consumed invoice';end if;
 execute 'set local role authenticated';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 r:=public.farmi_shared_inventory_read();
 if not(r->'state'->'sales' @> jsonb_build_array(s)) or r->'state'->'orders' is distinct from converted or r->'state'->'products' is distinct from before_products or r->'state'->'inventoryMovements' is distinct from before_moves or r->'state'->'inventoryLots' is distinct from before_lots or r->'state'->'lotKardex' is distinct from before_kardex then raise exception 'Consolidation did not preserve reserved inventory';end if;
 if (public.farmi_next_invoice_number('pos')->>'sequence')::bigint is distinct from (c->>'sequence')::bigint+1 then raise exception 'Consolidation consumed more than one number';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_invoice_registry where owner_id=a and sale_id=sid::text and invoice_number=n)<>1 or (select count(*) from private.farmi_internal_fiscal_snapshots where invoice_number=n and authorization_id=v)<>1 then raise exception 'Consolidated fiscal link missing';end if;
end $test$;
rollback to savepoint fiscal_consolidated_orders;
release savepoint fiscal_consolidated_orders;
select 'Two reserved orders converted to one internal fiscal invoice without duplicate inventory deduction' as result;

-- Separate rollback-isolated FEFO scenario; both reservations use different lots.
savepoint fiscal_consolidated_fefo;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; cfg jsonb; p jsonb; o jsonb; m jsonb; s jsonb; c jsonb; prods jsonb; converted jsonb; patch jsonb; before_products jsonb; before_moves jsonb; before_lots jsonb; before_kardex jsonb; bad jsonb; lot1 jsonb; lot2 jsonb; lot jsonb; alloc jsonb; allocations jsonb:='[]'; new_lots jsonb; kardex jsonb; lm jsonb; n text; v uuid; i int; sid bigint:=99719620; pid bigint:=99719601; day date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; stamp timestamptz:=clock_timestamp();
begin
 if private.farmi_fiscal_runtime_enabled() then raise exception 'Fixture requires disabled runtime';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 cfg:=coalesce(r->'state'->'settings','{}')||jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-95','invoiceSeries','777-896-01','authorizedRangeStart','00000001','authorizedRangeEnd','00000010','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 cfg:=cfg||jsonb_build_object('documentNumbering',coalesce(cfg->'documentNumbering','{}')||jsonb_build_object('factura',jsonb_build_object('prefix','FAC-','nextNumber',1)));
 p:='{"id":99719601,"code":"AUDIT-CONSOLIDATED-FISCAL","name":"Synthetic reserved product","stock":4,"cost":10,"retail":20,"wholesale":20,"taxEnabled":false}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg,'products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 r:=public.farmi_shared_inventory_read();
 lot1:=jsonb_build_object('id','audit-consolidated-early','productId',pid,'lotCode','EARLY','expiry',(day+180)::text,'receivedAt',stamp,'supplier','Audit','unitCost',10,'quantityReceived',1,'quantityRemaining',1,'sourceReference','APERTURA','opening',true);
 lot2:=lot1||jsonb_build_object('id','audit-consolidated-late','lotCode','LATE','expiry',(day+360)::text,'quantityReceived',3,'quantityRemaining',3);
 select coalesce(r->'state'->'lotKardex','[]')||jsonb_agg(jsonb_build_object('id','open-'||(x->>'id'),'lotId',x->>'id','productId',pid,'productName',p->>'name','lotCode',x->>'lotCode','expiry',x->>'expiry','type','Apertura','quantity',x->'quantityReceived','stockBefore',0,'stockAfter',x->'quantityRemaining','unitCost',10,'reference','APERTURA','date',stamp) order by ord) into kardex from jsonb_array_elements(jsonb_build_array(lot1,lot2)) with ordinality z(x,ord);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('inventoryLots',coalesce(r->'state'->'inventoryLots','[]')||jsonb_build_array(lot1,lot2),'lotKardex',kardex,'fefoProductIds',coalesce(r->'state'->'fefoProductIds','[]')||jsonb_build_array(pid)));
 v:=public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-95','777-896-01','00000001','00000010',to_char(day+30,'YYYY-MM-DD'));
 for i in 1..2 loop
  r:=public.farmi_shared_inventory_read();
  lot:=case when i=1 then lot1 else lot2 end;
  alloc:=jsonb_build_object('lotId',lot->>'id','lotCode',lot->>'lotCode','expiry',lot->>'expiry','quantity',1,'unitCost',10);
  allocations:=allocations||jsonb_build_array(alloc);
  select jsonb_agg(case when x->'id'=lot->'id' then jsonb_set(x,'{quantityRemaining}',to_jsonb((lot->>'quantityRemaining')::int-1)) else x end order by ord) into new_lots from jsonb_array_elements(r->'state'->'inventoryLots') with ordinality z(x,ord);
  lm:=jsonb_build_object('id','audit-consolidated-reserve-'||i,'lotId',lot->>'id','productId',pid,'lotCode',lot->>'lotCode','expiry',lot->>'expiry','type','Reserva','quantity',1,'stockBefore',lot->'quantityRemaining','stockAfter',(lot->>'quantityRemaining')::int-1,'unitCost',10,'reference','PED-99719'||i,'date',stamp);
  o:=jsonb_build_object('id',99719610+i,'number','PED-99719'||i,'status','Pendiente','date',stamp,'updatedAt',stamp,'customer','Audit consolidated','customerRtn','00000000000000','total',20,'items',jsonb_build_array(p||'{"qty":1,"price":20,"baseUnitsPerSale":1}'),'lotAllocations',jsonb_build_array(alloc));
  m:=jsonb_build_object('id',99719630+i,'productId',pid,'type','Ajuste','quantity',1,'stockBefore',5-i,'stockAfter',4-i,'unitCost',10,'referenceId',99719610+i,'date',stamp);
  select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}',to_jsonb(4-i)) else x end order by ord) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('orders',coalesce(r->'state'->'orders','[]')||jsonb_build_array(o),'products',prods,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(m),'inventoryLots',new_lots,'lotKardex',coalesce(r->'state'->'lotKardex','[]')||jsonb_build_array(lm)));
 end loop;
 execute 'reset role';update private.farmi_fiscal_runtime set enabled=true where singleton;execute 'set local role authenticated';
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');n:=c->>'number';
 before_products:=r->'state'->'products';before_moves:=r->'state'->'inventoryMovements';before_lots:=r->'state'->'inventoryLots';before_kardex:=r->'state'->'lotKardex';
 if not exists(select 1 from jsonb_array_elements(before_products) x where x->'id'=to_jsonb(pid) and x->'stock'='2'::jsonb)
  or not exists(select 1 from jsonb_array_elements(before_lots) x where x->'id'=lot1->'id' and x->'quantityRemaining'='0'::jsonb)
  or not exists(select 1 from jsonb_array_elements(before_lots) x where x->'id'=lot2->'id' and x->'quantityRemaining'='2'::jsonb) then raise exception 'FEFO reservation balances incorrect';end if;
 s:=jsonb_build_object('id',sid,'type','factura_estandar','priceList','Precio de venta 1','invoiceNumber',n,'payment','Efectivo','customer','Audit consolidated','customerRtn','00000000000000','date',stamp,'total',40,'cost',20,'profit',20,'taxTotal',0,'discountTotal',0,'lotAllocations',allocations,'items',jsonb_build_array(jsonb_build_object('productId',pid,'qty',2,'baseUnitsPerSale',1,'baseUnitPrice',20,'unitPrice',20,'unitCost',10,'revenue',40,'cost',20,'profit',20,'discountPercent',0,'discountAmount',0,'taxPercent',0,'taxAmount',0,'lineTotal',40)));
 select jsonb_agg(case when x->'id' in ('99719611'::jsonb,'99719612'::jsonb) then x||jsonb_build_object('status','Facturado','invoiceId',sid) else x end order by ord) into converted from jsonb_array_elements(r->'state'->'orders') with ordinality z(x,ord);
 patch:=jsonb_build_object('orders',converted,'sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s));
 -- Missing, changed and invalid-expiry allocations must fail without side effects.
 foreach bad in array array[
  s||jsonb_build_object('lotAllocations',jsonb_build_array(allocations->0)),
  s||jsonb_build_object('lotAllocations',jsonb_build_array(allocations->0,allocations->0)),
  s||jsonb_build_object('lotAllocations',jsonb_set(allocations,'{0,expiry}',to_jsonb((day-1)::text)))
 ] loop
  begin
   perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(bad)));
   raise exception 'Invalid consolidated FEFO allocation accepted';
  exception when invalid_parameter_value then
   if SQLERRM not in ('Invoice contains invalid or expired lot allocation','Invoice quantities and lot allocations do not reconcile','Invoice must reuse valid reserved lots') then raise;end if;
  end;
  if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected FEFO allocation changed state';end if;
 end loop;
 -- Both reservations must refer to the same customer and fiscal document.
 foreach bad in array array[s||'{"customer":"Different customer"}'::jsonb,s||'{"customerRtn":"11111111111111"}'::jsonb] loop
  begin
   perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(bad)));
   raise exception 'Consolidated customer mismatch accepted';
  exception when invalid_parameter_value then if SQLERRM is distinct from 'Consolidated orders must share the invoice customer and remain unchanged' then raise;end if;end;
  if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected consolidation changed state';end if;
 end loop;
 select jsonb_agg(case when x->'id'=to_jsonb(pid) then jsonb_set(x,'{stock}','0') else x end order by ord) into prods from jsonb_array_elements(before_products) with ordinality z(x,ord);
 begin
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('products',prods));
  raise exception 'Consolidation deducted stock twice';
 exception when invalid_parameter_value then null;end;
 if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected duplicate deduction changed state';end if;
 execute 'reset role';
 if exists(select 1 from private.farmi_invoice_registry where invoice_number=n) or exists(select 1 from private.farmi_internal_fiscal_snapshots where invoice_number=n) then raise exception 'Rejected consolidation consumed invoice';end if;
 execute 'set local role authenticated';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 r:=public.farmi_shared_inventory_read();
 if not(r->'state'->'sales' @> jsonb_build_array(s)) or r->'state'->'orders' is distinct from converted or r->'state'->'products' is distinct from before_products or r->'state'->'inventoryMovements' is distinct from before_moves or r->'state'->'inventoryLots' is distinct from before_lots or r->'state'->'lotKardex' is distinct from before_kardex then raise exception 'Consolidation did not preserve reserved inventory';end if;
 if (public.farmi_next_invoice_number('pos')->>'sequence')::bigint is distinct from (c->>'sequence')::bigint+1 then raise exception 'Consolidation consumed more than one number';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_invoice_registry where owner_id=a and sale_id=sid::text and invoice_number=n)<>1 or (select count(*) from private.farmi_internal_fiscal_snapshots where invoice_number=n and authorization_id=v)<>1 then raise exception 'Consolidated fiscal link missing';end if;
end $test$;
rollback to savepoint fiscal_consolidated_fefo;
release savepoint fiscal_consolidated_fefo;
select 'Consolidated FEFO reservations preserve both lots, balances, kardex and one fiscal link' as result;
