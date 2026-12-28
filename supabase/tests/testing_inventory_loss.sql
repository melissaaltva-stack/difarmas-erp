-- Synthetic only. Run after testing_inventory_loss.sql and shared inventory validators.
do $test$
declare admin_id uuid:='11111111-1111-4111-8111-111111111111'; other_id uuid:='22222222-2222-4222-8222-222222222222';
 rev uuid; own_rev timestamptz; baseline jsonb; after_state jsonb; old_personal jsonb;
 pid bigint:=994000091; lot_id text:='CI-LOSS-LOT'; ident text:='99999999-9999-4999-8999-999999999991';
 stamp text:=to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 prod jsonb; lot jsonb; m jsonb; lm jsonb; bad jsonb; result jsonb; accepted boolean; test_name text;
begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=admin_id;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Compras","farmi_permissions":["inventario","compras"]}' where id=other_id;
 prod:=jsonb_build_object('id',pid,'code','CI-LOST','name','Synthetic loss','stock',5,'cost',10,'retail',20,'wholesale',15,'expiry','2020-01-01','lot','CI');
 lot:=jsonb_build_object('id',lot_id,'productId',pid,'lotCode','CI','expiry','2020-01-01','unitCost',7.25,'quantityRemaining',5,'quantityReceived',5,'supplier','CI','receivedAt','2019-01-01T00:00:00Z','sourceReference','APERTURA','opening',true);
 select state into baseline from private.farmi_shared_inventory where singleton;
 baseline:=coalesce(baseline,'{}')||jsonb_build_object('products',jsonb_build_array(prod),'inventoryLots',jsonb_build_array(lot),'fefoProductIds',jsonb_build_array(pid),'inventoryMovements','[]'::jsonb,'lotKardex','[]'::jsonb,'inventoryTransfers','[]'::jsonb);
 insert into private.farmi_shared_inventory(singleton,state) values(true,baseline) on conflict(singleton) do update set state=excluded.state;
 insert into public.erp_state(user_id,state) values(admin_id,'{"orders":[],"sales":[],"expenses":[],"cashMovements":[]}'),(other_id,'{"orders":[]}') on conflict(user_id) do update set state=excluded.state;
 select state,updated_at into old_personal,own_rev from public.erp_state where user_id=admin_id;
 select revision into rev from private.farmi_shared_inventory where singleton;
 m:=jsonb_build_object('id',994000092,'productId',pid,'productName','Synthetic loss','type','Ajuste','quantity',2,'stockBefore',5,'stockAfter',3,'unitCost',7.25,'date',stamp,'note','Baja de inventario · Vencimiento · BAJA-'||ident||' · Fixture','loss',jsonb_build_object('id',ident,'reason','Vencimiento','lotId',lot_id,'lotCode','CI','expiry','2020-01-01','totalCost',14.5,'actorId',admin_id::text,'note','Fixture','potentialSalesValue',40));
 lm:=jsonb_build_object('id',ident,'lotId',lot_id,'productId',pid,'productName','Synthetic loss','lotCode','CI','expiry','2020-01-01','type','Ajuste','quantity',2,'stockBefore',5,'stockAfter',3,'unitCost',7.25,'reference','BAJA-'||ident,'date',stamp,'note','Baja · Vencimiento · Fixture');
 if has_function_privilege('anon','public.farmi_register_inventory_loss(uuid,timestamptz,jsonb,jsonb)','execute') then raise exception 'Anonymous RPC accessible';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 foreach test_name in array array['wrong_cost','wrong_actor','wrong_stock','wrong_reason','wrong_expiry','missing_lot','wrong_lot','bad_quantity','bad_note','stale_revision','other_role','cross_account_order','in_transit'] loop
  bad:=m;accepted:=false;
  if test_name='wrong_cost' then bad:=jsonb_set(m,'{loss,totalCost}','0');end if;
  if test_name='wrong_actor' then bad:=jsonb_set(m,'{loss,actorId}',to_jsonb(other_id::text));end if;
  if test_name='wrong_stock' then bad:=m||'{"stockAfter":4}';end if;
  if test_name='wrong_reason' then bad:=jsonb_set(m,'{loss,reason}','"free"');end if;
  if test_name='wrong_expiry' then bad:=jsonb_set(m,'{loss,expiry}','"2099-01-01"');end if;
  if test_name='bad_quantity' then bad:=m||'{"quantity":2.5}';end if;
  if test_name='bad_note' then bad:=jsonb_set(m,'{loss,note}','" "');end if;
  if test_name='other_role' then perform set_config('request.jwt.claims',jsonb_build_object('sub',other_id)::text,true);end if;
  if test_name='cross_account_order' then update public.erp_state set state=jsonb_build_object('orders',jsonb_build_array(jsonb_build_object('status','Pendiente','items',jsonb_build_array(jsonb_build_object('id',pid))))) where user_id=other_id;end if;
  if test_name='in_transit' then update private.farmi_shared_inventory set state=baseline||jsonb_build_object('inventoryTransfers',jsonb_build_array(jsonb_build_object('productId',pid,'status','En tránsito'))) where singleton;end if;
  begin
   execute 'set local role authenticated';
   perform public.farmi_register_inventory_loss(case when test_name='stale_revision' then gen_random_uuid() else rev end,own_rev,bad,case when test_name='missing_lot' then null when test_name='wrong_lot' then lm||'{"stockAfter":4}'::jsonb else lm end);
   raise exception using errcode='P7778',message='Unexpected acceptance';
  exception when invalid_parameter_value or insufficient_privilege or unique_violation or serialization_failure or check_violation then null;when sqlstate 'P7778' then accepted:=true;end;
  execute 'reset role';
  if accepted then raise exception 'Invalid loss accepted: %',test_name;end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
  if test_name='cross_account_order' then update public.erp_state set state='{"orders":[]}' where user_id=other_id;end if;
  if test_name='in_transit' then update private.farmi_shared_inventory set state=baseline where singleton;end if;
  if (select state from private.farmi_shared_inventory where singleton) is distinct from baseline then raise exception 'Rejected loss changed state';end if;
 end loop;
 execute 'set local role authenticated';
 result:=public.farmi_register_inventory_loss(rev,own_rev,m,lm);
 execute 'reset role';
 select state into after_state from private.farmi_shared_inventory where singleton;
 if after_state->'products'->0->>'stock'<>'3' or after_state->'inventoryLots'->0->>'quantityRemaining'<>'3' or after_state->'inventoryLots'->0->>'quantityReceived'<>'5'
  or after_state->'inventoryMovements' is distinct from jsonb_build_array(m) or after_state->'lotKardex' is distinct from jsonb_build_array(lm)
  or (select state from public.erp_state where user_id=admin_id) is distinct from old_personal then raise exception 'Loss did not reconcile';end if;
 begin
  execute 'set local role authenticated';
  perform public.farmi_register_inventory_loss((result->>'inventory_revision')::uuid,own_rev,m,lm);
  raise exception 'Duplicate loss accepted';
 exception when invalid_parameter_value or unique_violation or check_violation then null;end;
 execute 'reset role';
 begin update private.farmi_shared_inventory set state=after_state||'{"inventoryMovements":[]}'::jsonb where singleton;raise exception 'Loss history removed';exception when insufficient_privilege or check_violation then null;end;
 if (select state from private.farmi_shared_inventory where singleton) is distinct from after_state then raise exception 'Loss history changed';end if;
 raise exception using errcode='P7777',message='Rollback synthetic state';
 exception when sqlstate 'P7777' then null;
 end;
end $test$;
select 'Inventory loss authorization, exact FEFO, conflicts, immutable history and no cash effects: PASS' as result;
