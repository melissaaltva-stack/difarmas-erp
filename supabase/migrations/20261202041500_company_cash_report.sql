-- Read-only daily cash reconciliation from confirmed workspace snapshots.
-- Never infer historical cash from accumulated debt payments without a dated ledger.
create or replace function private.farmi_cash_report_money(v jsonb,p_nonnegative boolean default true)
returns numeric language plpgsql immutable set search_path='' as $$
declare n numeric;
begin
 if jsonb_typeof(v) is distinct from 'number' then raise exception 'Missing or invalid amount' using errcode='22023';end if;
 n:=(v#>>'{}')::numeric;
 if (p_nonnegative and n<0) or n<>round(n,2) or abs(n)*100>9007199254740991 then raise exception 'Invalid money precision or range' using errcode='22023';end if;
 return n;
end $$;
revoke all on function private.farmi_cash_report_money(jsonb,boolean) from public,anon,authenticated,service_role;

create or replace function private.farmi_cash_report_row(p_state jsonb,p_day date)
returns jsonb language plpgsql stable set search_path='' as $$
declare
 k text; arr jsonb; x jsonb; t jsonb; day_value date; kind text; method text; a numeric; recorded numeric; paid numeric; opening numeric; counted numeric; saved_expected numeric; saved_difference numeric; expected numeric;
 sales numeric:=0; collections numeric:=0; expenses numeric:=0; purchases numeric:=0; supplier_payments numeric:=0; movement_in numeric:=0; movement_out numeric:=0; external_cash numeric:=0;
 n_open integer:=0; n_close integer:=0; active_records integer:=0; close_row jsonb; issues text[]:=array[]::text[]; status text;
begin
 if jsonb_typeof(p_state) is distinct from 'object' or p_day is null or not isfinite(p_day) then raise exception 'Invalid reconciliation input' using errcode='22023';end if;
 -- Fail closed per workspace if malformed historical records can affect the selected day.
 foreach k in array array['cashOpenings','cashClosures','sales','expenses','purchases','cashMovements','paymentTransactions','receivables','payables'] loop
  arr:=coalesce(p_state->k,'[]');
  if jsonb_typeof(arr) is distinct from 'array' or exists(select 1 from jsonb_array_elements(arr) e where jsonb_typeof(e) is distinct from 'object') then raise exception 'Invalid ledger array' using errcode='22023';end if;
  if k='cashOpenings' then
   if exists(select 1 from jsonb_array_elements(arr) e group by e->>'date' having count(*)>1) then raise exception 'Duplicate opening' using errcode='22023';end if;
  elsif exists(select 1 from jsonb_array_elements(arr) e group by e->>'id' having count(*)>1) then raise exception 'Duplicate ledger identifier' using errcode='22023';end if;
 end loop;
 foreach k in array array['cashOpenings','cashClosures','sales','expenses','purchases','cashMovements','paymentTransactions'] loop
  for x in select value from jsonb_array_elements(coalesce(p_state->k,'[]')) loop
   -- Non-cash notes are not payment receipts.
   if k='paymentTransactions' and x->>'type' not in ('Cobro','Pago proveedor') then continue;end if;
   day_value:=private.farmi_audit_day(x->>'date');
   if day_value is null then raise exception 'Undated cash-related record' using errcode='22023';end if;
   if day_value<>p_day then continue;end if;
   if k='cashOpenings' then
    n_open:=n_open+1; opening:=private.farmi_cash_report_money(x->'amount');
   elsif k='cashClosures' then
    n_close:=n_close+1;close_row:=x;
   elsif k='sales' or k='purchases' or k='expenses' then
    method:=case when k='sales' then x->>'payment' else x->>'paymentMethod' end;
    if k='expenses' and method is null then issues:=array_append(issues,'legacy_payment_method');end if;
    if method is null and k<>'expenses' then issues:=array_append(issues,'legacy_payment_method');end if;
    if method is null or method not in ('Efectivo','Transferencia','Crédito') then
     if method is not null then issues:=array_append(issues,'unknown_payment_method');end if;
    elsif method='Efectivo' then
     a:=private.farmi_cash_report_money(case when k='expenses' then x->'amount' else x->'total' end);
     active_records:=active_records+1;
     if k='sales' then sales:=sales+a;elsif k='purchases' then purchases:=purchases+a;else expenses:=expenses+a;end if;
    end if;
   elsif k='cashMovements' then
    a:=private.farmi_cash_report_money(x->'amount');
    if a<=0 or nullif(btrim(x->>'category'),'') is null or coalesce(x->>'type','') not in ('Entrada','Salida') then raise exception 'Invalid cash movement' using errcode='22023';end if;
    if x->>'category'='Banco' then continue;end if;
    active_records:=active_records+1;
    if x->>'type'='Entrada' then movement_in:=movement_in+a;
     if x->>'category'='Cobros de otras cuentas' then
      if nullif(x->>'companyCashRequestId','') is null then raise exception 'Unlinked receiving cash' using errcode='22023';end if;
      external_cash:=external_cash+a;
     end if;
    else movement_out:=movement_out+a;end if;
   else
    kind:=x->>'type'; method:=x->>'paymentMethod';
    a:=private.farmi_cash_report_money(x->'amount');
    if a<=0 or coalesce(kind,'') not in ('Cobro','Pago proveedor') then raise exception 'Invalid payment' using errcode='22023';end if;
    if (select count(*) from jsonb_array_elements(coalesce(p_state->(case when kind='Cobro' then 'receivables' else 'payables' end),'[]')) d where d->'id'=x->'accountId')<>1 then raise exception 'Unlinked payment' using errcode='22023';end if;
    if method is null then issues:=array_append(issues,'legacy_payment_method');
    elsif method not in ('Efectivo','Transferencia') then issues:=array_append(issues,'unknown_payment_method');
    elsif method='Efectivo' then
     if x?'cashCollectorId' or x?'companyCashRequestId' then
      if kind<>'Cobro' or nullif(x->>'cashCollectorId','') is null or nullif(x->>'companyCashRequestId','') is null then raise exception 'Invalid cross-account payment attribution' using errcode='22023';end if;
      -- Cash is counted exclusively by the paired movement in the receiving workspace.
      continue;
     end if;
     active_records:=active_records+1;
     if kind='Cobro' then collections:=collections+a;else supplier_payments:=supplier_payments+a;end if;
    end if;
   end if;
  end loop;
 end loop;
 -- A legacy accumulated payment without an individual record has no reliable cash/date attribution.
 foreach k in array array['receivables','payables'] loop
  kind:=case when k='receivables' then 'Cobro' else 'Pago proveedor' end;
  for x in select value from jsonb_array_elements(coalesce(p_state->k,'[]')) loop
   paid:=private.farmi_cash_report_money(x->'paid');recorded:=0;
   for t in select value from jsonb_array_elements(coalesce(p_state->'paymentTransactions','[]')) where value->>'type'=kind and value->'accountId'=x->'id' loop
    a:=private.farmi_cash_report_money(t->'amount');if a<=0 then raise exception 'Invalid recorded payment' using errcode='22023';end if;recorded:=recorded+a;
   end loop;
   if paid<>recorded then issues:=array_append(issues,'unreconciled_payment_history');end if;
  end loop;
 end loop;
 if n_open>1 or n_close>1 then raise exception 'Ambiguous daily cash records' using errcode='22023';end if;
 if n_open=0 and (n_close>0 or active_records>0) then issues:=array_append(issues,'missing_opening');end if;
 if n_open=1 and cardinality(issues)=0 then expected:=opening+sales+collections+movement_in-expenses-purchases-supplier_payments-movement_out;end if;
 if n_close=1 then
  counted:=private.farmi_cash_report_money(close_row->'counted');
  saved_expected:=private.farmi_cash_report_money(close_row->'expected',false);
  saved_difference:=private.farmi_cash_report_money(close_row->'difference',false);
  if saved_difference<>counted-saved_expected then issues:=array_append(issues,'invalid_saved_difference');end if;
  if expected is not null and (private.farmi_cash_report_money(close_row->'opening')<>opening or private.farmi_cash_report_money(close_row->'cashSales')<>sales or private.farmi_cash_report_money(close_row->'collections')<>collections or private.farmi_cash_report_money(close_row->'expenses')<>expenses or private.farmi_cash_report_money(close_row->'supplierPayments')<>supplier_payments or private.farmi_cash_report_money(close_row->'purchasesCash')<>purchases or saved_expected<>expected) then issues:=array_append(issues,'closure_ledger_mismatch');end if;
 end if;
 status:=case when cardinality(issues)>0 then 'review' when n_close=1 then 'closed' when n_open=1 then 'open' else 'no_activity' end;
 return jsonb_build_object('status',status,'issues',(select coalesce(jsonb_agg(distinct i),'[]'::jsonb) from unnest(issues) i),'opening',opening,'expected',expected,'counted',counted,'savedExpected',saved_expected,'savedDifference',saved_difference,'difference',case when status='closed' then counted-expected else null end,'components',jsonb_build_object('sales',sales,'collections',collections,'expenses',expenses,'purchases',purchases,'supplierPayments',supplier_payments,'movementIn',movement_in,'movementOut',movement_out,'externalCash',external_cash));
exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
 return jsonb_build_object('status','review','issues',jsonb_build_array('invalid_ledger'),'opening',null,'expected',null,'counted',null,'savedExpected',null,'savedDifference',null,'difference',null,'components',null);
end $$;
revoke all on function private.farmi_cash_report_row(jsonb,date) from public,anon,authenticated,service_role;

create or replace function public.farmi_company_cash_report(p_day text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare meta jsonb; d date; result jsonb;
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Administrador' and (meta->>'farmi_role' not in ('Supervisor','Finanzas') or not private.farmi_has_module(meta,array['finanzas']) or not private.farmi_has_module(meta,array['reportes'])) then raise exception 'Company cash reporting permission required' using errcode='42501';end if;
 if p_day is null or p_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid report day' using errcode='22023';end if;
 d:=private.farmi_audit_day(p_day);
 if d is null or d>(now() at time zone 'America/Tegucigalpa')::date then raise exception 'Invalid or future report day' using errcode='22023';end if;
 with rows as (
  select w.user_id,private.farmi_cash_report_row(w.state,d)||jsonb_build_object('ownerId',w.user_id,'ownerLabel',coalesce(u.email,w.user_id::text),'role',coalesce(u.raw_app_meta_data->>'farmi_role','Sin rol')) as row
  from public.erp_state w left join auth.users u on u.id=w.user_id
 ), totals as (
  select count(*) filter(where row->>'status'='closed') as closed_count,
   count(*) filter(where row->>'status'='open') as open_count,
   count(*) filter(where row->>'status'='review') as review_count,
   count(*) filter(where row->>'status'='no_activity') as inactive_count,
   coalesce(sum((row->>'expected')::numeric) filter(where row->>'status'='closed'),0) as closed_expected,
   coalesce(sum((row->>'counted')::numeric) filter(where row->>'status'='closed'),0) as closed_counted,
   coalesce(sum(greatest(0,-(row->>'difference')::numeric)) filter(where row->>'status'='closed'),0) as shortages,
   coalesce(sum(greatest(0,(row->>'difference')::numeric)) filter(where row->>'status'='closed'),0) as surpluses
  from rows
 )
 select jsonb_build_object('scope','company-cash','day',p_day,'rows',(select coalesce(jsonb_agg(row order by user_id),'[]'::jsonb) from rows),'totals',to_jsonb(totals)) into result from totals;
 return result;
end $$;
revoke all on function public.farmi_company_cash_report(text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_cash_report(text) to authenticated;
