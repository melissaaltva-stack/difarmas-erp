-- Synthetic isolated test only. Never run against live project.
do $test$
declare admin_id uuid:='11111111-1111-4111-8111-111111111111'; rev uuid; own_rev timestamptz; p jsonb; known jsonb; baseline jsonb; m jsonb; bad jsonb; after_state jsonb;
 ident text:='99999999-9999-4999-8999-999999999992'; stamp text:=to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); name text; accepted boolean;
begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=admin_id;
 p:='{"id":994000150,"code":"OBSERVED","name":"Synthetic observed expiry","stock":5,"cost":10,"retail":20,"wholesale":15,"expiry":"","lot":""}';
 known:=p||'{"id":994000151,"code":"KNOWN","name":"Synthetic known date","expiry":"2020-02-01"}';
 baseline:=jsonb_build_object('products',jsonb_build_array(p,known),'inventoryLots','[]'::jsonb,'fefoProductIds','[]'::jsonb,'inventoryMovements','[]'::jsonb,'lotKardex','[]'::jsonb,'inventoryTransfers','[]'::jsonb);
 insert into private.farmi_shared_inventory(singleton,state) values(true,baseline) on conflict(singleton) do update set state=excluded.state;
 insert into public.erp_state(user_id,state) values(admin_id,'{"orders":[],"expenses":[],"cashMovements":[]}') on conflict(user_id) do update set state=excluded.state;
 select updated_at into own_rev from public.erp_state where user_id=admin_id;
 select revision into rev from private.farmi_shared_inventory where singleton;
 m:=jsonb_build_object('id',994000152,'productId',994000150,'productName','Synthetic observed expiry','type','Ajuste','quantity',1,'stockBefore',5,'stockAfter',4,'unitCost',10,'date',stamp,'note','Baja de inventario · Vencimiento · BAJA-'||ident||' · Fixture physical date','loss',jsonb_build_object('id',ident,'reason','Vencimiento','lotCode','','expiry','2020-01-01','expirySource','observed','totalCost',10,'actorId',admin_id::text,'note','Fixture physical date','potentialSalesValue',20));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 foreach name in array array['invalid_date','future_expiry','no_source','known_date_override'] loop
  bad:=case name when 'invalid_date' then jsonb_set(m,'{loss,expiry}','"2020-02-30"') when 'future_expiry' then jsonb_set(m,'{loss,expiry}','"2099-01-01"') when 'no_source' then m#-'{loss,expirySource}' else m||'{"productId":994000151,"productName":"Synthetic known date"}' end;
  accepted:=false;
  begin
   execute 'set local role authenticated';
   perform public.farmi_register_inventory_loss(rev,own_rev,bad,null);
   raise exception using errcode='P7778',message='Unexpected acceptance';
  exception when invalid_parameter_value or insufficient_privilege or check_violation then null;when sqlstate 'P7778' then accepted:=true;end;
  execute 'reset role';
  if accepted then raise exception 'Invalid observed date accepted: %',name;end if;
  if (select state from private.farmi_shared_inventory where singleton) is distinct from baseline then raise exception 'Rejected observed expiry changed stock';end if;
 end loop;
 execute 'set local role authenticated';perform public.farmi_register_inventory_loss(rev,own_rev,m,null);execute 'reset role';
 select state into after_state from private.farmi_shared_inventory where singleton;
 if after_state->'products'->0->>'stock'<>'4' or after_state->'products'->0->>'expiry'<>'' or after_state->'products'->1 is distinct from known or after_state->'inventoryMovements' is distinct from jsonb_build_array(m) then raise exception 'Observed expiry must not edit product master';end if;
 raise exception using errcode='P7777',message='Rollback synthetic fixture';
 exception when sqlstate 'P7777' then null;
 end;
end $test$;
select 'Observed expiry validated, fixed registered date protected, stock and ledger reconcile' as result;
