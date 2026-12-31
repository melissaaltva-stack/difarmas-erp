-- Candidate local snapshot hold only. No enable/bypass procedure exists.
-- Install in the distinct, fresh restore profile BEFORE restoring records.
-- Once the restore transaction commits its fingerprint, every classified
-- business mutation is denied until a reviewed sync migration replaces this.
CREATE FUNCTION farmi_restore_target_v1.snapshot_is_held() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE checksum text;
BEGIN
 SELECT restored_checksum INTO STRICT checksum FROM farmi_restore_target_v1.marker WHERE singleton FOR SHARE;
 RETURN checksum IS NOT NULL;
END $$;
CREATE FUNCTION farmi_restore_target_v1.block_snapshot_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF farmi_restore_target_v1.snapshot_is_held() THEN
  RAISE EXCEPTION 'Farmi Local: copia de solo lectura; sincronizacion no activa' USING ERRCODE='55000';
 END IF;
 RETURN NULL;
END $$;
DO $hold$
DECLARE t text; targets constant text[]:=array[
 'public.erp_state','public.farmi_account_workspaces','public.hr_employees','public.hr_attendance','public.hr_leave_requests',
 'private.farmi_shared_inventory','private.farmi_catalog_image_assets','private.farmi_invoice_registry','private.farmi_cash_shifts','private.farmi_cash_shift_entries','private.farmi_branch_directory',
 'private.farmi_inventory_audit','private.farmi_commercial_audit','private.farmi_company_collection_receipts',
 'private.farmi_historical_sales','private.farmi_historical_sale_lines','private.farmi_historical_product_links','private.farmi_historical_link_reviews',
 'private.farmi_store_publication','private.farmi_store_sanitary_history','private.farmi_store_sanitary_reviews','private.farmi_store_customers',
 'private.farmi_delivery_zones','private.farmi_web_payment_events','private.farmi_web_request_history','private.farmi_web_requests',
 'private.farmi_inventory_movement_rows','private.farmi_sale_history_rows','private.farmi_purchase_history_rows','private.farmi_purchase_cost_rows','private.farmi_financial_history_rows','private.farmi_accounting_history_rows','private.farmi_lot_kardex_rows',
 'private.farmi_cash_shift_control','private.farmi_store_settings','private.farmi_web_payment_methods'
 ];
BEGIN
 FOREACH t IN ARRAY targets LOOP
  EXECUTE format('CREATE TRIGGER farmi_initial_snapshot_hold BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I.%I FOR EACH STATEMENT EXECUTE FUNCTION farmi_restore_target_v1.block_snapshot_write()',split_part(t,'.',1),split_part(t,'.',2));
 END LOOP;
END $hold$;
-- Preserve password changes and login/session bookkeeping, while preventing
-- local identity/permission changes from diverging before synchronization.
CREATE FUNCTION farmi_restore_target_v1.block_identity_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF farmi_restore_target_v1.snapshot_is_held() THEN
  IF TG_OP IN ('INSERT','DELETE') THEN RAISE EXCEPTION 'Farmi Local: usuarios en solo lectura' USING ERRCODE='55000';END IF;
  IF OLD.id IS DISTINCT FROM NEW.id OR OLD.email IS DISTINCT FROM NEW.email OR OLD.banned_until IS DISTINCT FROM NEW.banned_until OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at
   OR OLD.raw_app_meta_data->'farmi_role' IS DISTINCT FROM NEW.raw_app_meta_data->'farmi_role'
   OR OLD.raw_app_meta_data->'farmi_active' IS DISTINCT FROM NEW.raw_app_meta_data->'farmi_active'
   OR OLD.raw_app_meta_data->'farmi_permissions' IS DISTINCT FROM NEW.raw_app_meta_data->'farmi_permissions'
   OR OLD.raw_app_meta_data->'farmi_pos_edit_product' IS DISTINCT FROM NEW.raw_app_meta_data->'farmi_pos_edit_product'
   OR OLD.raw_user_meta_data->'username' IS DISTINCT FROM NEW.raw_user_meta_data->'username'
   OR OLD.raw_user_meta_data->'full_name' IS DISTINCT FROM NEW.raw_user_meta_data->'full_name'
   THEN RAISE EXCEPTION 'Farmi Local: permisos e identidad en solo lectura' USING ERRCODE='55000';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER farmi_initial_identity_hold BEFORE INSERT OR UPDATE OF id,email,banned_until,deleted_at,raw_app_meta_data,raw_user_meta_data OR DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION farmi_restore_target_v1.block_identity_change();
CREATE TRIGGER farmi_initial_identity_truncate_hold BEFORE TRUNCATE ON auth.users FOR EACH STATEMENT EXECUTE FUNCTION farmi_restore_target_v1.block_snapshot_write();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA farmi_restore_target_v1 FROM PUBLIC,anon,authenticated,service_role;
