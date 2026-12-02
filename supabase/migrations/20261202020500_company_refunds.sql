-- Cross-workspace confirmation of a completed bank refund. Existing cash/refund triggers remain active.
alter table private.farmi_company_collection_receipts drop constraint farmi_company_collection_receipts_kind_check;
alter table private.farmi_company_collection_receipts add constraint farmi_company_collection_receipts_kind_check check(kind in ('collection','supplier_payment','refund'));

create or replace function private.farmi_require_company_refund()
returns void language plpgsql stable set search_path='' as $$
declare meta jsonb:=private.farmi_current_erp_access();
begin
 if meta->>'farmi_role'<>'Administrador' and (meta->>'farmi_role' not in ('Finanzas','Supervisor') or not private.farmi_has_module(meta,array['finanzas']) or not private.farmi_has_module(meta,array['reportes'])) then raise exception 'Company refund permission required' using errcode='42501';end if;
end $$;
revoke all on function private.farmi_require_company_refund() from public,anon,authenticated,service_role;

create or replace function private.farmi_find_company_refund(p_invoice text,p_adjustment bigint)
returns jsonb language plpgsql stable set search_path='' as $$
declare owner_id uuid; own public.erp_state%rowtype; sale jsonb; adj jsonb; n bigint; total numeric; paid numeric; label text; obligation_day date;
begin
 if p_invoice is null or char_length(btrim(p_invoice)) not between 1 and 120 or p_adjustment is null or p_adjustment<=0 or p_adjustment>9007199254740991 then raise exception 'Invalid refund document' using errcode='22023';end if;
 select count(*) into n from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'sales','[]')) s where lower(btrim(s->>'invoiceNumber'))=lower(btrim(p_invoice));
 if n<>1 then raise exception 'Invoice not found or ambiguous' using errcode='22023';end if;
 select w.user_id,s into owner_id,sale from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'sales','[]')) s where lower(btrim(s->>'invoiceNumber'))=lower(btrim(p_invoice));
 if owner_id=auth.uid() then raise exception 'Use personal refund workflow for own account' using errcode='22023';end if;
 select * into own from public.erp_state where user_id=owner_id;
 select count(*) into n from jsonb_array_elements(coalesce(own.state->'saleAdjustments','[]')) a where a->'id'=to_jsonb(p_adjustment);
 if n<>1 then raise exception 'Refund adjustment not found or ambiguous' using errcode='22023';end if;
 select a into adj from jsonb_array_elements(own.state->'saleAdjustments') a where a->'id'=to_jsonb(p_adjustment);
 if adj->'saleId' is distinct from sale->'id' or adj->>'invoiceNumber' is distinct from sale->>'invoiceNumber' or adj->>'paymentMethod' is distinct from sale->>'payment' or sale->>'payment' not in ('Crédito','Transferencia') or jsonb_typeof(adj->'refundPending') is distinct from 'number' or jsonb_typeof(adj->'amount') is distinct from 'number' or jsonb_typeof(adj->'debtReduction') is distinct from 'number' or jsonb_typeof(adj->'cashRefund') is distinct from 'number' then raise exception 'Refund obligation requires reconciliation' using errcode='22023';end if;
 total:=(adj->>'refundPending')::numeric;
 if total<=0 or total<>round(total,2) or total*100>9007199254740991 or (adj->>'debtReduction')::numeric<0 or (adj->>'cashRefund')::numeric<>0 or total+(adj->>'debtReduction')::numeric<>(adj->>'amount')::numeric then raise exception 'Invalid refund obligation allocation' using errcode='22023';end if;
 obligation_day:=private.farmi_audit_day(adj->>'date');
 if obligation_day is null or obligation_day>(clock_timestamp() at time zone 'America/Tegucigalpa')::date then raise exception 'Invalid refund obligation date' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(coalesce(own.state->'cashMovements','[]')) m where m->'refundAdjustmentId'=adj->'id' and (jsonb_typeof(m->'amount') is distinct from 'number' or (m->>'amount')::numeric<=0 or (m->>'amount')::numeric<>round((m->>'amount')::numeric,2) or m->>'type' is distinct from 'Salida' or m->>'refundPaymentMethod' is null or m->>'refundPaymentMethod' not in ('Efectivo','Transferencia') or m->>'category' is distinct from (case when m->>'refundPaymentMethod'='Transferencia' then 'Banco' else 'Reembolsos a clientes' end) or nullif(btrim(m->>'refundReference'),'') is null)) then raise exception 'Prior refunds require reconciliation' using errcode='22023';end if;
 select coalesce(sum((m->>'amount')::numeric),0) into paid from jsonb_array_elements(coalesce(own.state->'cashMovements','[]')) m where m->'refundAdjustmentId'=adj->'id';
 if paid>total then raise exception 'Refund history exceeds obligation' using errcode='22023';end if;
 select coalesce(email,id::text) into label from auth.users where id=owner_id;
 return jsonb_build_object('ownerId',owner_id,'ownerLabel',coalesce(label,owner_id::text),'accountId',p_adjustment,'invoice',sale->>'invoiceNumber','customer',coalesce(sale->>'customer','Cliente'),'revision',own.updated_at,'total',total,'paid',paid,'balance',total-paid);
end $$;
revoke all on function private.farmi_find_company_refund(text,bigint) from public,anon,authenticated,service_role;

create or replace function public.farmi_company_refund_lookup(p_invoice text,p_adjustment bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.farmi_require_company_refund();
 return private.farmi_find_company_refund(p_invoice,p_adjustment);
end $$;
revoke all on function public.farmi_company_refund_lookup(text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_refund_lookup(text,bigint) to authenticated;

create or replace function public.farmi_company_refund(p_request uuid,p_owner uuid,p_account bigint,p_invoice text,p_revision timestamptz,p_amount numeric,p_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ref text:=btrim(p_reference); key_ref text:=lower(btrim(p_reference)); previous private.farmi_company_collection_receipts%rowtype; own public.erp_state%rowtype; obligation jsonb; moves jsonb; movement jsonb; new_id bigint; stamp timestamptz; remaining numeric; output jsonb;
begin
 perform private.farmi_require_company_refund();
 if p_request is null or p_owner is null or p_owner=actor or p_account is null or p_account<=0 or p_account>9007199254740991 or p_revision is null or p_invoice is null or char_length(btrim(p_invoice)) not between 1 and 120 or ref is null or char_length(ref) not between 1 and 120 or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_amount*100>9007199254740991 or p_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid company refund request' using errcode='22023';end if;
 perform 1 from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Shared inventory not initialized' using errcode='55000';end if;
 select * into previous from private.farmi_company_collection_receipts where request_id=p_request;
 if found then
  if previous.kind='refund' and previous.actor_id=actor and previous.owner_id=p_owner and previous.account_id=p_account and lower(btrim(previous.invoice))=lower(btrim(p_invoice)) and previous.amount=p_amount and previous.reference_key=key_ref then return previous.result;end if;
  raise exception 'Request identifier already used' using errcode='23505';
 end if;
 if exists(select 1 from private.farmi_company_collection_receipts where reference_key=key_ref)
 or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'paymentTransactions','[]')) t where lower(btrim(t->>'reference'))=key_ref)
 or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'cashMovements','[]')) m where lower(btrim(m->>'refundReference'))=key_ref) then raise exception 'Transfer reference already recorded' using errcode='23505';end if;
 select * into own from public.erp_state where user_id=p_owner for update;
 if not found or own.updated_at is distinct from p_revision then raise exception 'Personal revision conflict; refresh first' using errcode='40001';end if;
 obligation:=private.farmi_find_company_refund(p_invoice,p_account);
 if obligation->>'ownerId' is distinct from p_owner::text then raise exception 'Refund and account do not match' using errcode='22023';end if;
 remaining:=(obligation->>'balance')::numeric;
 if p_amount>remaining then raise exception 'Refund exceeds outstanding balance' using errcode='22023';end if;
 stamp:=clock_timestamp();
 moves:=coalesce(own.state->'cashMovements','[]');
 select greatest(floor(extract(epoch from stamp)*1000)::bigint,coalesce((select max((m->>'id')::bigint) from jsonb_array_elements(moves) m),0),coalesce((select max(transaction_id) from private.farmi_company_collection_receipts where owner_id=p_owner),0))+1 into new_id;
 if new_id>9007199254740991 then raise exception 'Movement identifier overflow' using errcode='22023';end if;
 movement:=jsonb_build_object('id',new_id,'type','Salida','category','Banco','description','Reembolso factura '||(obligation->>'invoice'),'amount',p_amount,'date',stamp,'refundAdjustmentId',p_account,'refundPaymentMethod','Transferencia','refundReference',ref);
 output:=jsonb_build_object('requestId',p_request,'ownerId',p_owner,'accountId',p_account,'invoice',obligation->>'invoice','transactionId',new_id,'amount',p_amount,'reference',ref,'paid',(obligation->>'paid')::numeric+p_amount,'balance',remaining-p_amount,'recordedAt',stamp);
 insert into private.farmi_company_collection_receipts(kind,request_id,reference_key,reference,owner_id,actor_id,account_id,invoice,transaction_id,amount,recorded_at,result) values('refund',p_request,key_ref,ref,p_owner,actor,p_account,obligation->>'invoice',new_id,p_amount,stamp,output);
 update public.erp_state set state=own.state||jsonb_build_object('cashMovements',jsonb_build_array(movement)||moves),updated_at=greatest(stamp,own.updated_at+interval '1 microsecond') where user_id=p_owner;
 return output;
end $$;
revoke all on function public.farmi_company_refund(uuid,uuid,bigint,text,timestamptz,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_refund(uuid,uuid,bigint,text,timestamptz,numeric,text) to authenticated;

-- Reject reuse by local refund workflows as well, even in a different workspace.
create or replace function private.farmi_guard_company_refund_reference()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior jsonb:='[]'; nxt jsonb; m jsonb; receipt private.farmi_company_collection_receipts%rowtype;
begin
 if TG_OP='UPDATE' then prior:=coalesce(OLD.state->'cashMovements','[]');end if;
 nxt:=coalesce(NEW.state->'cashMovements','[]');
 if prior is not distinct from nxt or jsonb_typeof(nxt) is distinct from 'array' or jsonb_typeof(prior) is distinct from 'array' then return NEW;end if;
 for m in select value from jsonb_array_elements(nxt) where not prior @> jsonb_build_array(value) and nullif(btrim(value->>'refundReference'),'') is not null loop
  select * into receipt from private.farmi_company_collection_receipts where reference_key=lower(btrim(m->>'refundReference'));
  if found and (receipt.kind<>'refund' or receipt.owner_id is distinct from NEW.user_id or receipt.actor_id is distinct from auth.uid() or m->'id' is distinct from to_jsonb(receipt.transaction_id) or m->'refundAdjustmentId' is distinct from to_jsonb(receipt.account_id) or m->'amount' is distinct from to_jsonb(receipt.amount) or m->>'refundPaymentMethod' is distinct from 'Transferencia' or m->>'category' is distinct from 'Banco' or m->>'type' is distinct from 'Salida') then raise exception 'Transfer reference already recorded' using errcode='23505';end if;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_company_refund_reference() from public,anon,authenticated,service_role;
create trigger farmi_guard_company_refund_reference before insert or update of state on public.erp_state for each row execute function private.farmi_guard_company_refund_reference();

create or replace function public.farmi_company_collect(p_request uuid,p_owner uuid,p_account bigint,p_invoice text,p_revision timestamptz,p_amount numeric,p_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ref text:=btrim(p_reference); key_ref text:=lower(btrim(p_reference)); previous private.farmi_company_collection_receipts%rowtype; own public.erp_state%rowtype; found_debt jsonb; debts jsonb; txs jsonb; patch jsonb; txn jsonb; new_id bigint; stamp timestamptz; remaining numeric; new_paid numeric; output jsonb;
begin
 perform private.farmi_require_company_collection();
 if p_request is null or p_owner is null or p_owner=actor or p_account is null or p_account<=0 or p_account>9007199254740991 or p_revision is null or p_invoice is null or char_length(btrim(p_invoice)) not between 1 and 120 or ref is null or char_length(ref) not between 1 and 120 or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_amount*100>9007199254740991 or p_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid company collection request' using errcode='22023';end if;
 -- Same lock order as the ordinary commercial commit; do not mutate shared inventory.
 perform 1 from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Shared inventory not initialized' using errcode='55000';end if;
 select * into previous from private.farmi_company_collection_receipts where request_id=p_request;
 if found then
  if previous.kind='collection' and previous.actor_id=actor and previous.owner_id=p_owner and previous.account_id=p_account and lower(btrim(previous.invoice))=lower(btrim(p_invoice)) and previous.amount=p_amount and previous.reference_key=key_ref then return previous.result;end if;
  raise exception 'Request identifier already used' using errcode='23505';
 end if;
 if exists(select 1 from private.farmi_company_collection_receipts where reference_key=key_ref) or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'paymentTransactions','[]')) t where lower(btrim(t->>'reference'))=key_ref) or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'cashMovements','[]')) m where lower(btrim(m->>'refundReference'))=key_ref) then raise exception 'Transfer reference already recorded' using errcode='23505';end if;
 select * into own from public.erp_state where user_id=p_owner for update;
 if not found or own.updated_at is distinct from p_revision then raise exception 'Personal revision conflict; refresh first' using errcode='40001';end if;
 found_debt:=private.farmi_find_company_receivable(p_invoice);
 if found_debt->>'ownerId' is distinct from p_owner::text or (found_debt->>'accountId')::bigint is distinct from p_account then raise exception 'Invoice and account do not match' using errcode='22023';end if;
 remaining:=(found_debt->>'balance')::numeric;
 if p_amount>remaining then raise exception 'Collection exceeds outstanding balance' using errcode='22023';end if;
 stamp:=clock_timestamp();new_paid:=(found_debt->>'paid')::numeric+p_amount;
 txs:=coalesce(own.state->'paymentTransactions','[]');
 select greatest(floor(extract(epoch from stamp)*1000)::bigint,coalesce(max((t->>'id')::bigint),0))+1 into new_id from jsonb_array_elements(txs) t;
 if new_id>9007199254740991 then raise exception 'Payment identifier overflow' using errcode='22023';end if;
 txn:=jsonb_build_object('id',new_id,'type','Cobro','accountId',p_account,'party',found_debt->>'customer','amount',p_amount,'date',stamp,'paymentMethod','Transferencia','reference',ref);
 select jsonb_agg(case when (d->>'id')::bigint=p_account then d||jsonb_build_object('paid',new_paid,'lastPaymentDate',stamp) else d end order by ord) into debts from jsonb_array_elements(own.state->'receivables') with ordinality x(d,ord);
 patch:=jsonb_build_object('receivables',debts,'paymentTransactions',jsonb_build_array(txn)||txs);
 perform private.farmi_validate_settlements(own.state,patch);
 output:=jsonb_build_object('requestId',p_request,'ownerId',p_owner,'accountId',p_account,'invoice',found_debt->>'invoice','transactionId',new_id,'amount',p_amount,'reference',ref,'paid',new_paid,'balance',remaining-p_amount,'recordedAt',stamp);
 insert into private.farmi_company_collection_receipts(request_id,reference_key,reference,owner_id,actor_id,account_id,invoice,transaction_id,amount,recorded_at,result) values(p_request,key_ref,ref,p_owner,actor,p_account,found_debt->>'invoice',new_id,p_amount,stamp,output);
 update public.erp_state set state=own.state||patch,updated_at=greatest(stamp,own.updated_at+interval '1 microsecond') where user_id=p_owner;
 return output;
end $$;
revoke all on function public.farmi_company_collect(uuid,uuid,bigint,text,timestamptz,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_collect(uuid,uuid,bigint,text,timestamptz,numeric,text) to authenticated;

create or replace function public.farmi_company_pay_supplier(p_request uuid,p_owner uuid,p_account bigint,p_invoice text,p_supplier text,p_revision timestamptz,p_amount numeric,p_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ref text:=btrim(p_reference); key_ref text:=lower(btrim(p_reference)); previous private.farmi_company_collection_receipts%rowtype; own public.erp_state%rowtype; found_debt jsonb; debts jsonb; txs jsonb; patch jsonb; txn jsonb; new_id bigint; stamp timestamptz; remaining numeric; new_paid numeric; output jsonb;
begin
 perform private.farmi_require_company_supplier_payment();
 if p_request is null or p_owner is null or p_owner=actor or p_account is null or p_account<=0 or p_account>9007199254740991 or p_supplier is null or char_length(btrim(p_supplier)) not between 1 and 200 or p_revision is null or p_invoice is null or char_length(btrim(p_invoice)) not between 1 and 120 or ref is null or char_length(ref) not between 1 and 120 or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_amount*100>9007199254740991 or p_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid company supplier payment request' using errcode='22023';end if;
 -- Same lock order as the ordinary commercial commit; do not mutate shared inventory.
 perform 1 from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Shared inventory not initialized' using errcode='55000';end if;
 select * into previous from private.farmi_company_collection_receipts where request_id=p_request;
 if found then
  if previous.kind='supplier_payment' and lower(btrim(previous.result->>'supplier'))=lower(btrim(p_supplier)) and previous.actor_id=actor and previous.owner_id=p_owner and previous.account_id=p_account and lower(btrim(previous.invoice))=lower(btrim(p_invoice)) and previous.amount=p_amount and previous.reference_key=key_ref then return previous.result;end if;
  raise exception 'Request identifier already used' using errcode='23505';
 end if;
 if exists(select 1 from private.farmi_company_collection_receipts where reference_key=key_ref) or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'paymentTransactions','[]')) t where lower(btrim(t->>'reference'))=key_ref) or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'cashMovements','[]')) m where lower(btrim(m->>'refundReference'))=key_ref) then raise exception 'Transfer reference already recorded' using errcode='23505';end if;
 select * into own from public.erp_state where user_id=p_owner for update;
 if not found or own.updated_at is distinct from p_revision then raise exception 'Personal revision conflict; refresh first' using errcode='40001';end if;
 found_debt:=private.farmi_find_company_payable(p_invoice,p_supplier);
 if found_debt->>'ownerId' is distinct from p_owner::text or (found_debt->>'accountId')::bigint is distinct from p_account then raise exception 'Invoice and account do not match' using errcode='22023';end if;
 remaining:=(found_debt->>'balance')::numeric;
 if p_amount>remaining then raise exception 'Payment exceeds outstanding balance' using errcode='22023';end if;
 stamp:=clock_timestamp();new_paid:=(found_debt->>'paid')::numeric+p_amount;
 txs:=coalesce(own.state->'paymentTransactions','[]');
 select greatest(floor(extract(epoch from stamp)*1000)::bigint,coalesce(max((t->>'id')::bigint),0))+1 into new_id from jsonb_array_elements(txs) t;
 if new_id>9007199254740991 then raise exception 'Payment identifier overflow' using errcode='22023';end if;
 txn:=jsonb_build_object('id',new_id,'type','Pago proveedor','accountId',p_account,'party',found_debt->>'supplier','amount',p_amount,'date',stamp,'paymentMethod','Transferencia','reference',ref);
 select jsonb_agg(case when (d->>'id')::bigint=p_account then d||jsonb_build_object('paid',new_paid,'lastPaymentDate',stamp) else d end order by ord) into debts from jsonb_array_elements(own.state->'payables') with ordinality x(d,ord);
 patch:=jsonb_build_object('payables',debts,'paymentTransactions',jsonb_build_array(txn)||txs);
 perform private.farmi_validate_settlements(own.state,patch);
 output:=jsonb_build_object('requestId',p_request,'ownerId',p_owner,'accountId',p_account,'invoice',found_debt->>'invoice','supplier',found_debt->>'supplier','transactionId',new_id,'amount',p_amount,'reference',ref,'paid',new_paid,'balance',remaining-p_amount,'recordedAt',stamp);
 insert into private.farmi_company_collection_receipts(kind,request_id,reference_key,reference,owner_id,actor_id,account_id,invoice,transaction_id,amount,recorded_at,result) values('supplier_payment',p_request,key_ref,ref,p_owner,actor,p_account,found_debt->>'invoice',new_id,p_amount,stamp,output);
 update public.erp_state set state=own.state||patch,updated_at=greatest(stamp,own.updated_at+interval '1 microsecond') where user_id=p_owner;
 return output;
end $$;
revoke all on function public.farmi_company_pay_supplier(uuid,uuid,bigint,text,text,timestamptz,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_pay_supplier(uuid,uuid,bigint,text,text,timestamptz,numeric,text) to authenticated;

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
  if found and (receipt.kind='refund' or receipt.owner_id is distinct from NEW.user_id or receipt.actor_id is distinct from auth.uid() or t->'id' is distinct from to_jsonb(receipt.transaction_id) or t->'accountId' is distinct from to_jsonb(receipt.account_id) or t->'amount' is distinct from to_jsonb(receipt.amount) or t->>'paymentMethod' is distinct from 'Transferencia' or t->>'type' is distinct from (case receipt.kind when 'supplier_payment' then 'Pago proveedor' else 'Cobro' end)) then raise exception 'Transfer reference already recorded' using errcode='23505';end if;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_company_collection_reference() from public,anon,authenticated,service_role;
