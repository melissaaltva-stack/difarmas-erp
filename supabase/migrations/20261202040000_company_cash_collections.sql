-- One cross-workspace collection: debt and actual receiving cash drawer updated atomically.
-- Cash is not counted in the originating workspace. No sale, stock, price or bank entry changes.
alter table private.farmi_company_collection_receipts drop constraint farmi_company_collection_receipts_kind_check;
alter table private.farmi_company_collection_receipts add constraint farmi_company_collection_receipts_kind_check check(kind in ('collection','supplier_payment','refund','cash_collection'));

create or replace function private.farmi_require_open_collection_cash(p_state jsonb,p_day date)
returns void language plpgsql stable set search_path='' as $$
declare n bigint; opening jsonb;
begin
 if exists(select 1 from jsonb_array_elements(coalesce(p_state->'cashClosures','[]')) c where private.farmi_cash_day(c->>'date')=p_day) then raise exception 'Receiving cash drawer is closed' using errcode='42501';end if;
 select count(*) into n from jsonb_array_elements(coalesce(p_state->'cashOpenings','[]')) o where o->>'date'=p_day::text;
 if n<>1 then raise exception 'Confirmed receiving cash opening required' using errcode='55000';end if;
 select o into opening from jsonb_array_elements(p_state->'cashOpenings') o where o->>'date'=p_day::text;
 if jsonb_typeof(opening->'amount') is distinct from 'number' or (opening->>'amount')::numeric<0 or (opening->>'amount')::numeric<>round((opening->>'amount')::numeric,2) then raise exception 'Invalid receiving cash opening' using errcode='22023';end if;
end $$;
revoke all on function private.farmi_require_open_collection_cash(jsonb,date) from public,anon,authenticated,service_role;

create or replace function public.farmi_company_cash_lookup(p_invoice text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare own public.erp_state%rowtype; d date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
begin
 perform private.farmi_require_company_collection();
 select * into own from public.erp_state where user_id=auth.uid();
 if not found then raise exception 'Receiving workspace required' using errcode='55000';end if;
 perform private.farmi_require_open_collection_cash(own.state,d);
 return private.farmi_find_company_receivable(p_invoice)||jsonb_build_object('cashRevision',own.updated_at,'cashDay',d,'cashCollectorId',auth.uid());
end $$;
revoke all on function public.farmi_company_cash_lookup(text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_cash_lookup(text) to authenticated;

create or replace function public.farmi_company_collect_cash(p_request uuid,p_owner uuid,p_account bigint,p_invoice text,p_revision timestamptz,p_cash_revision timestamptz,p_amount numeric,p_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ref text:=btrim(p_reference); key_ref text:=lower(btrim(p_reference)); previous private.farmi_company_collection_receipts%rowtype; own public.erp_state%rowtype; collector public.erp_state%rowtype; found_debt jsonb; debts jsonb; txs jsonb; patch jsonb; txn jsonb; moves jsonb; movement jsonb; new_id bigint; move_id bigint; stamp timestamptz; d date; remaining numeric; new_paid numeric; output jsonb;
begin
 perform private.farmi_require_company_collection();
 if p_request is null or p_owner is null or p_owner=actor or p_account is null or p_account<=0 or p_account>9007199254740991 or p_revision is null or p_cash_revision is null or p_invoice is null or char_length(btrim(p_invoice)) not between 1 and 120 or ref is null or char_length(ref) not between 1 and 120 or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_amount*100>9007199254740991 or p_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid cash collection request' using errcode='22023';end if;
 -- All existing commercial commits take the shared inventory lock first. Serialize both workspaces under it.
 perform 1 from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Shared inventory not initialized' using errcode='55000';end if;
 select * into previous from private.farmi_company_collection_receipts where request_id=p_request;
 if found then
  if previous.kind='cash_collection' and previous.actor_id=actor and previous.owner_id=p_owner and previous.account_id=p_account and lower(btrim(previous.invoice))=lower(btrim(p_invoice)) and previous.amount=p_amount and previous.reference_key=key_ref then return previous.result;end if;
  raise exception 'Request identifier already used' using errcode='23505';
 end if;
 if exists(select 1 from private.farmi_company_collection_receipts where reference_key=key_ref) or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'paymentTransactions','[]')) t where lower(btrim(t->>'reference'))=key_ref) or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'cashMovements','[]')) m where lower(btrim(m->>'refundReference'))=key_ref) then raise exception 'Payment reference already recorded' using errcode='23505';end if;
 select * into own from public.erp_state where user_id=p_owner for update;
 if not found or own.updated_at is distinct from p_revision then raise exception 'Origin revision conflict; refresh first' using errcode='40001';end if;
 select * into collector from public.erp_state where user_id=actor for update;
 if not found or collector.updated_at is distinct from p_cash_revision then raise exception 'Receiving cash revision conflict; refresh first' using errcode='40001';end if;
 stamp:=clock_timestamp();d:=(stamp at time zone 'America/Tegucigalpa')::date;
 perform private.farmi_require_open_collection_cash(collector.state,d);
 found_debt:=private.farmi_find_company_receivable(p_invoice);
 if found_debt->>'ownerId' is distinct from p_owner::text or (found_debt->>'accountId')::bigint is distinct from p_account then raise exception 'Invoice and account do not match' using errcode='22023';end if;
 remaining:=(found_debt->>'balance')::numeric;
 if p_amount>remaining then raise exception 'Collection exceeds outstanding balance' using errcode='22023';end if;
 new_paid:=(found_debt->>'paid')::numeric+p_amount;
 txs:=coalesce(own.state->'paymentTransactions','[]');moves:=coalesce(collector.state->'cashMovements','[]');
 select greatest(floor(extract(epoch from stamp)*1000)::bigint,coalesce((select max((t->>'id')::bigint) from jsonb_array_elements(txs) t),0),coalesce((select max(transaction_id) from private.farmi_company_collection_receipts where owner_id=p_owner),0))+1 into new_id;
 select greatest(floor(extract(epoch from stamp)*1000)::bigint,coalesce((select max((m->>'id')::bigint) from jsonb_array_elements(moves) m),0))+1 into move_id;
 if new_id>9007199254740991 or move_id>9007199254740991 then raise exception 'Payment identifier overflow' using errcode='22023';end if;
 txn:=jsonb_build_object('id',new_id,'type','Cobro','accountId',p_account,'party',found_debt->>'customer','amount',p_amount,'date',stamp,'paymentMethod','Efectivo','reference',ref,'cashCollectorId',actor,'companyCashRequestId',p_request);
 movement:=jsonb_build_object('id',move_id,'type','Entrada','category','Cobros de otras cuentas','description','Cobro factura '||(found_debt->>'invoice')||' · Recibo '||ref,'amount',p_amount,'date',stamp,'companyCashRequestId',p_request);
 select jsonb_agg(case when (a->>'id')::bigint=p_account then a||jsonb_build_object('paid',new_paid,'lastPaymentDate',stamp) else a end order by ord) into debts from jsonb_array_elements(own.state->'receivables') with ordinality x(a,ord);
 patch:=jsonb_build_object('receivables',debts,'paymentTransactions',jsonb_build_array(txn)||txs);
 perform private.farmi_validate_settlements(own.state,patch);
 output:=jsonb_build_object('requestId',p_request,'ownerId',p_owner,'accountId',p_account,'invoice',found_debt->>'invoice','transactionId',new_id,'cashMovementId',move_id,'cashCollectorId',actor,'cashDay',d,'amount',p_amount,'reference',ref,'paid',new_paid,'balance',remaining-p_amount,'recordedAt',stamp);
 insert into private.farmi_company_collection_receipts(kind,request_id,reference_key,reference,owner_id,actor_id,account_id,invoice,transaction_id,amount,recorded_at,result) values('cash_collection',p_request,key_ref,ref,p_owner,actor,p_account,found_debt->>'invoice',new_id,p_amount,stamp,output);
 update public.erp_state set state=own.state||patch,updated_at=greatest(stamp,own.updated_at+interval '1 microsecond') where user_id=p_owner;
 update public.erp_state set state=collector.state||jsonb_build_object('cashMovements',jsonb_build_array(movement)||moves),updated_at=greatest(stamp,collector.updated_at+interval '1 microsecond') where user_id=actor;
 return output;
end $$;
revoke all on function public.farmi_company_collect_cash(uuid,uuid,bigint,text,timestamptz,timestamptz,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_collect_cash(uuid,uuid,bigint,text,timestamptz,timestamptz,numeric,text) to authenticated;

-- Only the atomic RPC may introduce the markers that exclude cash from the origin or create its paired entry.
create or replace function private.farmi_guard_company_cash_pair()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior jsonb:='{}'; field text; x jsonb; before_rows jsonb; after_rows jsonb; receipt private.farmi_company_collection_receipts%rowtype;
begin
 if TG_OP='UPDATE' then prior:=coalesce(OLD.state,'{}');end if;
 foreach field in array array['paymentTransactions','cashMovements'] loop
  before_rows:=coalesce(prior->field,'[]');after_rows:=coalesce(NEW.state->field,'[]');
  if before_rows is not distinct from after_rows then continue;end if;
  if jsonb_typeof(before_rows) is distinct from 'array' or jsonb_typeof(after_rows) is distinct from 'array' then raise exception 'Invalid payment or cash history' using errcode='22023';end if;
  for x in select value from jsonb_array_elements(after_rows) where not before_rows @> jsonb_build_array(value) and (value ?| array['cashCollectorId','companyCashRequestId'] or value->>'category'='Cobros de otras cuentas') loop
   select * into receipt from private.farmi_company_collection_receipts where request_id::text=x->>'companyCashRequestId';
   if not found or receipt.kind<>'cash_collection' or receipt.actor_id is distinct from auth.uid() or x->'amount' is distinct from to_jsonb(receipt.amount) or private.farmi_cash_day(x->>'date') is distinct from (receipt.recorded_at at time zone 'America/Tegucigalpa')::date then raise exception 'Unverified paired cash record' using errcode='42501';end if;
   if field='paymentTransactions' then
    if NEW.user_id is distinct from receipt.owner_id or x->'id' is distinct from to_jsonb(receipt.transaction_id) or x->'accountId' is distinct from to_jsonb(receipt.account_id) or x->'cashCollectorId' is distinct from to_jsonb(receipt.actor_id) or x->>'type' is distinct from 'Cobro' or x->>'paymentMethod' is distinct from 'Efectivo' or lower(btrim(x->>'reference')) is distinct from receipt.reference_key then raise exception 'Invalid originating cash collection' using errcode='42501';end if;
   else
    if NEW.user_id is distinct from receipt.actor_id or x->'id' is distinct from receipt.result->'cashMovementId' or x->>'category' is distinct from 'Cobros de otras cuentas' or x->>'type' is distinct from 'Entrada' or x?'cashCollectorId' then raise exception 'Invalid receiving cash movement' using errcode='42501';end if;
   end if;
  end loop;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_company_cash_pair() from public,anon,authenticated,service_role;
create trigger farmi_guard_company_cash_pair before insert or update of state on public.erp_state for each row execute function private.farmi_guard_company_cash_pair();

create or replace function private.farmi_guard_company_collection_reference()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior jsonb:='[]'; nxt jsonb; t jsonb; receipt private.farmi_company_collection_receipts%rowtype;
begin
 if TG_OP='UPDATE' then prior:=coalesce(OLD.state->'paymentTransactions','[]');end if;
 nxt:=coalesce(NEW.state->'paymentTransactions','[]');
 if prior is not distinct from nxt then return NEW;end if;
 if jsonb_typeof(nxt) is distinct from 'array' or jsonb_typeof(prior) is distinct from 'array' then return NEW;end if;
 for t in select value from jsonb_array_elements(nxt) where not prior @> jsonb_build_array(value) and nullif(btrim(value->>'reference'),'') is not null loop
  select * into receipt from private.farmi_company_collection_receipts where reference_key=lower(btrim(t->>'reference'));
  if found and (receipt.kind='refund' or receipt.owner_id is distinct from NEW.user_id or receipt.actor_id is distinct from auth.uid() or t->'id' is distinct from to_jsonb(receipt.transaction_id) or t->'accountId' is distinct from to_jsonb(receipt.account_id) or t->'amount' is distinct from to_jsonb(receipt.amount) or t->>'paymentMethod' is distinct from (case when receipt.kind='cash_collection' then 'Efectivo' else 'Transferencia' end) or t->>'type' is distinct from (case receipt.kind when 'supplier_payment' then 'Pago proveedor' else 'Cobro' end)) then raise exception 'Transfer reference already recorded' using errcode='23505';end if;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_company_collection_reference() from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.farmi_guard_cash()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
   cross join lateral(select coalesce(sum((t->>'amount')::numeric),0) recorded,coalesce(sum((t->>'amount')::numeric) filter(where coalesce(t->>'paymentMethod','Efectivo')='Efectivo' and not (t?'cashCollectorId') and private.farmi_cash_day(t->>'date')=d),0) today_cash from jsonb_array_elements(coalesce(nxt->'paymentTransactions','[]')) t where t->>'type'='Cobro' and t->'accountId'=a->'id') t;
   select coalesce(sum(t.today_cash+case when private.farmi_cash_day(a->>'lastPaymentDate')=d then greatest(0,(a->>'paid')::numeric-t.recorded) else 0 end),0) into supplier_amount
   from jsonb_array_elements(coalesce(nxt->'payables','[]')) a
   cross join lateral(select coalesce(sum((t->>'amount')::numeric),0) recorded,coalesce(sum((t->>'amount')::numeric) filter(where coalesce(t->>'paymentMethod','Efectivo')='Efectivo' and private.farmi_cash_day(t->>'date')=d),0) today_cash from jsonb_array_elements(coalesce(nxt->'paymentTransactions','[]')) t where t->>'type'='Pago proveedor' and t->'accountId'=a->'id') t;
   expected_amount:=opening_amount+sales_amount+collection_amount+movement_net-expenses_amount-supplier_amount-purchase_amount;
   if round((x->>'opening')::numeric,2)<>round(opening_amount,2) or round((x->>'cashSales')::numeric,2)<>round(sales_amount,2) or round((x->>'collections')::numeric,2)<>round(collection_amount,2) or round((x->>'expenses')::numeric,2)<>round(expenses_amount,2) or round((x->>'supplierPayments')::numeric,2)<>round(supplier_amount,2) or round((x->>'purchasesCash')::numeric,2)<>round(purchase_amount,2) or round((x->>'expected')::numeric,2)<>round(expected_amount,2) or round((x->>'difference')::numeric,2)<>round((x->>'counted')::numeric-expected_amount,2) then raise exception 'Cash closure does not reconcile' using errcode='22023';end if;
  end loop;
 end loop;
 return NEW;
end $function$;
revoke all on function private.farmi_guard_cash() from public,anon,authenticated;
