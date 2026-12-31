-- TEST CANDIDATE ONLY. Does not expose a replay bypass or install automatically.
-- In cloud mode, an exclusive local grant blocks every classified commercial
-- table write, including direct owner DML and TRUNCATE. Authority transfer must
-- not acquire business-row locks while holding the authority mutex.
CREATE SCHEMA sync_gate_candidate;
REVOKE ALL ON SCHEMA sync_gate_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_gate_candidate.control(singleton boolean PRIMARY KEY CHECK(singleton),enabled boolean NOT NULL DEFAULT false,node_kind text NOT NULL DEFAULT 'cloud' CHECK(node_kind IN ('cloud','local')),online_journal boolean NOT NULL DEFAULT false,mirror_device uuid,CHECK(NOT online_journal OR mirror_device IS NOT NULL));
INSERT INTO sync_gate_candidate.control(singleton,enabled) VALUES(true,false);
-- Only an internal fixed-command receiver can establish this transaction-bound
-- context. Browser roles cannot write or read it; no user-modifiable GUC bypass.
CREATE TABLE sync_gate_candidate.replay_context(
 backend integer NOT NULL, tx bigint NOT NULL, device uuid NOT NULL, epoch bigint NOT NULL, actor uuid NOT NULL,
 command_kind text, event_time timestamptz, is_replay boolean NOT NULL DEFAULT false, operation_id uuid,
 PRIMARY KEY(backend,tx)
);
CREATE FUNCTION sync_gate_candidate.require_cloud_authority() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE active boolean; holder uuid; generation bigint; mode text; journal_required boolean; paired uuid;
BEGIN
 SELECT enabled,node_kind,online_journal,mirror_device INTO STRICT active,mode,journal_required,paired FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF active THEN
  -- SHARE conflicts with grant_offline's FOR UPDATE. A mutation that began
  -- before the handoff commits completes first; later mutations fail closed.
  SELECT device,epoch INTO STRICT holder,generation FROM sync_candidate.authority WHERE singleton FOR SHARE;
  IF holder IS NULL AND (mode='local' OR journal_required) AND NOT EXISTS(
   SELECT 1 FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.device=paired AND x.epoch=generation AND x.actor=auth.uid()
  ) THEN
   IF mode='local' THEN RAISE EXCEPTION 'Local writes require confirmed authority' USING ERRCODE='55000';ELSE RAISE EXCEPTION 'Online journal required' USING ERRCODE='55000';END IF;
  END IF;
  IF holder IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.device=holder AND x.epoch=generation AND x.actor=auth.uid()) THEN RAISE EXCEPTION 'Local authority holds commercial writes' USING ERRCODE='55000';END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_gate_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_gate_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_accounting_history_rows FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_branch_directory FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_cash_shift_control FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_cash_shift_entries FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_cash_shifts FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
-- Hash the bytes once at insertion/installation, not at every sale.
-- Existing wrong content fails installation before authority activation.
ALTER TABLE private.farmi_catalog_image_assets ADD CONSTRAINT farmi_candidate_asset_content_hash CHECK(content_hash=encode(sha256(convert_to(image_source,'UTF8')),'hex'));
CREATE FUNCTION sync_gate_candidate.require_immutable_asset() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM sync_gate_candidate.control WHERE singleton AND enabled) THEN RAISE EXCEPTION 'Active catalog assets are immutable';END IF;RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION sync_gate_candidate.require_immutable_asset() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER farmi_candidate_asset_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON private.farmi_catalog_image_assets FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_immutable_asset();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_catalog_image_assets FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_commercial_audit FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_company_collection_receipts FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_delivery_zones FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_financial_history_rows FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_historical_link_reviews FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_historical_product_links FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_historical_sale_lines FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_historical_sales FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_inventory_audit FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_inventory_movement_rows FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_invoice_registry FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_lot_kardex_rows FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_purchase_cost_rows FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_purchase_history_rows FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_sale_history_rows FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_shared_inventory FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_store_customers FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_store_publication FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_store_sanitary_history FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_store_sanitary_reviews FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_store_settings FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_web_payment_events FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_web_payment_methods FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_web_request_history FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON private.farmi_web_requests FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.erp_state FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.farmi_account_workspaces FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.hr_attendance FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.hr_employees FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();
CREATE TRIGGER farmi_candidate_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.hr_leave_requests FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_cloud_authority();


-- Auth credentials and provider/session bookkeeping are never replicated.
-- Only ERP identity metadata is frozen here; portal-only identities may
-- continue their independent authentication lifecycle.
CREATE FUNCTION sync_gate_candidate.require_identity_authority() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;changed boolean;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled THEN IF TG_OP='DELETE' THEN RETURN OLD;ELSIF TG_OP='TRUNCATE' THEN RETURN NULL;ELSE RETURN NEW;END IF;END IF;
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'Identity truncate forbidden' USING ERRCODE='55000';END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.id='00000000-0000-4000-8000-000000000000'::uuid THEN RAISE EXCEPTION 'Reserved identity forbidden';END IF;
  changed:=NEW.raw_app_meta_data->>'farmi_role' IS NOT NULL;
  IF NEW.raw_app_meta_data->>'farmi_sync_portal_shadow' IS NOT NULL AND (cfg.node_kind<>'local' OR NEW.raw_app_meta_data->>'farmi_sync_portal_shadow'<>NEW.id::text OR coalesce(NEW.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active','farmi_permissions','farmi_pos_edit_product','farmi_admin','farmi_sync_provision_id']) THEN RAISE EXCEPTION 'Invalid independent portal shadow';END IF;
  IF NEW.raw_app_meta_data->>'farmi_sync_provision_id' IS NOT NULL THEN
   IF NEW.raw_app_meta_data->>'farmi_sync_provision_id'<>NEW.id::text OR coalesce(NEW.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active','farmi_permissions','farmi_pos_edit_product','farmi_admin'] THEN RAISE EXCEPTION 'Invalid provider identity stage';END IF;
   IF cfg.node_kind='cloud' THEN
    PERFORM 1 FROM sync_transport_candidate.identity_provision_intents i WHERE i.request_id=NEW.id AND i.finished_at IS NULL AND i.cancelled_at IS NULL AND i.plan->>'email'=NEW.email AND i.plan->>'name'=NEW.raw_user_meta_data->>'full_name' AND i.plan->>'username'=coalesce(NEW.raw_user_meta_data->>'username','') FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Provider identity stage not reserved';END IF;
   END IF;
  END IF;
 ELSIF TG_OP='DELETE' THEN changed:=OLD.raw_app_meta_data->>'farmi_role' IS NOT NULL OR OLD.raw_app_meta_data->>'farmi_sync_provision_id' IS NOT NULL OR OLD.raw_app_meta_data->>'farmi_sync_portal_shadow' IS NOT NULL;
 ELSE
  -- GoTrue creates an unprivileged row and may set app_metadata in a
  -- subsequent UPDATE in the same provider transaction. Permit ONLY the
  -- first exact reservation marker; adding ERP access still requires the
  -- signed journal and all later stage identity changes remain fenced.
  IF OLD.raw_app_meta_data->>'farmi_sync_provision_id' IS NULL
     AND NEW.raw_app_meta_data->>'farmi_sync_provision_id'=NEW.id::text
     AND (OLD.id,OLD.email,OLD.banned_until,OLD.deleted_at) IS NOT DISTINCT FROM (NEW.id,NEW.email,NEW.banned_until,NEW.deleted_at)
     AND NOT (coalesce(OLD.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active','farmi_permissions','farmi_pos_edit_product','farmi_admin'])
     AND NOT (coalesce(NEW.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active','farmi_permissions','farmi_pos_edit_product','farmi_admin']) THEN
   IF cfg.node_kind='cloud' THEN
    PERFORM 1 FROM sync_transport_candidate.identity_provision_intents i WHERE i.request_id=NEW.id AND i.finished_at IS NULL AND i.cancelled_at IS NULL AND i.plan->>'email'=NEW.email AND i.plan->>'name'=NEW.raw_user_meta_data->>'full_name' AND i.plan->>'username'=coalesce(NEW.raw_user_meta_data->>'username','') FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Provider identity stage not reserved';END IF;
   END IF;
   RETURN NEW;
  END IF;
  IF OLD.raw_app_meta_data->>'farmi_sync_portal_shadow' IS NULL AND NEW.raw_app_meta_data->>'farmi_sync_portal_shadow'=NEW.id::text
     AND cfg.node_kind='local' AND (OLD.id,OLD.email,OLD.banned_until,OLD.deleted_at) IS NOT DISTINCT FROM (NEW.id,NEW.email,NEW.banned_until,NEW.deleted_at)
     AND NOT (coalesce(OLD.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active','farmi_permissions','farmi_pos_edit_product','farmi_admin','farmi_sync_provision_id'])
     AND NOT (coalesce(NEW.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active','farmi_permissions','farmi_pos_edit_product','farmi_admin','farmi_sync_provision_id']) THEN RETURN NEW;END IF;
  changed:=(OLD.raw_app_meta_data->>'farmi_role' IS NOT NULL OR NEW.raw_app_meta_data->>'farmi_role' IS NOT NULL OR OLD.raw_app_meta_data->>'farmi_sync_provision_id' IS NOT NULL OR NEW.raw_app_meta_data->>'farmi_sync_provision_id' IS NOT NULL OR OLD.raw_app_meta_data->>'farmi_sync_portal_shadow' IS NOT NULL OR NEW.raw_app_meta_data->>'farmi_sync_portal_shadow' IS NOT NULL)
    AND (OLD.id,OLD.email,OLD.banned_until,OLD.deleted_at,OLD.raw_app_meta_data->'farmi_role',OLD.raw_app_meta_data->'farmi_active',OLD.raw_app_meta_data->'farmi_permissions',OLD.raw_app_meta_data->'farmi_pos_edit_product',OLD.raw_app_meta_data->'farmi_admin',OLD.raw_app_meta_data->'farmi_sync_provision_id',OLD.raw_app_meta_data->'farmi_sync_portal_shadow',OLD.raw_user_meta_data->'username',OLD.raw_user_meta_data->'full_name') IS DISTINCT FROM
        (NEW.id,NEW.email,NEW.banned_until,NEW.deleted_at,NEW.raw_app_meta_data->'farmi_role',NEW.raw_app_meta_data->'farmi_active',NEW.raw_app_meta_data->'farmi_permissions',NEW.raw_app_meta_data->'farmi_pos_edit_product',NEW.raw_app_meta_data->'farmi_admin',NEW.raw_app_meta_data->'farmi_sync_provision_id',NEW.raw_app_meta_data->'farmi_sync_portal_shadow',NEW.raw_user_meta_data->'username',NEW.raw_user_meta_data->'full_name');
 END IF;
 IF TG_OP='UPDATE' AND OLD.raw_app_meta_data->>'farmi_sync_portal_shadow' IS NOT NULL AND changed THEN RAISE EXCEPTION 'Portal placeholder identity is immutable';END IF;
 IF changed THEN
  SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
  IF TG_OP<>'UPDATE' OR NOT cfg.online_journal OR a.device IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.device=cfg.mirror_device AND x.epoch=a.epoch AND x.actor=auth.uid() AND x.command_kind IN ('identity.access','identity.provision') AND (cfg.node_kind='cloud' AND NOT x.is_replay OR cfg.node_kind='local' AND x.is_replay)
  ) THEN RAISE EXCEPTION 'ERP identity requires cloud journal authority' USING ERRCODE='55000';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
CREATE TRIGGER farmi_candidate_identity_gate BEFORE INSERT OR UPDATE OF id,email,banned_until,deleted_at,raw_app_meta_data,raw_user_meta_data OR DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION sync_gate_candidate.require_identity_authority();
CREATE TRIGGER farmi_candidate_identity_truncate BEFORE TRUNCATE ON auth.users FOR EACH STATEMENT EXECUTE FUNCTION sync_gate_candidate.require_identity_authority();
REVOKE ALL ON FUNCTION sync_gate_candidate.require_identity_authority() FROM PUBLIC,anon,authenticated,service_role;
