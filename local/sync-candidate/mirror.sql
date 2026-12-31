-- Candidate-only mirror using the same closed command vocabulary as transport.
-- No browser privileges, device-network authentication still required.
CREATE SCHEMA sync_mirror_candidate;
REVOKE ALL ON SCHEMA sync_mirror_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_mirror_candidate.enqueue_cloud(p_device uuid,p_epoch bigint,p_operation uuid,p_kind text,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; existing sync_transport_candidate.outbox%rowtype; seq bigint; actor uuid:=auth.uid(); before_hash text; after_hash text; packet jsonb; cfg sync_gate_candidate.control%rowtype;
BEGIN
 PERFORM sync_candidate.require_actor(p_kind);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF cfg.enabled IS DISTINCT FROM true OR cfg.node_kind<>'cloud' OR cfg.online_journal IS DISTINCT FROM true OR cfg.mirror_device IS DISTINCT FROM p_device THEN RAISE EXCEPTION 'Cloud mirror fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM p_epoch OR p_operation IS NULL THEN RAISE EXCEPTION 'Cloud authority mismatch';END IF;
 SELECT * INTO existing FROM sync_transport_candidate.outbox WHERE operation_id=p_operation;
 IF FOUND THEN
  IF (existing.device,existing.epoch,existing.actor,existing.packet->>'kind',existing.packet->'payload',existing.packet->>'direction') IS DISTINCT FROM (p_device,p_epoch,actor,p_kind,p_payload,'cloud-to-local'::text) THEN RAISE EXCEPTION 'Operation mismatch';END IF;
  RETURN existing.packet;
 END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Operation already exists in other direction';END IF;
 SELECT coalesce(max(o.sequence),0)+1 INTO seq FROM sync_transport_candidate.outbox o WHERE o.device=p_device AND o.epoch=p_epoch;
 before_hash:=sync_transport_candidate.state_digest(actor);
 INSERT INTO sync_gate_candidate.replay_context(backend,tx,device,epoch,actor,operation_id) VALUES(pg_backend_pid(),txid_current(),p_device,p_epoch,actor,p_operation);
 PERFORM sync_transport_candidate.dispatch(p_kind,p_payload);
 DELETE FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current();
 after_hash:=sync_transport_candidate.state_digest(actor);
 packet:=jsonb_build_object('operationId',p_operation,'device',p_device,'epoch',p_epoch,'sequence',seq,'actor',actor,'kind',p_kind,'payload',p_payload,'preDigest',before_hash,'postDigest',after_hash,'direction','cloud-to-local');
 INSERT INTO sync_transport_candidate.outbox(operation_id,device,epoch,sequence,actor,packet) VALUES(p_operation,p_device,p_epoch,seq,actor,packet);
 RETURN packet;
END $$;
CREATE FUNCTION sync_mirror_candidate.receive_local(p_packet jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; old sync_transport_candidate.inbox%rowtype; actor uuid:=auth.uid();cfg sync_gate_candidate.control%rowtype;
 operation uuid; holder uuid; generation bigint; seq bigint; receipt jsonb; required constant text[]:=array['operationId','device','epoch','sequence','actor','kind','payload','preDigest','postDigest','direction'];
BEGIN
 PERFORM sync_candidate.require_actor(p_packet->>'kind');
 IF jsonb_typeof(p_packet) IS DISTINCT FROM 'object' OR NOT(p_packet ?& required) OR (p_packet-required)<>'{}' OR p_packet->>'direction' IS DISTINCT FROM 'cloud-to-local' OR octet_length(p_packet::text)>1200000 THEN RAISE EXCEPTION 'Invalid mirror packet';END IF;
 IF actor IS NULL OR actor IS DISTINCT FROM (p_packet->>'actor')::uuid THEN RAISE EXCEPTION 'Actor mismatch' USING ERRCODE='42501';END IF;
 operation:=(p_packet->>'operationId')::uuid;holder:=(p_packet->>'device')::uuid;generation:=(p_packet->>'epoch')::bigint;seq:=(p_packet->>'sequence')::bigint;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF cfg.enabled IS DISTINCT FROM true OR cfg.node_kind<>'local' OR cfg.online_journal IS DISTINCT FROM true OR cfg.mirror_device IS DISTINCT FROM holder THEN RAISE EXCEPTION 'Local mirror fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM sync_transport_candidate.inbox WHERE operation_id=operation;
 IF FOUND THEN
  IF old.packet IS DISTINCT FROM p_packet THEN RAISE EXCEPTION 'Operation mismatch';END IF;
  RETURN old.receipt;
 END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=operation) THEN RAISE EXCEPTION 'Operation already exists in other direction';END IF;
 IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM generation OR operation IS NULL THEN RAISE EXCEPTION 'Local mirror authority mismatch';END IF;
 IF seq IS DISTINCT FROM a.applied+1 THEN RAISE EXCEPTION 'Sequence gap';END IF;
 IF p_packet->>'preDigest' IS DISTINCT FROM sync_transport_candidate.state_digest(actor) THEN RAISE EXCEPTION 'State conflict before mirror' USING ERRCODE='40001';END IF;
 INSERT INTO sync_gate_candidate.replay_context(backend,tx,device,epoch,actor,is_replay,operation_id) VALUES(pg_backend_pid(),txid_current(),holder,generation,actor,true,operation);
 PERFORM sync_transport_candidate.dispatch(p_packet->>'kind',p_packet->'payload');
 IF p_packet->>'postDigest' IS DISTINCT FROM sync_transport_candidate.state_digest(actor) THEN RAISE EXCEPTION 'State conflict after mirror' USING ERRCODE='40001';END IF;
 DELETE FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current();
 receipt:=jsonb_build_object('operationId',operation,'device',holder,'epoch',generation,'sequence',seq,'packetHash',sync_transport_candidate.hash_json(p_packet),'postDigest',p_packet->>'postDigest');
 INSERT INTO sync_transport_candidate.inbox(operation_id,device,epoch,sequence,actor,packet,receipt) VALUES(operation,holder,generation,seq,actor,p_packet,receipt);
 UPDATE sync_candidate.authority SET applied=seq WHERE singleton;
 RETURN receipt;
END $$;
-- Block even the internal prototype grant if any outgoing cloud command is
-- pending. Receipt authenticity/paired-device registration are separate gates.
CREATE FUNCTION sync_mirror_candidate.before_authority_transfer() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton;
 IF cfg.enabled AND cfg.online_journal AND cfg.node_kind='cloud' AND OLD.device IS NULL AND NEW.device IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM sync_transport_candidate.identity_provision_intents WHERE finished_at IS NULL AND cancelled_at IS NULL) THEN RAISE EXCEPTION 'Identity provision pending';END IF;
  IF NEW.device IS DISTINCT FROM cfg.mirror_device OR EXISTS(SELECT 1 FROM sync_transport_candidate.outbox o WHERE o.epoch=OLD.epoch AND o.device=cfg.mirror_device AND o.acknowledged_at IS NULL) THEN RAISE EXCEPTION 'Mirror not caught up';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER farmi_candidate_mirror_transfer BEFORE UPDATE ON sync_candidate.authority FOR EACH ROW EXECUTE FUNCTION sync_mirror_candidate.before_authority_transfer();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_mirror_candidate FROM PUBLIC,anon,authenticated,service_role;
