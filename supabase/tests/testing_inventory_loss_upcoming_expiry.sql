-- Disposable fixture only. Test the real RPC and independent guard without live inventory.
do $test$
declare admin_id uuid:='11111111-1111-4111-8111-111111111111'; rev uuid; own_rev timestamptz; today date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
 stamp text:=to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); expire text; reason text; tracked boolean; observed boolean; accepted boolean;
 p jsonb; l jsonb; m jsonb; lm jsonb; baseline jsonb; after_state jsonb; ident text; n int; expected boolean; old_personal jsonb;
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=admin_id;
 insert into public.erp_state(user_id,state) values(admin_id,'{"orders":[],"expenses":[],"cashMovements":[]}') on conflict(user_id) do update set state=excluded.state;
 select state,updated_at into old_personal,own_rev from public.erp_state where user_id=admin_id;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 for n in 1..9 loop
  begin
   tracked:=n not in (7,8,9); observed:=n in (7,8,9);
   expire:=case n when 1 then today::text when 2 then (today+120)::text when 3 then (today+121)::text when 4 then (today-1)::text when 5 then '' when 6 then (today+1)::text when 7 then (today+15)::text when 8 then (today+121)::text else '2027-02-30' end;
   reason:=case when n=6 then 'Vencimiento' else 'Próximo a vencer' end;
   expected:=n in (1,2,7);
   ident:=gen_random_uuid()::text;
   p:=jsonb_build_object('id',994000170,'code','NEAR-EXPIRY','name','Synthetic upcoming expiry','stock',5,'cost',10,'retail',20,'wholesale',15,'expiry',case when observed then '' else expire end,'lot','CI');
   l:=jsonb_build_object('id','CI-NEAR','productId',994000170,'lotCode','CI','expiry',expire,'unitCost',7.25,'quantityRemaining',5,'quantityReceived',5,'supplier','CI','receivedAt','2019-01-01T00:00:00Z','sourceReference','APERTURA','opening',true);
   baseline:=jsonb_build_object('products',jsonb_build_array(p),'inventoryLots',case when tracked then jsonb_build_array(l) else '[]'::jsonb end,'fefoProductIds',case when tracked then jsonb_build_array(994000170) else '[]'::jsonb end,'inventoryMovements','[]'::jsonb,'lotKardex','[]'::jsonb,'inventoryTransfers','[]'::jsonb);
   insert into private.farmi_shared_inventory(singleton,state) values(true,baseline) on conflict(singleton) do update set state=excluded.state;
   select revision into rev from private.farmi_shared_inventory where singleton;
   m:=jsonb_build_object('id',994000171,'productId',994000170,'productName',p->>'name','type','Ajuste','quantity',2,'stockBefore',5,'stockAfter',3,'unitCost',case when tracked then 7.25 else 10 end,'date',stamp,'note','Baja de inventario · '||reason||' · BAJA-'||ident,'loss',jsonb_build_object('id',ident,'reason',reason,'lotCode','CI','expiry',expire,'totalCost',case when tracked then 14.5 else 20 end,'actorId',admin_id::text,'note','','potentialSalesValue',40));
   if tracked then
    m:=jsonb_set(m,'{loss,lotId}','"CI-NEAR"');
    lm:=jsonb_build_object('id',ident,'lotId',l->>'id','productId',994000170,'productName',p->>'name','lotCode','CI','expiry',expire,'type','Ajuste','quantity',2,'stockBefore',5,'stockAfter',3,'unitCost',7.25,'reference','BAJA-'||ident,'date',stamp,'note','Baja · '||reason);
   else
    m:=jsonb_set(m,'{loss,expirySource}','"observed"');lm:=null;
   end if;
   accepted:=false;
   begin
    execute 'set local role authenticated';perform public.farmi_register_inventory_loss(rev,own_rev,m,lm);execute 'reset role';accepted:=true;
   exception when invalid_parameter_value then execute 'reset role';end;
   if accepted is distinct from expected then raise exception 'Unexpected result for case %, expiry %, accepted %',n,expire,accepted;end if;
   select state into after_state from private.farmi_shared_inventory where singleton;
   if expected then
    if after_state->'products'->0 is distinct from jsonb_set(p,'{stock}','3') or after_state->'inventoryMovements' is distinct from jsonb_build_array(m)
    or (tracked and (after_state->'inventoryLots'->0 is distinct from jsonb_set(l,'{quantityRemaining}','3') or after_state->'lotKardex' is distinct from jsonb_build_array(lm)))
    or (select state from public.erp_state where user_id=admin_id) is distinct from old_personal then raise exception 'Early expiry does not reconcile: case %',n;end if;
   elsif after_state is distinct from baseline then raise exception 'Rejected loss changed inventory: %',n;end if;
   raise exception using errcode='P7777',message='Rollback fixture';
  exception when sqlstate 'P7777' then null;end;
 end loop;
end $test$;
select 'Upcoming expiry: today, 120-day boundary, observed date, invalid/expired/far dates, strict expired reason and unchanged stock dates: PASS' as result;
