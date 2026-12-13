-- STAGED: isolated PostgreSQL CI only. Do not run against live projects.
-- No RPC or automatic issuance. Existing invoice registry remains authoritative.
create table private.farmi_fiscal_authorization_versions (
 id uuid primary key default gen_random_uuid(),
 issuer_rtn text not null check (issuer_rtn ~ '^[0-9]{14}$'),
 cai text not null check (cai ~ '^[A-Z0-9]{6}(-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$'),
 series text not null check (series ~ '^[0-9]{3}-[0-9]{3}-(01|06|07)$'),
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
 if right(v.series,2)<>'01' or new.business_day < v.recorded_day or new.business_day > v.expiry
 or new.sequence < v.range_start or new.sequence > v.range_end
 or new.invoice_number <> v.series||lpad(new.sequence::text,8,'0') then
  raise exception 'Snapshot does not match internal authorization' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function private.farmi_validate_internal_fiscal_snapshot() from public,anon,authenticated,service_role;
create trigger fiscal_snapshot_validate before insert on private.farmi_internal_fiscal_snapshots for each row execute function private.farmi_validate_internal_fiscal_snapshot();

-- Private administrative contract, not exposed to PostgREST.
alter table private.farmi_fiscal_authorization_versions
 add column recorded_by uuid;
create function private.farmi_require_fiscal_admin() returns uuid
language plpgsql stable security definer set search_path='' as $$
declare meta jsonb;
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role' is distinct from 'Administrador' then
  raise exception 'Fiscal administrator required' using errcode='42501';
 end if;
 return auth.uid();
end $$;
revoke all on function private.farmi_require_fiscal_admin() from public,anon,authenticated,service_role;

create function private.farmi_register_document_authorization(p_document_type text,p_rtn text,p_cai text,p_series text,p_start text,p_end text,p_expiry text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid; day date; expiry_day date; v uuid; lo bigint; hi bigint; rtn text; cai_value text; series_value text;
begin
 actor:=private.farmi_require_fiscal_admin();
 day:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
 rtn:=btrim(p_rtn);cai_value:=upper(btrim(p_cai));series_value:=btrim(p_series);
 if coalesce(rtn,'') !~ '^[0-9]{14}$' or coalesce(cai_value,'') !~ '^[A-Z0-9]{6}(-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$'
 or p_document_type is null or p_document_type not in ('01','06','07') or coalesce(series_value,'') !~ '^[0-9]{3}-[0-9]{3}-(01|06|07)$' or right(series_value,2) is distinct from p_document_type or coalesce(p_start,'') !~ '^[0-9]{8}$' or coalesce(p_end,'') !~ '^[0-9]{8}$'
 or coalesce(p_expiry,'') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
  raise exception 'Invalid fiscal authorization format' using errcode='22023';
 end if;
 lo:=p_start::bigint;hi:=p_end::bigint;
 expiry_day:=private.farmi_audit_day(p_expiry);
 if expiry_day is null or expiry_day<day or lo<1 or lo>hi then raise exception 'Invalid fiscal range or deadline' using errcode='22023';end if;
 -- Serialize only registrations (not commercial transactions). Exact retries
 -- return the original immutable record; other overlap fails via exclusion.
 lock table private.farmi_fiscal_authorization_versions in share row exclusive mode;
 select id into v from private.farmi_fiscal_authorization_versions a
 where a.issuer_rtn=rtn and a.cai=cai_value and a.series=series_value
 and a.range_start=lo and a.range_end=hi and a.expiry=expiry_day;
 if found then return v;end if;
 insert into private.farmi_fiscal_authorization_versions(issuer_rtn,cai,series,range_start,range_end,recorded_day,expiry,recorded_by)
 values(rtn,cai_value,series_value,lo,hi,day,expiry_day,actor) returning id into v;
 return v;
end $$;
revoke all on function private.farmi_register_document_authorization(text,text,text,text,text,text,text) from public,anon,authenticated,service_role;
-- Existing invoice RPC stays invoice-only. Notes remain private until their
-- separately authorized accounting and issuance transactions are implemented.
create function private.farmi_register_fiscal_version(p_rtn text,p_cai text,p_series text,p_start text,p_end text,p_expiry text)
returns uuid language sql set search_path='' as $invoice_auth$
 select private.farmi_register_document_authorization('01',p_rtn,p_cai,p_series,p_start,p_end,p_expiry)
$invoice_auth$;
revoke all on function private.farmi_register_fiscal_version(text,text,text,text,text,text) from public,anon,authenticated,service_role;
create function private.farmi_register_note_authorization(p_kind text,p_rtn text,p_cai text,p_series text,p_start text,p_end text,p_expiry text)
returns uuid language plpgsql set search_path='' as $note_auth$
begin
 perform private.farmi_require_fiscal_admin();
 if p_kind is null or p_kind not in ('credit','debit') then raise exception 'Invalid note kind' using errcode='22023';end if;
 return private.farmi_register_document_authorization(case p_kind when 'credit' then '06' else '07' end,p_rtn,p_cai,p_series,p_start,p_end,p_expiry);
end $note_auth$;
revoke all on function private.farmi_register_note_authorization(text,text,text,text,text,text,text) from public,anon,authenticated,service_role;


create function private.farmi_list_fiscal_versions(p_limit integer default 50,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform private.farmi_require_fiscal_admin();
 if p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Invalid pagination' using errcode='22023';end if;
 select coalesce(jsonb_agg(to_jsonb(a) order by a.recorded_day desc,a.id),'[]'::jsonb) into result from
 (select id,issuer_rtn,cai,series,lpad(range_start::text,8,'0') as range_start,lpad(range_end::text,8,'0') as range_end,recorded_day,expiry,status,recorded_by
 from private.farmi_fiscal_authorization_versions where right(series,2)='01' order by recorded_day desc,id limit p_limit offset p_offset) a;
 return result;
end $$;
revoke all on function private.farmi_list_fiscal_versions(integer,integer) from public,anon,authenticated,service_role;

-- Staged RPC facade; never applied outside isolated CI in this phase.
-- The private functions check current server-side active administrator status.
create function public.farmi_fiscal_register_unverified(p_rtn text,p_cai text,p_series text,p_start text,p_end text,p_expiry text)
returns uuid language sql security definer set search_path='' as $$
 select private.farmi_register_fiscal_version(p_rtn,p_cai,p_series,p_start,p_end,p_expiry)
$$;
create function public.farmi_fiscal_list_unverified(p_limit integer,p_offset integer)
returns jsonb language sql stable security definer set search_path='' as $$
 select private.farmi_list_fiscal_versions(p_limit,p_offset)
$$;
revoke all on function public.farmi_fiscal_register_unverified(text,text,text,text,text,text),public.farmi_fiscal_list_unverified(integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.farmi_fiscal_register_unverified(text,text,text,text,text,text),public.farmi_fiscal_list_unverified(integer,integer) to authenticated;

-- Internal POS snapshot attachment contract. Future sale transaction must call
-- this after the existing registry insertion, using locked SERVER settings.
-- Never pass a browser-supplied configuration to this helper. No public grants.
create function private.farmi_attach_internal_fiscal(p_kind text,p_sale_id text,p_invoice text,p_locked_config jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare meta jsonb; actor uuid; f jsonb; reg private.farmi_invoice_registry%rowtype;
 v private.farmi_fiscal_authorization_versions%rowtype; seq bigint; day date; existing uuid;
begin
 meta:=private.farmi_current_erp_access();actor:=auth.uid();
 if p_kind is null or p_kind not in ('standard','pos') then raise exception 'Invalid document kind' using errcode='22023';end if;
 if not private.farmi_has_module(meta,case when p_kind='standard' then array['facturacion_estandar'] else array['ventas'] end) then raise exception 'Invoice permission required' using errcode='42501';end if;
 if nullif(btrim(p_sale_id),'') is null or nullif(btrim(p_invoice),'') is null then raise exception 'Invoice identity required' using errcode='22023';end if;
 select * into reg from private.farmi_invoice_registry
 where invoice_number=lower(btrim(p_invoice)) and owner_id=actor and sale_id=p_sale_id for update;
 if not found then raise exception 'Matching registered sale required' using errcode='22023';end if;
 f:=p_locked_config->'billingInfo';
 if nullif(btrim(f->>'cai'),'') is null then return null;end if;
 day:=(reg.registered_at at time zone 'America/Tegucigalpa')::date;
 perform private.farmi_validate_fiscal_config(p_locked_config,day);
 if coalesce(f->>'invoiceSeries','') !~ '^[0-9]{3}-[0-9]{3}-01$'
 or coalesce(f->>'authorizedRangeStart','') !~ '^[0-9]{8}$' or coalesce(f->>'authorizedRangeEnd','') !~ '^[0-9]{8}$'
 or reg.invoice_number !~ '^[0-9]{3}-[0-9]{3}-01[0-9]{8}$'
 or left(reg.invoice_number,10) is distinct from f->>'invoiceSeries' then raise exception 'Internal fiscal numbering mismatch' using errcode='22023';end if;
 seq:=right(reg.invoice_number,8)::bigint;
 select * into v from private.farmi_fiscal_authorization_versions a
 where a.issuer_rtn=btrim(p_locked_config->>'rtn') and a.cai=upper(btrim(f->>'cai')) and a.series=f->>'invoiceSeries'
 and a.range_start=(f->>'authorizedRangeStart')::bigint and a.range_end=(f->>'authorizedRangeEnd')::bigint
 and a.expiry=private.farmi_audit_day(f->>'authorizationExpiry') and day between a.recorded_day and a.expiry
 and seq between a.range_start and a.range_end;
 if not found then raise exception 'Matching unverified authorization required' using errcode='22023';end if;
 select authorization_id into existing from private.farmi_internal_fiscal_snapshots where invoice_number=reg.invoice_number;
 if found then
  if existing is distinct from v.id then raise exception 'Historical authorization is immutable' using errcode='42501';end if;
  return existing;
 end if;
 -- New snapshots only during the registry insertion transaction, not retroactive
 -- assignment of a CAI to documents already recorded in earlier transactions.
 if reg.registered_at < transaction_timestamp() or reg.registered_at > clock_timestamp() then raise exception 'Historical registry entry cannot be assigned a CAI' using errcode='22023';end if;
 insert into private.farmi_internal_fiscal_snapshots(invoice_number,authorization_id,sequence,business_day)
 values(reg.invoice_number,v.id,seq,day);
 return v.id;
end $$;
revoke all on function private.farmi_attach_internal_fiscal(text,text,text,jsonb) from public,anon,authenticated,service_role;
create function private.farmi_attach_internal_pos_fiscal(p_sale_id text,p_invoice text,p_locked_config jsonb)
returns uuid language sql set search_path='' as $pos_attachment$
 select private.farmi_attach_internal_fiscal('pos',p_sale_id,p_invoice,p_locked_config)
$pos_attachment$;
revoke all on function private.farmi_attach_internal_pos_fiscal(text,text,jsonb) from public,anon,authenticated,service_role;

-- Historical read for the owning account only; not a fiscal certification.
create function private.farmi_read_internal_fiscal_snapshot(p_invoice text,p_sale_id text)
returns jsonb language plpgsql stable security definer set search_path='' as $snapshot$
declare meta jsonb; actor uuid; kind text; result jsonb;
begin
 meta:=private.farmi_current_erp_access();actor:=auth.uid();
 if p_invoice is null or length(p_invoice)>64 or p_sale_id is null or p_sale_id!~'^[0-9]{1,16}$' then raise exception 'Invalid document identity' using errcode='22023';end if;
 select x->>'type' into kind from public.erp_state e cross join lateral jsonb_array_elements(coalesce(e.state->'sales','[]')) x
 where e.user_id=actor and x->>'id'=p_sale_id and lower(btrim(x->>'invoiceNumber'))=lower(btrim(p_invoice));
 if not found or kind is null or kind not in ('factura_estandar','minorista','mayorista') or not private.farmi_has_module(meta,case when kind='factura_estandar' then array['facturacion_estandar'] else array['ventas'] end) then raise exception 'Document access denied' using errcode='42501';end if;
 select jsonb_build_object('invoice_number',g.invoice_number,'sequence',f.sequence,'business_day',f.business_day,'status',f.status,
 'authorization',jsonb_build_object('id',a.id,'issuer_rtn',a.issuer_rtn,'cai',a.cai,'series',a.series,'range_start',lpad(a.range_start::text,8,'0'),'range_end',lpad(a.range_end::text,8,'0'),'recorded_day',a.recorded_day,'expiry',a.expiry,'status',a.status,'recorded_by',a.recorded_by))
 into result from private.farmi_invoice_registry g join private.farmi_internal_fiscal_snapshots f on f.invoice_number=g.invoice_number
 join private.farmi_fiscal_authorization_versions a on a.id=f.authorization_id
 where g.owner_id=actor and g.sale_id=p_sale_id and g.invoice_number=lower(btrim(p_invoice));
 return result;
end $snapshot$;
revoke all on function private.farmi_read_internal_fiscal_snapshot(text,text) from public,anon,authenticated,service_role;
create function public.farmi_read_internal_fiscal_snapshot(p_invoice text,p_sale_id text)
returns jsonb language sql stable security definer set search_path='' as $read$
 select private.farmi_read_internal_fiscal_snapshot(p_invoice,p_sale_id)
$read$;
revoke all on function public.farmi_read_internal_fiscal_snapshot(text,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_read_internal_fiscal_snapshot(text,text) to authenticated;

-- Read-only administrative inventory of note authorizations; no number reservation.
create function private.farmi_list_note_authorizations(p_kind text,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $note_list$
declare result jsonb; code text;
begin
 perform private.farmi_require_fiscal_admin();
 if p_kind is null or p_kind not in ('credit','debit') or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 100000 then raise exception 'Invalid note query' using errcode='22023';end if;
 code:=case p_kind when 'credit' then '06' else '07' end;
 select coalesce(jsonb_agg(to_jsonb(a) order by a.recorded_day desc,a.id),'[]'::jsonb) into result from
 (select id,issuer_rtn,cai,series,lpad(range_start::text,8,'0') as range_start,lpad(range_end::text,8,'0') as range_end,recorded_day,expiry,status,recorded_by
 from private.farmi_fiscal_authorization_versions where right(series,2)=code order by recorded_day desc,id limit p_limit offset p_offset) a;
 return result;
end $note_list$;
revoke all on function private.farmi_list_note_authorizations(text,integer,integer) from public,anon,authenticated,service_role;

-- SIMULATION ONLY: independent credit note record from a previously confirmed return.
-- This does not reserve an actual SAR number, issue a note or post a second refund.
create table private.farmi_internal_credit_note_drafts (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 source_invoice text not null references private.farmi_internal_fiscal_snapshots(invoice_number),
 source_adjustment_id text not null check(source_adjustment_id ~ '^[0-9]{1,16}$'),
 authorization_id uuid not null references private.farmi_fiscal_authorization_versions(id),
 issuer_rtn text not null check(issuer_rtn ~ '^[0-9]{14}$'),
 series text not null check(series ~ '^[0-9]{3}-[0-9]{3}-06$'),
 sequence bigint not null check(sequence between 1 and 99999999),
 business_day date not null check(isfinite(business_day)),
 reason text not null check(length(btrim(reason))>0),
 net_amount numeric not null check(net_amount>=0 and net_amount=round(net_amount,2)),
 tax_amount numeric not null check(tax_amount>=0 and tax_amount=round(tax_amount,2)),
 total numeric not null check(total>0 and total=net_amount+tax_amount),
 status text not null default 'internal-unverified' check(status='internal-unverified'),
 unique(owner_id,source_adjustment_id),
 unique(issuer_rtn,series,sequence)
);
alter table private.farmi_internal_credit_note_drafts enable row level security;
revoke all on private.farmi_internal_credit_note_drafts from public,anon,authenticated,service_role;
create trigger fiscal_credit_drafts_append_only before update or delete or truncate on private.farmi_internal_credit_note_drafts for each statement execute function private.farmi_fiscal_append_only();

create function private.farmi_prepare_internal_credit_note(p_adjustment_id text,p_authorization_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $credit_draft$
declare actor uuid; personal jsonb; adj jsonb; sale jsonb; original private.farmi_fiscal_authorization_versions%rowtype;
 note_auth private.farmi_fiscal_authorization_versions%rowtype; entry private.farmi_internal_credit_note_drafts%rowtype;
 day date; source_day date; source_number text; seq bigint; net numeric; tax numeric; gross numeric; prior_gross numeric; prior_tax numeric;
begin
 actor:=private.farmi_require_fiscal_admin();
 if actor is null or p_adjustment_id is null or p_adjustment_id!~'^[0-9]{1,16}$' or p_authorization_id is null then raise exception 'Invalid draft identity' using errcode='22023';end if;
 -- Read the locked, committed source record, never caller-provided amounts.
 select state into personal from public.erp_state where user_id=actor for update;
 if not found then raise exception 'Source account not found' using errcode='42501';end if;
 select x into adj from jsonb_array_elements(coalesce(personal->'saleAdjustments','[]')) x where x->>'id'=p_adjustment_id;
 if not found then raise exception 'Confirmed adjustment required' using errcode='22023';end if;
 select x into sale from jsonb_array_elements(coalesce(personal->'sales','[]')) x where x->'id'=adj->'saleId';
 if not found or adj->>'invoiceNumber' is distinct from sale->>'invoiceNumber' or coalesce(adj->>'type','') not in ('Devolución parcial','Devolución total','Anulación') or nullif(btrim(adj->>'reason'),'') is null then raise exception 'Invalid source adjustment' using errcode='22023';end if;
 source_number:=lower(btrim(sale->>'invoiceNumber'));
 select a.* into original from private.farmi_invoice_registry g join private.farmi_internal_fiscal_snapshots f on f.invoice_number=g.invoice_number join private.farmi_fiscal_authorization_versions a on a.id=f.authorization_id where g.owner_id=actor and g.sale_id=sale->>'id' and g.invoice_number=source_number;
 if not found or right(original.series,2)<>'01' then raise exception 'Historical invoice authorization required' using errcode='22023';end if;
 select business_day into source_day from private.farmi_internal_fiscal_snapshots where invoice_number=source_number;
 select * into note_auth from private.farmi_fiscal_authorization_versions where id=p_authorization_id;
 if not found or right(note_auth.series,2)<>'06' or note_auth.issuer_rtn is distinct from original.issuer_rtn then raise exception 'Matching credit note authorization required' using errcode='22023';end if;
 -- All simulated allocations are serialized, including across successive CAIs.
 lock table private.farmi_internal_credit_note_drafts in share row exclusive mode;
 select * into entry from private.farmi_internal_credit_note_drafts where owner_id=actor and source_adjustment_id=p_adjustment_id;
 if found then
  if entry.authorization_id is distinct from p_authorization_id or entry.source_invoice is distinct from source_number then raise exception 'Credit note draft is immutable' using errcode='42501';end if;
  return to_jsonb(entry)||jsonb_build_object('simulation_number','SIM-'||entry.series||'-'||lpad(entry.sequence::text,8,'0'));
 end if;
 day:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
 if day<source_day or day not between note_auth.recorded_day and note_auth.expiry then raise exception 'Credit note authorization outside validity' using errcode='22023';end if;
 if jsonb_typeof(adj->'netAmount') is distinct from 'number' or jsonb_typeof(adj->'taxAmount') is distinct from 'number' or jsonb_typeof(adj->'amount') is distinct from 'number' or jsonb_typeof(adj->'items') is distinct from 'array' then raise exception 'Reconciled adjustment amounts required' using errcode='22023';end if;
 net:=(adj->>'netAmount')::numeric;tax:=(adj->>'taxAmount')::numeric;gross:=(adj->>'amount')::numeric;
 if net<0 or tax<0 or gross<=0 or net<>round(net,2) or tax<>round(tax,2) or gross<>net+tax or jsonb_array_length(adj->'items')=0 then raise exception 'Invalid credit amounts' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(adj->'items') x where jsonb_typeof(x->'netAmount') is distinct from 'number' or jsonb_typeof(x->'taxAmount') is distinct from 'number' or (x->>'netAmount')::numeric<0 or (x->>'taxAmount')::numeric<0) then raise exception 'Missing credit line amounts' using errcode='22023';end if;
 if (select sum((x->>'netAmount')::numeric) from jsonb_array_elements(adj->'items') x) is distinct from net or (select sum((x->>'taxAmount')::numeric) from jsonb_array_elements(adj->'items') x) is distinct from tax then raise exception 'Credit line amounts do not reconcile' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(coalesce(personal->'saleAdjustments','[]')) x where x->'saleId'=sale->'id' and (x->>'invoiceNumber' is distinct from sale->>'invoiceNumber' or jsonb_typeof(x->'amount') is distinct from 'number' or jsonb_typeof(x->'taxAmount') is distinct from 'number' or jsonb_typeof(x->'netAmount') is distinct from 'number' or (x->>'netAmount')::numeric+(x->>'taxAmount')::numeric<>(x->>'amount')::numeric)) then raise exception 'Adjustment history requires reconciliation' using errcode='22023';end if;
 select sum((x->>'amount')::numeric),sum((x->>'taxAmount')::numeric) into prior_gross,prior_tax from jsonb_array_elements(personal->'saleAdjustments') x where x->'saleId'=sale->'id';
 if prior_gross>(sale->>'total')::numeric or prior_tax>coalesce((sale->>'taxTotal')::numeric,0) then raise exception 'Credit amounts exceed original invoice' using errcode='22023';end if;
 select greatest(note_auth.range_start,coalesce(max(sequence)+1,note_auth.range_start)) into seq from private.farmi_internal_credit_note_drafts where issuer_rtn=note_auth.issuer_rtn and series=note_auth.series;
 if seq>note_auth.range_end then raise exception 'Simulated credit note range exhausted' using errcode='22023';end if;
 insert into private.farmi_internal_credit_note_drafts(owner_id,source_invoice,source_adjustment_id,authorization_id,issuer_rtn,series,sequence,business_day,reason,net_amount,tax_amount,total)
 values(actor,source_number,p_adjustment_id,note_auth.id,note_auth.issuer_rtn,note_auth.series,seq,day,btrim(adj->>'reason'),net,tax,gross) returning * into entry;
 return to_jsonb(entry)||jsonb_build_object('simulation_number','SIM-'||entry.series||'-'||lpad(entry.sequence::text,8,'0'));
end $credit_draft$;
revoke all on function private.farmi_prepare_internal_credit_note(text,uuid) from public,anon,authenticated,service_role;
