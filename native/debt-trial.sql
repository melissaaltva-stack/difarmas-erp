-- Synthetic debt-payment ledger. Never mutates erp_state, inventory or cash.
create table private.farmi_native_debt_trial_payments(
 id bigint generated always as identity primary key,
 owner_id uuid not null references auth.users(id),
 kind text not null check(kind in ('receivable','payable')),
 account_id bigint not null check(account_id>0),
 operation_id uuid not null,
 source_revision text not null check(source_revision ~ '^[0-9a-f]{64}$'),
 request_revision text not null check(request_revision ~ '^[0-9a-f]{64}$'),
 amount numeric(15,2) not null check(amount>0 and amount<=1000000),
 method text not null check(method in ('Efectivo','Transferencia')),
 reference text not null check(char_length(reference)<=100),
 balance_before numeric(16,2) not null check(balance_before>=amount),
 balance_after numeric(16,2) not null check(balance_after=balance_before-amount),
 occurred_at timestamptz not null default clock_timestamp(),
 unique(owner_id,operation_id)
);
create index farmi_native_debt_trial_account_idx on private.farmi_native_debt_trial_payments(owner_id,kind,account_id,id);
alter table private.farmi_native_debt_trial_payments enable row level security;
revoke all on private.farmi_native_debt_trial_payments from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function private.farmi_native_debt_trial_view(e private.farmi_native_debt_trial_payments)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',e.id,'operation',e.operation_id,'kind',e.kind,'accountId',e.account_id,'amount',e.amount,'method',e.method,'reference',e.reference,'balanceBefore',e.balance_before,'balanceAfter',e.balance_after,'occurredAt',e.occurred_at,'synthetic',true);
$$;
revoke all on function private.farmi_native_debt_trial_view(private.farmi_native_debt_trial_payments) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.debt_trial_payment(p_digest text,p_kind text,p_id bigint,p_synthetic boolean,p_operation uuid,p_revision text,p_amount numeric,p_method text,p_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb;actor uuid;own jsonb;accounts jsonb;docs jsonb;tx jsonb;account jsonb;linked jsonb;projection jsonb;history jsonb;field_name text;doc_field text;id_field text;tx_kind text;
source_rev text;rev text;initial_balance numeric;simulated_paid numeric;current_balance numeric;entries bigint;prior private.farmi_native_debt_trial_payments%rowtype;e private.farmi_native_debt_trial_payments%rowtype;ref_text text:=btrim(p_reference);recorded numeric;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_synthetic is distinct from true or p_kind is null or p_kind not in ('receivable','payable') or p_id is null or p_id<1 or p_id>9007199254740991 then return '{"invalid":true}';end if;
 if p_operation is null then
  if p_revision is not null or p_amount is not null or p_method is not null or p_reference is not null then return '{"invalid":true}';end if;
 elsif p_revision is null or p_revision !~ '^[0-9a-f]{64}$' or p_amount is null or p_amount<=0 or p_amount>1000000 or p_amount<>round(p_amount,2) or p_method is null or p_method not in ('Efectivo','Transferencia') or ref_text is null or char_length(ref_text)>100 or ref_text ~ '[[:cntrl:]]' or (p_method='Transferencia' and char_length(ref_text)<3) then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('farmi-native-debt-trial:'||actor::text,0));
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' or u->>'id' is distinct from actor::text then return '{"denied":true}';end if;
 -- An exact replay returns the immutable receipt even if the source changed later.
 if p_operation is not null then
  select * into prior from private.farmi_native_debt_trial_payments where owner_id=actor and operation_id=p_operation;
  if found then
   if prior.kind is distinct from p_kind or prior.account_id is distinct from p_id or prior.request_revision is distinct from p_revision or prior.amount is distinct from p_amount or prior.method is distinct from p_method or prior.reference is distinct from ref_text then return '{"duplicateConflict":true}';end if;
   return jsonb_build_object('mode','synthetic-debt-only','realPaymentsEnabled',false,'cashAffected',false,'duplicate',true,'payment',private.farmi_native_debt_trial_view(prior));
  end if;
 end if;
 field_name:=case when p_kind='receivable' then 'receivables' else 'payables' end;
 doc_field:=case when p_kind='receivable' then 'sales' else 'purchases' end;
 id_field:=case when p_kind='receivable' then 'saleId' else 'purchaseId' end;
 tx_kind:=case when p_kind='receivable' then 'Cobro' else 'Pago proveedor' end;
 select state into own from public.erp_state where user_id=actor for share;
 own:=coalesce(own,'{}');accounts:=coalesce(own->field_name,'[]');docs:=coalesce(own->doc_field,'[]');tx:=coalesce(own->'paymentTransactions','[]');
 if jsonb_typeof(accounts) is distinct from 'array' or jsonb_typeof(docs) is distinct from 'array' or jsonb_typeof(tx) is distinct from 'array' then return '{"review":true}';end if;
 if (select count(*) from jsonb_array_elements(accounts) a where a->'id'=to_jsonb(p_id))=0 then return '{"missing":true}';end if;
 if (select count(*) from jsonb_array_elements(accounts) a where a->'id'=to_jsonb(p_id))<>1 then return '{"review":true}';end if;
 select a into account from jsonb_array_elements(accounts) a where a->'id'=to_jsonb(p_id);
 if account->id_field is null or (select count(*) from jsonb_array_elements(docs) a where a->'id'=account->id_field)<>1 then return '{"review":true}';end if;
 select a into linked from jsonb_array_elements(docs) a where a->'id'=account->id_field;
 if lower(coalesce(account->>'status','')) in ('anulada','anulado','cancelada','cancelado') or lower(coalesce(linked->>'status','')) in ('anulada','anulado','cancelada','cancelado') then return '{"review":true}';end if;
 projection:=private.farmi_native_debt_record(account,p_kind,(clock_timestamp() at time zone 'America/Tegucigalpa')::date);
 initial_balance:=(projection->>'balance')::numeric;
 if (projection->>'excess')::numeric>0 then return '{"review":true}';end if;
 select coalesce(jsonb_agg(x order by ord),'[]'::jsonb) into history from jsonb_array_elements(tx) with ordinality t(x,ord)
 where x->'accountId'=to_jsonb(p_id) and (x->>'type'=tx_kind or (p_kind='receivable' and x->>'type' in ('Nota de crédito','Nota de débito')));
 if exists(select 1 from jsonb_array_elements(history) x where x->>'party' is distinct from projection->>'party') then return '{"review":true}';end if;
 select coalesce(sum(private.farmi_native_finance_amount(x->'amount')) filter(where x->>'type'=tx_kind),0) into recorded from jsonb_array_elements(history) x;
 if recorded is distinct from (projection->>'paid')::numeric then return '{"review":true}';end if;
 source_rev:=encode(sha256(convert_to(jsonb_build_array(account,linked,history)::text,'UTF8')),'hex');
 if exists(select 1 from private.farmi_native_debt_trial_payments where owner_id=actor and kind=p_kind and account_id=p_id and source_revision<>source_rev) then return '{"sourceChanged":true}';end if;
 select coalesce(sum(amount),0),count(*) into simulated_paid,entries from private.farmi_native_debt_trial_payments where owner_id=actor and kind=p_kind and account_id=p_id;
 current_balance:=initial_balance-simulated_paid;
 if current_balance<0 then return '{"review":true}';end if;
 rev:=encode(sha256(convert_to(jsonb_build_array(source_rev,simulated_paid,entries)::text,'UTF8')),'hex');
 if p_operation is null then
  return jsonb_build_object('mode','synthetic-debt-only','realPaymentsEnabled',false,'cashAffected',false,'kind',p_kind,'accountId',p_id,'sourceBalance',initial_balance,'simulatedPaid',simulated_paid,'balance',current_balance,'revision',rev,'paymentCount',entries);
 end if;
 if rev is distinct from p_revision then return '{"conflict":true}';end if;
 if p_amount>current_balance then return '{"exceedsBalance":true}';end if;
 insert into private.farmi_native_debt_trial_payments(owner_id,kind,account_id,operation_id,source_revision,request_revision,amount,method,reference,balance_before,balance_after)
 values(actor,p_kind,p_id,p_operation,source_rev,p_revision,p_amount,p_method,ref_text,current_balance,current_balance-p_amount) returning * into e;
 return jsonb_build_object('mode','synthetic-debt-only','realPaymentsEnabled',false,'cashAffected',false,'duplicate',false,'payment',private.farmi_native_debt_trial_view(e));
end $$;
revoke all on function farmi_native_auth.debt_trial_payment(text,text,bigint,boolean,uuid,text,numeric,text,text) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.debt_trial_payment(text,text,bigint,boolean,uuid,text,numeric,text,text) to farmi_native_auth_gateway;
