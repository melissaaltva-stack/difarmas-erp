-- Staged deployment barrier. Install disabled; no client or service-role writes.
-- Activation is deliberately one-way in this release. A verified rollback plan
-- is required before activation, not an unsafe toggle after documents are linked.
create table private.farmi_fiscal_runtime (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into private.farmi_fiscal_runtime(singleton,enabled) values(true,false);
alter table private.farmi_fiscal_runtime enable row level security;
revoke all on private.farmi_fiscal_runtime from public,anon,authenticated,service_role;

create function private.farmi_fiscal_runtime_enabled()
returns boolean language sql stable set search_path='' as $runtime$
 select coalesce((select enabled from private.farmi_fiscal_runtime where singleton),false)
$runtime$;
revoke all on function private.farmi_fiscal_runtime_enabled() from public,anon,authenticated,service_role;

create function private.farmi_fiscal_runtime_guard()
returns trigger language plpgsql set search_path='' as $guard$
begin
 if tg_op<>'UPDATE' then raise exception 'Fiscal runtime cannot be removed' using errcode='42501';end if;
 if old.enabled and not new.enabled then raise exception 'Fiscal activation requires a verified rollback, not a toggle' using errcode='42501';end if;
 return new;
end $guard$;
revoke all on function private.farmi_fiscal_runtime_guard() from public,anon,authenticated,service_role;
create trigger fiscal_runtime_guard before update or delete on private.farmi_fiscal_runtime for each row execute function private.farmi_fiscal_runtime_guard();
create trigger fiscal_runtime_truncate before truncate on private.farmi_fiscal_runtime for each statement execute function private.farmi_fiscal_runtime_guard();
