\set ON_ERROR_STOP on
-- Synthetic CI only. Credit and mixed payments use the full commercial commit,
-- not the intentionally restricted immediate POS delta endpoint.
savepoint fiscal_credit_mixed_fixture;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; c jsonb; s jsonb; m jsonb; p jsonb; cfg jsonb; patch jsonb; next_products jsonb; d jsonb; payments jsonb; bad jsonb; bad_sales jsonb; day date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; stamp timestamptz:=clock_timestamp(); v uuid; i integer; sid bigint; stock_before int; n text;
begin
 if private.farmi_fiscal_runtime_enabled() then raise exception 'Fixture requires disabled runtime';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 cfg:=coalesce(r->'state'->'settings','{}')||jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-92','invoiceSeries','777-894-01','authorizedRangeStart','00000001','authorizedRangeEnd','00000010','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 cfg:=cfg||jsonb_build_object('documentNumbering',coalesce(cfg->'documentNumbering','{}')||jsonb_build_object('factura',jsonb_build_object('prefix','FAC-','nextNumber',1)));
 cfg:=cfg||'{"paymentMethods":[{"id":"cash","name":"Efectivo","kind":"cash","active":true,"requiresReference":false},{"id":"transfer","name":"Transferencia","kind":"other","active":true,"requiresReference":true},{"id":"credit","name":"Crédito","kind":"credit","active":true,"requiresReference":false}]}'::jsonb;
 p:='{"id":99719401,"code":"AUDIT-FISCAL-CREDIT-MIXED","name":"Synthetic fiscal payment","stock":4,"cost":10,"retail":20,"wholesale":20,"taxEnabled":false}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg,'products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 v:=public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-92','777-894-01','00000001','00000010',to_char(day+30,'YYYY-MM-DD'));
 execute 'reset role';update private.farmi_fiscal_runtime set enabled=true where singleton;execute 'set local role authenticated';
 for i in 1..2 loop
  r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('pos');n:=c->>'number';sid:=99719410+i;stock_before:=5-i;
  if (c->>'sequence')::int<>i then raise exception 'Payment fixture sequence mismatch';end if;
  s:=jsonb_build_object('id',sid,'type','minorista','invoiceNumber',n,'payment',case when i=1 then 'Crédito' else 'Mixto' end,'date',stamp,'customer','Audit fiscal payment','total',20,'cost',10,'profit',10,'taxTotal',0,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('productId',99719401,'qty',1,'baseUnitsPerSale',1,'unitPrice',20,'baseUnitPrice',20,'unitCost',10,'revenue',20,'cost',10,'profit',10,'discountPercent',0,'discountAmount',0,'taxAmount',0,'taxPercent',0,'lineTotal',20)));
  if i=1 then
   s:=s||jsonb_build_object('dueDate',to_char(day+30,'YYYY-MM-DD'));
   d:=jsonb_build_object('id',sid,'saleId',sid,'customer','Audit fiscal payment','total',20,'paid',0,'date',stamp,'dueDate',to_char(day+30,'YYYY-MM-DD'));
  else
   payments:='[{"method":"Efectivo","kind":"cash","amount":8,"received":10},{"method":"Transferencia","kind":"other","amount":12,"received":12,"reference":"AUDIT-MIXED-1"}]';
   s:=s||jsonb_build_object('payments',payments);
  end if;
  m:=jsonb_build_object('id',sid+100,'productId',99719401,'productName','Synthetic fiscal payment','type','Venta','quantity',1,'stockBefore',stock_before,'stockAfter',stock_before-1,'unitCost',10,'referenceId',sid,'date',stamp);
  select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}',to_jsonb(stock_before-1)) else x end order by ord) into next_products from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
  patch:=jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s),'products',next_products,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(m),'settings',jsonb_set(r->'state'->'settings','{documentNumbering,factura,nextNumber}',to_jsonb((c->>'sequence')::bigint+1)));
  if i=1 then patch:=patch||jsonb_build_object('receivables',coalesce(r->'state'->'receivables','[]')||jsonb_build_array(d));end if;
  begin
   perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
   raise exception 'Restricted delta accepted credit or mixed sale';
  exception when invalid_parameter_value then null;end;
  if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected delta changed sale or stock';end if;
  begin
   perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch-'settings');
   raise exception 'Missing sequence advancement accepted';
  exception when invalid_parameter_value then if SQLERRM is distinct from 'POS sequence must advance with the sale' then raise;end if;end;
  if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected sequence changed sale or stock';end if;
  if i=1 then
   begin
    perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('receivables',coalesce(r->'state'->'receivables','[]')||jsonb_build_array(d||'{"total":21}')));
    raise exception 'Inconsistent credit debt accepted';
   exception when invalid_parameter_value then if SQLERRM is distinct from 'Debt document mismatch' then raise;end if;end;
   if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected credit changed sale or stock';end if;
  end if;
  if i=2 then
   for bad in select value from jsonb_array_elements(jsonb_build_array(
    s-'payments',
    s||'{"payments":[]}'::jsonb,
    jsonb_set(s,'{payments,1,amount}','11'),
    jsonb_set(s,'{payments,0,amount}','8.001'),
    jsonb_set(s,'{payments,1,reference}','""'),
    jsonb_set(s,'{payments,1,method}','"Efectivo"'),
    jsonb_set(s,'{payments,1,kind}','"cash"'),
    jsonb_set(s,'{payments,1,received}','14'),
    jsonb_set(s,'{payment}','"Crédito"')
   )) loop
    bad_sales:=coalesce(r->'state'->'sales','[]')||jsonb_build_array(bad);
    begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('sales',bad_sales));raise exception 'Invalid split accepted';
    exception when invalid_parameter_value then if SQLERRM is distinct from 'Invalid fiscal payment allocation' then raise;end if;end;
    if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected payment changed state';end if;
   end loop;
  end if;
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  r:=public.farmi_shared_inventory_read();
  if not (r->'state'->'sales' @> jsonb_build_array(s)) or not exists(select 1 from jsonb_array_elements(r->'state'->'products') x where x->'id'=p->'id' and (x->>'stock')::int=stock_before-1) then raise exception 'Fiscal credit or mixed sale missing';end if;
  if (r->'state'->'settings'->'documentNumbering'->'factura'->>'nextNumber')::bigint is distinct from (c->>'sequence')::bigint+1 then raise exception 'POS sequence did not advance';end if;
  if not (r->'state'->'receivables' @> jsonb_build_array(d)) then raise exception 'Linked credit receivable missing';end if;
  if i=2 and exists(select 1 from jsonb_array_elements(r->'state'->'receivables') x where x->'saleId'=to_jsonb(sid)) then raise exception 'Immediate mixed sale created a receivable';end if;
  execute 'reset role';
  if not exists(select 1 from private.farmi_internal_fiscal_snapshots f where f.invoice_number=n and f.authorization_id=v and f.status='internal-unverified') then raise exception 'Fiscal payment snapshot missing';end if;
  execute 'set local role authenticated';
 end loop;
 execute 'reset role';
end $test$;
rollback to savepoint fiscal_credit_mixed_fixture;
release savepoint fiscal_credit_mixed_fixture;
select 'Fiscal credit and mixed full-commit integration passed; restricted delta and inconsistent debt rejected' as result;
