-- CANDIDATE ONLY. Local durable worker checkpoints. The trusted local
-- process verifies signed cloud frames/receipts before invoking service RPCs.
-- No browser grants; capture payload already present in atomic inbox/outbox.
CREATE SCHEMA sync_worker_candidate;
REVOKE ALL ON SCHEMA sync_worker_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_worker_candidate.mirror_ack_confirmations(
 operation_id uuid PRIMARY KEY REFERENCES sync_transport_candidate.inbox(operation_id),
 receipt_hash text NOT NULL CHECK(receipt_hash~'^[0-9a-f]{64}$'),confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE sync_worker_candidate.mirror_ack_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_worker_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_worker_candidate.require_local_config() RETURNS sync_gate_candidate.control
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'local' OR NOT cfg.online_journal OR cfg.mirror_device IS NULL THEN RAISE EXCEPTION 'Local worker fence required';END IF;
 RETURN cfg;
END $$;
CREATE FUNCTION public.farmi_sync_local_status_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS NOT NULL AND a.device IS DISTINCT FROM cfg.mirror_device THEN RAISE EXCEPTION 'Local authority mismatch';END IF;
 RETURN jsonb_build_object('device',cfg.mirror_device,'epoch',a.epoch,'applied',a.applied,'authorityHolder',a.device,'sealed',a.sealed);
END $$;
CREATE FUNCTION public.farmi_sync_local_pending_mirror_acks_candidate(p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; receipts jsonb;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid worker batch';END IF;
 cfg:=sync_worker_candidate.require_local_config();
 SELECT coalesce(jsonb_agg(receipt ORDER BY epoch,sequence),'[]'::jsonb) INTO receipts
 FROM (SELECT i.receipt,i.epoch,i.sequence FROM sync_transport_candidate.inbox i
 WHERE i.device=cfg.mirror_device AND i.packet->>'direction'='cloud-to-local'
 AND NOT EXISTS(SELECT 1 FROM sync_worker_candidate.mirror_ack_confirmations c WHERE c.operation_id=i.operation_id)
 ORDER BY i.epoch,i.sequence LIMIT p_limit)x;
 RETURN receipts;
END $$;
CREATE FUNCTION public.farmi_sync_local_confirm_mirror_ack_candidate(p_receipt jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; i sync_transport_candidate.inbox%rowtype; h text;
BEGIN
 IF jsonb_typeof(p_receipt) IS DISTINCT FROM 'object' OR octet_length(p_receipt::text)>4096 THEN RAISE EXCEPTION 'Invalid worker receipt';END IF;
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO i FROM sync_transport_candidate.inbox WHERE operation_id=(p_receipt->>'operationId')::uuid FOR SHARE;
 IF NOT FOUND OR i.device IS DISTINCT FROM cfg.mirror_device OR i.packet->>'direction' IS DISTINCT FROM 'cloud-to-local' OR i.receipt IS DISTINCT FROM p_receipt THEN RAISE EXCEPTION 'Local mirror receipt mismatch';END IF;
 h:=sync_transport_candidate.hash_json(p_receipt);
 INSERT INTO sync_worker_candidate.mirror_ack_confirmations(operation_id,receipt_hash) VALUES(i.operation_id,h) ON CONFLICT(operation_id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM sync_worker_candidate.mirror_ack_confirmations c WHERE c.operation_id=i.operation_id AND c.receipt_hash=h) THEN RAISE EXCEPTION 'Local confirmation mismatch';END IF;
END $$;
CREATE FUNCTION public.farmi_sync_local_pending_offline_candidate(p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; packets jsonb;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid worker batch';END IF;
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS NULL OR a.device IS DISTINCT FROM cfg.mirror_device THEN RAISE EXCEPTION 'Local authority required';END IF;
 SELECT coalesce(jsonb_agg(packet ORDER BY sequence),'[]'::jsonb) INTO packets
 FROM (SELECT packet,sequence,sum(octet_length(packet::text)) OVER(ORDER BY sequence) AS bytes
 FROM (SELECT packet,sequence FROM sync_transport_candidate.outbox WHERE device=a.device AND epoch=a.epoch AND acknowledged_at IS NULL AND NOT(packet?'direction') ORDER BY sequence LIMIT p_limit)x)y WHERE bytes<=1200000;
 RETURN packets;
END $$;
CREATE FUNCTION public.farmi_sync_local_confirm_offline_receipt_candidate(p_receipt jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; o sync_transport_candidate.outbox%rowtype; expected jsonb;
BEGIN
 IF jsonb_typeof(p_receipt) IS DISTINCT FROM 'object' OR octet_length(p_receipt::text)>4096 THEN RAISE EXCEPTION 'Invalid worker receipt';END IF;
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO o FROM sync_transport_candidate.outbox WHERE operation_id=(p_receipt->>'operationId')::uuid FOR UPDATE;
 IF NOT FOUND OR o.device IS DISTINCT FROM cfg.mirror_device OR o.packet?'direction' THEN RAISE EXCEPTION 'Unknown local offline receipt';END IF;
 expected:=jsonb_build_object('operationId',o.operation_id,'device',o.device,'epoch',o.epoch,'sequence',o.sequence,'packetHash',sync_transport_candidate.hash_json(o.packet),'postDigest',o.packet->>'postDigest');
 IF expected IS DISTINCT FROM p_receipt THEN RAISE EXCEPTION 'Local offline receipt mismatch';END IF;
 UPDATE sync_transport_candidate.outbox SET acknowledged_at=coalesce(acknowledged_at,clock_timestamp()) WHERE operation_id=o.operation_id;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_worker_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.farmi_sync_local_status_candidate(),public.farmi_sync_local_pending_mirror_acks_candidate(integer),public.farmi_sync_local_confirm_mirror_ack_candidate(jsonb),public.farmi_sync_local_pending_offline_candidate(integer),public.farmi_sync_local_confirm_offline_receipt_candidate(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_local_status_candidate(),public.farmi_sync_local_pending_mirror_acks_candidate(integer),public.farmi_sync_local_confirm_mirror_ack_candidate(jsonb),public.farmi_sync_local_pending_offline_candidate(integer),public.farmi_sync_local_confirm_offline_receipt_candidate(jsonb) TO service_role;
