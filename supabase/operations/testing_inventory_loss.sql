-- Explicit Testing-only operation; additive DDL, no inventory changes or activation in production.
set local lock_timeout = '5s';
-- The shared revision lock is held by the dedicated RPC. The trigger independently
-- reconstructs the precise allowed change, protecting against other writer routes.
create or replace function private.farmi_inventory_loss_patch(p_state jsonb,p_movement jsonb,p_lot_movement jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 meta jsonb; actor uuid:=auth.uid(); p jsonb; l jsonb; d jsonb:=p_movement->'loss'; expected jsonb; details jsonb; expected_lm jsonb;
 products jsonb:=coalesce(p_state->'products','[]'); lots jsonb:=coalesce(p_state->'inventoryLots','[]'); movements jsonb:=coalesce(p_state->'inventoryMovements','[]'); kardex jsonb:=coalesce(p_state->'lotKardex','[]');
 pid jsonb:=p_movement->'productId'; qty numeric; before_qty numeric; cost numeric; expire text; lot_code text; reason text:=d->>'reason'; note text:=d->>'note'; ident text:=d->>'id'; stamp text:=p_movement->>'date'; tracked boolean; patch jsonb; next_products jsonb; next_lots jsonb; potential numeric;
begin
 meta:=private.farmi_current_erp_access();
 if actor is null or meta->>'farmi_role' is distinct from 'Administrador' then raise exception 'Administrator required for inventory loss' using errcode='42501';end if;
 if jsonb_typeof(p_movement) is distinct from 'object' or jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(pid) is distinct from 'number'
 or jsonb_typeof(p_movement->'id') is distinct from 'number' or jsonb_typeof(p_movement->'quantity') is distinct from 'number'
 or coalesce(ident,'') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 or coalesce(reason,'') not in ('Vencimiento','Deterioro','Rotura','Robo','Faltante','Contaminación','Otros')
 or nullif(btrim(note),'') is null or length(note)>500 or note is distinct from btrim(note)
 or d->>'actorId' is distinct from actor::text
 or coalesce(stamp,'') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$'
 or not coalesce(pg_input_is_valid(stamp,'timestamp with time zone'),false)
 then raise exception 'Invalid inventory loss record' using errcode='22023';end if;
 if abs(extract(epoch from clock_timestamp()-stamp::timestamptz))>600 then raise exception 'Invalid loss date; refresh' using errcode='22023';end if;
 if (p_movement->>'id')::numeric not between 1 and 9007199254740991 or (p_movement->>'id')::numeric<>trunc((p_movement->>'id')::numeric)
 or exists(select 1 from jsonb_array_elements(movements) x where x->'id'=p_movement->'id' or x->'loss'->>'id'=ident)
 or exists(select 1 from jsonb_array_elements(kardex) x where x->>'id'=ident) then raise exception 'Inventory loss identifier invalid or already used' using errcode='23505';end if;
 qty:=(p_movement->>'quantity')::numeric;
 if qty<1 or qty<>trunc(qty) or qty>9007199254740991 then raise exception 'Invalid loss quantity' using errcode='22023';end if;
 if (select count(*) from jsonb_array_elements(products) x where x->'id'=pid)<>1 then raise exception 'Unavailable product' using errcode='22023';end if;
 select x into p from jsonb_array_elements(products) x where x->'id'=pid;
 if nullif(p->>'archivedAt','') is not null or p->>'itemType'='Servicio' or jsonb_typeof(p->'stock') is distinct from 'number' then raise exception 'Unavailable product' using errcode='22023';end if;
 before_qty:=(p->>'stock')::numeric;
 if before_qty<qty or before_qty<>trunc(before_qty) or before_qty>9007199254740991 then raise exception 'Insufficient stock' using errcode='22023';end if;
 -- All accounts are checked, not just the authorizing account.
 if exists(select 1 from public.erp_state e cross join lateral jsonb_array_elements(coalesce(nullif(e.state->'orders','null'::jsonb),'[]')) o cross join lateral jsonb_array_elements(coalesce(nullif(o->'items','null'::jsonb),'[]')) i where o->>'status'='Pendiente' and i->'id'=pid)
 or exists(select 1 from jsonb_array_elements(coalesce(p_state->'inventoryTransfers','[]')) t where t->>'status'='En tránsito' and t->'productId'=pid) then raise exception 'Pending reservations or transfers prevent loss' using errcode='22023';end if;
 tracked:=coalesce(p_state->'fefoProductIds','[]') @> jsonb_build_array(pid);
 if tracked then
  if (select count(*) from jsonb_array_elements(lots) x where x->'productId'=pid and x->>'id'=d->>'lotId')<>1
   or exists(select 1 from jsonb_array_elements(lots) x where x->'productId'=pid and (jsonb_typeof(x->'quantityRemaining') is distinct from 'number' or (x->>'quantityRemaining')::numeric<0 or (x->>'quantityRemaining')::numeric<>trunc((x->>'quantityRemaining')::numeric)))
   or (select coalesce(sum((x->>'quantityRemaining')::numeric),0) from jsonb_array_elements(lots) x where x->'productId'=pid)<>before_qty
  then raise exception 'Unreconciled FEFO lot' using errcode='22023';end if;
  select x into l from jsonb_array_elements(lots) x where x->'productId'=pid and x->>'id'=d->>'lotId';
  if (l->>'quantityRemaining')::numeric<qty or jsonb_typeof(l->'unitCost') is distinct from 'number' then raise exception 'Insufficient lot stock' using errcode='22023';end if;
  cost:=(l->>'unitCost')::numeric;expire:=coalesce(l->>'expiry','');lot_code:=coalesce(l->>'lotCode','');
 else
  if d?'lotId' or p_lot_movement is not null or exists(select 1 from jsonb_array_elements(lots) x where x->'productId'=pid) or jsonb_typeof(p->'cost') is distinct from 'number' then raise exception 'Unexpected lot / reconcile FEFO' using errcode='22023';end if;
  cost:=(p->>'cost')::numeric;expire:=coalesce(p->>'expiry','');lot_code:=coalesce(p->>'lot','');
 end if;
 if cost<0 or round(qty*cost,2)*100>9007199254740991 then raise exception 'Invalid loss cost' using errcode='22023';end if;
 if reason='Vencimiento' then
  if expire !~ '^\d{4}-\d{2}-\d{2}$' or not pg_input_is_valid(expire,'date') then raise exception 'Valid expiration required' using errcode='22023';end if;
  if expire::date>=(clock_timestamp() at time zone 'America/Tegucigalpa')::date then raise exception 'Product is not expired' using errcode='22023';end if;
 end if;
 details:=jsonb_build_object('id',ident,'reason',reason,'lotCode',lot_code,'expiry',expire,'totalCost',round(qty*cost,2),'actorId',actor::text,'note',note);
 if tracked then details:=details||jsonb_build_object('lotId',l->>'id');end if;
 if jsonb_typeof(p->'retail')='number' and (p->>'retail')::numeric>=0 then
  potential:=round(qty*(p->>'retail')::numeric,2);
  if potential*100<=9007199254740991 then details:=details||jsonb_build_object('potentialSalesValue',potential);end if;
 end if;
 expected:=jsonb_build_object('id',p_movement->'id','productId',pid,'productName',p->>'name','type','Ajuste','quantity',qty,'stockBefore',before_qty,'stockAfter',before_qty-qty,'unitCost',cost,'date',stamp,'note','Baja de inventario · '||reason||' · BAJA-'||ident||' · '||note,'loss',details);
 if expected is distinct from p_movement then raise exception 'Inventory loss metadata, cost or stock differs from server' using errcode='22023';end if;
 select jsonb_agg(case when x->'id'=pid then jsonb_set(x,'{stock}',to_jsonb(before_qty-qty)) else x end order by ord) into next_products from jsonb_array_elements(products) with ordinality z(x,ord);
 patch:=jsonb_build_object('products',next_products,'inventoryMovements',movements||jsonb_build_array(expected));
 if tracked then
  expected_lm:=jsonb_build_object('id',ident,'lotId',l->>'id','productId',pid,'productName',p->>'name','lotCode',lot_code,'expiry',expire,'type','Ajuste','quantity',qty,'stockBefore',l->'quantityRemaining','stockAfter',(l->>'quantityRemaining')::numeric-qty,'unitCost',cost,'reference','BAJA-'||ident,'date',stamp,'note','Baja · '||reason||' · '||note);
  if expected_lm is distinct from p_lot_movement then raise exception 'Loss Kardex differs from server' using errcode='22023';end if;
  select jsonb_agg(case when x->'id'=l->'id' then jsonb_set(x,'{quantityRemaining}',to_jsonb((l->>'quantityRemaining')::numeric-qty)) else x end order by ord) into next_lots from jsonb_array_elements(lots) with ordinality z(x,ord);
  patch:=patch||jsonb_build_object('inventoryLots',next_lots,'lotKardex',kardex||jsonb_build_array(expected_lm));
 end if;
 return patch;
end $$;
revoke all on function private.farmi_inventory_loss_patch(jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function private.farmi_guard_inventory_loss() returns trigger language plpgsql security definer set search_path='' as $$
declare old_losses jsonb; new_losses jsonb; raw_old jsonb:=coalesce(OLD.state->'inventoryMovements','[]'); raw_new jsonb:=coalesce(NEW.state->'inventoryMovements','[]'); m jsonb; lm jsonb; expected jsonb; id text;
begin
 if raw_old is not distinct from raw_new then return NEW;end if;
 select coalesce(jsonb_agg(x order by n),'[]') into old_losses from jsonb_array_elements(raw_old) with ordinality z(x,n) where x?'loss';
 select coalesce(jsonb_agg(x order by n),'[]') into new_losses from jsonb_array_elements(raw_new) with ordinality z(x,n) where x?'loss';
 if old_losses is not distinct from new_losses then return NEW;end if;
 if jsonb_array_length(new_losses)<>jsonb_array_length(old_losses)+1 then raise exception 'Loss history is immutable' using errcode='42501';end if;
 m:=new_losses->-1;id:=m->'loss'->>'id';
 -- The GUC separates the dedicated RPC from generic commits. It is not the
 -- authorization or integrity check: both are independently repeated below.
 if current_setting('farmi.inventory_loss_request',true) is distinct from id then raise exception 'Use dedicated inventory loss RPC' using errcode='42501';end if;
 if m->'loss'?'lotId' then lm:=NEW.state->'lotKardex'->-1;end if;
 expected:=OLD.state||private.farmi_inventory_loss_patch(OLD.state,m,lm);
 if NEW.state is distinct from expected then raise exception 'Loss must be a single isolated inventory change' using errcode='22023';end if;
 return NEW;
end $$;
revoke all on function private.farmi_guard_inventory_loss() from public,anon,authenticated,service_role;
create trigger farmi_guard_inventory_loss before update of state on private.farmi_shared_inventory for each row execute function private.farmi_guard_inventory_loss();

create or replace function public.farmi_register_inventory_loss(p_inventory_revision uuid,p_personal_revision timestamptz,p_movement jsonb,p_lot_movement jsonb)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='25s' as $$
declare inv private.farmi_shared_inventory%rowtype; patch jsonb; result jsonb; own_rev timestamptz; meta jsonb;
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role' is distinct from 'Administrador' then raise exception 'Administrator required' using errcode='42501';end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found or inv.revision is distinct from p_inventory_revision then raise exception 'Inventory revision conflict' using errcode='40001';end if;
 select updated_at into own_rev from public.erp_state where user_id=auth.uid() for update;
 if not found or own_rev is distinct from p_personal_revision then raise exception 'Personal revision conflict' using errcode='40001';end if;
 patch:=private.farmi_inventory_loss_patch(inv.state,p_movement,p_lot_movement);
 perform set_config('farmi.inventory_loss_request',p_movement->'loss'->>'id',true);
 result:=public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,patch);
 perform set_config('farmi.inventory_loss_request','',true);
 return result;
end $$;
revoke all on function public.farmi_register_inventory_loss(uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.farmi_register_inventory_loss(uuid,timestamptz,jsonb,jsonb) to authenticated;

notify pgrst, 'reload schema';
