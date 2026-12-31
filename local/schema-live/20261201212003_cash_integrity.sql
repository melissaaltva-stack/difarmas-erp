-- Cash integrity at the existing per-account storage boundary. No data migration.
create or replace function private.farmi_cash_day(v text)
returns date language plpgsql stable security invoker set search_path='' as $$
begin
 if v is null or v='' then return null;end if;
 if v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return v::date;end if;
 return (v::timestamptz at time zone 'America/Tegucigalpa')::date;
end $$;
revoke all on function private.farmi_cash_day(text) from public,anon,authenticated;

create or replace function private.farmi_guard_cash()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
 prior jsonb:='{}'; nxt jsonb:=NEW.state; k text; before_rows jsonb; after_rows jsonb; x jsonb; y jsonb; field text; d date;
 old_closures jsonb; openings jsonb; amount numeric; opening_amount numeric; sales_amount numeric; collection_amount numeric; expenses_amount numeric; supplier_amount numeric; purchase_amount numeric; movement_net numeric; expected_amount numeric;
begin
 if TG_OP='UPDATE' then prior:=coalesce(OLD.state,'{}');end if;
 old_closures:=coalesce(prior->'cashClosures','[]');
 openings:=coalesce(nxt->'cashOpenings','[]');
 foreach k in array array['expenses','cashMovements','cashOpenings','cashClosures'] loop
  before_rows:=coalesce(prior->k,'[]'); after_rows:=coalesce(nxt->k,'[]');
  if before_rows is not distinct from after_rows then continue;end if;
  if jsonb_typeof(before_rows) is distinct from 'array' or jsonb_typeof(after_rows) is distinct from 'array' then raise exception 'Invalid cash array: %',k using errcode='22023';end if;
  if k<>'cashOpenings' and exists(select 1 from jsonb_array_elements(before_rows) o where not after_rows @> jsonb_build_array(o)) then raise exception 'Cash history is immutable: %',k using errcode='42501';end if;
  if k='cashOpenings' then
   if exists(select 1 from jsonb_array_elements(before_rows) o where exists(select 1 from jsonb_array_elements(old_closures) c where private.farmi_cash_day(c->>'date')=private.farmi_cash_day(o->>'date')) and not after_rows @> jsonb_build_array(o)) then raise exception 'Closed cash opening is immutable' using errcode='42501';end if;
   if exists(select 1 from jsonb_array_elements(after_rows) o group by o->>'date' having count(*)>1) then raise exception 'Duplicate cash opening' using errcode='23505';end if;
  else
   if exists(select 1 from jsonb_array_elements(after_rows) o group by o->>'id' having count(*)>1) then raise exception 'Duplicate cash identifier' using errcode='23505';end if;
  end if;
  if k='cashClosures' and exists(select 1 from jsonb_array_elements(after_rows) o group by private.farmi_cash_day(o->>'date') having count(*)>1) then raise exception 'Duplicate daily cash closure' using errcode='23505';end if;
  for x in select value from jsonb_array_elements(after_rows) where not before_rows @> jsonb_build_array(value) loop
   if jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x->'date') is distinct from 'string' then raise exception 'Invalid cash record' using errcode='22023';end if;
   begin d:=private.farmi_cash_day(x->>'date'); exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Invalid cash date' using errcode='22023';end;
   if d is null or not isfinite(d) then raise exception 'Invalid cash date' using errcode='22023';end if;
   if k='cashOpenings' then
    if x->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Opening requires a calendar date' using errcode='22023';end if;
    if exists(select 1 from jsonb_array_elements(old_closures) c where private.farmi_cash_day(c->>'date')=d) then raise exception 'Closed cash opening cannot change' using errcode='42501';end if;
   elsif jsonb_typeof(x->'id') is distinct from 'number' or (x->>'id')::numeric<=0 or (x->>'id')::numeric<>trunc((x->>'id')::numeric) or (x->>'id')::numeric>9007199254740991 then raise exception 'Invalid cash identifier' using errcode='22023';end if;
   if k<>'cashClosures' then
    if jsonb_typeof(x->'amount') is distinct from 'number' then raise exception 'Invalid cash amount' using errcode='22023';end if;
    amount:=(x->>'amount')::numeric;
    if amount<0 or (k<>'cashOpenings' and amount<=0) or abs(amount-round(amount,2))>0.000001 or amount*100>9007199254740991 then raise exception 'Invalid cash amount' using errcode='22023';end if;
    if k in ('expenses','cashMovements') and (nullif(btrim(x->>'description'),'') is null or nullif(btrim(x->>'category'),'') is null) then raise exception 'Cash description and category required' using errcode='22023';end if;
    if k='cashMovements' and coalesce(x->>'type','') not in ('Entrada','Salida') then raise exception 'Invalid cash movement type' using errcode='22023';end if;
    if k='expenses' and coalesce(x->>'paymentMethod','Efectivo') not in ('Efectivo','Transferencia') then raise exception 'Invalid expense payment method' using errcode='22023';end if;
    continue;
   end if;
   foreach field in array array['opening','cashSales','collections','expenses','supplierPayments','purchasesCash','expected','counted','difference'] loop
    if jsonb_typeof(x->field) is distinct from 'number' then raise exception 'Invalid closure field: %',field using errcode='22023';end if;
    amount:=(x->>field)::numeric;
    if (field not in ('expected','difference') and amount<0) or abs(amount-round(amount,2))>0.000001 or abs(amount)*100>9007199254740991 then raise exception 'Invalid closure amount: %',field using errcode='22023';end if;
   end loop;
   select (o->>'amount')::numeric into opening_amount from jsonb_array_elements(openings) o where o->>'date'=d::text;
   if opening_amount is null then raise exception 'Confirmed opening required' using errcode='22023';end if;
   select coalesce(sum((o->>'total')::numeric),0) into sales_amount from jsonb_array_elements(coalesce(nxt->'sales','[]')) o where o->>'payment'='Efectivo' and private.farmi_cash_day(o->>'date')=d;
   select coalesce(sum((o->>'amount')::numeric),0) into expenses_amount from jsonb_array_elements(coalesce(nxt->'expenses','[]')) o where coalesce(o->>'paymentMethod','Efectivo')='Efectivo' and private.farmi_cash_day(o->>'date')=d;
   select coalesce(sum((o->>'total')::numeric),0) into purchase_amount from jsonb_array_elements(coalesce(nxt->'purchases','[]')) o where o->>'paymentMethod'='Efectivo' and private.farmi_cash_day(o->>'date')=d;
   select coalesce(sum(case when o->>'type'='Entrada' then (o->>'amount')::numeric when o->>'type'='Salida' then -(o->>'amount')::numeric else 0 end),0) into movement_net from jsonb_array_elements(coalesce(nxt->'cashMovements','[]')) o where o->>'category' is distinct from 'Banco' and private.farmi_cash_day(o->>'date')=d;
   -- Reconcile confirmed payment ledger, with a legacy fallback matching Finance.tsx.
   select coalesce(sum(t.today_cash+case when private.farmi_cash_day(a->>'lastPaymentDate')=d then greatest(0,(a->>'paid')::numeric-t.recorded) else 0 end),0) into collection_amount
   from jsonb_array_elements(coalesce(nxt->'receivables','[]')) a
   cross join lateral(select coalesce(sum((t->>'amount')::numeric),0) recorded,coalesce(sum((t->>'amount')::numeric) filter(where coalesce(t->>'paymentMethod','Efectivo')='Efectivo' and private.farmi_cash_day(t->>'date')=d),0) today_cash from jsonb_array_elements(coalesce(nxt->'paymentTransactions','[]')) t where t->>'type'='Cobro' and t->'accountId'=a->'id') t;
   select coalesce(sum(t.today_cash+case when private.farmi_cash_day(a->>'lastPaymentDate')=d then greatest(0,(a->>'paid')::numeric-t.recorded) else 0 end),0) into supplier_amount
   from jsonb_array_elements(coalesce(nxt->'payables','[]')) a
   cross join lateral(select coalesce(sum((t->>'amount')::numeric),0) recorded,coalesce(sum((t->>'amount')::numeric) filter(where coalesce(t->>'paymentMethod','Efectivo')='Efectivo' and private.farmi_cash_day(t->>'date')=d),0) today_cash from jsonb_array_elements(coalesce(nxt->'paymentTransactions','[]')) t where t->>'type'='Pago proveedor' and t->'accountId'=a->'id') t;
   expected_amount:=opening_amount+sales_amount+collection_amount+movement_net-expenses_amount-supplier_amount-purchase_amount;
   if round((x->>'opening')::numeric,2)<>round(opening_amount,2) or round((x->>'cashSales')::numeric,2)<>round(sales_amount,2) or round((x->>'collections')::numeric,2)<>round(collection_amount,2) or round((x->>'expenses')::numeric,2)<>round(expenses_amount,2) or round((x->>'supplierPayments')::numeric,2)<>round(supplier_amount,2) or round((x->>'purchasesCash')::numeric,2)<>round(purchase_amount,2) or round((x->>'expected')::numeric,2)<>round(expected_amount,2) or round((x->>'difference')::numeric,2)<>round((x->>'counted')::numeric-expected_amount,2) then raise exception 'Cash closure does not reconcile' using errcode='22023';end if;
  end loop;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_cash() from public,anon,authenticated;
create trigger farmi_guard_cash before insert or update of state on public.erp_state for each row execute function private.farmi_guard_cash();
