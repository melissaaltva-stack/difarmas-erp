-- Finance projection: account scoped, read only. Sales are trial documents; purchases and
-- payables are recorded amounts, NOT settled cash, bank balances, net income or fiscal books.
create function private.farmi_native_finance_day(p_value text)
returns date language plpgsql stable set search_path='' as $$
begin
 if p_value is null then raise exception 'Missing finance date';end if;
 if p_value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return p_value::date;end if;
 if p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ]' then raise exception 'Invalid finance date';end if;
 if p_value !~ '(Z|[+-][0-9]{2}(:?[0-9]{2})?)$' then raise exception 'Missing finance time zone';end if;
 return (p_value::timestamptz at time zone 'America/Tegucigalpa')::date;
end $$;
create function private.farmi_native_finance_amount(p_value jsonb)
returns numeric language plpgsql immutable set search_path='' as $$
declare n numeric;
begin
 if jsonb_typeof(p_value) is distinct from 'number' then raise exception 'Invalid recorded finance amount';end if;
 n:=(p_value#>>'{}')::numeric;
 if n<0 or n>1000000000000 or n<>round(n,2) then raise exception 'Invalid recorded finance precision';end if;
 return n;
end $$;
revoke all on function private.farmi_native_finance_day(text),private.farmi_native_finance_amount(jsonb) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.finance_overview(p_digest text,p_start date,p_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own jsonb; result jsonb; today date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; key_name text;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end) or p_start>p_end or p_end>today or p_end-p_start>365 then return '{"invalid":true}';end if;
 select state into own from public.erp_state where user_id=(u->>'id')::uuid;own:=coalesce(own,'{}');
 foreach key_name in array array['sales','purchases','payables'] loop
  if jsonb_typeof(coalesce(own->key_name,'[]')) is distinct from 'array' then raise exception 'Finance records unavailable';end if;
 end loop;
 with sales as materialized (
  select private.farmi_native_finance_amount(s->'total') amount,private.farmi_native_finance_amount(coalesce(s->'taxTotal','0')) tax,s->>'payment' method
  from jsonb_array_elements(coalesce(own->'sales','[]')) s
  where s->'nativeTrial'='true'::jsonb and coalesce(s->>'status','') not in ('Anulada','Anulado','Cancelada','Cancelado','anulada','cancelada')
   and private.farmi_native_finance_day(s->>'date') between p_start and p_end
 ), purchases as materialized (
  select private.farmi_native_finance_amount(p->'total') amount,p->>'paymentMethod' method
  from jsonb_array_elements(coalesce(own->'purchases','[]')) p
  where coalesce(p->>'status','') not in ('Anulada','Anulado','Cancelada','Cancelado','anulada','cancelada')
   and private.farmi_native_finance_day(p->>'date') between p_start and p_end
 ), debts as materialized (
  select private.farmi_native_finance_amount(p->'total') amount,private.farmi_native_finance_amount(p->'paid') paid,
   private.farmi_native_finance_day(nullif(p->>'dueDate','')) due
  from jsonb_array_elements(coalesce(own->'payables','[]')) p
  where coalesce(p->>'status','') not in ('Anulada','Anulado','Cancelada','Cancelado','anulada','cancelada')
 )
 select jsonb_build_object('mode','recorded-pilot-overview','start',p_start,'end',p_end,'asOf',today,'currency','HNL','cashBalance',null,'cashReconciled',false,
 'salesTrial',(select jsonb_build_object('count',count(*),'total',coalesce(sum(amount),0),'tax',coalesce(sum(tax),0),'cash',coalesce(sum(amount) filter(where method='Efectivo'),0),'transfer',coalesce(sum(amount) filter(where method='Transferencia'),0),'other',coalesce(sum(amount) filter(where method is null or method not in ('Efectivo','Transferencia')),0)) from sales),
 'purchases',(select jsonb_build_object('count',count(*),'total',coalesce(sum(amount),0),'cashMethod',coalesce(sum(amount) filter(where method='Efectivo'),0),'transferMethod',coalesce(sum(amount) filter(where method='Transferencia'),0),'creditMethod',coalesce(sum(amount) filter(where method='Crédito'),0),'other',coalesce(sum(amount) filter(where method is null or method not in ('Efectivo','Transferencia','Crédito')),0)) from purchases),
 'payables',(select jsonb_build_object('openCount',count(*) filter(where amount>paid),'outstanding',coalesce(sum(greatest(amount-paid,0)),0),'overdue',coalesce(sum(greatest(amount-paid,0)) filter(where due<today),0),'overpaidCount',count(*) filter(where paid>amount),'basis','current-all-dates') from debts)) into result;
 return result;
end $$;
revoke all on function farmi_native_auth.finance_overview(text,date,date) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.finance_overview(text,date,date) to farmi_native_auth_gateway;
