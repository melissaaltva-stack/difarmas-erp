\set ON_ERROR_STOP on
-- Only the isolated, restored CI database may contain these committed fixtures.
do $$
declare a uuid:='11111111-1111-4111-8111-111111111111';b uuid:='22222222-2222-4222-8222-222222222222';stamp timestamptz:=clock_timestamp();d date:=(stamp at time zone 'America/Tegucigalpa')::date;r jsonb;p jsonb;
begin
 if current_database() not in ('farmi_race','farmi_unified') or (select count(*) from auth.users)<>2 or not exists(select 1 from auth.users where id=a and email='admin@example.invalid') or not exists(select 1 from auth.users where id=b and email='sales@example.invalid') then raise exception 'Disposable race fixture required';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas","facturacion_estandar"]}' where id=b;
 if current_database()='farmi_unified' then
  update public.erp_state set state=jsonb_set(state,'{settings}',coalesce(state->'settings','{}')||
    '{"billingInfo":{},"documentNumbering":{"factura":{"prefix":"QA-RACE-","nextNumber":17}}}'::jsonb)
   where user_id in (a,b);
 end if;
 -- Synthetic credit records, not invoice issuance. The sale race below exercises the actual invoice RPC.
 update public.erp_state set state=state||jsonb_build_object(
 'sales',coalesce(state->'sales','[]')||jsonb_build_array(
 jsonb_build_object('id',99501001,'invoiceNumber','AUDIT-RACE-BANK','payment','Crédito','total',100,'profit',40,'date',stamp,'customer','Audit race'),
 jsonb_build_object('id',99501002,'invoiceNumber','AUDIT-RACE-CASH','payment','Crédito','total',100,'profit',40,'date',stamp,'customer','Audit race')),
 'receivables',coalesce(state->'receivables','[]')||jsonb_build_array(
 jsonb_build_object('id',99501001,'saleId',99501001,'total',100,'paid',0,'customer','Audit race','date',stamp,'dueDate',d+30),
 jsonb_build_object('id',99501002,'saleId',99501002,'total',100,'paid',0,'customer','Audit race','date',stamp,'dueDate',d+30))) where user_id=b;
 if not found then raise exception 'Missing seller workspace';end if;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 if not exists(select 1 from jsonb_array_elements(coalesce(r->'state'->'cashOpenings','[]')) x where x->>'date'=d::text) then
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashOpenings',coalesce(r->'state'->'cashOpenings','[]')||jsonb_build_array(jsonb_build_object('date',d,'amount',100,'updatedAt',stamp))));
 end if;
 r:=public.farmi_shared_inventory_read();
 p:=jsonb_build_object('id',99501003,'code','AUDIT-RACE-LAST-UNIT','name','Race test product','stock',1,'cost',10,'retail',20,'wholesale',20);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 execute 'reset role';
end $$;

-- Build two valid sale requests from the same shared inventory revision before either executes.
create table public.audit_race_sale_inputs (actor uuid primary key,inventory_revision uuid,personal_revision timestamptz,patch jsonb);
revoke all on public.audit_race_sale_inputs from public,anon,authenticated,service_role;
do $$
declare actor uuid;r jsonb;c jsonb;p jsonb;m jsonb;s jsonb;sid bigint:=99501100;stamp timestamptz:=clock_timestamp();
begin
 foreach actor in array array['11111111-1111-4111-8111-111111111111'::uuid,'22222222-2222-4222-8222-222222222222'::uuid] loop
 sid:=sid+1;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number(case when current_database()='farmi_unified' and sid=99501102 then 'pos' else 'standard' end);
 execute 'reset role';
 select jsonb_agg(case when x->'id'='99501003'::jsonb then jsonb_set(x,'{stock}','0') else x end order by n) into p from jsonb_array_elements(r->'state'->'products') with ordinality z(x,n);
 m:=coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(jsonb_build_object('id',sid+100,'productId',99501003,'type','Venta','quantity',1,'stockBefore',1,'stockAfter',0,'unitCost',10,'referenceId',sid,'date',stamp));
 s:=jsonb_build_object('id',sid,'type','factura_estandar','invoiceNumber',c->>'number','payment','Efectivo','customer','Audit race','date',stamp,'total',20,'cost',10,'profit',10,'priceList','Precio de venta 1','taxTotal',0,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('productId',99501003,'qty',1,'baseUnitsPerSale',1,'unitPrice',20,'baseUnitPrice',20,'unitCost',10,'revenue',20,'cost',10,'profit',10,'discountPercent',0,'discountAmount',0,'taxAmount',0,'taxPercent',0,'lineTotal',20)));
 if current_database()='farmi_unified' then
  if c->>'number' is distinct from 'QA-RACE-00000017' then raise exception 'Different initial candidates';end if;
  if sid=99501102 then s:=(s-'priceList')||'{"type":"minorista"}'::jsonb;end if;
 end if;
 insert into public.audit_race_sale_inputs values(actor,(r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s),'products',p,'inventoryMovements',m)
   ||case when current_database()='farmi_unified' then jsonb_build_object('settings',jsonb_set(r->'state'->'settings','{documentNumbering,factura,nextNumber}','18')) else '{}'::jsonb end);
 end loop;
end $$;
