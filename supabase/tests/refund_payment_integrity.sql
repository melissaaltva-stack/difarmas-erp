\set ON_ERROR_STOP on
-- RPC fixtures only; all temporary commercial operations roll back.
do $test$
declare actor uuid; r jsonb; p jsonb; pid bigint:=99440001; c jsonb; sale jsonb; prods jsonb; moves jsonb; adj jsonb; debt jsonb; tx jsonb; old_returns jsonb; old_debts jsonb; next_debts jsonb; old_cash jsonb; patch jsonb; scenario text; actual text; expected text; stamp text:='2026-12-01T12:00:00Z'; base_debts jsonb; m jsonb; payment_stamp text:=clock_timestamp()::text;
begin
 select id into actor from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 if actor is null then raise exception 'Missing active admin';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();
 p:=jsonb_build_object('id',pid,'code','AUDIT-REFUND-PAYMENT','name','Audit credit product','stock',8,'cost',60,'retail',115,'wholesale',110);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');
 select jsonb_agg(case when (x->>'id')::bigint=pid then jsonb_set(x,'{stock}','6') else x end order by n) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,n);
 moves:=coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(jsonb_build_object('id',99440101,'productId',pid,'type','Venta','quantity',2,'stockBefore',8,'stockAfter',6,'unitCost',60,'referenceId',99440102,'date',stamp));
 sale:=jsonb_build_object('id',99440102,'type','factura_estandar','invoiceNumber',c->>'number','payment','Crédito','customer','Audit credit','dueDate','2026-12-31','date',stamp,'total',230,'cost',120,'profit',80,'taxTotal',30,'items',jsonb_build_array(jsonb_build_object('productId',pid,'qty',2,'baseUnitsPerSale',1,'unitPrice',100,'unitCost',60,'revenue',200,'cost',120,'taxAmount',30,'taxPercent',15,'lineTotal',230)));
 debt:=jsonb_build_object('id',99440102,'saleId',99440102,'customer','Audit credit','total',230,'paid',0,'date',stamp,'dueDate','2026-12-31');
 base_debts:=coalesce(r->'state'->'receivables','[]');
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(sale),'products',prods,'inventoryMovements',moves,'receivables',base_debts||jsonb_build_array(debt)));
 r:=public.farmi_shared_inventory_read();
 old_returns:=coalesce(r->'state'->'saleAdjustments','[]');old_cash:=coalesce(r->'state'->'cashMovements','[]');old_debts:=coalesce(r->'state'->'receivables','[]');
 adj:=jsonb_build_object('id',99440201,'saleId',99440102,'invoiceNumber',c->>'number','paymentMethod','Crédito','type','Devolución parcial','reason','Audit','date',stamp,'amount',115,'netAmount',100,'taxAmount',15,'items',jsonb_build_array(jsonb_build_object('productId',pid,'quantity',1,'unitPrice',100,'unitCost',60,'baseUnitsPerSale',1,'returnToStock',false,'netAmount',100,'taxAmount',15)));
 select jsonb_agg(case when x->'id'=debt->'id' then jsonb_set(x,'{total}','115') else x end order by n) into next_debts from jsonb_array_elements(old_debts) with ordinality z(x,n);
 patch:=jsonb_build_object('saleAdjustments',old_returns||jsonb_build_array(adj),'receivables',next_debts);
 foreach scenario in array array['missing_reduction','net_only_reduction','excess_reduction','unexpected_cash'] loop
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,case scenario
 when 'missing_reduction' then patch-'receivables'
 when 'net_only_reduction' then patch||jsonb_build_object('receivables',base_debts||jsonb_build_array(debt||'{"total":130}'))
 when 'excess_reduction' then patch||jsonb_build_object('receivables',base_debts||jsonb_build_array(debt||'{"total":100}'))
 else patch||jsonb_build_object('cashMovements',old_cash||'[{"id":99440201,"type":"Salida","category":"Devoluciones de ventas","description":"Audit","amount":115,"date":"2026-12-01T12:00:00Z"}]') end);
 raise exception 'Invalid credit return accepted: %',scenario;
 exception when invalid_parameter_value then null;end;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 r:=public.farmi_shared_inventory_read();
 if not(r->'state'->'saleAdjustments' @> jsonb_build_array(adj)) or not(r->'state'->'receivables' @> jsonb_build_array(debt||'{"total":115}')) or coalesce(r->'state'->'cashMovements','[]') is distinct from old_cash then raise exception 'Credit return did not reconcile';end if;
 tx:=jsonb_build_object('id',99440202,'accountId',99440102,'type','Cobro','party','Audit credit','amount',100,'paymentMethod','Efectivo','date',stamp);
 select jsonb_agg(case when x->'id'=debt->'id' then jsonb_set(x,'{paid}','100') else x end order by n) into next_debts from jsonb_array_elements(r->'state'->'receivables') with ordinality z(x,n);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('receivables',next_debts,'paymentTransactions',coalesce(r->'state'->'paymentTransactions','[]')||jsonb_build_array(tx)));
 r:=public.farmi_shared_inventory_read();
 old_returns:=r->'state'->'saleAdjustments';old_debts:=r->'state'->'receivables';old_cash:=coalesce(r->'state'->'cashMovements','[]');
 adj:=adj||'{"id":99440203,"debtReduction":15,"cashRefund":0,"refundPending":100}'::jsonb;
 select jsonb_agg(case when x->'id'=debt->'id' then jsonb_set(x,'{total}','100') else x end order by n) into next_debts from jsonb_array_elements(old_debts) with ordinality z(x,n);
 patch:=jsonb_build_object('saleAdjustments',old_returns||jsonb_build_array(adj),'receivables',next_debts);
 foreach scenario in array array['missing_allocation','forged_pending','forged_cash','forged_reduction'] loop
  begin
   perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('saleAdjustments',old_returns||jsonb_build_array(case scenario when 'missing_allocation' then adj-array['debtReduction','cashRefund','refundPending'] when 'forged_pending' then adj||'{"refundPending":99}' when 'forged_cash' then adj||'{"cashRefund":100,"refundPending":0}' else adj||'{"debtReduction":115,"refundPending":0}' end)));
   raise exception 'Invalid obligation accepted: %',scenario;
  exception when invalid_parameter_value then null;end;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 r:=public.farmi_shared_inventory_read();
 if not(r->'state'->'saleAdjustments' @> jsonb_build_array(adj)) or not(r->'state'->'receivables' @> jsonb_build_array(debt||'{"total":100,"paid":100}')) or coalesce(r->'state'->'cashMovements','[]') is distinct from old_cash then raise exception 'Outstanding obligation did not reconcile';end if;
 old_cash:=coalesce(r->'state'->'cashMovements','[]');
 m:=jsonb_build_object('id',99440301,'type','Salida','category','Reembolsos a clientes','description','Audit refund payment','amount',40,'date',payment_stamp,'refundAdjustmentId',99440203,'refundPaymentMethod','Efectivo','refundReference','AUDIT-REF-1');
 foreach scenario in array array['excess','unknown','no_ref','wrong_category','wrong_type','missing_method','subcent'] loop
  begin
   perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashMovements',old_cash||jsonb_build_array(case scenario when 'excess' then m||'{"amount":101}' when 'unknown' then m||'{"refundAdjustmentId":999}' when 'no_ref' then m-'refundReference' when 'wrong_category' then m||'{"category":"Banco"}' when 'wrong_type' then m||'{"type":"Entrada"}' when 'missing_method' then m-'refundPaymentMethod' else m||'{"amount":1.001}' end)));
   raise exception 'Invalid refund payment accepted: %',scenario;
  exception when invalid_parameter_value then null;end;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashMovements',old_cash||jsonb_build_array(m)));
 r:=public.farmi_shared_inventory_read();
 if not(r->'state'->'cashMovements' @> jsonb_build_array(m)) then raise exception 'Cash payment not saved';end if;
 old_cash:=r->'state'->'cashMovements';
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashMovements',old_cash||jsonb_build_array(m||'{"id":99440302,"refundReference":" audit-ref-1 "}'::jsonb)));raise exception 'Duplicate reference accepted';exception when unique_violation then null;end;
 m:=m||'{"id":99440302,"amount":60,"category":"Banco","refundPaymentMethod":"Transferencia","refundReference":"AUDIT-REF-2"}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashMovements',old_cash||jsonb_build_array(m)));
 r:=public.farmi_shared_inventory_read();old_cash:=r->'state'->'cashMovements';
 if not(old_cash @> jsonb_build_array(m)) then raise exception 'Transfer payment not saved';end if;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashMovements',old_cash||jsonb_build_array(m||'{"id":99440303,"amount":1,"refundReference":"AUDIT-REF-3"}')));raise exception 'Paid obligation accepted another payment';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashMovements',old_cash-(jsonb_array_length(old_cash)-1)));raise exception 'Payment removed';exception when insufficient_privilege then null;end;
 execute 'reset role';raise exception using errcode='P7792',message='Rollback credit fixtures';
 exception when sqlstate 'P7792' then null;end;
end $test$;
select '12 refund payment scenarios plus 10 obligation scenarios passed; all fixtures rolled back' as result;
