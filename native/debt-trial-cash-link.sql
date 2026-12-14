-- Authorized read-only lookup of immutable cash linkage.
create function farmi_native_auth.debt_trial_cash_link(p_digest text,p_kind text,p_id bigint,p_payment bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb;actor uuid;p private.farmi_native_debt_trial_payments%rowtype;l private.farmi_native_debt_cash_links%rowtype;e private.farmi_native_cash_entries%rowtype;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_kind is null or p_kind not in ('receivable','payable') or p_id is null or p_id<1 or p_id>9007199254740991 or p_payment is null or p_payment<1 or p_payment>9007199254740991 then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 select * into p from private.farmi_native_debt_trial_payments where owner_id=actor and kind=p_kind and account_id=p_id and id=p_payment;
 if not found then return '{"missing":true}';end if;
 select * into l from private.farmi_native_debt_cash_links where payment_id=p.id;
 if not found then return jsonb_build_object('mode','synthetic-debt-cash-link','realPaymentsEnabled',false,'paymentId',p.id,'linked',false);end if;
 select ce.* into e from private.farmi_native_cash_entries ce join private.farmi_native_cash_shifts s on s.id=ce.shift_id where ce.id=l.cash_entry_id and s.id=l.shift_id and s.owner_id=actor;
 if not found or p.method is distinct from 'Efectivo' or e.operation_id is distinct from p.operation_id or e.amount is distinct from p.amount or e.kind is distinct from (case when p.kind='receivable' then 'income' else 'expense' end) then raise exception 'Linked cash audit mismatch';end if;
 return jsonb_build_object('mode','synthetic-debt-cash-link','realPaymentsEnabled',false,'paymentId',p.id,'linked',true,'shiftId',l.shift_id,'cashEntry',private.farmi_native_cash_entry_view(e));
end $$;
revoke all on function farmi_native_auth.debt_trial_cash_link(text,text,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.debt_trial_cash_link(text,text,bigint,bigint) to farmi_native_auth_gateway;
