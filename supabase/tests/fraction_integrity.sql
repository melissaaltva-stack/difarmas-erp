\set ON_ERROR_STOP on
do $test$
declare actor uuid; r jsonb; orig jsonb; child jsonb; source_after jsonb; baseline_products jsonb; old_moves jsonb; src_move jsonb; dst_move jsonb; f jsonb; good jsonb; attempt jsonb; testname text; accepted boolean; src_id bigint:=99500001;child_id bigint:=99500002; ref bigint:=99500003;
begin
 select u.id into actor from auth.users u where u.raw_app_meta_data->>'farmi_role'='Administrador' and u.raw_app_meta_data->'farmi_active'='true'::jsonb order by u.id limit 1;
 if actor is null then raise exception 'Missing active admin fixture';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();
 orig:=jsonb_build_object('id',src_id,'code','AUDIT-FR-SOURCE','name','Audit box','presentation','Caja x 100 tabletas','stock',5,'cost',120,'retail',200,'wholesale',150,'lot','AUDIT-LOT','expiry','2099-12-31','promotion',jsonb_build_object('name','Audit promotion'),'additionalPrices',jsonb_build_array(jsonb_build_object('id','box-price')));
 baseline_products:=r->'state'->'products'||jsonb_build_array(orig);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',baseline_products));
 r:=public.farmi_shared_inventory_read();old_moves:=coalesce(r->'state'->'inventoryMovements','[]');
 source_after:=orig||'{"stock":4,"fractionPackageUnits":100}';
 child:=jsonb_build_object('id',child_id,'code','AUDIT-FR-CHILD','name','Audit blister','presentation','Blíster x 10 tabletas','stock',10,'cost',12,'retail',20,'wholesale',15,'minStock',0,'lot','AUDIT-LOT','expiry','2099-12-31','fractionParentId',src_id,'fractionPackageUnits',10,'fractionUnitsPerPresentation',10,'fractionPresentationName','Blíster','fractionBaseUnitName','tableta','unitInventoryEnabled',false,'unitPresentations','[]'::jsonb,'additionalPrices','[]'::jsonb,'costHistory','[]'::jsonb);
 f:=jsonb_build_object('sourceId',src_id,'childId',child_id,'packages',1,'unitsPerPackage',100,'unitsPerPresentation',10);
 src_move:=jsonb_build_object('id',ref,'referenceId',ref,'productId',src_id,'type','Ajuste','quantity',1,'stockBefore',5,'stockAfter',4,'unitCost',120,'fraction',f||'{"role":"source"}');
 dst_move:=jsonb_build_object('id',ref+1,'referenceId',ref,'productId',child_id,'type','Ajuste','quantity',10,'stockBefore',0,'stockAfter',10,'unitCost',12,'fraction',f||'{"role":"child"}');
 good:=jsonb_build_object('products',(select jsonb_agg(case when x->'id'=to_jsonb(src_id) then source_after else x end order by i) from jsonb_array_elements(baseline_products) with ordinality z(x,i))||jsonb_build_array(child),'inventoryMovements',old_moves||jsonb_build_array(src_move,dst_move));
 foreach testname in array array['valid_fraction','missing_ledger','missing_input','wrong_content','wrong_output','wrong_cost','wrong_margin','wrong_lot','wrong_expiry','inherited_promotion','wrong_entry_cost','wrong_reference'] loop
 attempt:=case testname
 when 'missing_ledger' then good-'inventoryMovements'
 when 'missing_input' then good||jsonb_build_object('inventoryMovements',old_moves||jsonb_build_array(dst_move))
 when 'wrong_content' then good||jsonb_build_object('inventoryMovements',old_moves||jsonb_build_array(jsonb_set(src_move,'{fraction,unitsPerPackage}','200'),jsonb_set(dst_move,'{fraction,unitsPerPackage}','200')))
 when 'wrong_output' then jsonb_set(good,array['products',(jsonb_array_length(good->'products')-1)::text,'stock'],'20')
 when 'wrong_cost' then jsonb_set(good,array['products',(jsonb_array_length(good->'products')-1)::text,'cost'],'24')
 when 'wrong_margin' then jsonb_set(good,array['products',(jsonb_array_length(good->'products')-1)::text,'retail'],'30')
 when 'wrong_lot' then jsonb_set(good,array['products',(jsonb_array_length(good->'products')-1)::text,'lot'],'"OTHER"')
 when 'wrong_expiry' then jsonb_set(good,array['products',(jsonb_array_length(good->'products')-1)::text,'expiry'],'"2099-01-01"')
 when 'inherited_promotion' then jsonb_set(good,array['products',(jsonb_array_length(good->'products')-1)::text,'promotion'],'{"name":"Audit promotion"}')
 when 'wrong_entry_cost' then good||jsonb_build_object('inventoryMovements',old_moves||jsonb_build_array(src_move,dst_move||'{"unitCost":20}'))
 when 'wrong_reference' then good||jsonb_build_object('inventoryMovements',old_moves||jsonb_build_array(src_move,dst_move||'{"referenceId":9}'))
 else good end;
 accepted:=false;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,attempt);raise exception using errcode='P7778',message='Rollback case';
 exception when sqlstate 'P7778' then accepted:=true;when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
 if accepted is distinct from (testname='valid_fraction') then raise exception 'Unexpected fraction result: %',testname;end if;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'products' @> jsonb_build_array(source_after,child)) then raise exception 'Fraction did not persist correctly';end if;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback fraction fixtures';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select 'Fraction conversion, valuation and paired ledger integrity passed' as result;
