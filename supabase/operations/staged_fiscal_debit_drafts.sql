-- Isolated CI only. Proposed debit charges are not accounting entries or SAR documents.
create table private.farmi_internal_debit_note_drafts (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 source_invoice text not null references private.farmi_internal_fiscal_snapshots(invoice_number),
 authorization_id uuid not null references private.farmi_fiscal_authorization_versions(id),
 issuer_rtn text not null check(issuer_rtn ~ '^[0-9]{14}$'),
 series text not null check(series ~ '^[0-9]{3}-[0-9]{3}-07$'),
 sequence bigint not null check(sequence between 1 and 99999999),
 business_day date not null check(isfinite(business_day)),
 concept text not null check(length(btrim(concept)) between 1 and 500),
 support_reference text not null check(length(btrim(support_reference)) between 1 and 200),
 tax_review_reference text not null check(length(btrim(tax_review_reference)) between 1 and 200),
 net_amount numeric not null check(net_amount>0 and net_amount=round(net_amount,2)),
 tax_percent integer not null check(tax_percent in (0,15,18)),
 tax_amount numeric not null check(tax_amount=round(net_amount*tax_percent/100,2)),
 total numeric not null check(total=net_amount+tax_amount),
 status text not null default 'internal-unverified' check(status='internal-unverified'),
 unique(owner_id,support_reference),
 unique(issuer_rtn,series,sequence)
);
alter table private.farmi_internal_debit_note_drafts enable row level security;
revoke all on private.farmi_internal_debit_note_drafts from public,anon,authenticated,service_role;
create trigger fiscal_debit_drafts_append_only before update or delete or truncate on private.farmi_internal_debit_note_drafts for each statement execute function private.farmi_fiscal_append_only();

-- Private simulation, not callable by client roles. Evidence references are
-- labels for review, not proof of actual fiscal eligibility or approval.
create function private.farmi_prepare_internal_debit_note(p_sale_id text,p_authorization_id uuid,p_concept text,p_support text,p_tax_review text,p_net numeric,p_rate integer)
returns jsonb language plpgsql security definer set search_path='' as $debit_draft$
declare actor uuid; personal jsonb; sale jsonb; original private.farmi_fiscal_authorization_versions%rowtype;
 note_auth private.farmi_fiscal_authorization_versions%rowtype; entry private.farmi_internal_debit_note_drafts%rowtype;
 day date; source_day date; source_number text; seq bigint; tax numeric; prior_gross numeric;
 concept_value text; support_value text; review_value text;
begin
 actor:=private.farmi_require_fiscal_admin();
 if actor is null or p_sale_id is null or p_sale_id!~'^[0-9]{1,16}$' or p_authorization_id is null then raise exception 'Invalid debit identity' using errcode='22023';end if;
 concept_value:=btrim(p_concept);support_value:=lower(btrim(p_support));review_value:=btrim(p_tax_review);
 if coalesce(length(concept_value),0) not between 1 and 500 or coalesce(length(support_value),0) not between 1 and 200 or coalesce(length(review_value),0) not between 1 and 200
 or p_net is null or p_net::text in ('NaN','Infinity','-Infinity') or p_net<=0 or p_net>999999999999.99 or p_net<>round(p_net,2) or p_rate is null or p_rate not in (0,15,18) then raise exception 'Invalid debit proposal' using errcode='22023';end if;
 select state into personal from public.erp_state where user_id=actor for update;
 if not found then raise exception 'Source account not found' using errcode='42501';end if;
 select x into sale from jsonb_array_elements(coalesce(personal->'sales','[]')) x where x->>'id'=p_sale_id;
 if not found or coalesce(sale->>'type','') not in ('factura_estandar','minorista','mayorista') then raise exception 'Source sale not found' using errcode='22023';end if;
 source_number:=lower(btrim(sale->>'invoiceNumber'));
 select a.* into original from private.farmi_invoice_registry g join private.farmi_internal_fiscal_snapshots f on f.invoice_number=g.invoice_number join private.farmi_fiscal_authorization_versions a on a.id=f.authorization_id where g.owner_id=actor and g.sale_id=p_sale_id and g.invoice_number=source_number;
 if not found or right(original.series,2)<>'01' then raise exception 'Historical invoice authorization required' using errcode='22023';end if;
 select business_day into source_day from private.farmi_internal_fiscal_snapshots where invoice_number=source_number;
 select * into note_auth from private.farmi_fiscal_authorization_versions where id=p_authorization_id;
 if not found or right(note_auth.series,2)<>'07' or note_auth.issuer_rtn is distinct from original.issuer_rtn then raise exception 'Matching debit note authorization required' using errcode='22023';end if;
 lock table private.farmi_internal_debit_note_drafts in share row exclusive mode;
 select * into entry from private.farmi_internal_debit_note_drafts where owner_id=actor and support_reference=support_value;
 if found then
  if entry.source_invoice is distinct from source_number or entry.authorization_id is distinct from p_authorization_id or entry.concept is distinct from concept_value or entry.tax_review_reference is distinct from review_value or entry.net_amount is distinct from p_net or entry.tax_percent is distinct from p_rate then raise exception 'Debit draft retry differs' using errcode='42501';end if;
  return to_jsonb(entry)||jsonb_build_object('simulation_number','SIM-'||entry.series||'-'||lpad(entry.sequence::text,8,'0'));
 end if;
 day:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
 if day<source_day or day not between note_auth.recorded_day and note_auth.expiry then raise exception 'Debit note authorization outside validity' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(coalesce(personal->'saleAdjustments','[]')) x where x->>'saleId'=p_sale_id and (x->>'invoiceNumber' is distinct from sale->>'invoiceNumber' or x->>'type'='Anulación' or jsonb_typeof(x->'amount') is distinct from 'number' or (x->>'amount')::numeric<=0)) then raise exception 'Cancelled or unreconciled source invoice' using errcode='22023';end if;
 select coalesce(sum((x->>'amount')::numeric),0) into prior_gross from jsonb_array_elements(coalesce(personal->'saleAdjustments','[]')) x where x->>'saleId'=p_sale_id;
 if jsonb_typeof(sale->'total') is distinct from 'number' or prior_gross>=(sale->>'total')::numeric then raise exception 'Fully returned source invoice' using errcode='22023';end if;
 select greatest(note_auth.range_start,coalesce(max(sequence)+1,note_auth.range_start)) into seq from private.farmi_internal_debit_note_drafts where issuer_rtn=note_auth.issuer_rtn and series=note_auth.series;
 if seq>note_auth.range_end then raise exception 'Simulated debit note range exhausted' using errcode='22023';end if;
 tax:=round(p_net*p_rate/100,2);
 insert into private.farmi_internal_debit_note_drafts(owner_id,source_invoice,authorization_id,issuer_rtn,series,sequence,business_day,concept,support_reference,tax_review_reference,net_amount,tax_percent,tax_amount,total)
 values(actor,source_number,note_auth.id,note_auth.issuer_rtn,note_auth.series,seq,day,concept_value,support_value,review_value,p_net,p_rate,tax,p_net+tax) returning * into entry;
 return to_jsonb(entry)||jsonb_build_object('simulation_number','SIM-'||entry.series||'-'||lpad(entry.sequence::text,8,'0'));
end $debit_draft$;
revoke all on function private.farmi_prepare_internal_debit_note(text,uuid,text,text,text,numeric,integer) from public,anon,authenticated,service_role;
