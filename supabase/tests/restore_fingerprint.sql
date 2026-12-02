-- Run only against synthetic CI databases. Compare data without printing it.
select md5(jsonb_build_object(
 'accounts',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from auth.users t),
 'personal',(select coalesce(jsonb_agg(to_jsonb(t) order by user_id),'[]') from public.erp_state t),
 'workspaces',(select coalesce(jsonb_agg(to_jsonb(t) order by user_id,scope),'[]') from public.farmi_account_workspaces t),
 'inventory',(select coalesce(jsonb_agg(to_jsonb(t) order by singleton),'[]') from private.farmi_shared_inventory t),
 'audit',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from private.farmi_inventory_audit t),
 'company_receipts',(select coalesce(jsonb_agg(to_jsonb(t) order by request_id),'[]') from private.farmi_company_collection_receipts t),
 'company_accounting_access',has_function_privilege('authenticated','public.farmi_company_accounting(text,text,text,integer)','EXECUTE'),
 'company_accounting_anon',has_function_privilege('anon','public.farmi_company_accounting(text,text,text,integer)','EXECUTE'),
 'company_receipts_access',has_table_privilege('authenticated','private.farmi_company_collection_receipts','SELECT'),
 'commercial_audit',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from private.farmi_commercial_audit t),
 'commercial_audit_access',has_table_privilege('authenticated','private.farmi_commercial_audit','SELECT'),
 'commercial_report_access',has_function_privilege('authenticated','public.farmi_company_operations(text,uuid,text,integer)','EXECUTE'),
 'registry',(select coalesce(jsonb_agg(to_jsonb(t) order by invoice_number),'[]') from private.farmi_invoice_registry t),
 'lock',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.admin_management_lock t),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname),'[]') from pg_policies p where schemaname in ('public','private')),
 'legacy_select',has_table_privilege('authenticated','public.erp_state','SELECT'),
 'legacy_update',has_table_privilege('authenticated','public.erp_state','UPDATE'),
 'rpc_access',has_function_privilege('authenticated','public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb)','EXECUTE')
)::text);
