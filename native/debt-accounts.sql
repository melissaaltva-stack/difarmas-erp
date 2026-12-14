-- Read-only debt projection; no collection, payment or credit issuance.
create function private.farmi_native_debt_record(p_account jsonb,p_kind text,p_today date)
returns jsonb language plpgsql stable set search_path='' as $$
declare total numeric;paid numeric;credit numeric:=0;debit numeric:=0;raw_balance numeric;balance numeric;due date;party text;account_id numeric;doc_id numeric;
begin
 total:=private.farmi_native_finance_amount(p_account->'total');paid:=private.farmi_native_finance_amount(p_account->'paid');
 if p_kind='receivable' then
  credit:=private.farmi_native_finance_amount(coalesce(p_account->'creditNotes','0'));debit:=private.farmi_native_finance_amount(coalesce(p_account->'debitNotes','0'));
 end if;
 if jsonb_typeof(p_account->'id') is distinct from 'number' then raise exception 'Invalid debt identifier';end if;
 account_id:=(p_account->>'id')::numeric;
 if account_id<1 or account_id<>trunc(account_id) or account_id>9007199254740991 then raise exception 'Invalid debt identifier';end if;
 doc_id:=(p_account->>(case when p_kind='receivable' then 'saleId' else 'purchaseId' end))::numeric;
 if doc_id is not null and (doc_id<1 or doc_id<>trunc(doc_id) or doc_id>9007199254740991) then raise exception 'Invalid debt document';end if;
 party:=p_account->>(case when p_kind='receivable' then 'customer' else 'supplier' end);
 if nullif(btrim(party),'') is null then raise exception 'Missing debt party';end if;
 if nullif(btrim(p_account->>'dueDate'),'') is not null then due:=private.farmi_native_finance_day(p_account->>'dueDate');end if;
 raw_balance:=total+debit-paid-credit;balance:=greatest(0,raw_balance);
 return jsonb_build_object('id',account_id,'party',party,'documentId',doc_id,'total',total,'paid',paid,'creditNotes',credit,'debitNotes',debit,'balance',balance,'excess',greatest(0,-raw_balance),'dueDate',due,'status',case when raw_balance<0 then 'review' when balance=0 then 'settled' when due is null then 'undated' when due<p_today then 'overdue' else 'pending' end);
end $$;
revoke all on function private.farmi_native_debt_record(jsonb,text,date) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.debt_accounts(p_digest text,p_kind text,p_query text,p_status text,p_offset integer,p_id bigint,p_history_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb;own jsonb;accounts jsonb;documents jsonb;tx jsonb;field_name text;doc_field text;tx_kind text;result jsonb;selected jsonb;matches bigint;today date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_kind is null or p_kind not in ('receivable','payable') or p_query is null or char_length(p_query)>100 or p_status is null or p_status not in ('all','pending','overdue','settled','undated','review') or p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 or p_history_offset is null or p_history_offset<0 or p_history_offset>1000000 or p_history_offset%50<>0 or (p_id is not null and (p_id<1 or p_id>9007199254740991)) then return '{"invalid":true}';end if;
 field_name:=case when p_kind='receivable' then 'receivables' else 'payables' end;doc_field:=case when p_kind='receivable' then 'sales' else 'purchases' end;tx_kind:=case when p_kind='receivable' then 'Cobro' else 'Pago proveedor' end;
 select state into own from public.erp_state where user_id=(u->>'id')::uuid;own:=coalesce(own,'{}');accounts:=coalesce(own->field_name,'[]');documents:=coalesce(own->doc_field,'[]');tx:=coalesce(own->'paymentTransactions','[]');
 if jsonb_typeof(accounts) is distinct from 'array' or jsonb_typeof(documents) is distinct from 'array' or jsonb_typeof(tx) is distinct from 'array' then raise exception 'Debt data unavailable';end if;
 if exists(select 1 from jsonb_array_elements(accounts) a group by a->'id' having count(*)>1) then raise exception 'Duplicate debt account';end if;
 if p_id is not null then
  select private.farmi_native_debt_record(a,p_kind,today)||jsonb_build_object('documentNumber',coalesce(doc.d->>'invoiceNumber',a->>'invoiceNumber'),'documentLinked',doc.d is not null) into selected
  from jsonb_array_elements(accounts) a left join lateral (select d from jsonb_array_elements(documents) d where d->'id'=a->(case when p_kind='receivable' then 'saleId' else 'purchaseId' end) limit 1) doc on true where a->'id'=to_jsonb(p_id);
  if selected is null then return '{"missing":true}';end if;
  with history as materialized (
   select x,ord,private.farmi_native_finance_amount(x->'amount') amount from jsonb_array_elements(tx) with ordinality t(x,ord)
   where x->'accountId'=to_jsonb(p_id) and (x->>'type'=tx_kind or (p_kind='receivable' and x->>'type' in ('Nota de crédito','Nota de débito')))
  ), page as (select * from history order by ord desc offset p_history_offset limit 50)
  select jsonb_build_object('mode','recorded-debt-read-only','kind',p_kind,'asOf',today,'account',selected,'historyOffset',p_history_offset,'historyTotal',(select count(*) from history),'history',coalesce((select jsonb_agg(jsonb_build_object('id',x->'id','type',x->>'type','amount',amount,'date',x->>'date','paymentMethod',x->>'paymentMethod','reference',x->>'reference','partyMatches',x->>'party'=selected->>'party') order by ord desc) from page),'[]'::jsonb),'recordedPayments',coalesce((select sum(amount) from history where x->>'type'=tx_kind),0),'paymentHistoryMatches',coalesce((select sum(amount) from history where x->>'type'=tx_kind),0)=(selected->>'paid')::numeric,'writesEnabled',false) into result;
  return result;
 end if;
 with projected as materialized (
  select private.farmi_native_debt_record(a,p_kind,today)||jsonb_build_object('documentNumber',coalesce(doc.d->>'invoiceNumber',a->>'invoiceNumber'),'documentLinked',doc.d is not null) item
  from jsonb_array_elements(accounts) a left join lateral (select d from jsonb_array_elements(documents) d where d->'id'=a->(case when p_kind='receivable' then 'saleId' else 'purchaseId' end) limit 1) doc on true
 ), filtered as (
  select item from projected where (p_status='all' or item->>'status'=p_status) and (strpos(lower(item->>'party'),lower(p_query))>0 or strpos(lower(coalesce(item->>'documentNumber','')),lower(p_query))>0)
 ), page as (select item from filtered order by (item->>'id')::numeric desc offset p_offset limit 50)
 select jsonb_build_object('mode','recorded-debt-read-only','kind',p_kind,'asOf',today,'offset',p_offset,'total',(select count(*) from filtered),'summary',(select jsonb_build_object('outstanding',coalesce(sum((item->>'balance')::numeric),0),'overdue',coalesce(sum((item->>'balance')::numeric) filter(where item->>'status'='overdue'),0),'reviewCount',count(*) filter(where item->>'status'='review')) from filtered),'records',coalesce((select jsonb_agg(item order by (item->>'id')::numeric desc) from page),'[]'::jsonb),'writesEnabled',false) into result;
 return result;
end $$;
revoke all on function farmi_native_auth.debt_accounts(text,text,text,text,integer,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.debt_accounts(text,text,text,text,integer,bigint,integer) to farmi_native_auth_gateway;
