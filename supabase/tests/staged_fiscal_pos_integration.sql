\set ON_ERROR_STOP on
savepoint fiscal_pos_integration_fixture;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; c jsonb; s jsonb; m jsonb; p jsonb; cfg jsonb; next_cfg jsonb; next_products jsonb; patch jsonb; day date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; stamp timestamptz:=clock_timestamp(); v uuid; i integer; sid bigint; stock_before int; n text;
begin
 if private.farmi_fiscal_runtime_enabled() then raise exception 'Runtime must install disabled';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) x(role_name) where has_table_privilege(x.role_name,'private.farmi_fiscal_runtime','SELECT') or has_table_privilege(x.role_name,'private.farmi_fiscal_runtime','UPDATE') or has_function_privilege(x.role_name,'private.farmi_fiscal_runtime_enabled()','EXECUTE')) then raise exception 'Runtime control exposed';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 cfg:=coalesce(r->'state'->'settings','{}')||jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','invoiceSeries','777-889-01','authorizedRangeStart','00000001','authorizedRangeEnd','99999999','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 cfg:=cfg||jsonb_build_object('documentNumbering',coalesce(cfg->'documentNumbering','{}')||jsonb_build_object('factura',jsonb_build_object('prefix','FAC-','nextNumber',1)));
 p:='{"id":99709901,"code":"AUDIT-FISCAL-POS","name":"Synthetic fiscal POS","stock":4,"cost":10,"retail":20,"wholesale":20,"taxEnabled":false}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg,'products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 for i in 1..2 loop
  r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('pos');n:=c->>'number';sid:=99709910+i;stock_before:=5-i;
  s:=jsonb_build_object('id',sid,'type','minorista','invoiceNumber',n,'payment','Efectivo','date',stamp,'customer','Audit fiscal','total',20,'cost',10,'profit',10,'taxTotal',0,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('productId',99709901,'qty',1,'baseUnitsPerSale',1,'unitPrice',20,'baseUnitPrice',20,'unitCost',10,'revenue',20,'cost',10,'profit',10,'discountPercent',0,'discountAmount',0,'taxAmount',0,'taxPercent',0,'lineTotal',20)));
  m:=jsonb_build_object('id',sid+100,'productId',99709901,'productName','Synthetic fiscal POS','type','Venta','quantity',1,'stockBefore',stock_before,'stockAfter',stock_before-1,'unitCost',10,'referenceId',sid,'date',stamp);
  next_cfg:=jsonb_set(r->'state'->'settings','{documentNumbering,factura,nextNumber}',to_jsonb((c->>'sequence')::bigint+1));
  select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}',to_jsonb(stock_before-1)) else x end order by ord) into next_products from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
  patch:=jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s),'products',next_products,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(m),'settings',next_cfg);
  if i=1 then
   -- Verify both legacy paths remain available without a registered CAI
   -- when the server barrier is disabled. Roll back each synthetic sale.
   begin
    perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
    if not (public.farmi_shared_inventory_read()->'state'->'sales' @> jsonb_build_array(s)) then raise exception 'Disabled delta sale missing';end if;
    execute 'reset role';
    if exists(select 1 from private.farmi_internal_fiscal_snapshots f where f.invoice_number=n) then raise exception 'Disabled delta linked fiscal snapshot';end if;
    raise exception using errcode='P7781',message='Rollback disabled delta fixture';
   exception when sqlstate 'P7781' then null;end;
   execute 'set local role authenticated';
   if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Disabled delta rollback changed state';end if;
   begin
    perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
    if not (public.farmi_shared_inventory_read()->'state'->'sales' @> jsonb_build_array(s)) then raise exception 'Disabled full sale missing';end if;
    execute 'reset role';
    if exists(select 1 from private.farmi_internal_fiscal_snapshots f where f.invoice_number=n) then raise exception 'Disabled full linked fiscal snapshot';end if;
    raise exception using errcode='P7781',message='Rollback disabled full fixture';
   exception when sqlstate 'P7781' then null;end;
   execute 'reset role';
   update private.farmi_fiscal_runtime set enabled=true where singleton;
   if not private.farmi_fiscal_runtime_enabled() then raise exception 'Runtime activation failed';end if;
   begin update private.farmi_fiscal_runtime set enabled=false where singleton;raise exception 'Unsafe toggle accepted';exception when insufficient_privilege then null;end;
   execute 'set local role authenticated';
   -- Fail AFTER original commercial validation, when CAI version is missing.
   begin perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));raise exception 'Unregistered CAI accepted';exception when invalid_parameter_value then if SQLERRM not like '%Matching unverified authorization%' then raise;end if;end;
   if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Failed fiscal association changed stock or sale state';end if;
   execute 'reset role';
   if exists(select 1 from private.farmi_invoice_registry g where g.invoice_number=n) or exists(select 1 from private.farmi_internal_fiscal_snapshots f where f.invoice_number=n) then raise exception 'Failed fiscal association left registry rows';end if;
   execute 'set local role authenticated';
   v:=public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-889-01','00000001','99999999',to_char(day+30,'YYYY-MM-DD'));
   perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
  else
   perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  end if;
  r:=public.farmi_shared_inventory_read();
  if not (r->'state'->'sales' @> jsonb_build_array(s)) or not exists(select 1 from jsonb_array_elements(r->'state'->'products') x where x->'id'=p->'id' and (x->>'stock')::int=stock_before-1) then raise exception 'Sale or stock not committed';end if;
  execute 'reset role';
  if not exists(select 1 from private.farmi_internal_fiscal_snapshots f where f.invoice_number=n and f.authorization_id=v and f.status='internal-unverified') then raise exception 'POS snapshot not committed';end if;
  execute 'set local role authenticated';
 end loop;
 execute 'reset role';
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) as roles(role_name) cross join unnest(array['private.farmi_pre_fiscal_shared_commit(uuid,timestamptz,jsonb)','private.farmi_pre_fiscal_pos_delta(uuid,timestamptz,jsonb,jsonb)']) as funcs(function_name) where has_function_privilege(roles.role_name,funcs.function_name,'EXECUTE')) then raise exception 'Commercial core exposed';end if;
end $test$;
rollback to savepoint fiscal_pos_integration_fixture;
release savepoint fiscal_pos_integration_fixture;
select 'Staged fiscal POS full and delta transactions passed' as result;
