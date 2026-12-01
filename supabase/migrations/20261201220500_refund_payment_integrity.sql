-- A subsequent refund payment is one immutable movement in the same personal workspace.
-- No bank API is invoked; reference identifies an externally completed payment.
create or replace function private.farmi_guard_refund_payment()
returns trigger language plpgsql security invoker set search_path='' as $$
declare prior jsonb:='{}'; next_state jsonb:=NEW.state; old_rows jsonb; new_rows jsonb; m jsonb; obligation jsonb; n int; amount numeric; outstanding numeric; paid numeric; ref text; method text; d date;
begin
 if TG_OP='UPDATE' then prior:=coalesce(OLD.state,'{}');end if;
 old_rows:=coalesce(prior->'cashMovements','[]');new_rows:=coalesce(next_state->'cashMovements','[]');
 if old_rows is not distinct from new_rows then return NEW;end if;
 if jsonb_typeof(old_rows) is distinct from 'array' or jsonb_typeof(new_rows) is distinct from 'array' then raise exception 'Invalid refund movement history' using errcode='22023';end if;
 select count(*) into n from jsonb_array_elements(new_rows) x where not old_rows @> jsonb_build_array(x) and (x ?| array['refundAdjustmentId','refundPaymentMethod','refundReference'] or x->>'category'='Reembolsos a clientes');
 if n=0 then return NEW;end if;
 if not private.farmi_has_module(private.farmi_current_erp_access(),array['finanzas']) then raise exception 'Finance permission required for refund payment' using errcode='42501';end if;
 if n<>1 or jsonb_array_length(new_rows)<>jsonb_array_length(old_rows)+1 or exists(select 1 from jsonb_array_elements(old_rows) x where not new_rows @> jsonb_build_array(x)) or (next_state-'cashMovements') is distinct from (prior-'cashMovements') then raise exception 'Refund payment must be isolated and append only' using errcode='22023';end if;
 select x into m from jsonb_array_elements(new_rows) x where not old_rows @> jsonb_build_array(x);
 if jsonb_typeof(m->'refundAdjustmentId') is distinct from 'number' or jsonb_typeof(m->'refundReference') is distinct from 'string' or jsonb_typeof(m->'refundPaymentMethod') is distinct from 'string' or jsonb_typeof(m->'amount') is distinct from 'number' or m->>'type' is distinct from 'Salida' then raise exception 'Invalid refund payment' using errcode='22023';end if;
 ref:=btrim(m->>'refundReference');method:=m->>'refundPaymentMethod';amount:=(m->>'amount')::numeric;
 if ref='' or char_length(ref)>120 or amount<=0 or amount<>round(amount,2) or method not in ('Efectivo','Transferencia') or m->>'category' is distinct from (case when method='Efectivo' then 'Reembolsos a clientes' else 'Banco' end) then raise exception 'Invalid refund payment details' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(old_rows) x where lower(btrim(x->>'refundReference'))=lower(ref)) then raise exception 'Duplicate refund payment reference' using errcode='23505';end if;
 select count(*) into n from jsonb_array_elements(coalesce(prior->'saleAdjustments','[]')) x where x->'id'=m->'refundAdjustmentId';
 if n<>1 then raise exception 'Refund obligation not found' using errcode='22023';end if;
 select x into obligation from jsonb_array_elements(prior->'saleAdjustments') x where x->'id'=m->'refundAdjustmentId';
 if jsonb_typeof(obligation->'refundPending') is distinct from 'number' or (obligation->>'refundPending')::numeric<=0 then raise exception 'No confirmed refund obligation' using errcode='22023';end if;
 select coalesce(sum((x->>'amount')::numeric),0) into paid from jsonb_array_elements(old_rows) x where x->'refundAdjustmentId'=m->'refundAdjustmentId';
 outstanding:=(obligation->>'refundPending')::numeric-paid;
 if amount>outstanding then raise exception 'Refund payment exceeds outstanding balance' using errcode='22023';end if;
 d:=private.farmi_cash_day(m->>'date');
 if d is null or d is distinct from (clock_timestamp() at time zone 'America/Tegucigalpa')::date or d<private.farmi_cash_day(obligation->>'date') then raise exception 'Refund payment requires current business day' using errcode='22023';end if;
 if method='Efectivo' and exists(select 1 from jsonb_array_elements(coalesce(prior->'cashClosures','[]')) c where private.farmi_cash_day(c->>'date')=d) then raise exception 'Cash drawer already closed' using errcode='42501';end if;
 return NEW;
end $$;
revoke all on function private.farmi_guard_refund_payment() from public,anon,authenticated;
create trigger farmi_guard_refund_payment before insert or update of state on public.erp_state for each row execute function private.farmi_guard_refund_payment();
