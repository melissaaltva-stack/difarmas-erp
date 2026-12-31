-- CANDIDATE ONLY. Cloud online journal/pull/receipt endpoints and the
-- separate local mirror receiver. The trusted gateway/worker must validate
-- the relevant HTTPS identity and Ed25519 proofs before these invocations.
-- Public access is restricted to the respective server's service role.
CREATE FUNCTION sync_identity_candidate.require_mirror_device(p_device uuid,p_epoch bigint,p_fingerprint text) RETURNS boolean
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; d sync_identity_candidate.devices%rowtype;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM p_device THEN RAISE EXCEPTION 'Cloud mirror fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM p_epoch THEN RAISE EXCEPTION 'Cloud mirror authority mismatch';END IF;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=p_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Mirror device revoked or fingerprint mismatch' USING ERRCODE='42501';END IF;
 RETURN true;
END $$;
CREATE FUNCTION public.farmi_sync_service_enqueue_cloud_candidate(p_actor uuid,p_operation uuid,p_kind text,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[]; result jsonb; cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; d sync_identity_candidate.devices%rowtype;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);
 PERFORM sync_candidate.require_actor(p_kind);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS NULL THEN RAISE EXCEPTION 'Cloud mirror fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS NOT NULL THEN RAISE EXCEPTION 'Local authority holds commercial writes';END IF;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=cfg.mirror_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Mirror device unavailable';END IF;
 result:=sync_mirror_candidate.enqueue_cloud(cfg.mirror_device,a.epoch,p_operation,p_kind,p_payload);
 PERFORM sync_identity_candidate.leave_service_actor(previous); RETURN result;
END $$;
CREATE FUNCTION public.farmi_sync_service_mirror_pull_candidate(p_device uuid,p_epoch bigint,p_after bigint,p_limit integer,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF p_after IS NULL OR p_after<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid mirror cursor';END IF;
 PERFORM sync_identity_candidate.require_mirror_device(p_device,p_epoch,p_fingerprint);
 -- Bounded response bytes as well as count. No state changes from a pull.
 SELECT coalesce(jsonb_agg(packet ORDER BY sequence),'[]'::jsonb) INTO result
 FROM (SELECT packet,sequence,sum(octet_length(packet::text)) OVER(ORDER BY sequence) AS bytes
       FROM (SELECT packet,sequence FROM sync_transport_candidate.outbox WHERE device=p_device AND epoch=p_epoch AND sequence>p_after AND packet->>'direction'='cloud-to-local' ORDER BY sequence LIMIT p_limit)x)y
 WHERE bytes<=1200000;
 RETURN result;
END $$;
CREATE FUNCTION public.farmi_sync_service_mirror_ack_candidate(p_receipt jsonb,p_fingerprint text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o sync_transport_candidate.outbox%rowtype; expected jsonb; cfg sync_gate_candidate.control%rowtype; d sync_identity_candidate.devices%rowtype;
BEGIN
 IF jsonb_typeof(p_receipt) IS DISTINCT FROM 'object' OR octet_length(p_receipt::text)>4096 THEN RAISE EXCEPTION 'Invalid mirror receipt';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM (p_receipt->>'device')::uuid THEN RAISE EXCEPTION 'Cloud mirror fence required';END IF;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR SHARE;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=cfg.mirror_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Mirror device revoked or fingerprint mismatch';END IF;
 SELECT * INTO o FROM sync_transport_candidate.outbox WHERE operation_id=(p_receipt->>'operationId')::uuid FOR UPDATE;
 IF NOT FOUND OR o.packet->>'direction' IS DISTINCT FROM 'cloud-to-local' THEN RAISE EXCEPTION 'Unknown mirror receipt';END IF;
 expected:=jsonb_build_object('operationId',o.operation_id,'device',o.device,'epoch',o.epoch,'sequence',o.sequence,'packetHash',sync_transport_candidate.hash_json(o.packet),'postDigest',o.packet->>'postDigest');
 IF expected IS DISTINCT FROM p_receipt THEN RAISE EXCEPTION 'Mirror receipt mismatch';END IF;
 -- A lost confirmation may be retried after the authority epoch changed.
 -- Only an already-confirmed exact receipt may bypass the current epoch check.
 IF o.acknowledged_at IS NOT NULL THEN RETURN;END IF;
 PERFORM sync_identity_candidate.require_mirror_device(o.device,o.epoch,p_fingerprint);
 -- Confirmation is not a new commercial operation. Revocation of a user
 -- after a committed operation does not invalidate its transport receipt.
 UPDATE sync_transport_candidate.outbox SET acknowledged_at=coalesce(acknowledged_at,clock_timestamp()) WHERE operation_id=o.operation_id;
END $$;
CREATE FUNCTION public.farmi_sync_local_receive_cloud_candidate(p_packet jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[]; result jsonb;
BEGIN
 IF jsonb_typeof(p_packet) IS DISTINCT FROM 'object' OR octet_length(p_packet::text)>1200000 OR p_packet->>'direction' IS DISTINCT FROM 'cloud-to-local' THEN RAISE EXCEPTION 'Invalid local mirror packet';END IF;
 previous:=sync_identity_candidate.enter_service_actor((p_packet->>'actor')::uuid);
 result:=sync_mirror_candidate.receive_local(p_packet);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN result;
END $$;
REVOKE ALL ON FUNCTION sync_identity_candidate.require_mirror_device(uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.farmi_sync_service_enqueue_cloud_candidate(uuid,uuid,text,jsonb),public.farmi_sync_service_mirror_pull_candidate(uuid,bigint,bigint,integer,text),public.farmi_sync_service_mirror_ack_candidate(jsonb,text),public.farmi_sync_local_receive_cloud_candidate(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_enqueue_cloud_candidate(uuid,uuid,text,jsonb),public.farmi_sync_service_mirror_pull_candidate(uuid,bigint,bigint,integer,text),public.farmi_sync_service_mirror_ack_candidate(jsonb,text),public.farmi_sync_local_receive_cloud_candidate(jsonb) TO service_role;
