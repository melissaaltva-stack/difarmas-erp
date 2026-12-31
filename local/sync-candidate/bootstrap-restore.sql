-- Candidate SQL transaction, no API grant. Install only in separately
-- provisioned local Docker profile; does not provision credentials, connect
-- networks or activate sync. Operating-system isolation is required as well.
DO $$ BEGIN
 IF to_regclass('farmi_restore_target_v1.marker') IS NULL OR to_regprocedure('private.farmi_local_no_cai()') IS NULL THEN
  RAISE EXCEPTION 'Dedicated local restore profile required';
 END IF;
END $$;

CREATE FUNCTION sync_bootstrap_candidate.restore_snapshot(p_body text,p_checksum text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 early constant text[]:=array['private.farmi_inventory_audit','private.farmi_commercial_audit','private.farmi_invoice_registry','private.farmi_catalog_image_assets'];
 late constant text[]:=array['private.farmi_branch_directory','public.farmi_account_workspaces','public.hr_employees','public.hr_attendance','public.hr_leave_requests','private.farmi_cash_shifts','private.farmi_cash_shift_entries','private.farmi_company_collection_receipts','private.farmi_historical_sales','private.farmi_historical_sale_lines','private.farmi_historical_product_links','private.farmi_historical_link_reviews','private.farmi_store_publication','private.farmi_store_sanitary_reviews','private.farmi_store_sanitary_history','private.farmi_store_customers','private.farmi_delivery_zones','private.farmi_web_requests','private.farmi_web_request_history','private.farmi_web_payment_events'];
 audits constant text[]:=array['private.farmi_inventory_audit','private.farmi_commercial_audit'];
 tables text[]:=early||late||array['public.erp_state','private.farmi_shared_inventory'];
 k text; qualified text; n bigint; seq record; next_value bigint; snapshot jsonb; target_before jsonb; target_after jsonb;
 p jsonb; section jsonb; rows jsonb; w jsonb; adj jsonb; actor uuid; matched bigint;
BEGIN
 IF to_regclass('farmi_restore_target_v1.marker') IS NULL OR to_regprocedure('private.farmi_local_no_cai()') IS NULL THEN RAISE EXCEPTION 'Dedicated local restore profile required';END IF;
 IF session_user<>current_user OR NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE c.oid='farmi_restore_target_v1.marker'::regclass AND r.rolname=current_user AND (r.rolsuper OR current_user IN ('postgres','supabase_admin'))) THEN RAISE EXCEPTION 'Local owner required' USING ERRCODE='42501';END IF;
 PERFORM private.farmi_require_backup_admin(); actor:=auth.uid();
 IF actor IS NULL THEN RAISE EXCEPTION 'Restore administrator required';END IF;
 IF p_body IS NULL OR p_checksum IS NULL OR octet_length(convert_to(p_body,'UTF8')) NOT BETWEEN 1 AND 67108864 OR p_checksum!~'^[0-9a-f]{64}$' OR encode(sha256(convert_to(p_body,'UTF8')),'hex')<>p_checksum THEN RAISE EXCEPTION 'Bootstrap checksum mismatch';END IF;
 p:=p_body::jsonb;
 IF p->>'format' IS DISTINCT FROM 'farmi-sync-bootstrap-v1' THEN RAISE EXCEPTION 'Invalid bootstrap format';END IF;
 IF p->>'createdBy' IS DISTINCT FROM actor::text THEN RAISE EXCEPTION 'Restore actor differs from source export administrator';END IF;
 -- Serialize with the marker and refuse a repeat even if rows were later lost.
 PERFORM 1 FROM farmi_restore_target_v1.marker WHERE singleton AND profile='farmi-testing-restore-isolated-v1' AND restored_checksum IS NULL AND (prepared_checksum IS NULL OR prepared_checksum=p_checksum) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profile already restored or not pristine';END IF;
 LOCK TABLE auth.users IN SHARE ROW EXCLUSIVE MODE;
 -- Prevent any concurrent use during import; no live UI should be running.
 FOREACH k IN ARRAY tables LOOP
  qualified:=format('%I.%I',split_part(k,'.',1),split_part(k,'.',2));
  EXECUTE 'LOCK TABLE '||qualified||' IN ACCESS EXCLUSIVE MODE';
  EXECUTE 'SELECT count(*) FROM '||qualified INTO n;
  IF (k IN ('private.farmi_shared_inventory','private.farmi_branch_directory') AND n<>1) OR (k NOT IN ('private.farmi_shared_inventory','private.farmi_branch_directory') AND n<>0) THEN RAISE EXCEPTION 'Target not pristine: %',k;END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM private.farmi_shared_inventory WHERE singleton AND state->'products'='[]'::jsonb AND state->'inventoryMovements'='[]'::jsonb) OR NOT EXISTS(SELECT 1 FROM private.farmi_branch_directory WHERE principal AND code='PRINCIPAL' AND name='DIFARMÁS' AND location='' AND updated_by IS NULL) THEN RAISE EXCEPTION 'Target not pristine';END IF;
 LOCK TABLE private.farmi_store_settings,private.farmi_web_payment_methods,private.farmi_cash_shift_control IN ACCESS EXCLUSIVE MODE;
 IF NOT EXISTS(SELECT 1 FROM private.farmi_store_settings WHERE singleton AND NOT enabled AND NOT requests_enabled AND NOT wholesale_enabled)
 OR EXISTS(SELECT 1 FROM private.farmi_web_payment_methods WHERE enabled) THEN RAISE EXCEPTION 'Target store must remain disabled';END IF;
 snapshot:=sync_bootstrap_candidate.export_snapshot();
 target_before:=(snapshot->>'payloadText')::jsonb;
 -- Validate the complete schema classification and checksums, not just a subset.
 IF (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(p->'tables') x) IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(tables) x)
 OR (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(p->'derived') x) IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(target_before->'derived') x)
 OR (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(p->'policy') x) IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(target_before->'policy') x)
 OR p->'excluded' IS DISTINCT FROM target_before->'excluded' THEN RAISE EXCEPTION 'Source coverage mismatch';END IF;
 FOR section IN SELECT value FROM jsonb_each(p->'tables') UNION ALL SELECT value FROM jsonb_each(p->'policy') UNION ALL SELECT p->'accounts' LOOP
  IF jsonb_typeof(section) IS DISTINCT FROM 'object' OR section->>'sha256' IS NULL OR section->>'rowsText' IS NULL OR encode(sha256(convert_to(section->>'rowsText','UTF8')),'hex') IS DISTINCT FROM section->>'sha256' OR jsonb_array_length((section->>'rowsText')::jsonb) IS DISTINCT FROM (section->>'count')::int THEN RAISE EXCEPTION 'Source section checksum mismatch';END IF;
 END LOOP;
 rows:=(p->'accounts'->>'rowsText')::jsonb;
 -- Preserve exact identity UUIDs; fresh credentials are provided externally.
 SELECT count(*) INTO matched FROM jsonb_array_elements(rows)a JOIN auth.users u ON u.id=(a->>'id')::uuid
 WHERE lower(u.email)=lower(a->>'email')
 AND u.raw_user_meta_data->>'username' IS NOT DISTINCT FROM a->>'username'
 AND coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name') IS NOT DISTINCT FROM a->>'name'
 AND u.raw_app_meta_data->>'farmi_role' IS NOT DISTINCT FROM a->>'role'
 AND u.raw_app_meta_data->'farmi_active' IS NOT DISTINCT FROM to_jsonb(coalesce((a->>'active')::boolean,false) AND a->>'role' IS NOT NULL AND NOT coalesce((a->>'banned')::boolean,true))
 AND nullif(u.raw_app_meta_data->'farmi_permissions','null'::jsonb) IS NOT DISTINCT FROM nullif(a->'permissions','null'::jsonb)
 AND nullif(u.raw_app_meta_data->'farmi_pos_edit_product','null'::jsonb) IS NOT DISTINCT FROM nullif(a->'posEditProduct','null'::jsonb);
 IF matched<>jsonb_array_length(rows) OR (SELECT count(*) FROM auth.users)<>matched OR (SELECT count(DISTINCT a->>'id') FROM jsonb_array_elements(rows)a)<>matched THEN RAISE EXCEPTION 'Target identity mapping mismatch';END IF;
 -- Never import fiscal authority; no CAI copied even if a source file is valid.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements((p->'tables'->'public.erp_state'->>'rowsText')::jsonb)e WHERE nullif(btrim(coalesce(e#>>'{state,settings,billingInfo,cai}','')),'') IS NOT NULL) THEN RAISE EXCEPTION 'Fiscal authorization requires review';END IF;
 UPDATE private.farmi_cash_shift_control SET enabled=false WHERE singleton;
 -- Original historical audits and assets precede restored snapshots.
 FOREACH k IN ARRAY early LOOP
  qualified:=format('%I.%I',split_part(k,'.',1),split_part(k,'.',2));
  EXECUTE format('INSERT INTO %s OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(NULL::%s,$1)',qualified,qualified) USING (p->'tables'->k->>'rowsText')::jsonb;
  FOR seq IN SELECT a.attname col,pg_get_serial_sequence(k,a.attname) sequence FROM pg_attribute a WHERE a.attrelid=k::regclass AND a.attidentity IN ('a','d') LOOP
   IF seq.sequence IS NULL THEN RAISE EXCEPTION 'Unknown identity sequence';END IF;
   EXECUTE format('SELECT greatest(1,coalesce(max(%I)::bigint,0)+1) FROM %s',seq.col,qualified) INTO next_value;
   EXECUTE format('ALTER SEQUENCE %s RESTART WITH %s',seq.sequence::regclass,next_value);
  END LOOP;
 END LOOP;
 INSERT INTO public.erp_state(user_id,state,updated_at)
 SELECT e.user_id,CASE WHEN e.state?'saleAdjustments' THEN jsonb_set(e.state,'{saleAdjustments}','[]'::jsonb) ELSE e.state END,e.updated_at
 FROM jsonb_populate_recordset(NULL::public.erp_state,(p->'tables'->'public.erp_state'->>'rowsText')::jsonb)e;
 FOR w IN SELECT value FROM jsonb_array_elements((p->'tables'->'public.erp_state'->>'rowsText')::jsonb) LOOP
  IF jsonb_typeof(w->'state'->'saleAdjustments')='array' THEN
   FOR adj IN SELECT value FROM jsonb_array_elements(w->'state'->'saleAdjustments') LOOP
    UPDATE public.erp_state SET state=jsonb_set(state,'{saleAdjustments}',state->'saleAdjustments'||jsonb_build_array(adj)) WHERE user_id=(w->>'user_id')::uuid;
   END LOOP;
  END IF;
 END LOOP;
 UPDATE public.erp_state t SET state=e.state,updated_at=e.updated_at FROM jsonb_populate_recordset(NULL::public.erp_state,(p->'tables'->'public.erp_state'->>'rowsText')::jsonb)e WHERE t.user_id=e.user_id;
 UPDATE private.farmi_shared_inventory t SET revision=e.revision,updated_at=e.updated_at,state=jsonb_set(e.state,'{products}',private.farmi_pack_catalog_images(e.state->'products')) FROM jsonb_populate_recordset(NULL::private.farmi_shared_inventory,(p->'tables'->'private.farmi_shared_inventory'->>'rowsText')::jsonb)e WHERE t.singleton=e.singleton;
 DELETE FROM private.farmi_branch_directory WHERE principal AND code='PRINCIPAL' AND name='DIFARMÁS' AND location='' AND updated_by IS NULL;
 FOREACH k IN ARRAY late LOOP
  qualified:=format('%I.%I',split_part(k,'.',1),split_part(k,'.',2));
  EXECUTE format('INSERT INTO %s OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(NULL::%s,$1)',qualified,qualified) USING (p->'tables'->k->>'rowsText')::jsonb;
  FOR seq IN SELECT a.attname col,pg_get_serial_sequence(k,a.attname) sequence FROM pg_attribute a WHERE a.attrelid=k::regclass AND a.attidentity IN ('a','d') LOOP
   IF seq.sequence IS NULL THEN RAISE EXCEPTION 'Unknown identity sequence';END IF;
   EXECUTE format('SELECT greatest(1,coalesce(max(%I)::bigint,0)+1) FROM %s',seq.col,qualified) INTO next_value;
   EXECUTE format('ALTER SEQUENCE %s RESTART WITH %s',seq.sequence::regclass,next_value);
  END LOOP;
 END LOOP;
 UPDATE private.farmi_cash_shift_control SET enabled=true WHERE singleton;
 snapshot:=sync_bootstrap_candidate.export_snapshot();target_after:=(snapshot->>'payloadText')::jsonb;
 FOREACH k IN ARRAY tables LOOP
  IF NOT k=ANY(audits) THEN
   IF target_after->'tables'->k IS DISTINCT FROM p->'tables'->k THEN RAISE EXCEPTION 'Recovered table differs: %',k;END IF;
  ELSE
   qualified:=format('%I.%I',split_part(k,'.',1),split_part(k,'.',2));
   rows:=(p->'tables'->k->>'rowsText')::jsonb;
   EXECUTE format('SELECT count(*) FROM (SELECT x FROM jsonb_array_elements($1)x EXCEPT ALL SELECT to_jsonb(t) FROM %s t) differences',qualified) INTO n USING rows;
   IF n<>0 THEN RAISE EXCEPTION 'Audit history changed: %',k;END IF;
   EXECUTE format('SELECT count(*) FROM %s t WHERE t.id>(SELECT coalesce(max((x->>''id'')::bigint),0) FROM jsonb_array_elements($1)x) AND t.actor_id IS DISTINCT FROM $2',qualified) INTO n USING rows,actor;
   IF n<>0 THEN RAISE EXCEPTION 'Unattributed recovery audit: %',k;END IF;
  END IF;
 END LOOP;
 IF target_after->'derived' IS DISTINCT FROM p->'derived' THEN RAISE EXCEPTION 'Derived projection mismatch';END IF;
 IF NOT EXISTS(SELECT 1 FROM private.farmi_cash_shift_control WHERE singleton AND enabled) THEN RAISE EXCEPTION 'Cash gate unavailable';END IF;
 IF target_after->'policy'->'private.farmi_store_settings' IS DISTINCT FROM target_before->'policy'->'private.farmi_store_settings' OR target_after->'policy'->'private.farmi_web_payment_methods' IS DISTINCT FROM target_before->'policy'->'private.farmi_web_payment_methods' THEN RAISE EXCEPTION 'Local policy changed';END IF;
 INSERT INTO farmi_restore_target_v1.source_policy(singleton,source_checksum,source_policy)
 VALUES(true,p_checksum,jsonb_build_object('private.farmi_store_settings',p->'policy'->'private.farmi_store_settings','private.farmi_web_payment_methods',p->'policy'->'private.farmi_web_payment_methods'));
 UPDATE farmi_restore_target_v1.marker SET restored_checksum=p_checksum,restored_at=clock_timestamp() WHERE singleton;
 RETURN jsonb_build_object('restored',true,'checksum',p_checksum);
END $$;
REVOKE ALL ON FUNCTION sync_bootstrap_candidate.restore_snapshot(text,text) FROM PUBLIC,anon,authenticated,service_role;
