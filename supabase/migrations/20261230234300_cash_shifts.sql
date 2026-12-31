-- POS cash shifts. Install disabled; activate explicitly in the verified Testing
-- environment after the UI has deployed. Historical daily cash records are untouched.
create table if not exists private.farmi_cash_shift_control(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
insert into private.farmi_cash_shift_control(singleton,enabled) values(true,false) on conflict(singleton) do nothing;
create table if not exists private.farmi_cash_shifts(
 id uuid primary key, owner_id uuid not null, opened_at timestamptz not null default clock_timestamp(),
 opening numeric(14,2) not null check(opening>=0),
 closed_at timestamptz, counted numeric(14,2), expected numeric(14,2), difference numeric(14,2), count_details jsonb, note text not null default '',
 check((closed_at is null and counted is null and expected is null and difference is null) or
 (closed_at is not null and closed_at>=opened_at and counted is not null and counted>=0 and expected is not null and difference=counted-expected))
);
create unique index if not exists farmi_one_open_shift_per_owner on private.farmi_cash_shifts(owner_id) where closed_at is null;
create index if not exists farmi_cash_shifts_owner_history on private.farmi_cash_shifts(owner_id,opened_at desc);
create table if not exists private.farmi_cash_shift_entries(
 id bigint generated always as identity primary key,
 shift_id uuid not null references private.farmi_cash_shifts(id),
 kind text not null check(kind in ('pos_sale','standard_sale','sale_correction','cash_movement','expense','purchase','collection','supplier_payment')),
 source_id text not null, reference text not null default '', amount numeric(14,2) not null,
 posted_at timestamptz not null default clock_timestamp()
);
create index if not exists farmi_cash_shift_entries_shift on private.farmi_cash_shift_entries(shift_id);
alter table private.farmi_cash_shift_control enable row level security;
alter table private.farmi_cash_shifts enable row level security;
alter table private.farmi_cash_shift_entries enable row level security;
revoke all on private.farmi_cash_shift_control,private.farmi_cash_shifts,private.farmi_cash_shift_entries from public,anon,authenticated;

create or replace function private.farmi_cash_shift_lock(p_owner uuid)
returns void language sql volatile set search_path='' as $$
 select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('farmi-cash-shift:'||p_owner::text,0))
$$;
revoke all on function private.farmi_cash_shift_lock(uuid) from public,anon,authenticated;

create or replace function private.farmi_shift_money(p numeric)
returns boolean language sql immutable set search_path='' as $$
 select p is not null and p between 0 and 99999999999.99 and p=round(p,2)
$$;
revoke all on function private.farmi_shift_money(numeric) from public,anon,authenticated;

-- Classify by the saved allocation, not tendered cash; change is not income.
create or replace function private.farmi_shift_sale_cash(s jsonb,cfg jsonb)
returns numeric language sql immutable set search_path='' as $$
 select case when jsonb_typeof(s->'payments')='array' and jsonb_array_length(s->'payments')>0 then
  coalesce((select sum((p->>'amount')::numeric) from jsonb_array_elements(s->'payments') p where p->>'kind'='cash'),0)
 when s->>'payment'='Efectivo' or exists(select 1 from jsonb_array_elements(coalesce(cfg->'paymentMethods','[]')) p where p->>'name'=s->>'payment' and p->>'kind'='cash') then (s->>'total')::numeric
 else 0 end
$$;
revoke all on function private.farmi_shift_sale_cash(jsonb,jsonb) from public,anon,authenticated;

create or replace function private.farmi_cash_shift_json(s private.farmi_cash_shifts)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'id',s.id,'ownerId',s.owner_id,'ownerName',coalesce(u.email,s.owner_id::text),
 'openedAt',s.opened_at,'opening',s.opening,'closedAt',s.closed_at,'counted',s.counted,'difference',s.difference,'note',s.note,'countDetails',s.count_details,
 'expected',coalesce(s.expected,s.opening+t.net),'incoming',t.incoming,'outgoing',t.outgoing,
 'posSales',t.pos_sales,'cashSales',t.cash_sales,'entries',t.entries)
 from (select coalesce(sum(e.amount),0) net, coalesce(sum(e.amount) filter(where amount>0),0) incoming,
  coalesce(-sum(e.amount) filter(where amount<0),0) outgoing, count(*) filter(where kind='pos_sale') pos_sales,
  coalesce(sum(e.amount) filter(where kind in ('pos_sale','standard_sale','sale_correction')),0) cash_sales,
  count(*) entries from private.farmi_cash_shift_entries e where e.shift_id=s.id) t
 left join auth.users u on u.id=s.owner_id
$$;
revoke all on function private.farmi_cash_shift_json(private.farmi_cash_shifts) from public,anon,authenticated;

create or replace function public.farmi_cash_shift_status(p_company boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); meta jsonb; enabled boolean; can_open boolean; can_review boolean; current_shift jsonb; history jsonb;
begin
 meta:=private.farmi_current_erp_access(); can_open:=private.farmi_has_module(meta,array['ventas']);
 can_review:=meta->>'farmi_role'='Administrador' or (meta->>'farmi_role'='Supervisor' and private.farmi_has_module(meta,array['finanzas']));
 if not can_open and not private.farmi_has_module(meta,array['finanzas']) then raise exception 'Cash shift permission required' using errcode='42501';end if;
 if coalesce(p_company,false) and not can_review then raise exception 'Company cash review permission required' using errcode='42501';end if;
 select c.enabled into enabled from private.farmi_cash_shift_control c where singleton;
 select private.farmi_cash_shift_json(s) into current_shift from private.farmi_cash_shifts s where s.owner_id=actor and closed_at is null;
 select coalesce(jsonb_agg(private.farmi_cash_shift_json(s) order by s.opened_at desc),'[]'::jsonb) into history
 from (select * from private.farmi_cash_shifts where owner_id=actor or coalesce(p_company,false) order by opened_at desc limit 60) s;
 return jsonb_build_object('enabled',coalesce(enabled,false),'canOpen',can_open,'canReview',can_review,'current',current_shift,'history',history);
end $$;
revoke all on function public.farmi_cash_shift_status(boolean) from public,anon,authenticated;
grant execute on function public.farmi_cash_shift_status(boolean) to authenticated;

create or replace function public.farmi_open_cash_shift(p_id uuid,p_opening numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); meta jsonb; existing private.farmi_cash_shifts%rowtype;
begin
 meta:=private.farmi_current_erp_access();
 if not private.farmi_has_module(meta,array['ventas']) then raise exception 'POS permission required' using errcode='42501';end if;
 if not exists(select 1 from private.farmi_cash_shift_control where singleton and enabled) then raise exception 'Cash shifts not enabled' using errcode='55000';end if;
 if p_id is null or not private.farmi_shift_money(p_opening) then raise exception 'Invalid opening amount' using errcode='22023';end if;
 perform private.farmi_cash_shift_lock(actor);
 select * into existing from private.farmi_cash_shifts where id=p_id;
 if found then
  if existing.owner_id<>actor or existing.opening<>p_opening then raise exception 'Conflicting shift opening' using errcode='42501';end if;
  return public.farmi_cash_shift_status(false);
 end if;
 if exists(select 1 from private.farmi_cash_shifts where owner_id=actor and closed_at is null) then raise exception 'Cash shift already open' using errcode='23505';end if;
 insert into private.farmi_cash_shifts(id,owner_id,opening) values(p_id,actor,p_opening);
 return public.farmi_cash_shift_status(false);
end $$;
revoke all on function public.farmi_open_cash_shift(uuid,numeric) from public,anon,authenticated;
grant execute on function public.farmi_open_cash_shift(uuid,numeric) to authenticated;

create or replace function public.farmi_close_cash_shift(p_id uuid,p_counted numeric,p_note text default '',p_denominations jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); meta jsonb; s private.farmi_cash_shifts%rowtype; expected_amount numeric; counted_details numeric; pair record;
begin
 meta:=private.farmi_current_erp_access();
 if not private.farmi_has_module(meta,array['ventas']) then raise exception 'POS permission required' using errcode='42501';end if;
 if not exists(select 1 from private.farmi_cash_shift_control where singleton and enabled) then raise exception 'Cash shifts not enabled' using errcode='55000';end if;
 if p_id is null or not private.farmi_shift_money(p_counted) or length(coalesce(p_note,''))>500 then raise exception 'Invalid cash count' using errcode='22023';end if;
 if p_denominations is not null then
  if jsonb_typeof(p_denominations)<>'object' or (p_denominations-array['bills','coins'])<>'{}'::jsonb or jsonb_typeof(p_denominations->'bills') is distinct from 'object' or jsonb_typeof(p_denominations->'coins') is distinct from 'number' or not private.farmi_shift_money((p_denominations->>'coins')::numeric) then raise exception 'Invalid denomination count' using errcode='22023';end if;
  counted_details:=(p_denominations->>'coins')::numeric;
  for pair in select key,value from jsonb_each(p_denominations->'bills') loop
   if pair.key not in ('500','200','100','50','20','10','5','2','1') or jsonb_typeof(pair.value)<>'number' then raise exception 'Invalid banknote count' using errcode='22023';end if;
   if (pair.value::text)::numeric<0 or (pair.value::text)::numeric<>trunc((pair.value::text)::numeric) or (pair.value::text)::numeric>999999999 then raise exception 'Invalid banknote count' using errcode='22023';end if;
   counted_details:=counted_details+pair.key::numeric*(pair.value::text)::numeric;
  end loop;
  if counted_details<>p_counted then raise exception 'Denomination count mismatch' using errcode='22023';end if;
 end if;
 perform private.farmi_cash_shift_lock(actor);
 select * into s from private.farmi_cash_shifts where id=p_id and owner_id=actor for update;
 if not found then raise exception 'Shift not found for this user' using errcode='42501';end if;
 if s.closed_at is not null then
  if s.counted<>p_counted or s.note<>coalesce(p_note,'') or s.count_details is distinct from p_denominations then raise exception 'Cash shift already closed' using errcode='42501';end if;
  return public.farmi_cash_shift_status(false);
 end if;
 select s.opening+coalesce(sum(amount),0) into expected_amount from private.farmi_cash_shift_entries where shift_id=s.id;
 update private.farmi_cash_shifts set closed_at=clock_timestamp(),counted=p_counted,expected=expected_amount,difference=p_counted-expected_amount,count_details=p_denominations,note=coalesce(p_note,'') where id=s.id;
 return public.farmi_cash_shift_status(false);
end $$;
revoke all on function public.farmi_close_cash_shift(uuid,numeric,text,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_close_cash_shift(uuid,numeric,text,jsonb) to authenticated;

-- All successful sale paths write erp_state in their transaction. This guard
-- locks the same per-user resource as opening/closing. If any existing stock,
-- payment, fiscal or identity guard rejects the sale, ledger writes roll back.
create or replace function private.farmi_record_cash_shift_entries()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior jsonb:='{}'; nxt jsonb:=new.state; current_shift uuid; k text; row_change record; value numeric; entry_kind text; opening_enabled boolean;
begin
 if TG_OP='UPDATE' then prior:=coalesce(old.state,'{}');end if;
 select enabled into opening_enabled from private.farmi_cash_shift_control where singleton;
 if opening_enabled is distinct from true then return new;end if;
 if not exists(select 1 from unnest(array['sales','cashMovements','expenses','purchases','paymentTransactions']) as changed(key) where coalesce(prior->changed.key,'[]') is distinct from coalesce(nxt->changed.key,'[]')) then return new;end if;
 perform private.farmi_cash_shift_lock(new.user_id);
 select id into current_shift from private.farmi_cash_shifts where owner_id=new.user_id and closed_at is null;
 if coalesce(prior->'sales','[]') is distinct from coalesce(nxt->'sales','[]') then
  for row_change in
   select after_sale.value as item,before_sale.value as previous from jsonb_array_elements(coalesce(nxt->'sales','[]')) after_sale
   left join jsonb_array_elements(coalesce(prior->'sales','[]')) before_sale on before_sale.value->'id'=after_sale.value->'id'
   where before_sale.value is distinct from after_sale.value
  loop
   if row_change.previous is not null and row_change.item->'cashShiftId' is distinct from row_change.previous->'cashShiftId' then raise exception 'Cash shift identity is immutable' using errcode='42501';end if;
   if row_change.previous is null and row_change.item->>'type' in ('minorista','mayorista') then
    if auth.uid() is distinct from new.user_id or current_shift is null or row_change.item->>'cashShiftId' is distinct from current_shift::text then raise exception 'POS requires the current open cash shift' using errcode='42501';end if;
   end if;
   if current_shift is null then continue;end if;
   if row_change.item->>'type' not in ('minorista','mayorista','factura_estandar') then continue;end if;
   if row_change.previous is null then
    entry_kind:=case when row_change.item->>'type' in ('minorista','mayorista') then 'pos_sale' else 'standard_sale' end;
    value:=private.farmi_shift_sale_cash(row_change.item,nxt->'settings');
   else
    -- Standard corrections reflect a delta; existing POS identity is immutable.
    entry_kind:='sale_correction';
    value:=private.farmi_shift_sale_cash(row_change.item,nxt->'settings')-private.farmi_shift_sale_cash(row_change.previous,prior->'settings');
    if value=0 then continue;end if;
   end if;
   insert into private.farmi_cash_shift_entries(shift_id,kind,source_id,reference,amount) values(current_shift,entry_kind,row_change.item->>'id',coalesce(row_change.item->>'invoiceNumber',''),round(value,2));
  end loop;
 end if;
 if current_shift is null then return new;end if;
 foreach k in array array['cashMovements','expenses','purchases','paymentTransactions'] loop
  if coalesce(prior->k,'[]') is not distinct from coalesce(nxt->k,'[]') then continue;end if;
  for row_change in
   select a.value as item from jsonb_array_elements(coalesce(nxt->k,'[]')) a
   left join jsonb_array_elements(coalesce(prior->k,'[]')) b on b.value->'id'=a.value->'id'
   where b.value is null
  loop
   value:=0;entry_kind:=null;
   if k='cashMovements' and row_change.item->>'category' is distinct from 'Banco' then
    entry_kind:='cash_movement';value:=(row_change.item->>'amount')::numeric*case when row_change.item->>'type'='Entrada' then 1 else -1 end;
   elsif k='expenses' and coalesce(row_change.item->>'paymentMethod','Efectivo')='Efectivo' then
    entry_kind:='expense';value:=-(row_change.item->>'amount')::numeric;
   elsif k='purchases' and row_change.item->>'paymentMethod'='Efectivo' then
    entry_kind:='purchase';value:=-(row_change.item->>'total')::numeric;
   elsif k='paymentTransactions' and coalesce(row_change.item->>'paymentMethod','Efectivo')='Efectivo' and nullif(row_change.item->>'cashCollectorId','') is null then
    if row_change.item->>'type'='Cobro' then entry_kind:='collection';value:=(row_change.item->>'amount')::numeric;
    elsif row_change.item->>'type'='Pago proveedor' then entry_kind:='supplier_payment';value:=-(row_change.item->>'amount')::numeric;end if;
   end if;
   if entry_kind is not null and value<>0 then insert into private.farmi_cash_shift_entries(shift_id,kind,source_id,reference,amount) values(current_shift,entry_kind,row_change.item->>'id',coalesce(row_change.item->>'invoiceNumber',row_change.item->>'reference',''),round(value,2));end if;
  end loop;
 end loop;
 return new;
end $$;
revoke all on function private.farmi_record_cash_shift_entries() from public,anon,authenticated;
create trigger farmi_cash_shift_entries after insert or update of state on public.erp_state for each row execute function private.farmi_record_cash_shift_entries();
