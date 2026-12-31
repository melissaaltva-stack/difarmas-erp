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
-- A browser can explicitly discard a command that never committed; the
-- durable tombstone fences subsequent retries at that ingress only. It is
-- not a deletion or reversal of business records, nor an authority change.
CREATE TABLE sync_transport_candidate.browser_cancellations(operation_id uuid PRIMARY KEY,actor uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE sync_transport_candidate.browser_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_transport_candidate.browser_cancellations FROM PUBLIC,anon,authenticated,service_role;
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
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.browser_cancellations WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Browser operation cancelled' USING ERRCODE='40001';END IF;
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
 IF NOT FOUND THEN
  IF EXISTS(SELECT 1 FROM sync_transport_candidate.browser_cancellations c WHERE c.operation_id=p_operation AND c.actor=p_actor) THEN RETURN jsonb_build_object('status','cancelled','operationId',p_operation);END IF;
  RETURN jsonb_build_object('status','unknown','operationId',p_operation);
 END IF;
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
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.browser_cancellations WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Browser operation cancelled' USING ERRCODE='40001';END IF;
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
 PERFORM sync_transport_candidate.discard_staged_bytes(op);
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
 PERFORM sync_transport_candidate.discard_staged_bytes(planned.operation_id);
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
 SELECT coalesce(array_agg(k ORDER BY k),array[]::text[]) INTO allowed FROM unnest(array['pos.sale','customer.create','purchase.receive','cash.open','cash.close','cash.movement','inventory.loss','sale.return','settlement.record','workspace.records','catalog.save','pos.product.edit','document.commit','inventory.transfer','inventory.maintenance','supplier.return','company.settlement','inventory.lots','catalog.batch','finance.patch','workspace.personal','hr.record','branch.save','web.admin','web.payment','historical.review']) k WHERE coalesce(sync_identity_candidate.permits(meta,k),false);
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

-- Staging is private, actor-bound and has no business side effects. Cloud
-- commands stage only with cloud authority; offline browser staging needs
-- the same live local actor grant as the eventual commercial command.
CREATE FUNCTION public.farmi_sync_stage_browser_candidate(p_actor uuid,p_operation uuid,p_kind text,p_manifest jsonb,p_index integer,p_chunk text,p_grant jsonb DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;previous text[];meta jsonb;result boolean;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.mirror_device IS NULL OR a.sealed IS NOT NULL OR cfg.node_kind='cloud' AND a.device IS NOT NULL OR cfg.node_kind='local' AND a.device IS NOT NULL AND a.device<>cfg.mirror_device THEN RAISE EXCEPTION 'Stage authority unavailable';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_actor);meta:=sync_candidate.require_actor(p_kind);
 IF NOT coalesce(sync_identity_candidate.permits(meta,p_kind),false) THEN RAISE EXCEPTION 'Stage permission denied' USING ERRCODE='42501';END IF;
 IF a.device IS NOT NULL THEN
  PERFORM sync_identity_candidate.require_registered_grant(p_grant,a.device,a.epoch,p_actor,p_kind);
  IF NOT EXISTS(SELECT 1 FROM sync_worker_candidate.signed_actor_grants g WHERE g.id=(p_grant->>'grantId')::uuid AND g.envelope->'body'=p_grant) THEN RAISE EXCEPTION 'Local signed grant required';END IF;
 ELSIF p_grant IS NOT NULL THEN RAISE EXCEPTION 'Unexpected offline stage grant';END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.browser_cancellations WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Browser operation cancelled' USING ERRCODE='40001';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('farmi-stage-actor:'||p_actor::text,0));
 PERFORM sync_transport_candidate.discard_expired_staging(p_actor,p_operation);
 result:=sync_transport_candidate.store_payload_chunk(p_actor,p_operation,p_kind,p_manifest,p_index,p_chunk);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN result;
END $$;
-- A signed offline packet and verified registered grant permit uploading
-- exactly its immutable staged manifest, never a generic actor or path.
CREATE FUNCTION public.farmi_sync_service_stage_device_candidate(p_packet jsonb,p_grant jsonb,p_fingerprint text,p_index integer,p_chunk text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;d sync_identity_candidate.devices%rowtype;previous text[];actor uuid;op uuid;result boolean;
BEGIN
 IF jsonb_typeof(p_packet->'payload') IS DISTINCT FROM 'object' OR ((p_packet->'payload')-'staged')<>'{}' OR NOT sync_transport_candidate.valid_manifest(p_packet#>'{payload,staged}') THEN RAISE EXCEPTION 'Invalid stage packet';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind<>'cloud' OR a.device IS NULL OR a.device IS DISTINCT FROM (p_packet->>'device')::uuid OR a.epoch IS DISTINCT FROM (p_packet->>'epoch')::bigint OR a.sealed IS NOT NULL AND (p_packet->>'sequence')::bigint>a.sealed THEN RAISE EXCEPTION 'Offline stage authority mismatch';END IF;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=a.device FOR SHARE;IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Device proof rejected';END IF;
 actor:=(p_packet->>'actor')::uuid;op:=(p_packet->>'operationId')::uuid;previous:=sync_identity_candidate.enter_service_actor(actor);
 PERFORM sync_identity_candidate.require_registered_grant(p_grant,a.device,a.epoch,actor,p_packet->>'kind');
 result:=sync_transport_candidate.store_payload_chunk(actor,op,p_packet->>'kind',p_packet#>'{payload,staged}',p_index,p_chunk,true);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN result;
END $$;
-- Device-signed read of a committed cloud outbox packet's exact manifest.
CREATE FUNCTION public.farmi_sync_service_mirror_chunk_candidate(p_device uuid,p_epoch bigint,p_operation uuid,p_index integer,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;packet jsonb;
BEGIN
 PERFORM sync_identity_candidate.require_mirror_device(p_device,p_epoch,p_fingerprint);
 SELECT o.packet INTO packet FROM sync_transport_candidate.outbox o WHERE o.operation_id=p_operation AND o.device=p_device AND o.epoch=p_epoch AND o.packet->>'direction'='cloud-to-local';
 IF NOT FOUND OR NOT sync_transport_candidate.valid_manifest(packet#>'{payload,staged}') THEN RAISE EXCEPTION 'Unknown staged mirror operation';END IF;
 result:=sync_transport_candidate.read_payload_chunk(p_operation,p_index);
 IF result IS NULL OR result->'manifest' IS DISTINCT FROM packet#>'{payload,staged}' THEN RAISE EXCEPTION 'Staged mirror chunk unavailable';END IF;
 RETURN result;
END $$;
-- Local service-only staged chunk retrieval for its own committed offline
-- outbox. Never allow a browser to read arbitrary staged payload rows.
CREATE FUNCTION public.farmi_sync_local_outbox_chunk_candidate(p_operation uuid,p_index integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;packet jsonb;result jsonb;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS DISTINCT FROM cfg.mirror_device THEN RAISE EXCEPTION 'Local stage authority mismatch';END IF;
 SELECT o.packet INTO packet FROM sync_transport_candidate.outbox o WHERE o.operation_id=p_operation AND o.device=a.device AND o.epoch=a.epoch AND NOT(o.packet?'direction');
 IF NOT FOUND OR NOT sync_transport_candidate.valid_manifest(packet#>'{payload,staged}') THEN RAISE EXCEPTION 'Unknown staged local operation';END IF;
 result:=sync_transport_candidate.read_payload_chunk(p_operation,p_index);IF result IS NULL OR result->'manifest' IS DISTINCT FROM packet#>'{payload,staged}' THEN RAISE EXCEPTION 'Local chunk unavailable';END IF;RETURN result;
END $$;
CREATE FUNCTION sync_transport_candidate.require_staged_mirror_packet(p_packet jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS NOT NULL OR cfg.mirror_device IS DISTINCT FROM (p_packet->>'device')::uuid OR a.epoch IS DISTINCT FROM (p_packet->>'epoch')::bigint OR p_packet->>'direction' IS DISTINCT FROM 'cloud-to-local' OR NOT sync_transport_candidate.valid_manifest(p_packet#>'{payload,staged}') OR ((p_packet->'payload')-'staged')<>'{}' THEN RAISE EXCEPTION 'Local staged mirror unavailable';END IF;
END $$;
-- The worker has verified the signed cloud packet. A partial mirror can
-- request only missing chunks, then the ordinary replay checks full hash.
CREATE FUNCTION public.farmi_sync_local_mirror_missing_candidate(p_packet jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE m sync_transport_candidate.payload_manifests%rowtype;op uuid;
BEGIN
 PERFORM sync_transport_candidate.require_staged_mirror_packet(p_packet);op:=(p_packet->>'operationId')::uuid;
 SELECT * INTO m FROM sync_transport_candidate.payload_manifests WHERE operation_id=op;
 IF FOUND AND (m.actor,m.kind,m.manifest) IS DISTINCT FROM ((p_packet->>'actor')::uuid,p_packet->>'kind',p_packet#>'{payload,staged}') THEN RAISE EXCEPTION 'Staged mirror manifest conflict';END IF;
 RETURN (SELECT coalesce(jsonb_agg(i ORDER BY i),'[]') FROM generate_series(0,(p_packet#>>'{payload,staged,chunks}')::int-1)i WHERE NOT EXISTS(SELECT 1 FROM sync_transport_candidate.payload_chunks c WHERE c.operation_id=op AND c.chunk_index=i));
END $$;
CREATE FUNCTION public.farmi_sync_local_mirror_stage_candidate(p_packet jsonb,p_index integer,p_chunk text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM sync_transport_candidate.require_staged_mirror_packet(p_packet);
 RETURN sync_transport_candidate.store_payload_chunk((p_packet->>'actor')::uuid,(p_packet->>'operationId')::uuid,p_packet->>'kind',p_packet#>'{payload,staged}',p_index,p_chunk,true);
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.require_staged_mirror_packet(jsonb), public.farmi_sync_stage_browser_candidate(uuid,uuid,text,jsonb,integer,text,jsonb),public.farmi_sync_service_stage_device_candidate(jsonb,jsonb,text,integer,text),public.farmi_sync_service_mirror_chunk_candidate(uuid,bigint,uuid,integer,text),public.farmi_sync_local_outbox_chunk_candidate(uuid,integer),public.farmi_sync_local_mirror_missing_candidate(jsonb),public.farmi_sync_local_mirror_stage_candidate(jsonb,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_stage_browser_candidate(uuid,uuid,text,jsonb,integer,text,jsonb),public.farmi_sync_service_stage_device_candidate(jsonb,jsonb,text,integer,text),public.farmi_sync_service_mirror_chunk_candidate(uuid,bigint,uuid,integer,text),public.farmi_sync_local_outbox_chunk_candidate(uuid,integer),public.farmi_sync_local_mirror_missing_candidate(jsonb),public.farmi_sync_local_mirror_stage_candidate(jsonb,integer,text) TO service_role;

-- The immutable journal or online intent must always take precedence.
-- Only incomplete transport bytes (not business data) can be purged.
CREATE FUNCTION sync_transport_candidate.discard_staged_bytes(p_operation uuid) RETURNS boolean
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM sync_transport_candidate.payload_manifests WHERE operation_id=p_operation FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=p_operation) OR EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=p_operation) OR EXISTS(SELECT 1 FROM sync_transport_candidate.online_local_intents WHERE operation_id=p_operation AND NOT cancelled) THEN RETURN false;END IF;
 DELETE FROM sync_transport_candidate.payload_chunks WHERE operation_id=p_operation;
 DELETE FROM sync_transport_candidate.payload_manifests WHERE operation_id=p_operation;
 RETURN true;
END $$;
CREATE FUNCTION sync_transport_candidate.discard_expired_staging(p_actor uuid,p_current uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE op uuid;
BEGIN
 FOR op IN SELECT m.operation_id FROM sync_transport_candidate.payload_manifests m WHERE m.actor=p_actor AND m.operation_id<>p_current AND m.created_at<clock_timestamp()-interval '24 hours' AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.outbox o WHERE o.operation_id=m.operation_id) AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.inbox i WHERE i.operation_id=m.operation_id) AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.online_local_intents l WHERE l.operation_id=m.operation_id AND NOT l.cancelled) ORDER BY m.operation_id FOR UPDATE SKIP LOCKED
 LOOP PERFORM sync_transport_candidate.discard_staged_bytes(op);END LOOP;
END $$;
CREATE FUNCTION public.farmi_sync_cancel_pending_candidate(p_actor uuid,p_operation uuid,p_mode text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prev text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;status jsonb;l sync_transport_candidate.online_local_intents%rowtype;
BEGIN
 IF p_actor IS NULL OR p_operation IS NULL OR p_mode NOT IN ('local','cloud') THEN RAISE EXCEPTION 'Invalid cancellation request';END IF;
 prev:=sync_identity_candidate.enter_service_actor(p_actor);PERFORM sync_candidate.require_actor(NULL);PERFORM sync_identity_candidate.leave_service_actor(prev);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind<>p_mode OR cfg.mirror_device IS NULL THEN RAISE EXCEPTION 'Cancellation fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 status:=CASE WHEN p_mode='local' THEN public.farmi_sync_local_operation_status_candidate(p_actor,p_operation) ELSE public.farmi_sync_service_operation_status_candidate(p_actor,p_operation) END;
 IF status->>'status' IN ('committed','cancelled') THEN RETURN status;END IF;
 IF p_mode='local' THEN
  SELECT * INTO l FROM sync_transport_candidate.online_local_intents WHERE operation_id=p_operation;
  IF FOUND THEN
   IF l.actor<>p_actor OR l.cancelled THEN RAISE EXCEPTION 'Operation unavailable';END IF;
   RETURN jsonb_build_object('status','online-pending','operationId',p_operation,'intent',l.intent);
  END IF;
 END IF;
 IF a.sealed IS NOT NULL OR p_mode='cloud' AND a.device IS NOT NULL OR p_mode='local' AND a.device IS NOT NULL AND a.device<>cfg.mirror_device THEN RAISE EXCEPTION 'Cancellation authority unavailable' USING ERRCODE='40001';END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=p_operation) OR EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=p_operation) OR EXISTS(SELECT 1 FROM sync_transport_candidate.browser_cancellations WHERE operation_id=p_operation) OR EXISTS(SELECT 1 FROM sync_transport_candidate.payload_manifests WHERE operation_id=p_operation AND actor<>p_actor) THEN RAISE EXCEPTION 'Operation cannot be cancelled' USING ERRCODE='40001';END IF;
 INSERT INTO sync_transport_candidate.browser_cancellations(operation_id,actor) VALUES(p_operation,p_actor);
 PERFORM sync_transport_candidate.discard_staged_bytes(p_operation);
 RETURN jsonb_build_object('status','cancelled','operationId',p_operation);
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.discard_staged_bytes(uuid),sync_transport_candidate.discard_expired_staging(uuid,uuid),public.farmi_sync_cancel_pending_candidate(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_cancel_pending_candidate(uuid,uuid,text) TO service_role;
