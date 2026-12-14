-- Atomic opt-in cash-linked synthetic debt payment. Legacy simulations remain independent.
create table private.farmi_native_debt_cash_links(
 payment_id bigint primary key references private.farmi_native_debt_trial_payments(id),
 cash_entry_id bigint not null unique references private.farmi_native_cash_entries(id),
 shift_id uuid not null references private.farmi_native_cash_shifts(id),
 requested_shift_revision uuid not null
);
alter table private.farmi_native_debt_cash_links enable row level security;
revoke all on private.farmi_native_debt_cash_links from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.debt_trial_cash_pay(p_digest text,p_kind text,p_id bigint,p_synthetic boolean,p_operation uuid,p_revision text,p_amount numeric,p_reference text,p_shift uuid,p_shift_revision uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb;actor uuid;prior private.farmi_native_debt_trial_payments%rowtype;l private.farmi_native_debt_cash_links%rowtype;s private.farmi_native_cash_shifts%rowtype;e private.farmi_native_cash_entries%rowtype;
 debt jsonb;cash jsonb;cash_kind text;concept text;balance numeric;v_payment_id bigint;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_synthetic is distinct from true or p_kind is null or p_kind not in ('receivable','payable') or p_id is null or p_id<1 or p_id>9007199254740991 or p_operation is null or p_shift is null or p_shift_revision is null or p_revision is null or p_revision !~ '^[0-9a-f]{64}$' or p_amount is null or p_amount<=0 or p_amount>1000000 or p_amount<>round(p_amount,2) or p_reference is null or char_length(btrim(p_reference))>100 or btrim(p_reference) ~ '[[:cntrl:]]' then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 -- All linked writers lock debt first, then cash. Standalone writers take only their own lock.
 perform pg_advisory_xact_lock(hashtextextended('farmi-native-debt-trial:'||actor::text,0));
 perform pg_advisory_xact_lock(hashtextextended('farmi-native-cash:'||actor::text,0));
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' or u->>'id' is distinct from actor::text then return '{"denied":true}';end if;
 cash_kind:=case when p_kind='receivable' then 'income' else 'expense' end;
 concept:=case when p_kind='receivable' then 'Cobro ficticio CxC #' else 'Pago ficticio CxP #' end||p_id::text;
 select * into prior from private.farmi_native_debt_trial_payments where owner_id=actor and operation_id=p_operation;
 if found then
  select * into l from private.farmi_native_debt_cash_links where payment_id=prior.id;
  if not found or l.shift_id is distinct from p_shift or l.requested_shift_revision is distinct from p_shift_revision then return '{"duplicateConflict":true}';end if;
  debt:=farmi_native_auth.debt_trial_payment(p_digest,p_kind,p_id,true,p_operation,p_revision,p_amount,'Efectivo',p_reference);
  if debt->'duplicate' is distinct from 'true'::jsonb then return debt;end if;
  select ce.* into e from private.farmi_native_cash_entries ce join private.farmi_native_cash_shifts sh on sh.id=ce.shift_id where ce.id=l.cash_entry_id and ce.shift_id=l.shift_id and sh.owner_id=actor;
  if not found or e.operation_id is distinct from p_operation or e.kind is distinct from cash_kind or e.amount is distinct from p_amount or e.concept is distinct from concept then raise exception 'Linked cash audit mismatch';end if;
  return jsonb_build_object('mode','synthetic-debt-cash','realPaymentsEnabled',false,'pilotCashAffected',true,'duplicate',true,'payment',debt->'payment','shiftId',l.shift_id,'cashEntry',private.farmi_native_cash_entry_view(e));
 end if;
 select * into s from private.farmi_native_cash_shifts where id=p_shift and owner_id=actor for update;
 if not found then return '{"missingShift":true}';end if;
 if s.closed_at is not null then return '{"closed":true}';end if;
 if s.revision is distinct from p_shift_revision then return '{"cashConflict":true}';end if;
 if exists(select 1 from private.farmi_native_cash_entries where shift_id=s.id and operation_id=p_operation) then return '{"duplicateConflict":true}';end if;
 balance:=(private.farmi_native_cash_totals(s.id,s.opening_amount)->>'balance')::numeric+case when cash_kind='income' then p_amount else -p_amount end;
 if balance<0 then return '{"insufficient":true}';end if;
 if balance>1000000 then return '{"limitExceeded":true}';end if;
 debt:=farmi_native_auth.debt_trial_payment(p_digest,p_kind,p_id,true,p_operation,p_revision,p_amount,'Efectivo',p_reference);
 if debt->'duplicate' is distinct from 'false'::jsonb then return debt;end if;
 v_payment_id:=(debt#>>'{payment,id}')::bigint;
 cash:=farmi_native_auth.cash_entry_add(p_digest,p_shift,p_shift_revision,p_operation,cash_kind,p_amount,concept);
 -- Any unexpected cash rejection raises, rolling back the preceding debt insert as well.
 if cash->'duplicate' is distinct from 'false'::jsonb or cash#>'{entry,balanceAfter}' is distinct from to_jsonb(balance) or cash#>'{entry,amount}' is distinct from to_jsonb(p_amount) then raise exception 'Atomic debt cash write rejected';end if;
 insert into private.farmi_native_debt_cash_links(payment_id,cash_entry_id,shift_id,requested_shift_revision)
 values(v_payment_id,(cash#>>'{entry,id}')::bigint,p_shift,p_shift_revision);
 return jsonb_build_object('mode','synthetic-debt-cash','realPaymentsEnabled',false,'pilotCashAffected',true,'duplicate',false,'payment',debt->'payment','shiftId',p_shift,'cashEntry',cash->'entry');
end $$;
revoke all on function farmi_native_auth.debt_trial_cash_pay(text,text,bigint,boolean,uuid,text,numeric,text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.debt_trial_cash_pay(text,text,bigint,boolean,uuid,text,numeric,text,uuid,uuid) to farmi_native_auth_gateway;
