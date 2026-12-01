\set ON_ERROR_STOP on
-- Run as migration/test owner. All account-state changes are rolled back.
do $test$
declare
 admin_id uuid; seller uuid; r jsonb; orig jsonb; opens jsonb; exps jsonb; movs jsonb; closes jsonb; op jsonb; expense jsonb; transfer jsonb; incoming jsonb; outgoing jsonb; bank jsonb; closure jsonb; good jsonb; patch jsonb; scenario text; expected text; actual text; after_r jsonb;
begin
 select id into admin_id from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id into seller from auth.users where raw_app_meta_data->>'farmi_role'='Ventas' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 if admin_id is null or seller is null then raise exception 'Missing test accounts';end if;
 begin
 execute 'set local role authenticated';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 r:=public.farmi_shared_inventory_read();orig:=r;
 opens:=coalesce(r->'state'->'cashOpenings','[]');
 exps:=coalesce(r->'state'->'expenses','[]');
 movs:=coalesce(r->'state'->'cashMovements','[]');
 closes:=coalesce(r->'state'->'cashClosures','[]');
 op:='{"date":"2099-01-01","amount":100,"updatedAt":"2099-01-01T12:00:00Z"}';
 expense:='{"id":99882101,"date":"2099-01-01T12:00:00Z","description":"Audit cash expense","category":"Otros","amount":20,"paymentMethod":"Efectivo"}';
 transfer:='{"id":99882102,"date":"2099-01-01T12:00:00Z","description":"Audit transfer expense","category":"Otros","amount":80,"paymentMethod":"Transferencia"}';
 incoming:='{"id":99882201,"date":"2099-01-01T12:00:00Z","description":"Audit cash entry","category":"Aporte","amount":35,"type":"Entrada"}';
 outgoing:='{"id":99882202,"date":"2099-01-02T03:00:00Z","description":"Audit cash exit","category":"Retiro","amount":10,"type":"Salida"}';
 bank:='{"id":99882203,"date":"2099-01-01T12:00:00Z","description":"Audit bank entry","category":"Banco","amount":500,"type":"Entrada"}';
 closure:='{"id":99882301,"date":"2099-01-02T04:00:00Z","opening":100,"cashSales":0,"collections":0,"expenses":20,"supplierPayments":0,"purchasesCash":0,"expected":105,"counted":104.5,"difference":-0.5,"note":"Audit only"}';
 good:=jsonb_build_object('cashOpenings',opens||jsonb_build_array(op),'expenses',exps||jsonb_build_array(expense,transfer),'cashMovements',movs||jsonb_build_array(incoming,outgoing,bank),'cashClosures',closes||jsonb_build_array(closure));
 foreach scenario in array array['valid_closure','no_opening','negative_opening','fractional_expense','zero_movement','invalid_movement','invalid_expense_method','blank_description','duplicate_movement','duplicate_opening','duplicate_closure','wrong_expected','wrong_difference','wrong_expenses','wrong_sales','wrong_collections','wrong_supplier_payments','wrong_purchases','wrong_opening','bank_in_cash','wrong_day','invalid_array','negative_counted'] loop
 patch:=case scenario
 when 'no_opening' then good-'cashOpenings'
 when 'negative_opening' then good||jsonb_build_object('cashOpenings',opens||jsonb_build_array(op||'{"amount":-1}'))
 when 'fractional_expense' then good||jsonb_build_object('expenses',exps||jsonb_build_array(expense||'{"amount":20.001}',transfer))
 when 'zero_movement' then good||jsonb_build_object('cashMovements',movs||jsonb_build_array(incoming||'{"amount":0}',outgoing,bank))
 when 'invalid_movement' then good||jsonb_build_object('cashMovements',movs||jsonb_build_array(incoming||'{"type":"Otro"}',outgoing,bank))
 when 'invalid_expense_method' then good||jsonb_build_object('expenses',exps||jsonb_build_array(expense||'{"paymentMethod":"Otro"}',transfer))
 when 'blank_description' then good||jsonb_build_object('expenses',exps||jsonb_build_array(expense||'{"description":" "}',transfer))
 when 'duplicate_movement' then good||jsonb_build_object('cashMovements',movs||jsonb_build_array(incoming,incoming,outgoing,bank))
 when 'duplicate_opening' then good||jsonb_build_object('cashOpenings',opens||jsonb_build_array(op,op))
 when 'duplicate_closure' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure,closure||'{"id":99882302}'))
 when 'wrong_expected' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"expected":106}'))
 when 'wrong_difference' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"difference":0}'))
 when 'wrong_expenses' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"expenses":100}'))
 when 'wrong_sales' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"cashSales":1}'))
 when 'wrong_collections' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"collections":1}'))
 when 'wrong_supplier_payments' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"supplierPayments":1}'))
 when 'wrong_purchases' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"purchasesCash":1}'))
 when 'wrong_opening' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"opening":101}'))
 when 'bank_in_cash' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"expected":605,"difference":-500.5}'))
 when 'wrong_day' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"date":"2099-01-02T12:00:00Z"}'))
 when 'invalid_array' then good||'{"expenses":{}}'::jsonb
 when 'negative_counted' then good||jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"counted":-1,"difference":-106}'))
 else good end;
 expected:=case when scenario='valid_closure' then 'P7788' when scenario in ('duplicate_movement','duplicate_opening','duplicate_closure') then '23505' else '22023' end;
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 raise exception using errcode='P7788',message='Rollback scenario';
 exception when others then actual:=SQLSTATE;if actual is distinct from expected then raise exception 'Cash scenario %: expected %, got %: %',scenario,expected,actual,SQLERRM;end if;end;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'cashClosures' @> jsonb_build_array(closure)) then raise exception 'Cash closure not persisted';end if;
 foreach scenario in array array['delete_closure','edit_closure','edit_closed_opening','delete_closed_opening','delete_expense','edit_movement'] loop
 patch:=case scenario
 when 'delete_closure' then jsonb_build_object('cashClosures',closes)
 when 'edit_closure' then jsonb_build_object('cashClosures',closes||jsonb_build_array(closure||'{"note":"Altered"}'))
 when 'edit_closed_opening' then jsonb_build_object('cashOpenings',opens||jsonb_build_array(op||'{"amount":101}'))
 when 'delete_closed_opening' then jsonb_build_object('cashOpenings',opens)
 when 'delete_expense' then jsonb_build_object('expenses',exps||jsonb_build_array(transfer))
 else jsonb_build_object('cashMovements',movs||jsonb_build_array(incoming||'{"amount":36}',outgoing,bank)) end;
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 raise exception 'Accepted immutable cash change: %',scenario;
 exception when insufficient_privilege then null;end;
 end loop;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller)::text,true);
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('cashOpenings',coalesce(r->'state'->'cashOpenings','[]')||jsonb_build_array(op)));raise exception 'Sales cash opening accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';
 raise exception using errcode='P7787',message='Rollback cash fixtures';
 exception when sqlstate 'P7787' then null;end;
end $test$;
select '30 cash scenarios passed; all fixtures rolled back' as result;
