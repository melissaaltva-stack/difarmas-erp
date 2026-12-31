-- CANDIDATE ONLY. Never deployed; no public or service-role access.
-- Stable function uses one MVCC read snapshot; metadata only is classified.
CREATE SCHEMA sync_bootstrap_candidate;
REVOKE ALL ON SCHEMA sync_bootstrap_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_bootstrap_candidate.describe(p_rows jsonb,p_include boolean) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object('count',jsonb_array_length(p_rows),'sha256',encode(sha256(convert_to(p_rows::text,'UTF8')),'hex'))
 || CASE WHEN p_include THEN jsonb_build_object('rowsText',p_rows::text) ELSE '{}'::jsonb END
$$;
CREATE FUNCTION sync_bootstrap_candidate.export_snapshot() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='120s' AS $$
DECLARE
 authoritative constant text[]:=array['public.erp_state','public.farmi_account_workspaces','public.hr_employees','public.hr_attendance','public.hr_leave_requests','private.farmi_shared_inventory','private.farmi_catalog_image_assets','private.farmi_invoice_registry','private.farmi_cash_shifts','private.farmi_cash_shift_entries','private.farmi_branch_directory','private.farmi_inventory_audit','private.farmi_commercial_audit','private.farmi_company_collection_receipts','private.farmi_historical_sales','private.farmi_historical_sale_lines','private.farmi_historical_product_links','private.farmi_historical_link_reviews','private.farmi_store_publication','private.farmi_store_sanitary_history','private.farmi_store_sanitary_reviews','private.farmi_store_customers','private.farmi_delivery_zones','private.farmi_web_payment_events','private.farmi_web_request_history','private.farmi_web_requests']::text[];
 derived constant text[]:=array['private.farmi_inventory_movement_rows','private.farmi_sale_history_rows','private.farmi_purchase_history_rows','private.farmi_purchase_cost_rows','private.farmi_financial_history_rows','private.farmi_accounting_history_rows','private.farmi_lot_kardex_rows']::text[];
 policies constant text[]:=array['private.farmi_cash_shift_control','private.farmi_store_settings','private.farmi_web_payment_methods']::text[];
 excluded constant text[]:=array['private.admin_management_lock','private.farmi_backup_access_log','private.farmi_backups','private.farmi_current_backup_exports','private.farmi_web_challenge_receipts']::text[];
 observed text[]; expected text[]; k text; class text; r jsonb; accounts jsonb;
 tables jsonb:='{}'; projections jsonb:='{}'; config jsonb:='{}'; payload jsonb; body text;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Administrador requerido' USING ERRCODE='42501';END IF;
 SELECT array_agg(n.nspname||'.'||c.relname ORDER BY (n.nspname||'.'||c.relname) COLLATE "C") INTO observed
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p');
 SELECT array_agg(x ORDER BY x COLLATE "C") INTO expected FROM unnest(authoritative||derived||policies||excluded) x;
 IF observed IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Schema coverage mismatch; review new or missing tables before export' USING ERRCODE='55000';END IF;
 FOREACH k IN ARRAY authoritative||derived||policies LOOP
  IF k='private.farmi_shared_inventory' THEN
   -- Expand compact image pointers, but preserve source product/lot revisions.
   SELECT coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('state',private.farmi_expand_inventory_images(i.state)) ORDER BY i.singleton),'[]'::jsonb) INTO r FROM private.farmi_shared_inventory i;
  ELSE
   EXECUTE format($query$SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE "C"),'[]'::jsonb) FROM %I.%I t$query$,split_part(k,'.',1),split_part(k,'.',2)) INTO r;
  END IF;
  IF k=ANY(authoritative) THEN tables:=tables||jsonb_build_object(k,sync_bootstrap_candidate.describe(r,true));
  ELSIF k=ANY(derived) THEN projections:=projections||jsonb_build_object(k,sync_bootstrap_candidate.describe(r,false));
  ELSE config:=config||jsonb_build_object(k,sync_bootstrap_candidate.describe(r,true));
  END IF;
 END LOOP;
 -- Explicit allowlist of identity information, NEVER an auth.users row.
 -- Historic actor UUIDs in business tables remain evidence; provisioning fresh
 -- local credentials and verifying UUID mappings is a separate restore step.
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,
  'username',u.raw_user_meta_data->>'username','name',coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name'),
  'role',u.raw_app_meta_data->'farmi_role','active',u.raw_app_meta_data->'farmi_active',
  'permissions',u.raw_app_meta_data->'farmi_permissions','posEditProduct',u.raw_app_meta_data->'farmi_pos_edit_product',
  'banned',u.banned_until IS NOT NULL AND u.banned_until>now())
  ORDER BY u.id),'[]'::jsonb) INTO accounts
 FROM auth.users u WHERE u.raw_app_meta_data?'farmi_role' OR EXISTS(SELECT 1 FROM private.farmi_store_customers c WHERE c.user_id=u.id);
 payload:=jsonb_build_object('format','farmi-sync-bootstrap-v1','createdAt',now(),'createdBy',auth.uid(),'tables',tables,
 'derived',projections,'policy',config,'excluded',to_jsonb(excluded),'accounts',sync_bootstrap_candidate.describe(accounts,true));
 body:=payload::text;
 IF octet_length(convert_to(body,'UTF8'))>67108864 THEN RAISE EXCEPTION 'Bootstrap export exceeds maximum; use a reviewed streaming path' USING ERRCODE='54000';END IF;
 RETURN jsonb_build_object('format','farmi-sync-bootstrap-envelope-v1','payloadText',body,'checksum',encode(sha256(convert_to(body,'UTF8')),'hex'));
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_bootstrap_candidate FROM PUBLIC,anon,authenticated,service_role;
