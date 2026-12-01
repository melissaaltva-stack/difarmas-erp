-- Cross-workspace collection of a previously received bank transfer only.
-- The original debt and its transfer transaction change atomically; no cash or sales entry is created.
create table private.farmi_company_collection_receipts (
 request_id uuid primary key, reference_key text not null unique, reference text not null,
 owner_id uuid not null, actor_id uuid not null, account_id bigint not null, invoice text not null,
 transaction_id bigint not null, amount numeric(18,2) not null check(amount>0), recorded_at timestamptz not null,
 result jsonb not null, unique(owner_id,transaction_id)
);
alter table private.farmi_company_collection_receipts enable row level security;
revoke all on table private.farmi_company_collection_receipts from public,anon,authenticated,service_role;
create or replace function private.farmi_require_company_collection()
returns void language plpgsql stable set search_path='' as $$
declare meta jsonb:=private.farmi_current_erp_access();
begin
 if meta->>'farmi_role'<>'Administrador' and (meta->>'farmi_role' not in ('Finanzas','Supervisor') or not private.farmi_has_module(meta,array['finanzas']) or not private.farmi_has_module(meta,array['cuentas_cobrar']) or not private.farmi_has_module(meta,array['reportes'])) then raise exception 'Company collection permission required' using errcode='42501';end if;
end $$;
revoke all on function private.farmi_require_company_collection() from public,anon,authenticated,service_role;

create or replace function private.farmi_find_company_receivable(p_invoice text)
returns jsonb language plpgsql stable set search_path='' as $$
declare owner_id uuid; own public.erp_state%rowtype; sale jsonb; debt jsonb; n integer; total numeric; paid numeric; recorded numeric; label text;
begin
 if p_invoice is null or char_length(btrim(p_invoice)) not between 1 and 120 then raise exception 'Invalid invoice reference' using errcode='22023';end if;
 select count(*) into n from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'sales','[]')) s where lower(btrim(s->>'invoiceNumber'))=lower(btrim(p_invoice));
 if n=0 then raise exception 'Invoice not found' using errcode='22023';end if;
 if n<>1 then raise exception 'Ambiguous invoice; reconcile first' using errcode='22023';end if;
 select w.user_id,s into owner_id,sale from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'sales','[]')) s where lower(btrim(s->>'invoiceNumber'))=lower(btrim(p_invoice));
 if owner_id=auth.uid() then raise exception 'Use the personal collection workflow for own account' using errcode='22023';end if;
 select * into own from public.erp_state where user_id=owner_id;
 if sale->>'payment' is distinct from 'Crédito' or jsonb_typeof(sale->'id') is distinct from 'number' or jsonb_typeof(sale->'total') is distinct from 'number' then raise exception 'Only confirmed credit invoices are supported' using errcode='22023';end if;
 select count(*) into n from jsonb_array_elements(coalesce(own.state->'receivables','[]')) d where d->'saleId'=sale->'id';
 if n<>1 then raise exception 'Ambiguous receivable; reconcile first' using errcode='22023';end if;
 select d into debt from jsonb_array_elements(own.state->'receivables') d where d->'saleId'=sale->'id';
 if jsonb_typeof(debt->'id') is distinct from 'number' or jsonb_typeof(debt->'total') is distinct from 'number' or jsonb_typeof(debt->'paid') is distinct from 'number' or nullif(btrim(debt->>'customer'),'') is null or coalesce((debt->>'creditNotes')::numeric,0)<>0 or coalesce((debt->>'debitNotes')::numeric,0)<>0 then raise exception 'Receivable requires reconciliation' using errcode='22023';end if;
 if (select count(*) from jsonb_array_elements(own.state->'receivables') d where d->'id'=debt->'id')<>1 then raise exception 'Duplicate receivable identifier' using errcode='22023';end if;
 total:=(debt->>'total')::numeric;paid:=(debt->>'paid')::numeric;
 if (debt->>'id')::numeric<=0 or (debt->>'id')::numeric<>trunc((debt->>'id')::numeric) or (debt->>'id')::numeric>9007199254740991 or total<0 or total> (sale->>'total')::numeric or paid<0 or paid>total or total<>round(total,2) or paid<>round(paid,2) or total*100>9007199254740991 then raise exception 'Invalid receivable balance' using errcode='22023';end if;
 select coalesce(sum((t->>'amount')::numeric),0) into recorded from jsonb_array_elements(coalesce(own.state->'paymentTransactions','[]')) t where t->>'type'='Cobro' and t->'accountId'=debt->'id';
 if recorded<>paid then raise exception 'Prior payments require reconciliation' using errcode='22023';end if;
 select coalesce(email,id::text) into label from auth.users where id=owner_id;
 return jsonb_build_object('ownerId',owner_id,'ownerLabel',coalesce(label,owner_id::text),'accountId',debt->'id','invoice',sale->>'invoiceNumber','customer',debt->>'customer','revision',own.updated_at,'total',total,'paid',paid,'balance',total-paid);
end $$;
revoke all on function private.farmi_find_company_receivable(text) from public,anon,authenticated,service_role;

create or replace function public.farmi_company_receivable(p_invoice text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.farmi_require_company_collection();
 return private.farmi_find_company_receivable(p_invoice);
end $$;
revoke all on function public.farmi_company_receivable(text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_receivable(text) to authenticated;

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
  if previous.actor_id=actor and previous.owner_id=p_owner and previous.account_id=p_account and lower(btrim(previous.invoice))=lower(btrim(p_invoice)) and previous.amount=p_amount and previous.reference_key=key_ref then return previous.result;end if;
  raise exception 'Request identifier already used' using errcode='23505';
 end if;
 if exists(select 1 from private.farmi_company_collection_receipts where reference_key=key_ref) or exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'paymentTransactions','[]')) t where lower(btrim(t->>'reference'))=key_ref) then raise exception 'Transfer reference already recorded' using errcode='23505';end if;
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

-- Prevent ordinary local payment writes from reusing a confirmed company collection reference.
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
  if found and (receipt.owner_id is distinct from NEW.user_id or receipt.actor_id is distinct from auth.uid() or t->'id' is distinct from to_jsonb(receipt.transaction_id) or t->'accountId' is distinct from to_jsonb(receipt.account_id) or t->'amount' is distinct from to_jsonb(receipt.amount) or t->>'paymentMethod' is distinct from 'Transferencia' or t->>'type' is distinct from 'Cobro') then raise exception 'Transfer reference already recorded' using errcode='23505';end if;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_company_collection_reference() from public,anon,authenticated,service_role;
create trigger farmi_guard_company_collection_reference before insert or update of state on public.erp_state for each row execute function private.farmi_guard_company_collection_reference();
