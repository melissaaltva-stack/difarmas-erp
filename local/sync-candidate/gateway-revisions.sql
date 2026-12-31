-- Candidate revision-aware ingress. Synchronization carries semantic state,
-- not node-specific revision timestamps. Check the browser's snapshot at
-- the authoritative node, then journal the result in the same transaction.
CREATE TABLE sync_transport_candidate.command_revision_receipts(
 operation_id uuid PRIMARY KEY REFERENCES sync_transport_candidate.outbox(operation_id),
 actor uuid NOT NULL, expected_inventory uuid NOT NULL, expected_personal timestamptz,
 inventory_revision uuid NOT NULL, personal_revision timestamptz
);
ALTER TABLE sync_transport_candidate.command_revision_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_transport_candidate.command_revision_receipts FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_transport_candidate.enqueue_revision(p_mode text,p_actor uuid,p_operation uuid,p_kind text,p_payload jsonb,p_inventory uuid,p_personal timestamptz,p_grant jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;authz sync_candidate.authority%rowtype; prior sync_transport_candidate.command_revision_receipts%rowtype; retry boolean; inv uuid; personal timestamptz; packet jsonb; detail jsonb;
BEGIN
 IF p_actor IS NULL OR p_operation IS NULL OR p_inventory IS NULL OR p_mode NOT IN ('cloud','local') THEN RAISE EXCEPTION 'Invalid revision command';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_actor);
 PERFORM private.farmi_current_erp_access();
 PERFORM sync_identity_candidate.leave_service_actor(previous);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF cfg.enabled IS DISTINCT FROM true OR cfg.node_kind IS DISTINCT FROM p_mode OR cfg.online_journal IS DISTINCT FROM true OR cfg.mirror_device IS NULL THEN RAISE EXCEPTION 'Write fence required';END IF;
 SELECT * INTO STRICT authz FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO prior FROM sync_transport_candidate.command_revision_receipts WHERE operation_id=p_operation FOR UPDATE;
 retry:=FOUND;
 IF retry THEN
  IF (prior.actor,prior.expected_inventory,prior.expected_personal) IS DISTINCT FROM (p_actor,p_inventory,p_personal) THEN RAISE EXCEPTION 'Operation revision mismatch' USING ERRCODE='40001';END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Operation has no revision receipt';END IF;
  SELECT revision INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
  SELECT updated_at INTO STRICT personal FROM public.erp_state WHERE user_id=p_actor FOR UPDATE;
  IF (inv,personal) IS DISTINCT FROM (p_inventory,p_personal) THEN RAISE EXCEPTION 'Snapshot revision conflict' USING ERRCODE='40001';END IF;
 END IF;
 IF p_mode='cloud' THEN
  packet:=public.farmi_sync_service_enqueue_cloud_candidate(p_actor,p_operation,p_kind,p_payload);
 ELSE
  packet:=public.farmi_sync_local_enqueue_candidate(p_actor,p_operation,p_kind,p_payload,p_grant);
 END IF;
 IF retry THEN
  inv:=prior.inventory_revision;personal:=prior.personal_revision;
 ELSE
  SELECT revision INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton;
  SELECT updated_at INTO STRICT personal FROM public.erp_state WHERE user_id=p_actor;
  INSERT INTO sync_transport_candidate.command_revision_receipts VALUES(p_operation,p_actor,p_inventory,p_personal,inv,personal);
 END IF;
 IF p_kind='company.settlement' THEN
  SELECT c.result INTO STRICT detail FROM private.farmi_company_collection_receipts c WHERE c.request_id=p_operation AND c.actor_id=p_actor;
  RETURN jsonb_build_object('operation',packet,'inventory_revision',inv,'personal_revision',personal,'result',detail);
 END IF;
 RETURN jsonb_build_object('operation',packet,'inventory_revision',inv,'personal_revision',personal);
END $$;
CREATE FUNCTION public.farmi_sync_service_enqueue_cloud_revision_candidate(p_actor uuid,p_operation uuid,p_kind text,p_payload jsonb,p_inventory uuid,p_personal timestamptz) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT sync_transport_candidate.enqueue_revision('cloud',p_actor,p_operation,p_kind,p_payload,p_inventory,p_personal,NULL)
$$;
CREATE FUNCTION public.farmi_sync_local_enqueue_revision_candidate(p_actor uuid,p_operation uuid,p_kind text,p_payload jsonb,p_inventory uuid,p_personal timestamptz,p_grant jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT sync_transport_candidate.enqueue_revision('local',p_actor,p_operation,p_kind,p_payload,p_inventory,p_personal,p_grant)
$$;
REVOKE ALL ON FUNCTION sync_transport_candidate.enqueue_revision(text,uuid,uuid,text,jsonb,uuid,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.farmi_sync_service_enqueue_cloud_revision_candidate(uuid,uuid,text,jsonb,uuid,timestamptz),public.farmi_sync_local_enqueue_revision_candidate(uuid,uuid,text,jsonb,uuid,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_enqueue_cloud_revision_candidate(uuid,uuid,text,jsonb,uuid,timestamptz),public.farmi_sync_local_enqueue_revision_candidate(uuid,uuid,text,jsonb,uuid,timestamptz,jsonb) TO service_role;
