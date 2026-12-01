\set ON_ERROR_STOP on
-- Synthetic lot fixtures only, with rollback of all writes and account changes.
do $test$
declare actor uuid:='22222222-2222-4222-8222-222222222222'; admin_id uuid:='11111111-1111-4111-8111-111111111111';r jsonb;p jsonb;pid bigint;qty numeric;cst numeric;price numeric;lot1 jsonb;lot2 jsonb;lot3 jsonb;opening_lots jsonb;opening_kardex jsonb;patch jsonb;testname text;accepted boolean;stamp text:=clock_timestamp()::text;today date:=(clock_timestamp() at time zone 'UTC')::date;c jsonb;sale jsonb;prods jsonb;movements jsonb;chosen jsonb;new_lots jsonb;lm jsonb;allot jsonb;
begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=admin_id;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas","facturacion_estandar"]}' where id=actor;
 -- Use a dedicated synthetic product rather than the earlier shared inventory
 -- fixture, which now has a valid pending reservation and cannot activate FEFO.
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 r:=public.farmi_shared_inventory_read();
 pid:=99400001;qty:=8;cst:=10;price:=20;
 p:=jsonb_build_object('id',pid,'code','AUDIT-FEFO-OPENING','name','Audit FEFO product','stock',qty,'cost',cst,'retail',price,'wholesale',15);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 r:=public.farmi_shared_inventory_read();
 lot1:=jsonb_build_object('id','audit-lot-expired','productId',pid,'lotCode','EXP','expiry',(today-1)::text,'receivedAt',stamp,'supplier','Audit','unitCost',cst,'quantityReceived',1,'quantityRemaining',1,'sourceReference','APERTURA','opening',true);
 lot2:=lot1||jsonb_build_object('id','audit-lot-early','lotCode','EARLY','expiry',(today+180)::text,'quantityReceived',2,'quantityRemaining',2);
 lot3:=lot1||jsonb_build_object('id','audit-lot-late','lotCode','LATE','expiry',(today+360)::text,'quantityReceived',qty-3,'quantityRemaining',qty-3);
 opening_lots:=jsonb_build_array(lot1,lot2,lot3);
 select jsonb_agg(jsonb_build_object('id','open-'||(x->>'id'),'lotId',x->>'id','productId',pid,'productName',p->>'name','lotCode',x->>'lotCode','expiry',x->>'expiry','type','Apertura','quantity',x->'quantityReceived','stockBefore',0,'stockAfter',x->'quantityRemaining','unitCost',cst,'reference','APERTURA','date',stamp) order by i) into opening_kardex from jsonb_array_elements(opening_lots) with ordinality z(x,i);
 foreach testname in array array['valid_opening','unreconciled_activation','opening_without_kardex','duplicate_lot_id','fractional_lot','negative_lot'] loop
 patch:=case testname when 'unreconciled_activation' then jsonb_build_object('inventoryLots',jsonb_build_array(lot1),'lotKardex',jsonb_build_array(opening_kardex->0),'fefoProductIds',jsonb_build_array(pid))
 when 'opening_without_kardex' then jsonb_build_object('inventoryLots',opening_lots)
 when 'duplicate_lot_id' then jsonb_build_object('inventoryLots',opening_lots||jsonb_build_array(lot1),'lotKardex',opening_kardex)
 when 'fractional_lot' then jsonb_build_object('inventoryLots',jsonb_set(opening_lots,'{0,quantityRemaining}','0.5'),'lotKardex',opening_kardex)
 when 'negative_lot' then jsonb_build_object('inventoryLots',jsonb_set(opening_lots,'{0,quantityRemaining}','-1'),'lotKardex',opening_kardex)
 else jsonb_build_object('inventoryLots',opening_lots,'lotKardex',opening_kardex,'fefoProductIds',jsonb_build_array(pid)) end;
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);raise exception using errcode='P7778',message='Rollback case';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then if testname='valid_opening' then raise;end if;end;
 if accepted is distinct from (testname='valid_opening') then raise exception 'Unexpected opening test result: %',testname;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('inventoryLots',opening_lots,'lotKardex',opening_kardex,'fefoProductIds',jsonb_build_array(pid)));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');
 select jsonb_agg(case when (x->>'id')::bigint=pid then jsonb_set(x,'{stock}',to_jsonb(qty-1)) else x end order by i) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,i);
 movements:=coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(jsonb_build_object('id',994001,'productId',pid,'type','Venta','quantity',1,'stockBefore',qty,'stockAfter',qty-1,'unitCost',cst,'referenceId',994002,'date',stamp));
 sale:=jsonb_build_object('id',994002,'type','factura_estandar','invoiceNumber',c->>'number','payment','Efectivo','total',price,'cost',cst,'profit',price-cst,'date',stamp,'items',jsonb_build_array(jsonb_build_object('productId',pid,'qty',1,'baseUnitsPerSale',1,'revenue',price,'cost',cst)));
 foreach testname in array array['valid_fefo_sale','sale_without_lots','sale_without_kardex','sale_expired_lot','sale_later_lot','sale_wrong_allocation','lot_identity_changed'] loop
 chosen:=case testname when 'sale_expired_lot' then lot1 when 'sale_later_lot' then lot3 else lot2 end;
 select jsonb_agg(case when x->'id'=chosen->'id' then jsonb_set(x,'{quantityRemaining}',to_jsonb((x->>'quantityRemaining')::numeric-1)) else x end order by i) into new_lots from jsonb_array_elements(opening_lots) with ordinality z(x,i);
 lm:=jsonb_build_object('id','audit-sale-lot-move','lotId',chosen->>'id','productId',pid,'lotCode',chosen->>'lotCode','expiry',chosen->>'expiry','type','Venta','quantity',1,'stockBefore',chosen->'quantityRemaining','stockAfter',(chosen->>'quantityRemaining')::numeric-1,'unitCost',cst,'reference',c->>'number','date',stamp);
 allot:=jsonb_build_object('lotId',chosen->>'id','lotCode',chosen->>'lotCode','expiry',chosen->>'expiry','quantity',1,'unitCost',cst);
 patch:=jsonb_build_object('products',prods,'inventoryMovements',movements,'sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(sale||jsonb_build_object('lotAllocations',jsonb_build_array(allot))),'inventoryLots',new_lots,'lotKardex',opening_kardex||jsonb_build_array(lm));
 if testname='sale_without_lots' then patch:=patch-array['inventoryLots','lotKardex'];end if;
 if testname='sale_without_kardex' then patch:=patch-'lotKardex';end if;
 if testname='sale_wrong_allocation' then patch:=patch||jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(sale||jsonb_build_object('lotAllocations',jsonb_build_array(allot||'{"lotId":"nonexistent"}'))));end if;
 if testname='lot_identity_changed' then patch:=patch||jsonb_build_object('inventoryLots',jsonb_set(new_lots,'{1,expiry}','"2099-01-01"'));end if;
 accepted:=false;begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);raise exception using errcode='P7778',message='Rollback case';exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then if testname='valid_fefo_sale' then raise;end if;end;
 if accepted is distinct from (testname='valid_fefo_sale') then raise exception 'Unexpected FEFO sale result: %',testname;end if;
 end loop;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback fixtures';exception when sqlstate 'P7777' then null;end;
end $test$;
select 'FEFO integrity: 13 opening and sale cases passed' as result;
