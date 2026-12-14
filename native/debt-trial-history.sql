-- Read-only immutable trial history. Never modifies original accounts or cash.
create function farmi_native_auth.debt_trial_history(p_digest text,p_kind text,p_id bigint,p_offset integer,p_payment bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb;actor uuid;records jsonb;total bigint;paid numeric;e private.farmi_native_debt_trial_payments%rowtype;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_kind is null or p_kind not in ('receivable','payable') or p_id is null or p_id<1 or p_id>9007199254740991 or p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 or (p_payment is not null and (p_payment<1 or p_payment>9007199254740991)) then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 if p_payment is not null then
  select * into e from private.farmi_native_debt_trial_payments where owner_id=actor and kind=p_kind and account_id=p_id and id=p_payment;
  if not found then return '{"missing":true}';end if;
  return jsonb_build_object('mode','synthetic-debt-history','realPaymentsEnabled',false,'writesEnabled',false,'kind',p_kind,'accountId',p_id,'payment',private.farmi_native_debt_trial_view(e));
 end if;
 select count(*),coalesce(sum(amount),0) into total,paid from private.farmi_native_debt_trial_payments where owner_id=actor and kind=p_kind and account_id=p_id;
 select coalesce(jsonb_agg(private.farmi_native_debt_trial_view(x) order by x.id desc),'[]'::jsonb) into records from (select * from private.farmi_native_debt_trial_payments where owner_id=actor and kind=p_kind and account_id=p_id order by id desc offset p_offset limit 50) x;
 return jsonb_build_object('mode','synthetic-debt-history','realPaymentsEnabled',false,'writesEnabled',false,'kind',p_kind,'accountId',p_id,'offset',p_offset,'total',total,'simulatedPaid',paid,'records',records);
end $$;
revoke all on function farmi_native_auth.debt_trial_history(text,text,bigint,integer,bigint) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.debt_trial_history(text,text,bigint,integer,bigint) to farmi_native_auth_gateway;
