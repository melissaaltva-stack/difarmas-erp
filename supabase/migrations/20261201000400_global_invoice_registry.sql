-- Global numbering for this single-company ERP. Apply during a verified maintenance window.
-- The registry never releases an issued number, even if a sale is subsequently removed.
create schema if not exists private;
create table if not exists private.farmi_invoice_registry (
 invoice_number text primary key,
 owner_id uuid not null,
 sale_id text not null,
 registered_at timestamptz not null default now(),
 constraint farmi_invoice_registry_number check (invoice_number <> ''),
 unique(owner_id,sale_id)
);
alter table private.farmi_invoice_registry enable row level security;
revoke all on private.farmi_invoice_registry from public,anon,authenticated;
-- Lock the source during the backfill and trigger installation.
lock table public.erp_state in share row exclusive mode;
insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id)
select lower(btrim(sale->>'invoiceNumber')), e.user_id, sale->>'id'
from public.erp_state e
cross join lateral jsonb_array_elements(case when jsonb_typeof(e.state->'sales')='array' then e.state->'sales' else '[]'::jsonb end) sale
where nullif(btrim(sale->>'invoiceNumber'),'') is not null;
-- Trigger runs as its owner solely to write the inaccessible registry.
-- Fixed search path, no dynamic SQL, and no execution grant to clients.
create or replace function private.farmi_enforce_invoice_registry() returns trigger
language plpgsql security definer set search_path='' as $$
declare sale jsonb; number text; sale_key text; registered boolean;
begin
 if tg_op='UPDATE' then
  if new.user_id is distinct from old.user_id then
   raise exception 'ERP owner is immutable' using errcode='42501';
  end if;
  if new.state->'sales' is not distinct from old.state->'sales' then return new; end if;
 end if;
 if new.state?'sales' and jsonb_typeof(new.state->'sales') is distinct from 'array' then
  raise exception 'Sales must be an array' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(coalesce(new.state->'sales','[]'::jsonb)) s group by s->>'id' having count(*)>1) then
  raise exception 'Duplicated sale identifier' using errcode='23505';
 end if;
 if exists(select 1 from jsonb_array_elements(coalesce(new.state->'sales','[]'::jsonb)) s where nullif(btrim(s->>'invoiceNumber'),'') is not null group by lower(btrim(s->>'invoiceNumber')) having count(*)>1) then
  raise exception 'Duplicated invoice number in snapshot' using errcode='23505';
 end if;
 for sale in select value from jsonb_array_elements(coalesce(new.state->'sales','[]'::jsonb)) loop
  number:=lower(btrim(sale->>'invoiceNumber'));
  if number is null or number='' then
   -- Preserve legacy unnumbered sales, but never strip an issued number or add an unnumbered sale.
   if tg_op='UPDATE' and exists(select 1 from jsonb_array_elements(coalesce(old.state->'sales','[]'::jsonb)) previous where previous->>'id'=sale->>'id' and nullif(btrim(previous->>'invoiceNumber'),'') is null) then continue; end if;
   raise exception 'Invoice number is required' using errcode='22023';
  end if;
  sale_key:=sale->>'id';
  if sale_key is null or sale_key='' then raise exception 'Sale identifier is required' using errcode='22023'; end if;
  insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id)
  values(number,new.user_id,sale_key)
  on conflict(invoice_number) do nothing;
  select exists(select 1 from private.farmi_invoice_registry r where r.invoice_number=number and r.owner_id=new.user_id and r.sale_id=sale_key) into registered;
  if not registered then raise exception 'Invoice number already issued' using errcode='23505'; end if;
 end loop;
 return new;
end; $$;
revoke all on function private.farmi_enforce_invoice_registry() from public,anon,authenticated;
drop trigger if exists farmi_enforce_invoice_registry on public.erp_state;
create trigger farmi_enforce_invoice_registry before insert or update on public.erp_state
for each row execute function private.farmi_enforce_invoice_registry();
