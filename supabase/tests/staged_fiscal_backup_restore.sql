\set ON_ERROR_STOP on
-- CI ONLY: reconstruct fiscal and linked commercial state of a logical V2 backup in a
-- separate disposable database with the same baseline schema.
-- This is NOT a full application recovery procedure or a live restore.
do $restore$
begin
 if current_database() not in ('farmi_fiscal_v2_target','farmi_fiscal_v2_encrypted_target') then raise exception 'Disposable fiscal restore target required';end if;
 if private.farmi_fiscal_runtime_enabled() or exists(select 1 from private.farmi_fiscal_authorization_versions) or exists(select 1 from private.farmi_internal_fiscal_snapshots) or exists(select 1 from private.farmi_internal_credit_note_drafts) or exists(select 1 from private.farmi_internal_debit_note_drafts) then raise exception 'Expected empty fiscal target';end if;
end $restore$;
create temp table fiscal_restore_input(payload jsonb not null,checksum text not null);
\copy fiscal_restore_input(payload,checksum) from '/tmp/farmi-fiscal-v2-fixture.csv' with (format csv)
do $restore$
declare p jsonb; digest_value text; linked record; recovered jsonb; owner_count bigint; checked_count bigint:=0; workspace record; prior_returns jsonb; target_returns jsonb; return_row jsonb; return_index integer;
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
 -- Restore the commercial state BEFORE the fiscal guard becomes active.
 -- Only the already-existing disposable test identities are allowed here.
 -- Do not import passwords, sessions, real accounts, or external objects.
 if jsonb_typeof(p->'erp_state') is distinct from 'array' or jsonb_typeof(p->'shared_inventory') is distinct from 'array' or jsonb_typeof(p->'account_roles') is distinct from 'array' then raise exception 'Commercial backup sections missing';end if;
 if jsonb_array_length(p->'shared_inventory')<>1 then raise exception 'Expected one shared inventory';end if;
 select count(*) into owner_count from jsonb_populate_recordset(null::public.erp_state,p->'erp_state') e join auth.users u on u.id=e.user_id;
 if owner_count<>jsonb_array_length(p->'erp_state') or owner_count<>(select count(*) from public.erp_state) then raise exception 'Synthetic owner mapping mismatch';end if;
 -- The return-line trigger deliberately checks OLD.sales and the previous
 -- adjustment history. Restore original sales first, then append each
 -- synthetic return in its recorded array order. Never disable a trigger.
 for workspace in select * from jsonb_populate_recordset(null::public.erp_state,p->'erp_state') loop
  select coalesce(e.state->'saleAdjustments','[]') into prior_returns from public.erp_state e where e.user_id=workspace.user_id;
  target_returns:=coalesce(workspace.state->'saleAdjustments','[]');
  if jsonb_typeof(prior_returns) is distinct from 'array' or jsonb_typeof(target_returns) is distinct from 'array' or jsonb_array_length(prior_returns)>jsonb_array_length(target_returns) then raise exception 'Unexpected synthetic return history';end if;
  for return_index in 0..jsonb_array_length(prior_returns)-1 loop
   if prior_returns->return_index is distinct from target_returns->return_index then raise exception 'Synthetic baseline return history differs';end if;
  end loop;
  update public.erp_state e set state=jsonb_set(workspace.state,'{saleAdjustments}',prior_returns),updated_at=workspace.updated_at where e.user_id=workspace.user_id;
  for return_index in jsonb_array_length(prior_returns)..jsonb_array_length(target_returns)-1 loop
   return_row:=target_returns->return_index;
   prior_returns:=prior_returns||jsonb_build_array(return_row);
   update public.erp_state e set state=jsonb_set(e.state,'{saleAdjustments}',prior_returns),updated_at=workspace.updated_at where e.user_id=workspace.user_id;
  end loop;
  -- Preserve the exact source representation even for a missing empty key.
  update public.erp_state e set state=workspace.state,updated_at=workspace.updated_at where e.user_id=workspace.user_id;
 end loop;
 update private.farmi_shared_inventory i set state=b.state,revision=b.revision,updated_at=b.updated_at
 from jsonb_populate_recordset(null::private.farmi_shared_inventory,p->'shared_inventory') b where i.singleton=b.singleton;
 if (select count(*) from public.erp_state)<>jsonb_array_length(p->'erp_state') or exists(select to_jsonb(e) from public.erp_state e except select x from jsonb_array_elements(p->'erp_state') x) or exists(select x from jsonb_array_elements(p->'erp_state') x except select to_jsonb(e) from public.erp_state e) then raise exception 'Commercial snapshot recovery mismatch';end if;
 if (select count(*) from private.farmi_shared_inventory)<>1 or exists(select to_jsonb(i) from private.farmi_shared_inventory i except select x from jsonb_array_elements(p->'shared_inventory') x) then raise exception 'Shared inventory recovery mismatch';end if;
 -- Preserve exact registry rows despite the normal registry trigger on ERP writes.
 if (select count(*) from private.farmi_invoice_registry)<>jsonb_array_length(p->'invoice_registry') or exists(select to_jsonb(t) from private.farmi_invoice_registry t except select x from jsonb_array_elements(p->'invoice_registry') x) then raise exception 'Commercial recovery changed registered numbers';end if;
 -- Rebuild ERP roles for the existing synthetic accounts, not Supabase Auth.
 update auth.users u set raw_app_meta_data=coalesce(u.raw_app_meta_data,'{}'::jsonb)||jsonb_build_object('farmi_role',x->'role','farmi_active',x->'active','farmi_permissions',coalesce(x->'permissions','[]'::jsonb))
 from jsonb_array_elements(p->'account_roles') x where u.id::text=x->>'id';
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
 -- A recovered fiscal snapshot must be readable by the actual owning ERP
 -- account, and not only exist as an isolated row. The deliberately seeded
 -- monitor gap is unlinked; this check does not claim whole-registry reconciliation.
 for linked in select r.owner_id,r.sale_id,r.invoice_number,f.authorization_id from private.farmi_invoice_registry r join private.farmi_internal_fiscal_snapshots f using(invoice_number) loop
  perform set_config('request.jwt.claims',jsonb_build_object('sub',linked.owner_id)::text,true);
  execute 'set local role authenticated';
  recovered:=public.farmi_read_internal_fiscal_snapshot(linked.invoice_number,linked.sale_id);
  execute 'reset role';
  if recovered->'authorization'->>'id' is distinct from linked.authorization_id::text or recovered->>'status' is distinct from 'internal-unverified' then raise exception 'Recovered linked invoice is not readable';end if;
  checked_count:=checked_count+1;
 end loop;
 if checked_count<>jsonb_array_length(p->'fiscal_snapshots') then raise exception 'Recovered linked document count mismatch';end if;
 perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
 execute 'set local role authenticated';
 begin perform public.farmi_read_internal_fiscal_snapshot('777-890-0100000002','99709812');raise exception 'Restored cross-account invoice exposed';exception when insufficient_privilege then null;end;
 execute 'reset role';
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r(role_name) cross join unnest(array['private.farmi_fiscal_runtime','private.farmi_fiscal_authorization_versions','private.farmi_internal_fiscal_snapshots','private.farmi_internal_credit_note_drafts','private.farmi_internal_debit_note_drafts']) t(table_name) where has_table_privilege(r.role_name,t.table_name,'SELECT') or has_table_privilege(r.role_name,t.table_name,'INSERT') or has_table_privilege(r.role_name,t.table_name,'UPDATE') or has_table_privilege(r.role_name,t.table_name,'DELETE')) then raise exception 'Restore exposed private tables';end if;
end $restore$;
select 'Fiscal V2 and linked commercial state recovered; authorized history read checked in disposable target' as result;
