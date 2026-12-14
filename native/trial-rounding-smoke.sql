do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000041';d text:=repeat('d',64);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);pid bigint;v uuid;r jsonb;items jsonb;old_inv jsonb;old_own jsonb;after_inv jsonb;after_own jsonb;op uuid:=gen_random_uuid();legacy jsonb;forged jsonb;prev_claims text;pay jsonb:='{"method":"Efectivo","amount":50}';today date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(a,'native-rounded-15@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h);
  -- Catalog and lot writes are shared-only; they need not initialize a personal ERP state.
  insert into public.erp_state(user_id,state) values(a,'{"sales":[],"settings":{}}') on conflict(user_id) do nothing;
  raise notice 'FARMI_LOT_PHASE: trial_account';
  execute 'set local role farmi_native_auth_gateway';
  perform farmi_native_auth.issue_session(a,h,d);
  v:=(farmi_native_auth.catalog_detail(d,null)->>'revision')::uuid;
  r:=farmi_native_auth.catalog_save(d,null,v,'{"code":"STD-ROUND-15","name":"Producto ficticio estándar","laboratory":"Lab","category":"Prueba","presentation":"Caja","minStock":2,"cost":10,"retail":16.69,"wholesale":15,"taxRate":15}');
  pid:=(r->>'id')::bigint;v:=(r->>'revision')::uuid;
  r:=farmi_native_auth.lot_open(d,pid,v,jsonb_build_object('quantity',7,'lotCode','TRIAL-LOT','expiry',(today+365)::text,'reason','Apertura ficticia'));v:=(r->>'revision')::uuid;
  execute 'reset role';
  if pid is null or v is null then raise exception 'Synthetic product or lot not initialized';end if;
  raise notice 'FARMI_LOT_PHASE: trial_config';
  items:=jsonb_build_array(jsonb_build_object('productId',pid,'quantity',2,'priceMode','retail'));
  if private.farmi_native_standard_trial_commit(d,v,op,items,38.39,pay) is distinct from '{"pilotOnly":true}'::jsonb then raise exception 'Non-pilot series accepted';end if;
  update public.erp_state set state=jsonb_set(state,'{settings}',coalesce(state->'settings','{}')||jsonb_build_object('nativeStandardTrial',true,'documentNumbering',jsonb_build_object('factura',jsonb_build_object('prefix','PILOTO-','nextNumber',1)))) where user_id=a;
  select state into old_inv from private.farmi_shared_inventory where singleton;select state into old_own from public.erp_state where user_id=a;
  if old_own#>>'{settings,documentNumbering,factura,prefix}' is distinct from 'PILOTO-' then raise exception 'Synthetic account settings not initialized';end if;
  raise notice 'FARMI_LOT_PHASE: trial_rejections';
  if private.farmi_native_trial_payment(38.39,'{"method":"Efectivo","amount":37.39}') is distinct from '{"invalidPayment":true}'::jsonb or private.farmi_native_trial_payment(38.39,'{"method":"Efectivo","amount":50}')->'change' is distinct from '11.61'::jsonb or private.farmi_native_trial_payment(38.39,'{"method":"Transferencia","amount":38.39,"reference":"PRUEBA-001"}')->'bankConfirmed' is distinct from 'false'::jsonb or private.farmi_native_trial_payment(38.39,'{"method":"Transferencia","amount":39.39,"reference":"PRUEBA-001"}') is distinct from '{"invalidPayment":true}'::jsonb then raise exception 'Payment validation mismatch';end if;
  if private.farmi_native_standard_trial_commit(d,v,op,items,39.39,pay) is distinct from '{"priceChanged":true}'::jsonb then raise exception 'Price mismatch accepted';end if;
  if private.farmi_native_standard_trial_commit(d,gen_random_uuid(),op,items,38.39,pay) is distinct from '{"conflict":true}'::jsonb then raise exception 'Stale stock accepted';end if;
  if (select state from private.farmi_shared_inventory where singleton) is distinct from old_inv or (select state from public.erp_state where user_id=a) is distinct from old_own then raise exception 'Rejected transaction changed data';end if;
  raise notice 'FARMI_LOT_PHASE: trial_commit';
  r:=private.farmi_native_standard_trial_commit(d,v,op,items,38.39,pay);
  if r->>'number' not like '001-001-%' or r->'total' is distinct from '38.39'::jsonb or r->'duplicate' is distinct from 'false'::jsonb then raise exception 'Trial sale failed';end if;
  raise notice 'FARMI_LOT_PHASE: trial_reconcile';
  select state into after_inv from private.farmi_shared_inventory where singleton;select state into after_own from public.erp_state where user_id=a;
  if not exists(select 1 from jsonb_array_elements(after_inv->'products') p where p->'id'=to_jsonb(pid) and p->'stock'='5'::jsonb) or not exists(select 1 from jsonb_array_elements(after_inv->'inventoryLots') l where l->'productId'=to_jsonb(pid) and l->'quantityRemaining'='5'::jsonb) or not exists(select 1 from jsonb_array_elements(after_inv->'lotKardex') l where l->'productId'=to_jsonb(pid) and l->>'type'='Venta' and l->'quantity'='2'::jsonb) or jsonb_array_length(after_own->'sales')<>1 then raise exception 'Stock, FEFO or sale did not reconcile';end if;
  if after_own#>'{sales,0,taxTotal}' is distinct from '5.01'::jsonb or after_own#>'{sales,0,nativePayment,change}' is distinct from '11.61'::jsonb or after_own#>'{settings,documentNumbering,factura,nextNumber}' is distinct from '1'::jsonb then raise exception 'Tax, payment or separate sequence mismatch';end if;
  if private.farmi_native_standard_trial_commit(d,v,op,items,38.39,pay)->'duplicate' is distinct from 'true'::jsonb then raise exception 'Idempotent retry failed';end if;
  if private.farmi_native_standard_trial_commit(d,v,op,items,39.39,pay) is distinct from '{"duplicateConflict":true}'::jsonb then raise exception 'Duplicate payload conflict missed';end if;
  if (select state from private.farmi_shared_inventory where singleton) is distinct from after_inv or (select state from public.erp_state where user_id=a) is distinct from after_own then raise exception 'Duplicate changed state';end if;
  raise notice 'FARMI_LOT_PHASE: rounding_guard';
  prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
  perform private.farmi_validate_sale_pricing(old_inv->'products',after_own#>'{sales,0}');
  legacy:=(after_own#>'{sales,0}')-'nativeStandardTrial';
  begin
   perform private.farmi_validate_sale_pricing(old_inv->'products',legacy);
   raise exception using errcode='P7778',message='Legacy precision rule weakened';
  exception when invalid_parameter_value then null;end;
  forged:=jsonb_set(jsonb_set(jsonb_set(jsonb_set(after_own#>'{sales,0}','{items,0,taxAmount}',to_jsonb(5.01::numeric-0.01)),'{items,0,lineTotal}',to_jsonb(38.39::numeric-0.01)),'{taxTotal}',to_jsonb(5.01::numeric-0.01)),'{total}',to_jsonb(38.39::numeric-0.01));
  begin
   perform private.farmi_validate_sale_pricing(old_inv->'products',forged);
   raise exception using errcode='P7778',message='Incorrect rounded tax accepted';
  exception when invalid_parameter_value then null;end;
  perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
  raise notice 'FARMI_LOT_PHASE: trial_permissions';
  if has_function_privilege('farmi_native_auth_gateway','private.farmi_native_standard_trial_commit(text,uuid,uuid,jsonb,numeric,jsonb)','EXECUTE') then raise exception 'Trial engine exposed to gateway';end if;
  raise exception using errcode='P7777',message='Rollback trial sale';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=a) or exists(select 1 from public.erp_state where user_id=a) then raise exception 'Trial fixture persisted';end if;
end $test$;

do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000042';d text:=repeat('e',64);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);pid bigint;v uuid;r jsonb;items jsonb;old_inv jsonb;old_own jsonb;after_inv jsonb;after_own jsonb;op uuid:=gen_random_uuid();legacy jsonb;forged jsonb;prev_claims text;pay jsonb:='{"method":"Efectivo","amount":50}';today date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(a,'native-rounded-18@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h);
  -- Catalog and lot writes are shared-only; they need not initialize a personal ERP state.
  insert into public.erp_state(user_id,state) values(a,'{"sales":[],"settings":{}}') on conflict(user_id) do nothing;
  raise notice 'FARMI_LOT_PHASE: trial_account';
  execute 'set local role farmi_native_auth_gateway';
  perform farmi_native_auth.issue_session(a,h,d);
  v:=(farmi_native_auth.catalog_detail(d,null)->>'revision')::uuid;
  r:=farmi_native_auth.catalog_save(d,null,v,'{"code":"STD-ROUND-18","name":"Producto ficticio estándar","laboratory":"Lab","category":"Prueba","presentation":"Caja","minStock":2,"cost":10,"retail":16.69,"wholesale":15,"taxRate":18}');
  pid:=(r->>'id')::bigint;v:=(r->>'revision')::uuid;
  r:=farmi_native_auth.lot_open(d,pid,v,jsonb_build_object('quantity',7,'lotCode','TRIAL-LOT','expiry',(today+365)::text,'reason','Apertura ficticia'));v:=(r->>'revision')::uuid;
  execute 'reset role';
  if pid is null or v is null then raise exception 'Synthetic product or lot not initialized';end if;
  raise notice 'FARMI_LOT_PHASE: trial_config';
  items:=jsonb_build_array(jsonb_build_object('productId',pid,'quantity',2,'priceMode','retail'));
  if private.farmi_native_standard_trial_commit(d,v,op,items,39.39,pay) is distinct from '{"pilotOnly":true}'::jsonb then raise exception 'Non-pilot series accepted';end if;
  update public.erp_state set state=jsonb_set(state,'{settings}',coalesce(state->'settings','{}')||jsonb_build_object('nativeStandardTrial',true,'documentNumbering',jsonb_build_object('factura',jsonb_build_object('prefix','PILOTO-','nextNumber',1)))) where user_id=a;
  select state into old_inv from private.farmi_shared_inventory where singleton;select state into old_own from public.erp_state where user_id=a;
  if old_own#>>'{settings,documentNumbering,factura,prefix}' is distinct from 'PILOTO-' then raise exception 'Synthetic account settings not initialized';end if;
  raise notice 'FARMI_LOT_PHASE: trial_rejections';
  if private.farmi_native_trial_payment(39.39,'{"method":"Efectivo","amount":38.39}') is distinct from '{"invalidPayment":true}'::jsonb or private.farmi_native_trial_payment(39.39,'{"method":"Efectivo","amount":50}')->'change' is distinct from '10.61'::jsonb or private.farmi_native_trial_payment(39.39,'{"method":"Transferencia","amount":39.39,"reference":"PRUEBA-001"}')->'bankConfirmed' is distinct from 'false'::jsonb or private.farmi_native_trial_payment(39.39,'{"method":"Transferencia","amount":40.39,"reference":"PRUEBA-001"}') is distinct from '{"invalidPayment":true}'::jsonb then raise exception 'Payment validation mismatch';end if;
  if private.farmi_native_standard_trial_commit(d,v,op,items,40.39,pay) is distinct from '{"priceChanged":true}'::jsonb then raise exception 'Price mismatch accepted';end if;
  if private.farmi_native_standard_trial_commit(d,gen_random_uuid(),op,items,39.39,pay) is distinct from '{"conflict":true}'::jsonb then raise exception 'Stale stock accepted';end if;
  if (select state from private.farmi_shared_inventory where singleton) is distinct from old_inv or (select state from public.erp_state where user_id=a) is distinct from old_own then raise exception 'Rejected transaction changed data';end if;
  raise notice 'FARMI_LOT_PHASE: trial_commit';
  r:=private.farmi_native_standard_trial_commit(d,v,op,items,39.39,pay);
  if r->>'number' not like '001-001-%' or r->'total' is distinct from '39.39'::jsonb or r->'duplicate' is distinct from 'false'::jsonb then raise exception 'Trial sale failed';end if;
  raise notice 'FARMI_LOT_PHASE: trial_reconcile';
  select state into after_inv from private.farmi_shared_inventory where singleton;select state into after_own from public.erp_state where user_id=a;
  if not exists(select 1 from jsonb_array_elements(after_inv->'products') p where p->'id'=to_jsonb(pid) and p->'stock'='5'::jsonb) or not exists(select 1 from jsonb_array_elements(after_inv->'inventoryLots') l where l->'productId'=to_jsonb(pid) and l->'quantityRemaining'='5'::jsonb) or not exists(select 1 from jsonb_array_elements(after_inv->'lotKardex') l where l->'productId'=to_jsonb(pid) and l->>'type'='Venta' and l->'quantity'='2'::jsonb) or jsonb_array_length(after_own->'sales')<>1 then raise exception 'Stock, FEFO or sale did not reconcile';end if;
  if after_own#>'{sales,0,taxTotal}' is distinct from '6.01'::jsonb or after_own#>'{sales,0,nativePayment,change}' is distinct from '10.61'::jsonb or after_own#>'{settings,documentNumbering,factura,nextNumber}' is distinct from '1'::jsonb then raise exception 'Tax, payment or separate sequence mismatch';end if;
  if private.farmi_native_standard_trial_commit(d,v,op,items,39.39,pay)->'duplicate' is distinct from 'true'::jsonb then raise exception 'Idempotent retry failed';end if;
  if private.farmi_native_standard_trial_commit(d,v,op,items,40.39,pay) is distinct from '{"duplicateConflict":true}'::jsonb then raise exception 'Duplicate payload conflict missed';end if;
  if (select state from private.farmi_shared_inventory where singleton) is distinct from after_inv or (select state from public.erp_state where user_id=a) is distinct from after_own then raise exception 'Duplicate changed state';end if;
  raise notice 'FARMI_LOT_PHASE: rounding_guard';
  prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
  perform private.farmi_validate_sale_pricing(old_inv->'products',after_own#>'{sales,0}');
  legacy:=(after_own#>'{sales,0}')-'nativeStandardTrial';
  begin
   perform private.farmi_validate_sale_pricing(old_inv->'products',legacy);
   raise exception using errcode='P7778',message='Legacy precision rule weakened';
  exception when invalid_parameter_value then null;end;
  forged:=jsonb_set(jsonb_set(jsonb_set(jsonb_set(after_own#>'{sales,0}','{items,0,taxAmount}',to_jsonb(6.01::numeric-0.01)),'{items,0,lineTotal}',to_jsonb(39.39::numeric-0.01)),'{taxTotal}',to_jsonb(6.01::numeric-0.01)),'{total}',to_jsonb(39.39::numeric-0.01));
  begin
   perform private.farmi_validate_sale_pricing(old_inv->'products',forged);
   raise exception using errcode='P7778',message='Incorrect rounded tax accepted';
  exception when invalid_parameter_value then null;end;
  perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
  raise notice 'FARMI_LOT_PHASE: trial_permissions';
  if has_function_privilege('farmi_native_auth_gateway','private.farmi_native_standard_trial_commit(text,uuid,uuid,jsonb,numeric,jsonb)','EXECUTE') then raise exception 'Trial engine exposed to gateway';end if;
  raise exception using errcode='P7777',message='Rollback trial sale';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=a) or exists(select 1 from public.erp_state where user_id=a) then raise exception 'Trial fixture persisted';end if;
end $test$;
