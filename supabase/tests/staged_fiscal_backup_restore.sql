\set ON_ERROR_STOP on
-- CI ONLY: reconstruct the fiscal subset of a logical V2 backup in a
-- separate disposable database with the same baseline schema.
-- This is NOT a full application recovery procedure or a live restore.
do $restore$
begin
 if current_database() <> 'farmi_fiscal_v2_target' then raise exception 'Disposable fiscal restore target required';end if;
 if private.farmi_fiscal_runtime_enabled() or exists(select 1 from private.farmi_fiscal_authorization_versions) or exists(select 1 from private.farmi_internal_fiscal_snapshots) or exists(select 1 from private.farmi_internal_credit_note_drafts) or exists(select 1 from private.farmi_internal_debit_note_drafts) then raise exception 'Expected empty fiscal target';end if;
end $restore$;
create temp table fiscal_restore_input(payload jsonb not null,checksum text not null);
\copy fiscal_restore_input(payload,checksum) from '/tmp/farmi-fiscal-v2-fixture.csv' with (format csv)
do $restore$
declare p jsonb; digest_value text;
begin
 if (select count(*) from pg_temp.fiscal_restore_input)<>1 then raise exception 'Exactly one backup expected';end if;
 select payload,checksum into p,digest_value from pg_temp.fiscal_restore_input;
 if p->>'format' is distinct from 'farmi-logical-backup-v2' or digest_value is distinct from encode(extensions.digest(convert_to(p::text,'UTF8'),'sha256'),'hex') then raise exception 'Invalid backup format or checksum';end if;
 if exists(select 1 from unnest(array['invoice_registry','fiscal_runtime','fiscal_versions','fiscal_snapshots','fiscal_credit_drafts','fiscal_debit_drafts']) k(key) where jsonb_typeof(p->k.key) is distinct from 'array' or jsonb_array_length(p->k.key)=0) then raise exception 'Populated fiscal backup sections required';end if;
 if p->'fiscal_runtime' is distinct from '[{"singleton":true,"enabled":true}]'::jsonb then raise exception 'Unexpected runtime in synthetic fixture';end if;
 -- Preserve baseline registry rows. Do not ignore a conflicting row:
 -- compare complete row sets after insert, and fail the whole transaction.
 insert into private.farmi_invoice_registry
 select * from jsonb_populate_recordset(null::private.farmi_invoice_registry,p->'invoice_registry')
 on conflict do nothing;
 if (select count(*) from private.farmi_invoice_registry)<>jsonb_array_length(p->'invoice_registry') or exists(
  select to_jsonb(t) from private.farmi_invoice_registry t except select x from jsonb_array_elements(p->'invoice_registry') x
 ) then raise exception 'Registry conflict or incomplete recovery';end if;
 -- FK order is intentional. All append-only triggers and constraints stay active.
 insert into private.farmi_fiscal_authorization_versions select * from jsonb_populate_recordset(null::private.farmi_fiscal_authorization_versions,p->'fiscal_versions');
 insert into private.farmi_internal_fiscal_snapshots select * from jsonb_populate_recordset(null::private.farmi_internal_fiscal_snapshots,p->'fiscal_snapshots');
 insert into private.farmi_internal_credit_note_drafts select * from jsonb_populate_recordset(null::private.farmi_internal_credit_note_drafts,p->'fiscal_credit_drafts');
 insert into private.farmi_internal_debit_note_drafts select * from jsonb_populate_recordset(null::private.farmi_internal_debit_note_drafts,p->'fiscal_debit_drafts');
 -- Only this isolated fixture restores the runtime enabled bit. Never use
 -- this operation to activate an existing business or production database.
 update private.farmi_fiscal_runtime set enabled=true where singleton;
 if p->'fiscal_runtime' is distinct from (select jsonb_agg(to_jsonb(t) order by singleton) from private.farmi_fiscal_runtime t)
 or p->'fiscal_versions' is distinct from (select jsonb_agg(to_jsonb(t) order by id) from private.farmi_fiscal_authorization_versions t)
 or p->'fiscal_snapshots' is distinct from (select jsonb_agg(to_jsonb(t) order by invoice_number) from private.farmi_internal_fiscal_snapshots t)
 or p->'fiscal_credit_drafts' is distinct from (select jsonb_agg(to_jsonb(t) order by id) from private.farmi_internal_credit_note_drafts t)
 or p->'fiscal_debit_drafts' is distinct from (select jsonb_agg(to_jsonb(t) order by id) from private.farmi_internal_debit_note_drafts t)
 then raise exception 'Restored fiscal sections differ from backup';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r(role_name) cross join unnest(array['private.farmi_fiscal_runtime','private.farmi_fiscal_authorization_versions','private.farmi_internal_fiscal_snapshots','private.farmi_internal_credit_note_drafts','private.farmi_internal_debit_note_drafts']) t(table_name) where has_table_privilege(r.role_name,t.table_name,'SELECT') or has_table_privilege(r.role_name,t.table_name,'INSERT') or has_table_privilege(r.role_name,t.table_name,'UPDATE') or has_table_privilege(r.role_name,t.table_name,'DELETE')) then raise exception 'Restore exposed private tables';end if;
end $restore$;
select 'Fiscal logical V2 subset recovered and verified in disposable target' as result;
