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
 PERFORM sync_candidate.require_actor(p_kind);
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
  SELECT updated_at INTO personal FROM public.erp_state WHERE user_id=p_actor FOR UPDATE;
  IF NOT FOUND AND p_kind IS DISTINCT FROM 'hr.record' THEN RAISE EXCEPTION 'Personal revision unavailable';END IF;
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
  SELECT updated_at INTO personal FROM public.erp_state WHERE user_id=p_actor;
  IF NOT FOUND AND p_kind IS DISTINCT FROM 'hr.record' THEN RAISE EXCEPTION 'Personal revision unavailable';END IF;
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

-- Read only the caller's revision pair. No service key or other account
-- snapshot is exposed to the browser, and no large catalog download is needed.
CREATE FUNCTION public.farmi_sync_browser_revision_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE inv uuid; personal timestamptz;
BEGIN
 PERFORM sync_candidate.require_actor(NULL);
 IF NOT EXISTS(SELECT 1 FROM sync_gate_candidate.control WHERE singleton AND enabled AND online_journal) THEN RAISE EXCEPTION 'Synchronization is not active' USING ERRCODE='55000';END IF;
 SELECT revision INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton FOR SHARE;
 SELECT updated_at INTO personal FROM public.erp_state WHERE user_id=auth.uid() FOR SHARE;
 IF NOT FOUND AND NOT private.farmi_live_scoped_access('rrhh') THEN RAISE EXCEPTION 'Personal revision unavailable';END IF;
 RETURN jsonb_build_object('inventory_revision',inv,'personal_revision',personal);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_browser_revision_candidate() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_browser_revision_candidate() TO authenticated;

-- A lost browser response can be reconciled by operation ID even after
-- authority changed. No business payload or another actor's receipt leaks.
CREATE FUNCTION sync_transport_candidate.revision_status(p_actor uuid,p_operation uuid,p_mode text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE previous text[];recorded sync_transport_candidate.command_revision_receipts%rowtype;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM sync_candidate.require_actor(NULL);PERFORM sync_identity_candidate.leave_service_actor(previous);
 IF p_operation IS NULL OR NOT EXISTS(SELECT 1 FROM sync_gate_candidate.control WHERE singleton AND enabled AND online_journal AND node_kind=p_mode) THEN RAISE EXCEPTION 'Synchronization status unavailable';END IF;
 SELECT * INTO recorded FROM sync_transport_candidate.command_revision_receipts r WHERE r.operation_id=p_operation AND r.actor=p_actor;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unknown','operationId',p_operation);END IF;
 RETURN jsonb_build_object('status','committed','operationId',p_operation,'inventory_revision',recorded.inventory_revision,'personal_revision',recorded.personal_revision);
END $$;
CREATE FUNCTION public.farmi_sync_service_operation_status_candidate(p_actor uuid,p_operation uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT sync_transport_candidate.revision_status(p_actor,p_operation,'cloud')
$$;
CREATE FUNCTION public.farmi_sync_local_operation_status_candidate(p_actor uuid,p_operation uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT sync_transport_candidate.revision_status(p_actor,p_operation,'local')
$$;
REVOKE ALL ON FUNCTION sync_transport_candidate.revision_status(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.farmi_sync_service_operation_status_candidate(uuid,uuid),public.farmi_sync_local_operation_status_candidate(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_operation_status_candidate(uuid,uuid),public.farmi_sync_local_operation_status_candidate(uuid,uuid) TO service_role;

-- Online commands originating in the local replica use a frozen semantic
-- baseline, not the local database's revision as a cloud revision. The
-- server gateway must authenticate the same actor and verify device proof.
CREATE TABLE sync_transport_candidate.online_cloud_intents(
 operation_id uuid PRIMARY KEY REFERENCES sync_transport_candidate.outbox(operation_id),
 intent jsonb NOT NULL
);
CREATE TABLE sync_transport_candidate.online_local_intents(
 operation_id uuid PRIMARY KEY, actor uuid NOT NULL, intent jsonb NOT NULL,
 expected_inventory uuid NOT NULL, expected_personal timestamptz,
 outcome jsonb,cancelled boolean NOT NULL DEFAULT false
);
CREATE TABLE sync_transport_candidate.online_cloud_cancellations(operation_id uuid PRIMARY KEY,actor uuid NOT NULL,intent jsonb NOT NULL);
ALTER TABLE sync_transport_candidate.online_cloud_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_transport_candidate.online_cloud_cancellations FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE sync_transport_candidate.online_cloud_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_transport_candidate.online_local_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_transport_candidate.online_cloud_intents,sync_transport_candidate.online_local_intents FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.farmi_sync_local_prepare_online_candidate(p_actor uuid,p_operation uuid,p_kind text,p_payload jsonb,p_inventory uuid,p_personal timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;prior sync_transport_candidate.online_local_intents%rowtype;inv uuid;personal timestamptz;intent jsonb;
BEGIN
 IF p_operation IS NULL OR p_actor IS NULL OR p_inventory IS NULL OR p_kind IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>1100000 THEN RAISE EXCEPTION 'Invalid online command';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM sync_candidate.require_actor(p_kind);PERFORM sync_identity_candidate.leave_service_actor(previous);
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO prior FROM sync_transport_candidate.online_local_intents WHERE operation_id=p_operation;
 IF FOUND THEN
  IF (prior.actor,prior.intent->>'kind',prior.intent->'payload',prior.expected_inventory,prior.expected_personal) IS DISTINCT FROM (p_actor,p_kind,p_payload,p_inventory,p_personal) THEN RAISE EXCEPTION 'Online intent mismatch' USING ERRCODE='40001';END IF;
  RETURN prior.intent;
 END IF;
 IF a.device IS NOT NULL OR a.sealed IS NOT NULL THEN RAISE EXCEPTION 'Cloud authority required';END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.online_local_intents l WHERE NOT l.cancelled AND (l.outcome IS NULL OR NOT EXISTS(SELECT 1 FROM sync_worker_candidate.mirror_ack_confirmations c WHERE c.operation_id=l.operation_id))) THEN RAISE EXCEPTION 'Another online operation is pending';END IF;
 IF EXISTS(SELECT 1 FROM sync_handoff_candidate.local_pending_requests WHERE accepted_at IS NULL AND cancelled_at IS NULL) THEN RAISE EXCEPTION 'Handoff pending';END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=p_operation) OR EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Operation already exists';END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.inbox i WHERE i.device=cfg.mirror_device AND i.packet->>'direction'='cloud-to-local' AND NOT EXISTS(SELECT 1 FROM sync_worker_candidate.mirror_ack_confirmations c WHERE c.operation_id=i.operation_id)) THEN RAISE EXCEPTION 'Mirror acknowledgements pending';END IF;
 SELECT revision INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
 SELECT updated_at INTO personal FROM public.erp_state WHERE user_id=p_actor FOR UPDATE;
 IF NOT FOUND AND p_kind IS DISTINCT FROM 'hr.record' THEN RAISE EXCEPTION 'Personal revision unavailable';END IF;
 IF (inv,personal) IS DISTINCT FROM (p_inventory,p_personal) THEN RAISE EXCEPTION 'Local snapshot revision conflict' USING ERRCODE='40001';END IF;
 intent:=jsonb_build_object('operationId',p_operation,'actor',p_actor,'device',cfg.mirror_device,'epoch',a.epoch,'lastSequence',a.applied,'baselineDigest',sync_transport_candidate.state_digest(p_actor),'kind',p_kind,'payload',p_payload);
 INSERT INTO sync_transport_candidate.online_local_intents(operation_id,actor,intent,expected_inventory,expected_personal) VALUES(p_operation,p_actor,intent,p_inventory,p_personal);
 RETURN intent;
END $$;
CREATE FUNCTION public.farmi_sync_service_enqueue_online_candidate(p_actor uuid,p_intent jsonb,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;d sync_identity_candidate.devices%rowtype;prior sync_transport_candidate.online_cloud_intents%rowtype;r sync_transport_candidate.command_revision_receipts%rowtype;op uuid;holder uuid;generation bigint;cursor_seq bigint;last_seq bigint;inv uuid;personal timestamptz;result jsonb;required constant text[]:=array['operationId','actor','device','epoch','lastSequence','baselineDigest','kind','payload'];
BEGIN
 IF jsonb_typeof(p_intent) IS DISTINCT FROM 'object' OR NOT(p_intent?&required) OR (p_intent-required)<>'{}'::jsonb OR octet_length(p_intent::text)>1150000 OR p_intent->>'actor' IS DISTINCT FROM p_actor::text OR jsonb_typeof(p_intent->'payload') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid online intent';END IF;
 op:=(p_intent->>'operationId')::uuid;holder:=(p_intent->>'device')::uuid;generation:=(p_intent->>'epoch')::bigint;cursor_seq:=(p_intent->>'lastSequence')::bigint;
 IF op IS NULL OR holder IS NULL OR generation IS NULL OR generation<0 OR cursor_seq IS NULL OR cursor_seq<0 OR NOT coalesce(p_intent->>'baselineDigest'~'^[a-f0-9]{64}$',false) THEN RAISE EXCEPTION 'Invalid online baseline';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM sync_candidate.require_actor(p_intent->>'kind');PERFORM sync_identity_candidate.leave_service_actor(previous);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM holder THEN RAISE EXCEPTION 'Cloud fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=holder FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Device revoked or fingerprint mismatch' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.online_cloud_cancellations WHERE operation_id=op) THEN RAISE EXCEPTION 'Online operation cancelled' USING ERRCODE='40001';END IF;
 SELECT * INTO prior FROM sync_transport_candidate.online_cloud_intents WHERE operation_id=op;
 IF FOUND THEN
  IF prior.intent IS DISTINCT FROM p_intent THEN RAISE EXCEPTION 'Online intent mismatch' USING ERRCODE='40001';END IF;
  SELECT * INTO STRICT r FROM sync_transport_candidate.command_revision_receipts WHERE operation_id=op AND actor=p_actor;
  -- Same-epoch exact retries only. Later epochs reconcile by receipt rather
  -- than initiating an old command under different authority.
  IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM generation THEN RAISE EXCEPTION 'Online authority changed';END IF;
  RETURN sync_transport_candidate.enqueue_revision('cloud',p_actor,op,p_intent->>'kind',p_intent->'payload',r.expected_inventory,r.expected_personal,NULL);
 END IF;
 IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM generation THEN RAISE EXCEPTION 'Cloud authority unavailable';END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=op) OR EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=op) THEN RAISE EXCEPTION 'Operation already exists';END IF;
 SELECT coalesce(max(sequence),0) INTO last_seq FROM sync_transport_candidate.outbox WHERE device=holder AND epoch=generation AND packet->>'direction'='cloud-to-local';
 IF last_seq IS DISTINCT FROM cursor_seq OR EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE device=holder AND epoch=generation AND acknowledged_at IS NULL) OR p_intent->>'baselineDigest' IS DISTINCT FROM sync_transport_candidate.state_digest(p_actor) THEN RAISE EXCEPTION 'Online baseline conflict' USING ERRCODE='40001';END IF;
 SELECT revision INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
 SELECT updated_at INTO personal FROM public.erp_state WHERE user_id=p_actor FOR UPDATE;
 IF NOT FOUND AND p_intent->>'kind' IS DISTINCT FROM 'hr.record' THEN RAISE EXCEPTION 'Personal revision unavailable';END IF;
 result:=sync_transport_candidate.enqueue_revision('cloud',p_actor,op,p_intent->>'kind',p_intent->'payload',inv,personal,NULL);
 INSERT INTO sync_transport_candidate.online_cloud_intents VALUES(op,p_intent);
 RETURN result;
END $$;

-- Save the exact resulting local revisions in the same transaction that
-- applies the signed cloud packet. A later cloud command must not overwrite
-- the receipt's revision pair or turn an unacknowledged operation into success.
CREATE FUNCTION sync_transport_candidate.capture_online_local_result() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE planned sync_transport_candidate.online_local_intents%rowtype;inv uuid;personal timestamptz;detail jsonb;
BEGIN
 SELECT * INTO planned FROM sync_transport_candidate.online_local_intents WHERE operation_id=NEW.operation_id FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW;END IF;
 IF planned.cancelled OR planned.outcome IS NOT NULL OR (NEW.packet->>'direction',NEW.device,NEW.epoch,NEW.sequence,NEW.actor,NEW.packet->>'kind',NEW.packet->'payload',NEW.packet->>'preDigest') IS DISTINCT FROM ('cloud-to-local'::text,(planned.intent->>'device')::uuid,(planned.intent->>'epoch')::bigint,(planned.intent->>'lastSequence')::bigint+1,planned.actor,planned.intent->>'kind',planned.intent->'payload',planned.intent->>'baselineDigest') THEN RAISE EXCEPTION 'Mirrored online intent mismatch';END IF;
 SELECT revision INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton;
 SELECT updated_at INTO personal FROM public.erp_state WHERE user_id=planned.actor;
 IF NOT FOUND AND NEW.packet->>'kind' IS DISTINCT FROM 'hr.record' THEN RAISE EXCEPTION 'Personal revision unavailable';END IF;
 IF NEW.packet->>'kind'='company.settlement' THEN
  SELECT c.result INTO STRICT detail FROM private.farmi_company_collection_receipts c WHERE c.request_id=NEW.operation_id AND c.actor_id=planned.actor;
 END IF;
 UPDATE sync_transport_candidate.online_local_intents SET outcome=jsonb_build_object('operation',NEW.packet,'inventory_revision',inv,'personal_revision',personal)||CASE WHEN detail IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('result',detail) END WHERE operation_id=NEW.operation_id;
 RETURN NEW;
END $$;
CREATE TRIGGER capture_online_local_result AFTER INSERT ON sync_transport_candidate.inbox FOR EACH ROW EXECUTE FUNCTION sync_transport_candidate.capture_online_local_result();

CREATE FUNCTION public.farmi_sync_local_finish_online_candidate(p_actor uuid,p_operation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];outcome jsonb;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM sync_candidate.require_actor(NULL);PERFORM sync_identity_candidate.leave_service_actor(previous);
 PERFORM sync_worker_candidate.require_local_config();
 SELECT l.outcome INTO outcome FROM sync_transport_candidate.online_local_intents l JOIN sync_worker_candidate.mirror_ack_confirmations c USING(operation_id) WHERE l.operation_id=p_operation AND l.actor=p_actor;
 IF outcome IS NULL THEN RAISE EXCEPTION 'Online operation not yet confirmed';END IF;
 RETURN outcome;
END $$;
CREATE FUNCTION sync_transport_candidate.block_handoff_while_online_pending() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.online_local_intents l WHERE NOT l.cancelled AND (l.outcome IS NULL OR NOT EXISTS(SELECT 1 FROM sync_worker_candidate.mirror_ack_confirmations c WHERE c.operation_id=l.operation_id))) THEN RAISE EXCEPTION 'Online operation pending reconciliation';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER block_handoff_while_online_pending BEFORE INSERT ON sync_handoff_candidate.local_pending_requests FOR EACH ROW EXECUTE FUNCTION sync_transport_candidate.block_handoff_while_online_pending();

CREATE OR REPLACE FUNCTION public.farmi_sync_local_operation_status_candidate(p_actor uuid,p_operation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;outcome jsonb;
BEGIN
 result:=sync_transport_candidate.revision_status(p_actor,p_operation,'local');
 IF result->>'status'='committed' THEN RETURN result;END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.online_local_intents l WHERE l.actor=p_actor AND l.operation_id=p_operation AND l.cancelled) THEN RETURN jsonb_build_object('status','cancelled','operationId',p_operation);END IF;
 SELECT l.outcome INTO outcome FROM sync_transport_candidate.online_local_intents l JOIN sync_worker_candidate.mirror_ack_confirmations c USING(operation_id) WHERE l.operation_id=p_operation AND l.actor=p_actor;
 IF outcome IS NULL THEN RETURN result;END IF;
 RETURN jsonb_build_object('status','committed','operationId',p_operation,'inventory_revision',outcome->'inventory_revision','personal_revision',outcome->'personal_revision');
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.capture_online_local_result(),sync_transport_candidate.block_handoff_while_online_pending(),public.farmi_sync_local_prepare_online_candidate(uuid,uuid,text,jsonb,uuid,timestamptz),public.farmi_sync_service_enqueue_online_candidate(uuid,jsonb,text),public.farmi_sync_local_finish_online_candidate(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_local_prepare_online_candidate(uuid,uuid,text,jsonb,uuid,timestamptz),public.farmi_sync_service_enqueue_online_candidate(uuid,jsonb,text),public.farmi_sync_local_finish_online_candidate(uuid,uuid) TO service_role;

-- Negative confirmation is durable and atomic with the cloud journal lock:
-- cancellation is impossible if the exact command committed, and a cancelled
-- operation ID cannot subsequently execute through any cloud ingress.
CREATE FUNCTION public.farmi_sync_service_cancel_online_candidate(p_actor uuid,p_intent jsonb,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;d sync_identity_candidate.devices%rowtype;op uuid;holder uuid;generation bigint;old jsonb;packet jsonb;required constant text[]:=array['operationId','actor','device','epoch','lastSequence','baselineDigest','kind','payload'];
BEGIN
 IF jsonb_typeof(p_intent) IS DISTINCT FROM 'object' OR NOT(p_intent?&required) OR (p_intent-required)<>'{}'::jsonb OR octet_length(p_intent::text)>1150000 OR p_intent->>'actor' IS DISTINCT FROM p_actor::text THEN RAISE EXCEPTION 'Invalid cancellation intent';END IF;
 op:=(p_intent->>'operationId')::uuid;holder:=(p_intent->>'device')::uuid;generation:=(p_intent->>'epoch')::bigint;
 IF op IS NULL OR holder IS NULL OR generation IS NULL THEN RAISE EXCEPTION 'Invalid cancellation context';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM sync_candidate.require_actor(p_intent->>'kind');PERFORM sync_identity_candidate.leave_service_actor(previous);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM holder THEN RAISE EXCEPTION 'Cloud fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=holder FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Device revoked' USING ERRCODE='42501';END IF;
 SELECT intent INTO old FROM sync_transport_candidate.online_cloud_intents WHERE operation_id=op;
 IF FOUND THEN
  IF old IS DISTINCT FROM p_intent THEN RAISE EXCEPTION 'Online intent mismatch';END IF;
  SELECT o.packet INTO STRICT packet FROM sync_transport_candidate.outbox o WHERE o.operation_id=op AND o.actor=p_actor;
  RETURN jsonb_build_object('status','committed','operation',packet);
 END IF;
 SELECT intent INTO old FROM sync_transport_candidate.online_cloud_cancellations WHERE operation_id=op;
 IF FOUND THEN
  IF old IS DISTINCT FROM p_intent THEN RAISE EXCEPTION 'Cancellation intent mismatch';END IF;
 ELSE
  IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM generation THEN RAISE EXCEPTION 'Cloud authority unavailable';END IF;
  IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=op) OR EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=op) THEN RAISE EXCEPTION 'Operation recorded outside online intent';END IF;
  INSERT INTO sync_transport_candidate.online_cloud_cancellations VALUES(op,p_actor,p_intent);
 END IF;
 RETURN jsonb_build_object('status','cancelled','intent',p_intent);
END $$;
CREATE FUNCTION sync_transport_candidate.block_cancelled_outbox() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.online_cloud_cancellations WHERE operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'Online operation cancelled' USING ERRCODE='40001';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER block_cancelled_outbox BEFORE INSERT ON sync_transport_candidate.outbox FOR EACH ROW EXECUTE FUNCTION sync_transport_candidate.block_cancelled_outbox();
CREATE TRIGGER block_cancelled_inbox BEFORE INSERT ON sync_transport_candidate.inbox FOR EACH ROW EXECUTE FUNCTION sync_transport_candidate.block_cancelled_outbox();
CREATE FUNCTION public.farmi_sync_local_cancel_online_candidate(p_actor uuid,p_intent jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];planned sync_transport_candidate.online_local_intents%rowtype;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM sync_candidate.require_actor(p_intent->>'kind');PERFORM sync_identity_candidate.leave_service_actor(previous);
 PERFORM sync_worker_candidate.require_local_config();
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO planned FROM sync_transport_candidate.online_local_intents WHERE operation_id=(p_intent->>'operationId')::uuid AND actor=p_actor FOR UPDATE;
 IF NOT FOUND OR planned.intent IS DISTINCT FROM p_intent OR planned.outcome IS NOT NULL OR EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=planned.operation_id) THEN RAISE EXCEPTION 'Cancellation does not match pending intent';END IF;
 UPDATE sync_transport_candidate.online_local_intents SET cancelled=true WHERE operation_id=planned.operation_id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.block_cancelled_outbox(),public.farmi_sync_service_cancel_online_candidate(uuid,jsonb,text),public.farmi_sync_local_cancel_online_candidate(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_cancel_online_candidate(uuid,jsonb,text),public.farmi_sync_local_cancel_online_candidate(uuid,jsonb) TO service_role;

-- Browser authority controls remain service-only. The local session actor
-- is verified at the machine boundary and the current ERP policy is checked
-- inside the database before every administrator action.
CREATE FUNCTION public.farmi_sync_local_require_admin_candidate(p_actor uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];
BEGIN
 PERFORM sync_worker_candidate.require_local_config();
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN true;
END $$;
CREATE FUNCTION public.farmi_sync_local_allowed_kinds_candidate(p_actor uuid) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];meta jsonb;allowed text[];
BEGIN
 PERFORM sync_worker_candidate.require_local_config();
 previous:=sync_identity_candidate.enter_service_actor(p_actor);meta:=sync_candidate.require_actor(NULL);
 SELECT coalesce(array_agg(k ORDER BY k),array[]::text[]) INTO allowed FROM unnest(array['pos.sale','customer.create','purchase.receive','cash.open','cash.close','cash.movement','inventory.loss','sale.return','settlement.record','workspace.records','catalog.save','pos.product.edit','document.commit','inventory.transfer','inventory.maintenance','supplier.return','company.settlement','inventory.lots','catalog.batch','finance.patch','workspace.personal','hr.record','branch.save','web.admin','web.payment']) k WHERE coalesce(sync_identity_candidate.permits(meta,k),false);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN allowed;
END $$;
CREATE FUNCTION public.farmi_sync_local_seal_actor_candidate(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.farmi_sync_local_require_admin_candidate(p_actor);
 RETURN public.farmi_sync_local_seal_candidate();
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_local_require_admin_candidate(uuid),public.farmi_sync_local_allowed_kinds_candidate(uuid),public.farmi_sync_local_seal_actor_candidate(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_local_require_admin_candidate(uuid),public.farmi_sync_local_allowed_kinds_candidate(uuid),public.farmi_sync_local_seal_actor_candidate(uuid) TO service_role;

-- Local health endpoint returns only aggregate outstanding counts, never
-- operation details or identifiers from another user's queue.
CREATE FUNCTION public.farmi_sync_local_queue_health_candidate(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;outgoing bigint;online_pending bigint;acks bigint;handoff boolean;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM sync_candidate.require_actor(NULL);PERFORM sync_identity_candidate.leave_service_actor(previous);
 cfg:=sync_worker_candidate.require_local_config();
 SELECT count(*) INTO outgoing FROM sync_transport_candidate.outbox WHERE device=cfg.mirror_device AND acknowledged_at IS NULL AND packet->>'direction' IS NULL;
 SELECT count(*) INTO online_pending FROM sync_transport_candidate.online_local_intents WHERE NOT cancelled AND outcome IS NULL;
 SELECT count(*) INTO acks FROM sync_transport_candidate.inbox i WHERE i.device=cfg.mirror_device AND i.packet->>'direction'='cloud-to-local' AND NOT EXISTS(SELECT 1 FROM sync_worker_candidate.mirror_ack_confirmations c WHERE c.operation_id=i.operation_id);
 SELECT EXISTS(SELECT 1 FROM sync_handoff_candidate.local_pending_requests WHERE device=cfg.mirror_device AND accepted_at IS NULL AND cancelled_at IS NULL) INTO handoff;
 RETURN jsonb_build_object('pendingWrites',outgoing+online_pending,'pendingAcks',acks,'handoffPending',handoff);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_local_queue_health_candidate(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_local_queue_health_candidate(uuid) TO service_role;

-- Provider-only password reset authorization: no credential is accepted,
-- returned or journaled by either SQL function.
CREATE FUNCTION public.farmi_sync_local_password_authorize_candidate(p_actor uuid,p_target uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.farmi_sync_local_require_admin_candidate(p_actor);
 IF NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_target AND u.raw_app_meta_data->>'farmi_role' IS NOT NULL AND u.deleted_at IS NULL) THEN RAISE EXCEPTION 'ERP target unavailable' USING ERRCODE='42501';END IF;
 RETURN true;
END $$;
CREATE FUNCTION public.farmi_sync_service_password_authorize_candidate(p_actor uuid,p_target uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind<>'cloud' OR a.device IS NOT NULL THEN RAISE EXCEPTION 'Cloud authority required' USING ERRCODE='42501';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 IF NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_target AND u.raw_app_meta_data->>'farmi_role' IS NOT NULL AND u.deleted_at IS NULL) THEN RAISE EXCEPTION 'ERP target unavailable' USING ERRCODE='42501';END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_local_password_authorize_candidate(uuid,uuid),public.farmi_sync_service_password_authorize_candidate(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_local_password_authorize_candidate(uuid,uuid),public.farmi_sync_service_password_authorize_candidate(uuid,uuid) TO service_role;

-- GoTrue user creation is external to the journal transaction. Reserve an
-- exact request first, create a provider account with no ERP privileges, then
-- activate only through a signed mirrored command. Passwords never reach SQL.
CREATE FUNCTION public.farmi_sync_service_begin_identity_candidate(p_actor uuid,p_request uuid,p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;intent sync_transport_candidate.identity_provision_intents%rowtype;plan jsonb;packet jsonb;
BEGIN
 IF p_request IS NULL OR p_request='00000000-0000-4000-8000-000000000000'::uuid THEN RAISE EXCEPTION 'Identity provision request required';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 plan:=sync_transport_candidate.identity_provision_plan(p_input);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind<>'cloud' OR cfg.mirror_device IS NULL THEN RAISE EXCEPTION 'Cloud provision fence required';END IF;
 SELECT * INTO intent FROM sync_transport_candidate.identity_provision_intents WHERE request_id=p_request FOR UPDATE;
 IF FOUND THEN
  IF intent.actor IS DISTINCT FROM p_actor OR intent.plan IS DISTINCT FROM plan THEN RAISE EXCEPTION 'Identity provision mismatch' USING ERRCODE='40001';END IF;
  IF intent.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Identity provision cancelled' USING ERRCODE='40001';END IF;
  IF intent.finished_at IS NOT NULL THEN
   SELECT o.packet INTO STRICT packet FROM sync_transport_candidate.outbox o WHERE o.operation_id=p_request AND o.actor=p_actor;
   RETURN jsonb_build_object('status','committed','operation',packet);
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_request OR lower(u.email)=plan->>'email' OR (plan->>'username'<>'' AND lower(u.raw_user_meta_data->>'username')=plan->>'username')) THEN RAISE EXCEPTION 'Identity already exists' USING ERRCODE='23505';END IF;
  IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=p_request) OR EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=p_request) THEN RAISE EXCEPTION 'Identity operation conflict' USING ERRCODE='40001';END IF;
  IF a.device IS NOT NULL THEN RAISE EXCEPTION 'Cloud authority required';END IF;
  INSERT INTO sync_transport_candidate.identity_provision_intents(request_id,actor,plan) VALUES(p_request,p_actor,plan);
 END IF;
 IF a.device IS NOT NULL THEN RAISE EXCEPTION 'Cloud authority required';END IF;
 RETURN jsonb_build_object('status','pending','plan',plan);
END $$;
CREATE FUNCTION public.farmi_sync_service_finish_identity_candidate(p_actor uuid,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;intent sync_transport_candidate.identity_provision_intents%rowtype;packet jsonb;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind<>'cloud' OR cfg.mirror_device IS NULL THEN RAISE EXCEPTION 'Cloud provision fence required';END IF;
 SELECT * INTO intent FROM sync_transport_candidate.identity_provision_intents WHERE request_id=p_request AND actor=p_actor FOR UPDATE;
 IF NOT FOUND OR intent.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Identity provision not reserved or cancelled';END IF;
 IF intent.finished_at IS NOT NULL THEN
  SELECT o.packet INTO STRICT packet FROM sync_transport_candidate.outbox o WHERE o.operation_id=p_request AND o.actor=p_actor;
  RETURN jsonb_build_object('operation',packet);
 END IF;
 IF a.device IS NOT NULL THEN RAISE EXCEPTION 'Cloud authority required';END IF;
 packet:=public.farmi_sync_service_enqueue_cloud_candidate(p_actor,p_request,'identity.provision',jsonb_build_object('targetId',p_request,'plan',intent.plan));
 UPDATE sync_transport_candidate.identity_provision_intents SET finished_at=clock_timestamp() WHERE request_id=p_request;
 RETURN jsonb_build_object('operation',packet);
END $$;
CREATE FUNCTION public.farmi_sync_local_identity_provision_status_candidate(p_actor uuid,p_request uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.farmi_sync_local_require_admin_candidate(p_actor);
 RETURN EXISTS(SELECT 1 FROM sync_transport_candidate.inbox i JOIN sync_worker_candidate.mirror_ack_confirmations c USING(operation_id) WHERE i.operation_id=p_request AND i.actor=p_actor AND i.packet->>'kind'='identity.provision');
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_service_begin_identity_candidate(uuid,uuid,jsonb),public.farmi_sync_service_finish_identity_candidate(uuid,uuid),public.farmi_sync_local_identity_provision_status_candidate(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_begin_identity_candidate(uuid,uuid,jsonb),public.farmi_sync_service_finish_identity_candidate(uuid,uuid),public.farmi_sync_local_identity_provision_status_candidate(uuid,uuid) TO service_role;

-- Recovery directory is metadata only: no credentials, and only a live
-- cloud administrator. Cancel is definitive only if no provider row exists.
-- The same row lock is obtained by the provider stage trigger, so a late
-- create request cannot resurrect a cancelled reservation.
CREATE FUNCTION public.farmi_sync_service_pending_identity_candidate(p_actor uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind<>'cloud' THEN RAISE EXCEPTION 'Cloud identity fence required';END IF;
 RETURN jsonb_build_object('pending',(SELECT coalesce(jsonb_agg(jsonb_build_object('operationId',i.request_id,'actor',i.actor,'plan',i.plan,'createdAt',i.created_at,'providerStaged',EXISTS(SELECT 1 FROM auth.users u WHERE u.id=i.request_id)) ORDER BY i.created_at,i.request_id),'[]') FROM sync_transport_candidate.identity_provision_intents i WHERE finished_at IS NULL AND cancelled_at IS NULL));
END $$;
CREATE FUNCTION public.farmi_sync_service_cancel_identity_candidate(p_actor uuid,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;intent sync_transport_candidate.identity_provision_intents%rowtype;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind<>'cloud' OR a.device IS NOT NULL THEN RAISE EXCEPTION 'Cloud authority required';END IF;
 SELECT * INTO intent FROM sync_transport_candidate.identity_provision_intents WHERE request_id=p_request FOR UPDATE;
 IF NOT FOUND OR intent.finished_at IS NOT NULL THEN RAISE EXCEPTION 'Identity not pending';END IF;
 IF intent.cancelled_at IS NULL THEN
  IF EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_request) THEN RAISE EXCEPTION 'Provider stage exists; reconcile instead of cancellation';END IF;
  UPDATE sync_transport_candidate.identity_provision_intents SET cancelled_at=clock_timestamp() WHERE request_id=p_request;
 END IF;
 RETURN jsonb_build_object('status','cancelled','operationId',p_request);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_service_pending_identity_candidate(uuid),public.farmi_sync_service_cancel_identity_candidate(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_pending_identity_candidate(uuid),public.farmi_sync_service_cancel_identity_candidate(uuid,uuid) TO service_role;

-- Email delivery is a separate explicit cloud-only action. Persist the
-- attempt before contacting GoTrue; after an uncertain reply never repeat it
-- automatically. The signed identity activation and local password are separate.
CREATE TABLE sync_transport_candidate.identity_invitation_attempts(
 target_id uuid PRIMARY KEY,actor uuid NOT NULL,
 status text NOT NULL CHECK(status IN ('dispatching','submitted','unknown')),
 created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz
);
ALTER TABLE sync_transport_candidate.identity_invitation_attempts ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.farmi_sync_service_begin_invitation_candidate(p_actor uuid,p_target uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;intent sync_transport_candidate.identity_provision_intents%rowtype;existing sync_transport_candidate.identity_invitation_attempts%rowtype;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind<>'cloud' OR a.device IS NOT NULL THEN RAISE EXCEPTION 'Cloud authority required';END IF;
 SELECT * INTO intent FROM sync_transport_candidate.identity_provision_intents WHERE request_id=p_target AND actor=p_actor AND finished_at IS NOT NULL FOR SHARE;
 IF NOT FOUND OR intent.plan->>'username'<>'' OR intent.plan->>'email' LIKE '%@users.farmi.invalid' OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_target AND u.email=intent.plan->>'email' AND sync_transport_candidate.identity_projection(u)->>'active'='true') THEN RAISE EXCEPTION 'Invitation email identity not eligible';END IF;
 SELECT * INTO existing FROM sync_transport_candidate.identity_invitation_attempts WHERE target_id=p_target FOR UPDATE;
 IF FOUND THEN RETURN jsonb_build_object('status',CASE WHEN existing.status='submitted' THEN 'submitted' ELSE 'unknown' END);END IF;
 INSERT INTO sync_transport_candidate.identity_invitation_attempts(target_id,actor,status) VALUES(p_target,p_actor,'dispatching');
 RETURN jsonb_build_object('status','dispatch','email',intent.plan->>'email');
END $$;
CREATE FUNCTION public.farmi_sync_service_finish_invitation_candidate(p_actor uuid,p_target uuid,p_status text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_status NOT IN ('submitted','unknown') THEN RAISE EXCEPTION 'Invalid invitation disposition';END IF;
 UPDATE sync_transport_candidate.identity_invitation_attempts SET status=p_status,finished_at=clock_timestamp() WHERE target_id=p_target AND actor=p_actor AND status='dispatching';
 RETURN FOUND OR EXISTS(SELECT 1 FROM sync_transport_candidate.identity_invitation_attempts WHERE target_id=p_target AND actor=p_actor AND status=p_status);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_service_begin_invitation_candidate(uuid,uuid),public.farmi_sync_service_finish_invitation_candidate(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_begin_invitation_candidate(uuid,uuid),public.farmi_sync_service_finish_invitation_candidate(uuid,uuid,text) TO service_role;
