\set ON_ERROR_STOP on
-- Isolated synthetic CI. Taxed credit invoice, two partial returns, and
-- separate simulated credit-note allocations. Nothing is issued to the SAR.
savepoint fiscal_tax_credit_returns;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; cfg jsonb; p jsonb; s jsonb; m jsonb; d jsonb; c jsonb; prods jsonb; adj jsonb; debts jsonb; patch jsonb; original_sales jsonb; original_cash jsonb; original_stock jsonb; snap jsonb; draft jsonb; before_draft jsonb; v uuid; cv uuid; n text; i int; aid bigint; day date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; stamp timestamptz:=clock_timestamp();
begin
 if private.farmi_fiscal_runtime_enabled() then raise exception 'Fixture requires disabled runtime';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 cfg:=coalesce(r->'state'->'settings','{}')||jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-93','invoiceSeries','777-895-01','authorizedRangeStart','00000001','authorizedRangeEnd','00000010','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 cfg:=cfg||jsonb_build_object('documentNumbering',coalesce(cfg->'documentNumbering','{}')||jsonb_build_object('factura',jsonb_build_object('prefix','FAC-','nextNumber',1)));
 p:='{"id":99719501,"code":"AUDIT-FISCAL-TAX-RETURN","name":"Synthetic taxed credit","stock":4,"cost":60,"retail":100,"wholesale":85,"taxEnabled":true,"taxRate":15}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg,'products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 v:=public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-93','777-895-01','00000001','00000010',to_char(day+30,'YYYY-MM-DD'));
 execute 'reset role';
 cv:=private.farmi_register_note_authorization('credit','00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-94','777-895-06','00000001','00000002',to_char(day+30,'YYYY-MM-DD'));
 update private.farmi_fiscal_runtime set enabled=true where singleton;
 execute 'set local role authenticated';r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');n:=c->>'number';
 s:=jsonb_build_object('id',99719502,'type','factura_estandar','priceList','Precio de venta 1','invoiceNumber',n,'payment','Crédito','customer','Audit fiscal taxed credit','dueDate',to_char(day+30,'YYYY-MM-DD'),'date',stamp,'total',230,'cost',120,'profit',80,'taxTotal',30,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('productId',99719501,'qty',2,'baseUnitsPerSale',1,'baseUnitPrice',100,'unitPrice',100,'unitCost',60,'revenue',200,'cost',120,'profit',80,'discountPercent',0,'discountAmount',0,'taxPercent',15,'taxAmount',30,'lineTotal',230)));
 d:=jsonb_build_object('id',99719502,'saleId',99719502,'customer','Audit fiscal taxed credit','total',230,'paid',0,'date',stamp,'dueDate',to_char(day+30,'YYYY-MM-DD'));
 m:=jsonb_build_object('id',99719503,'productId',99719501,'type','Venta','quantity',2,'stockBefore',4,'stockAfter',2,'unitCost',60,'referenceId',99719502,'date',stamp);
 select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}','2') else x end order by ord) into prods from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s),'products',prods,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(m),'receivables',coalesce(r->'state'->'receivables','[]')||jsonb_build_array(d)));
 r:=public.farmi_shared_inventory_read();original_sales:=r->'state'->'sales';original_cash:=r->'state'->'cashMovements';original_stock:=r->'state'->'products';
 snap:=public.farmi_read_internal_fiscal_snapshot(n,'99719502');
 if snap->'authorization'->>'id' is distinct from v::text then raise exception 'Taxed source fiscal snapshot missing';end if;
 for i in 1..2 loop
  aid:=99719510+i;
  adj:=jsonb_build_object('id',aid,'saleId',99719502,'invoiceNumber',n,'paymentMethod','Crédito','type','Devolución parcial','reason','Synthetic taxed return','date',stamp,'amount',115,'netAmount',100,'taxAmount',15,'items',jsonb_build_array(jsonb_build_object('productId',99719501,'quantity',1,'unitPrice',100,'unitCost',60,'baseUnitsPerSale',1,'returnToStock',false,'netAmount',100,'taxAmount',15)));
  select jsonb_agg(case when x->'id'=d->'id' then jsonb_set(x,'{total}',to_jsonb(230-115*i)) else x end order by ord) into debts from jsonb_array_elements(r->'state'->'receivables') with ordinality z(x,ord);
  patch:=jsonb_build_object('saleAdjustments',coalesce(r->'state'->'saleAdjustments','[]')||jsonb_build_array(adj),'receivables',debts);
  begin
   perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch||jsonb_build_object('saleAdjustments',coalesce(r->'state'->'saleAdjustments','[]')||jsonb_build_array(jsonb_set(adj,'{items,0,taxAmount}','16'))));
   raise exception 'Forged return tax accepted';
  exception when invalid_parameter_value then null;end;
  if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected tax return changed state';end if;
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
  r:=public.farmi_shared_inventory_read();
  if not(r->'state'->'saleAdjustments' @> jsonb_build_array(adj)) or not(r->'state'->'receivables' @> jsonb_build_array(d||jsonb_build_object('total',230-115*i))) or r->'state'->'sales' is distinct from original_sales or r->'state'->'cashMovements' is distinct from original_cash or r->'state'->'products' is distinct from original_stock then raise exception 'Taxed credit return did not reconcile';end if;
  before_draft:=r;execute 'reset role';
  draft:=private.farmi_prepare_internal_credit_note(aid::text,cv);
  if draft->>'source_invoice' is distinct from n or (draft->>'net_amount')::numeric is distinct from 100::numeric or (draft->>'tax_amount')::numeric is distinct from 15::numeric or (draft->>'total')::numeric is distinct from 115::numeric or draft->>'simulation_number' is distinct from 'SIM-777-895-06-'||lpad(i::text,8,'0') then raise exception 'Taxed credit draft mismatch';end if;
  if private.farmi_prepare_internal_credit_note(aid::text,cv) is distinct from draft then raise exception 'Taxed draft retry duplicated';end if;
  execute 'set local role authenticated';
  if public.farmi_shared_inventory_read() is distinct from before_draft or public.farmi_read_internal_fiscal_snapshot(n,'99719502') is distinct from snap then raise exception 'Credit note changed commercial or original fiscal state';end if;
 end loop;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('saleAdjustments',r->'state'->'saleAdjustments'||jsonb_build_array(adj||'{"id":99719513}'),'receivables',debts));raise exception 'Return beyond original quantity accepted';exception when invalid_parameter_value then null;end;
 if public.farmi_shared_inventory_read() is distinct from r then raise exception 'Rejected extra return changed state';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_internal_credit_note_drafts where authorization_id=cv)<>2 or (select sum(total) from private.farmi_internal_credit_note_drafts where authorization_id=cv)<>230 or (select sum(tax_amount) from private.farmi_internal_credit_note_drafts where authorization_id=cv)<>30 then raise exception 'Credit-note cumulative reconciliation failed';end if;
end $test$;
rollback to savepoint fiscal_tax_credit_returns;
release savepoint fiscal_tax_credit_returns;
select 'Fiscal taxed credit invoice, returns and simulated credit notes reconciled' as result;
