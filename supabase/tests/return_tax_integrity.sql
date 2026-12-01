\set ON_ERROR_STOP on
-- Real RPC tests on a dedicated synthetic product, rollback every fixture.
do $test$
declare actor uuid; r jsonb; p jsonb; pid bigint:=99410001; c jsonb; sale jsonb; prods jsonb; moves jsonb; adj jsonb; cash jsonb; patch jsonb; old_returns jsonb; old_cash jsonb; scenario text; actual text; expected text; i int; net numeric; tax numeric:=5; gross numeric; stamp text:='2026-12-01T12:00:00Z'; total numeric:=0;
begin
 select id into actor from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 if actor is null then raise exception 'Missing active admin';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();
 p:=jsonb_build_object('id',pid,'code','AUDIT-TAX-RETURN','name','Audit tax product','stock',8,'cost',20,'retail',40,'wholesale',30);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');
 select jsonb_agg(case when (x->>'id')::bigint=pid then jsonb_set(x,'{stock}','5') else x end order by n) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,n);
 moves:=coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(jsonb_build_object('id',99410101,'productId',pid,'type','Venta','quantity',3,'stockBefore',8,'stockAfter',5,'unitCost',20,'referenceId',99410102,'date',stamp));
 sale:=jsonb_build_object('id',99410102,'type','factura_estandar','invoiceNumber',c->>'number','payment','Efectivo','date',stamp,'total',115,'cost',60,'profit',40,'taxTotal',15,'items',jsonb_build_array(jsonb_build_object('productId',pid,'qty',3,'baseUnitsPerSale',1,'unitPrice',33.33333333333333,'unitCost',20,'revenue',100,'cost',60,'taxAmount',15,'taxPercent',15,'lineTotal',115)));
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(sale),'products',prods,'inventoryMovements',moves));
 r:=public.farmi_shared_inventory_read();
 for i in 1..3 loop
  net:=case when i=2 then 33.34 else 33.33 end; gross:=net+tax;
  adj:=jsonb_build_object('id',99410200+i,'saleId',99410102,'invoiceNumber',c->>'number','paymentMethod','Efectivo','type','Devolución parcial','reason','Audit','date',stamp,'amount',gross,'netAmount',net,'taxAmount',tax,'items',jsonb_build_array(jsonb_build_object('productId',pid,'quantity',1,'unitPrice',33.33333333333333,'unitCost',20,'baseUnitsPerSale',1,'returnToStock',false,'netAmount',net,'taxAmount',tax)));
  old_returns:=coalesce(r->'state'->'saleAdjustments','[]');old_cash:=coalesce(r->'state'->'cashMovements','[]');
  cash:=jsonb_build_object('id',99410200+i,'type','Salida','category','Devoluciones de ventas','description','Audit return','amount',gross,'date',stamp);
  patch:=jsonb_build_object('saleAdjustments',old_returns||jsonb_build_array(adj),'cashMovements',old_cash||jsonb_build_array(cash));
  if i=1 then
   foreach scenario in array array['missing_tax','forged_tax','forged_net','forged_cost','wrong_cash','missing_cash'] loop
    begin
     perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,case scenario
      when 'missing_tax' then patch||jsonb_build_object('saleAdjustments',old_returns||jsonb_build_array((adj-'taxAmount') #- '{items,0,taxAmount}'))
      when 'forged_tax' then patch||jsonb_build_object('saleAdjustments',old_returns||jsonb_build_array(jsonb_set(adj,'{items,0,taxAmount}','6')))
      when 'forged_net' then patch||jsonb_build_object('saleAdjustments',old_returns||jsonb_build_array(jsonb_set(adj,'{items,0,netAmount}','34.33')))
      when 'forged_cost' then patch||jsonb_build_object('saleAdjustments',old_returns||jsonb_build_array(jsonb_set(adj,'{items,0,unitCost}','21')))
      when 'wrong_cash' then patch||jsonb_build_object('cashMovements',old_cash||jsonb_build_array(cash||jsonb_build_object('amount',net)))
      else patch-'cashMovements' end);
     raise exception 'Accepted invalid tax return %',scenario;
    exception when invalid_parameter_value then null;end;
   end loop;
  end if;
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  r:=public.farmi_shared_inventory_read();
  if not(r->'state'->'saleAdjustments' @> jsonb_build_array(adj)) or not(r->'state'->'cashMovements' @> jsonb_build_array(cash)) then raise exception 'Tax return not persisted';end if;
  total:=total+gross;
 end loop;
 if total<>115 then raise exception 'Cumulative return total differs from original invoice';end if;
 execute 'reset role';raise exception using errcode='P7791',message='Rollback fixtures';
 exception when sqlstate 'P7791' then null;end;
end $test$;
select '9 tax return RPC scenarios passed; all fixtures rolled back' as result;
