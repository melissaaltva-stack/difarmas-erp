-- STAGED: apply in the same migration transaction as the fiscal backup
-- upgrade. Keep V1 audit entries and the same administrative RPC, advisory
-- lock, rate limit, byte bound and no-payload-storage contract.
alter table private.farmi_current_backup_exports drop constraint farmi_current_backup_exports_format_check;
alter table private.farmi_current_backup_exports add constraint farmi_current_backup_exports_format_check check(format in ('farmi-logical-backup-v1','farmi-logical-backup-v2'));
create or replace function private.farmi_export_current_backup_payload()
returns jsonb language plpgsql stable set search_path='' as $payload$
declare v_payload jsonb;
begin
 select jsonb_build_object(
 'format','farmi-logical-backup-v2','createdAt',now(),
 'erp_state',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.erp_state t),
 'shared_inventory',(select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('state',private.farmi_expand_inventory_images(t.state))),'[]') from private.farmi_shared_inventory t),
 'account_workspaces',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.farmi_account_workspaces t),
 'invoice_registry',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_invoice_registry t),
 'fiscal_runtime',(select coalesce(jsonb_agg(to_jsonb(t) order by singleton),'[]') from private.farmi_fiscal_runtime t),
 'fiscal_versions',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from private.farmi_fiscal_authorization_versions t),
 'fiscal_snapshots',(select coalesce(jsonb_agg(to_jsonb(t) order by invoice_number),'[]') from private.farmi_internal_fiscal_snapshots t),
 'fiscal_credit_drafts',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from private.farmi_internal_credit_note_drafts t),
 'fiscal_debit_drafts',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from private.farmi_internal_debit_note_drafts t),
 'inventory_audit',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_inventory_audit t),
 'commercial_audit',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_commercial_audit t),
 'collection_receipts',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_company_collection_receipts t),
 'hr_employees',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_employees t),
 'hr_attendance',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_attendance t),
 'hr_leave_requests',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_leave_requests t),
 'account_roles',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'role',u.raw_app_meta_data->'farmi_role','active',u.raw_app_meta_data->'farmi_active','permissions',u.raw_app_meta_data->'farmi_permissions')),'[]') from auth.users u where u.raw_app_meta_data?'farmi_role')
 ) into v_payload;
 return v_payload;
end $payload$;
revoke all on function private.farmi_export_current_backup_payload() from public,anon,authenticated,service_role;

create or replace function public.farmi_export_current_backup_verified()
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='120s' as $export$
declare actor uuid; p jsonb; canonical text; byte_count bigint; hash_value text; export_id uuid; created timestamptz; registry_count bigint;
begin
 perform private.farmi_require_backup_admin();
 actor:=auth.uid();
 if actor is null then raise exception 'Administrator required' using errcode='42501';end if;
 -- Require the installed fiscal schema; never silently return V1.
 if to_regclass('private.farmi_fiscal_runtime') is null then raise exception 'Fiscal backup schema required' using errcode='55000';end if;
 if not pg_try_advisory_xact_lock(823041,1) then raise exception 'Another backup operation is running' using errcode='55P03';end if;
 if exists(select 1 from private.farmi_current_backup_exports where created_at>now()-interval '5 minutes') then raise exception 'Wait five minutes between direct exports' using errcode='55000';end if;
 p:=private.farmi_export_current_backup_payload();
 if p->>'format' is distinct from 'farmi-logical-backup-v2' or jsonb_typeof(p->'invoice_registry') is distinct from 'array' or exists(select 1 from unnest(array['fiscal_runtime','fiscal_versions','fiscal_snapshots','fiscal_credit_drafts','fiscal_debit_drafts']) k(key) where jsonb_typeof(p->k.key) is distinct from 'array') or p->'fiscal_runtime' not in ('[{"singleton":true,"enabled":false}]'::jsonb,'[{"singleton":true,"enabled":true}]'::jsonb) then raise exception 'Unexpected backup format' using errcode='22023';end if;
 canonical:=p::text;
 byte_count:=octet_length(convert_to(canonical,'UTF8'));
 -- Explicit response bound; not a new storage quota. No fallback to a
 -- partial backup if an environment exceeds the safe response size.
 if byte_count>67108864 then raise exception 'Direct export exceeds safe response size; use an independent database backup' using errcode='54000';end if;
 hash_value:=encode(extensions.digest(convert_to(canonical,'UTF8'),'sha256'),'hex');
 registry_count:=jsonb_array_length(p->'invoice_registry');
 insert into private.farmi_current_backup_exports(actor_id,checksum,bytes,invoice_count,format)
 values(actor,hash_value,byte_count,registry_count,'farmi-logical-backup-v2') returning id,created_at into export_id,created;
 return jsonb_build_object('format','farmi-verified-export-v1','id',export_id,'checksum',hash_value,'payloadText',canonical,'payloadFormat','farmi-logical-backup-v2','createdAt',created,'invoiceCount',registry_count);
end $export$;
revoke all on function public.farmi_export_current_backup_verified() from public,anon,authenticated,service_role;
grant execute on function public.farmi_export_current_backup_verified() to authenticated;
