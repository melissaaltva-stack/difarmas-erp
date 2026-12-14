-- Synthetic cash movements only; independent from ERP accounting and real payments.
create table private.farmi_native_cash_entries(
 id bigint generated always as identity primary key,
 shift_id uuid not null references private.farmi_native_cash_shifts(id),
 operation_id uuid not null,
 kind text not null check(kind in ('income','expense')),
 amount numeric(14,2) not null check(amount>0 and amount<=1000000),
 concept text not null check(char_length(concept) between 3 and 120),
 balance_after numeric(14,2) not null check(balance_after>=0 and balance_after<=1000000),
 occurred_at timestamptz not null default clock_timestamp(),
 unique(shift_id,operation_id)
);
alter table private.farmi_native_cash_entries enable row level security;
revoke all on private.farmi_native_cash_entries from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function private.farmi_native_cash_totals(p_shift uuid,p_opening numeric)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('income',coalesce(sum(amount) filter(where kind='income'),0),'expense',coalesce(sum(amount) filter(where kind='expense'),0),'balance',p_opening+coalesce(sum(case when kind='income' then amount else -amount end),0),'count',count(*))
 from private.farmi_native_cash_entries where shift_id=p_shift;
$$;
create function private.farmi_native_cash_entry_view(e private.farmi_native_cash_entries)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',e.id,'kind',e.kind,'amount',e.amount,'concept',e.concept,'balanceAfter',e.balance_after,'occurredAt',e.occurred_at);
$$;
revoke all on function private.farmi_native_cash_totals(uuid,numeric),private.farmi_native_cash_entry_view(private.farmi_native_cash_entries) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.cash_entries(p_digest text,p_shift uuid,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; s private.farmi_native_cash_shifts%rowtype; records jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_shift is null or p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 then return '{"invalid":true}';end if;
 select * into s from private.farmi_native_cash_shifts where id=p_shift and owner_id=(u->>'id')::uuid;
 if not found then return '{"missing":true}';end if;
 select coalesce(jsonb_agg(private.farmi_native_cash_entry_view(e) order by e.id desc),'[]'::jsonb) into records from (select * from private.farmi_native_cash_entries where shift_id=s.id order by id desc offset p_offset limit 50) e;
 return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'shift',private.farmi_native_cash_shift_view(s),'totals',private.farmi_native_cash_totals(s.id,s.opening_amount),'offset',p_offset,'records',records);
end $$;
create function farmi_native_auth.cash_entry_add(p_digest text,p_shift uuid,p_revision uuid,p_operation uuid,p_kind text,p_amount numeric,p_concept text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; actor uuid; s private.farmi_native_cash_shifts%rowtype; e private.farmi_native_cash_entries%rowtype; totals jsonb; balance numeric; concept_text text:=btrim(p_concept);
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_shift is null or p_revision is null or p_operation is null or p_kind is null or p_kind not in ('income','expense') or p_amount is null or p_amount<=0 or p_amount>1000000 or p_amount<>round(p_amount,2) or concept_text is null or char_length(concept_text) not between 3 and 120 or concept_text ~ '[[:cntrl:]]' then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('farmi-native-cash:'||actor::text,0));
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' or u->>'id' is distinct from actor::text then return '{"denied":true}';end if;
 select * into s from private.farmi_native_cash_shifts where id=p_shift and owner_id=actor for update;
 if not found then return '{"missing":true}';end if;
 select * into e from private.farmi_native_cash_entries where shift_id=s.id and operation_id=p_operation;
 if found then
  if e.kind is distinct from p_kind or e.amount is distinct from p_amount or e.concept is distinct from concept_text then return '{"duplicateConflict":true}';end if;
  return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'shift',private.farmi_native_cash_shift_view(s),'entry',private.farmi_native_cash_entry_view(e),'totals',private.farmi_native_cash_totals(s.id,s.opening_amount),'duplicate',true);
 end if;
 if s.closed_at is not null then return '{"closed":true}';end if;
 if s.revision is distinct from p_revision then return '{"conflict":true}';end if;
 totals:=private.farmi_native_cash_totals(s.id,s.opening_amount);
 balance:=(totals->>'balance')::numeric+case when p_kind='income' then p_amount else -p_amount end;
 if balance<0 then return '{"insufficient":true}';end if;
 if balance>1000000 then return '{"limitExceeded":true}';end if;
 insert into private.farmi_native_cash_entries(shift_id,operation_id,kind,amount,concept,balance_after) values(s.id,p_operation,p_kind,p_amount,concept_text,balance) returning * into e;
 update private.farmi_native_cash_shifts set revision=gen_random_uuid() where id=s.id returning * into s;
 return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'shift',private.farmi_native_cash_shift_view(s),'entry',private.farmi_native_cash_entry_view(e),'totals',private.farmi_native_cash_totals(s.id,s.opening_amount),'duplicate',false);
end $$;
revoke all on function farmi_native_auth.cash_entries(text,uuid,integer),farmi_native_auth.cash_entry_add(text,uuid,uuid,uuid,text,numeric,text) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.cash_entries(text,uuid,integer),farmi_native_auth.cash_entry_add(text,uuid,uuid,uuid,text,numeric,text) to farmi_native_auth_gateway;
