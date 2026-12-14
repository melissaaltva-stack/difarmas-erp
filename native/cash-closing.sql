-- Synthetic cash closing, independent from real money and ERP balances.
create table private.farmi_native_cash_closures(
 shift_id uuid primary key references private.farmi_native_cash_shifts(id),
 operation_id uuid not null,
 expected numeric(14,2) not null check(expected between 0 and 1000000),
 counted numeric(14,2) not null check(counted between 0 and 1000000),
 difference numeric(14,2) generated always as (counted-expected) stored,
 reason text not null check(char_length(reason)<=240),
 totals jsonb not null check(jsonb_typeof(totals)='object'),
 closed_at timestamptz not null,
 check(counted=expected or char_length(reason)>=3)
);
alter table private.farmi_native_cash_closures enable row level security;
revoke all on private.farmi_native_cash_closures from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function private.farmi_native_cash_closure_view(c private.farmi_native_cash_closures)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('shiftId',c.shift_id,'expected',c.expected,'counted',c.counted,'difference',c.difference,'reason',c.reason,'totals',c.totals,'closedAt',c.closed_at,'synthetic',true);
$$;
revoke all on function private.farmi_native_cash_closure_view(private.farmi_native_cash_closures) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.cash_shift_close(p_digest text,p_shift uuid,p_revision uuid,p_operation uuid,p_counted numeric,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; actor uuid; s private.farmi_native_cash_shifts%rowtype;c private.farmi_native_cash_closures%rowtype;t jsonb;expected_amount numeric;why text:=btrim(p_reason);stamp timestamptz;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_shift is null or p_revision is null or p_operation is null or p_counted is null or p_counted<0 or p_counted>1000000 or p_counted<>round(p_counted,2) or why is null or char_length(why)>240 or why ~ '[[:cntrl:]]' then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('farmi-native-cash:'||actor::text,0));
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' or u->>'id' is distinct from actor::text then return '{"denied":true}';end if;
 select * into s from private.farmi_native_cash_shifts where id=p_shift and owner_id=actor for update;
 if not found then return '{"missing":true}';end if;
 select * into c from private.farmi_native_cash_closures where shift_id=s.id;
 if found then
  if c.operation_id is distinct from p_operation then return '{"closed":true}';end if;
  if c.counted is distinct from p_counted or c.reason is distinct from why then return '{"duplicateConflict":true}';end if;
  return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'shift',private.farmi_native_cash_shift_view(s),'closure',private.farmi_native_cash_closure_view(c),'duplicate',true);
 end if;
 if s.closed_at is not null then return '{"closed":true}';end if;
 if s.revision is distinct from p_revision then return '{"conflict":true}';end if;
 t:=private.farmi_native_cash_totals(s.id,s.opening_amount);expected_amount:=(t->>'balance')::numeric;
 if expected_amount is distinct from p_counted and char_length(why)<3 then return '{"reasonRequired":true}';end if;
 -- Check the running balance of every entry before sealing the shift.
 if exists(select 1 from (select balance_after,s.opening_amount+sum(case when kind='income' then amount else -amount end) over(order by id rows unbounded preceding) calculated from private.farmi_native_cash_entries where shift_id=s.id) ledger where balance_after is distinct from calculated) then return '{"ledgerMismatch":true}';end if;
 stamp:=clock_timestamp();
 insert into private.farmi_native_cash_closures(shift_id,operation_id,expected,counted,reason,totals,closed_at) values(s.id,p_operation,expected_amount,p_counted,why,t,stamp) returning * into c;
 update private.farmi_native_cash_shifts set closed_at=stamp,revision=gen_random_uuid() where id=s.id returning * into s;
 return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'shift',private.farmi_native_cash_shift_view(s),'closure',private.farmi_native_cash_closure_view(c),'duplicate',false);
end $$;
create function farmi_native_auth.cash_closures(p_digest text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; actor uuid;records jsonb;total bigint;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 select count(*) into total from private.farmi_native_cash_closures c join private.farmi_native_cash_shifts s on s.id=c.shift_id where s.owner_id=actor;
 select coalesce(jsonb_agg(item order by stamp desc,sid desc),'[]'::jsonb) into records from (
 select jsonb_build_object('shift',private.farmi_native_cash_shift_view(s),'closure',private.farmi_native_cash_closure_view(c)) item,c.closed_at stamp,s.id sid
 from private.farmi_native_cash_closures c join private.farmi_native_cash_shifts s on s.id=c.shift_id where s.owner_id=actor order by c.closed_at desc,s.id desc offset p_offset limit 50
 ) p;
 return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'offset',p_offset,'total',total,'records',records);
end $$;
revoke all on function farmi_native_auth.cash_shift_close(text,uuid,uuid,uuid,numeric,text),farmi_native_auth.cash_closures(text,integer) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.cash_shift_close(text,uuid,uuid,uuid,numeric,text),farmi_native_auth.cash_closures(text,integer) to farmi_native_auth_gateway;
