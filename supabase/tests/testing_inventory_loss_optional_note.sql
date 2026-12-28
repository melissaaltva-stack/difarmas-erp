-- Synthetic disposable fixture only. Optional notes retain reason, actor, date and reference.
do $test$
declare admin_id uuid:='11111111-1111-4111-8111-111111111111'; rev uuid; own_rev timestamptz; p jsonb; l jsonb; baseline jsonb; m jsonb; lm jsonb; after_state jsonb;
 ident text:='99999999-9999-4999-8999-999999999993'; stamp text:=to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); bad jsonb; test_name text; accepted boolean;
begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=admin_id;
 p:='{"id":994000160,"code":"NO-NOTE","name":"Synthetic optional note","stock":5,"cost":10,"retail":20,"wholesale":15,"expiry":"2020-01-01","lot":"CI"}';
 l:='{"id":"CI-OPTIONAL","productId":994000160,"lotCode":"CI","expiry":"2020-01-01","unitCost":7.25,"quantityRemaining":5,"quantityReceived":5,"supplier":"CI","receivedAt":"2019-01-01T00:00:00Z","sourceReference":"APERTURA","opening":true}';
 baseline:=jsonb_build_object('products',jsonb_build_array(p),'inventoryLots',jsonb_build_array(l),'fefoProductIds',jsonb_build_array(994000160),'inventoryMovements','[]'::jsonb,'lotKardex','[]'::jsonb,'inventoryTransfers','[]'::jsonb);
 insert into private.farmi_shared_inventory(singleton,state) values(true,baseline) on conflict(singleton) do update set state=excluded.state;
 insert into public.erp_state(user_id,state) values(admin_id,'{"orders":[],"expenses":[],"cashMovements":[]}') on conflict(user_id) do update set state=excluded.state;
 select updated_at into own_rev from public.erp_state where user_id=admin_id;
 select revision into rev from private.farmi_shared_inventory where singleton;
 m:=jsonb_build_object('id',994000161,'productId',994000160,'productName',p->>'name','type','Ajuste','quantity',2,'stockBefore',5,'stockAfter',3,'unitCost',7.25,'date',stamp,'note','Baja de inventario · Vencimiento · BAJA-'||ident,'loss',jsonb_build_object('id',ident,'reason','Vencimiento','lotId',l->>'id','lotCode','CI','expiry','2020-01-01','totalCost',14.5,'actorId',admin_id::text,'note','','potentialSalesValue',40));
 lm:=jsonb_build_object('id',ident,'lotId',l->>'id','productId',994000160,'productName',p->>'name','lotCode','CI','expiry','2020-01-01','type','Ajuste','quantity',2,'stockBefore',5,'stockAfter',3,'unitCost',7.25,'reference','BAJA-'||ident,'date',stamp,'note','Baja · Vencimiento');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 foreach test_name in array array['no_reason','no_actor','oversize','audit_tampered','non_string'] loop
  bad:=case test_name when 'no_reason' then jsonb_set(m,'{loss,reason}','""') when 'no_actor' then m#-'{loss,actorId}' when 'oversize' then jsonb_set(m,'{loss,note}',to_jsonb(repeat('a',501))) when 'audit_tampered' then m||'{"note":""}' else jsonb_set(m,'{loss,note}','null') end;
  accepted:=false;
  begin execute 'set local role authenticated';perform public.farmi_register_inventory_loss(rev,own_rev,bad,lm);raise exception using errcode='P7778',message='Unexpected acceptance';
  exception when invalid_parameter_value or insufficient_privilege or check_violation then null;when sqlstate 'P7778' then accepted:=true;end;
  execute 'reset role';
  if accepted then raise exception 'Invalid optional note fixture accepted: %',test_name;end if;
  if (select state from private.farmi_shared_inventory where singleton) is distinct from baseline then raise exception 'Rejected request altered inventory';end if;
 end loop;
 execute 'set local role authenticated';perform public.farmi_register_inventory_loss(rev,own_rev,m,lm);execute 'reset role';
 select state into after_state from private.farmi_shared_inventory where singleton;
 if after_state->'products'->0->>'stock'<>'3' or after_state->'inventoryLots'->0->>'quantityRemaining'<>'3' or after_state->'inventoryMovements' is distinct from jsonb_build_array(m) or after_state->'lotKardex' is distinct from jsonb_build_array(lm) then raise exception 'Optional-note loss did not reconcile';end if;
 raise exception using errcode='P7777',message='Rollback fixture';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select 'Blank observation allowed; reason, actor, movement reference and FEFO protected' as result;
