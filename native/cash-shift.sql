-- Independent synthetic cash ledger. No integration with actual money or fiscal sales.
create table private.farmi_native_cash_shifts(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id),
 operation_id uuid not null,
 revision uuid not null default gen_random_uuid(),
 opening_amount numeric(14,2) not null check(opening_amount>=0 and opening_amount<=1000000),
 opened_at timestamptz not null default clock_timestamp(),
 closed_at timestamptz,
 unique(owner_id,operation_id),
 check(closed_at is null or closed_at>=opened_at)
);
create unique index farmi_native_one_open_cash_shift on private.farmi_native_cash_shifts(owner_id) where closed_at is null;
alter table private.farmi_native_cash_shifts enable row level security;
revoke all on private.farmi_native_cash_shifts from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function private.farmi_native_cash_shift_view(s private.farmi_native_cash_shifts)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',s.id,'revision',s.revision,'openingAmount',s.opening_amount,'openedAt',s.opened_at,'closedAt',s.closed_at,'status',case when s.closed_at is null then 'open' else 'closed' end,'synthetic',true);
$$;
revoke all on function private.farmi_native_cash_shift_view(private.farmi_native_cash_shifts) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.cash_shift_current(p_digest text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; s private.farmi_native_cash_shifts%rowtype;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into s from private.farmi_native_cash_shifts where owner_id=(u->>'id')::uuid and closed_at is null;
 return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'shift',case when s.id is null then null else private.farmi_native_cash_shift_view(s) end);
end $$;
create function farmi_native_auth.cash_shift_open(p_digest text,p_operation uuid,p_amount numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; actor uuid; s private.farmi_native_cash_shifts%rowtype;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_operation is null or p_amount is null or p_amount<0 or p_amount>1000000 or p_amount<>round(p_amount,2) then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('farmi-native-cash:'||actor::text,0));
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' or u->>'id' is distinct from actor::text then return '{"denied":true}';end if;
 select * into s from private.farmi_native_cash_shifts where owner_id=actor and operation_id=p_operation;
 if found then
  if s.opening_amount is distinct from p_amount then return '{"duplicateConflict":true}';end if;
  return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'shift',private.farmi_native_cash_shift_view(s),'duplicate',true);
 end if;
 if exists(select 1 from private.farmi_native_cash_shifts where owner_id=actor and closed_at is null) then return '{"alreadyOpen":true}';end if;
 insert into private.farmi_native_cash_shifts(owner_id,operation_id,opening_amount) values(actor,p_operation,p_amount) returning * into s;
 return jsonb_build_object('mode','synthetic-cash-only','realCashEnabled',false,'shift',private.farmi_native_cash_shift_view(s),'duplicate',false);
end $$;
revoke all on function farmi_native_auth.cash_shift_current(text),farmi_native_auth.cash_shift_open(text,uuid,numeric) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.cash_shift_current(text),farmi_native_auth.cash_shift_open(text,uuid,numeric) to farmi_native_auth_gateway;
