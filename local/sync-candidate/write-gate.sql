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
