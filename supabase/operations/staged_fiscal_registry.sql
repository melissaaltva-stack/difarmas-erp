-- STAGED: isolated PostgreSQL CI only. Do not run against live projects.
-- No RPC or automatic issuance. Existing invoice registry remains authoritative.
create table private.farmi_fiscal_authorization_versions (
 id uuid primary key default gen_random_uuid(),
 issuer_rtn text not null check (issuer_rtn ~ '^[0-9]{14}$'),
 cai text not null check (cai ~ '^[A-Z0-9]{6}(-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$'),
 series text not null check (series ~ '^[0-9]{3}-[0-9]{3}-01$'),
 range_start bigint not null check (range_start between 1 and 99999999),
 range_end bigint not null check (range_end between 1 and 99999999),
 recorded_day date not null check (isfinite(recorded_day)),
 expiry date not null check (isfinite(expiry)),
 status text not null default 'unverified' check (status='unverified'),
 check (range_start <= range_end and recorded_day <= expiry),
 -- Fixed-width numeric key: RTN (14), series (8), correlativo (8).
 -- Numeric range GiST exclusion protects against concurrent overlap without an extension.
 exclude using gist (numrange(
 (issuer_rtn || replace(series,'-','') || lpad(range_start::text,8,'0'))::numeric,
 (issuer_rtn || replace(series,'-','') || lpad(range_end::text,8,'0'))::numeric,'[]') with &&)
);
create table private.farmi_internal_fiscal_snapshots (
 invoice_number text primary key references private.farmi_invoice_registry(invoice_number),
 authorization_id uuid not null references private.farmi_fiscal_authorization_versions(id),
 sequence bigint not null check (sequence between 1 and 99999999),
 business_day date not null check (isfinite(business_day)),
 status text not null default 'internal-unverified' check (status='internal-unverified'),
 unique(authorization_id,sequence)
);
alter table private.farmi_fiscal_authorization_versions enable row level security;
alter table private.farmi_internal_fiscal_snapshots enable row level security;
revoke all on private.farmi_fiscal_authorization_versions,private.farmi_internal_fiscal_snapshots from public,anon,authenticated,service_role;

create function private.farmi_fiscal_append_only() returns trigger
language plpgsql set search_path='' as $$
begin
 raise exception 'Fiscal records are append-only' using errcode='42501';
end $$;
revoke all on function private.farmi_fiscal_append_only() from public,anon,authenticated,service_role;
create trigger fiscal_versions_append_only before update or delete or truncate on private.farmi_fiscal_authorization_versions for each statement execute function private.farmi_fiscal_append_only();
create trigger fiscal_snapshots_append_only before update or delete or truncate on private.farmi_internal_fiscal_snapshots for each statement execute function private.farmi_fiscal_append_only();

create function private.farmi_validate_internal_fiscal_snapshot() returns trigger
language plpgsql set search_path='' as $$
declare v private.farmi_fiscal_authorization_versions%rowtype; registered timestamptz;
begin
 select * into v from private.farmi_fiscal_authorization_versions where id=new.authorization_id;
 if not found then raise exception 'Unknown authorization' using errcode='22023';end if;
 select registered_at into registered from private.farmi_invoice_registry where invoice_number=new.invoice_number;
 if not found or new.business_day is distinct from (registered at time zone 'America/Tegucigalpa')::date then
  raise exception 'Snapshot must match existing registry date' using errcode='22023';
 end if;
 if new.business_day < v.recorded_day or new.business_day > v.expiry
 or new.sequence < v.range_start or new.sequence > v.range_end
 or new.invoice_number <> v.series||lpad(new.sequence::text,8,'0') then
  raise exception 'Snapshot does not match internal authorization' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function private.farmi_validate_internal_fiscal_snapshot() from public,anon,authenticated,service_role;
create trigger fiscal_snapshot_validate before insert on private.farmi_internal_fiscal_snapshots for each row execute function private.farmi_validate_internal_fiscal_snapshot();
