-- Candidate authenticated handoff. Device signatures are verified by the
-- trusted gateways; these fixed RPCs perform atomic authority/digest checks.
-- A lost response never unlocks stock or grants a second authority.
CREATE SCHEMA sync_handoff_candidate;
REVOKE ALL ON SCHEMA sync_handoff_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_handoff_candidate.cloud_grants(
 request_id uuid PRIMARY KEY,device uuid NOT NULL,epoch bigint NOT NULL,admin uuid NOT NULL,request jsonb NOT NULL,grant_body jsonb NOT NULL,UNIQUE(device,epoch)
);
CREATE TABLE sync_handoff_candidate.local_grants(
 request_id uuid PRIMARY KEY,device uuid NOT NULL,epoch bigint NOT NULL,admin uuid NOT NULL,grant_body jsonb NOT NULL,UNIQUE(device,epoch)
);
CREATE TABLE sync_handoff_candidate.local_pending_requests(
 request_id uuid PRIMARY KEY,device uuid NOT NULL,epoch bigint NOT NULL,admin uuid NOT NULL,frame jsonb NOT NULL,accepted_at timestamptz,cancelled_at timestamptz
);
CREATE UNIQUE INDEX farmi_handoff_active_request ON sync_handoff_candidate.local_pending_requests(device,epoch) WHERE cancelled_at IS NULL;
CREATE TABLE sync_handoff_candidate.cloud_cancelled_requests(request_id uuid PRIMARY KEY,device uuid NOT NULL,admin uuid NOT NULL,request jsonb NOT NULL);
ALTER TABLE sync_handoff_candidate.cloud_cancelled_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_handoff_candidate.local_pending_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_handoff_candidate.cloud_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_handoff_candidate.local_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_handoff_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_handoff_candidate.global_digest() RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$SELECT sync_transport_candidate.state_digest('00000000-0000-4000-8000-000000000000'::uuid)$$;
CREATE FUNCTION public.farmi_sync_service_acquire_offline_candidate(p_admin uuid,p_request jsonb,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[]; cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; d sync_identity_candidate.devices%rowtype; old sync_handoff_candidate.cloud_grants%rowtype;
target_device uuid; request_id uuid; requested_epoch bigint; last_seq bigint; actual_last bigint; baseline text; grant_body jsonb; created_epoch bigint;
BEGIN
 IF jsonb_typeof(p_request) IS DISTINCT FROM 'object' OR octet_length(p_request::text)>4096 OR NOT(p_request?&array['device','audience','requestId','action','issuedAt','expiresAt','admin','epoch','lastSequence','baselineDigest']) OR (p_request-array['device','audience','requestId','action','issuedAt','expiresAt','admin','epoch','lastSequence','baselineDigest'])<>'{}'::jsonb OR p_request->>'action' IS DISTINCT FROM 'acquire' OR p_request->>'admin' IS DISTINCT FROM p_admin::text THEN RAISE EXCEPTION 'Invalid authority acquisition';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_admin);
 PERFORM private.farmi_require_backup_admin();
 target_device:=(p_request->>'device')::uuid;request_id:=(p_request->>'requestId')::uuid;requested_epoch:=(p_request->>'epoch')::bigint;last_seq:=(p_request->>'lastSequence')::bigint;baseline:=p_request->>'baselineDigest';
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM target_device THEN RAISE EXCEPTION 'Cloud mirror fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT x.* INTO d FROM sync_identity_candidate.devices x WHERE x.id=target_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Device revoked or fingerprint mismatch';END IF;
 IF EXISTS(SELECT 1 FROM sync_handoff_candidate.cloud_cancelled_requests x WHERE x.request_id=(p_request->>'requestId')::uuid) THEN RAISE EXCEPTION 'Handoff request cancelled' USING ERRCODE='40001';END IF;
 SELECT g.* INTO old FROM sync_handoff_candidate.cloud_grants g WHERE g.request_id=(p_request->>'requestId')::uuid;
 IF FOUND THEN
  IF (old.request-array['issuedAt','expiresAt']) IS DISTINCT FROM (p_request-array['issuedAt','expiresAt']) OR old.admin IS DISTINCT FROM p_admin OR a.device IS DISTINCT FROM old.device OR a.epoch IS DISTINCT FROM old.epoch THEN RAISE EXCEPTION 'Grant request mismatch or stale authority';END IF;
  PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN old.grant_body;
 END IF;
 IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM requested_epoch OR request_id IS NULL OR last_seq IS NULL OR last_seq<0 THEN RAISE EXCEPTION 'Authority unavailable';END IF;
 SELECT coalesce(max(o.sequence),0) INTO actual_last FROM sync_transport_candidate.outbox o WHERE o.device=target_device AND o.epoch=requested_epoch AND o.packet->>'direction'='cloud-to-local';
 IF actual_last IS DISTINCT FROM last_seq OR EXISTS(SELECT 1 FROM sync_transport_candidate.outbox o WHERE o.device=target_device AND o.epoch=requested_epoch AND o.acknowledged_at IS NULL) THEN RAISE EXCEPTION 'Mirror not caught up';END IF;
 IF baseline IS DISTINCT FROM sync_handoff_candidate.global_digest() THEN RAISE EXCEPTION 'Authority baseline mismatch';END IF;
 created_epoch:=sync_candidate.grant_offline(target_device,requested_epoch);
 grant_body:=jsonb_build_object('device',target_device,'epoch',created_epoch,'requestId',request_id,'admin',p_admin,'baselineDigest',baseline,'lastSequence',last_seq);
 INSERT INTO sync_handoff_candidate.cloud_grants VALUES(request_id,target_device,created_epoch,p_admin,p_request,grant_body);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN grant_body;
END $$;
CREATE FUNCTION public.farmi_sync_service_recover_grant_candidate(p_device uuid,p_request uuid,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; d sync_identity_candidate.devices%rowtype; saved sync_handoff_candidate.cloud_grants%rowtype;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR cfg.mirror_device IS DISTINCT FROM p_device THEN RAISE EXCEPTION 'Cloud mirror fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=p_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Unknown or revoked device';END IF;
 SELECT * INTO saved FROM sync_handoff_candidate.cloud_grants WHERE request_id=p_request AND device=p_device;
 IF NOT FOUND OR a.device IS DISTINCT FROM saved.device OR a.epoch IS DISTINCT FROM saved.epoch THEN RAISE EXCEPTION 'No active matching grant';END IF;
 RETURN saved.grant_body;
END $$;
CREATE FUNCTION public.farmi_sync_local_baseline_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS NOT NULL THEN RAISE EXCEPTION 'Already holds local authority';END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.inbox i WHERE i.device=cfg.mirror_device AND i.packet->>'direction'='cloud-to-local' AND NOT EXISTS(SELECT 1 FROM sync_worker_candidate.mirror_ack_confirmations c WHERE c.operation_id=i.operation_id)) THEN RAISE EXCEPTION 'Mirror acknowledgements pending';END IF;
 RETURN jsonb_build_object('device',cfg.mirror_device,'epoch',a.epoch,'lastSequence',a.applied,'baselineDigest',sync_handoff_candidate.global_digest());
END $$;
-- Persist the signed request before sending it to Testing. A process crash
-- after cloud grant but before its reply can recover by this exact request ID.
CREATE FUNCTION public.farmi_sync_local_store_handoff_request_candidate(p_frame jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; b jsonb; previous text[]; baseline jsonb; pending sync_handoff_candidate.local_pending_requests%rowtype; id uuid; admin uuid;
BEGIN
 IF jsonb_typeof(p_frame) IS DISTINCT FROM 'object' OR octet_length(p_frame::text)>8192 OR p_frame->>'format' IS DISTINCT FROM 'farmi-sync-handoff-request-v1' OR NOT coalesce(p_frame->>'signature'~'^[A-Za-z0-9_-]{86}$',false) THEN RAISE EXCEPTION 'Invalid stored handoff request';END IF;
 b:=p_frame->'body';
 IF jsonb_typeof(b) IS DISTINCT FROM 'object' OR b->>'action' IS DISTINCT FROM 'acquire' THEN RAISE EXCEPTION 'Invalid stored acquisition';END IF;
 cfg:=sync_worker_candidate.require_local_config();SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 baseline:=public.farmi_sync_local_baseline_candidate();id:=(b->>'requestId')::uuid;admin:=(b->>'admin')::uuid;
 IF id IS NULL OR admin IS NULL OR (b->>'device')::uuid IS DISTINCT FROM cfg.mirror_device OR (b->>'epoch')::bigint IS DISTINCT FROM a.epoch OR (b->>'lastSequence')::bigint IS DISTINCT FROM a.applied OR b->>'baselineDigest' IS DISTINCT FROM baseline->>'baselineDigest' THEN RAISE EXCEPTION 'Handoff request baseline mismatch';END IF;
 previous:=sync_identity_candidate.enter_service_actor(admin);PERFORM private.farmi_require_backup_admin();
 SELECT * INTO pending FROM sync_handoff_candidate.local_pending_requests WHERE device=cfg.mirror_device AND epoch=a.epoch AND cancelled_at IS NULL FOR UPDATE;
 IF FOUND THEN
  IF pending.request_id IS DISTINCT FROM id OR pending.accepted_at IS NOT NULL OR ((pending.frame->'body')-array['issuedAt','expiresAt']) IS DISTINCT FROM (b-array['issuedAt','expiresAt']) THEN RAISE EXCEPTION 'Another handoff request is pending';END IF;
  UPDATE sync_handoff_candidate.local_pending_requests SET frame=p_frame WHERE request_id=id;
 ELSE
  INSERT INTO sync_handoff_candidate.local_pending_requests(request_id,device,epoch,admin,frame) VALUES(id,cfg.mirror_device,a.epoch,admin,p_frame);
 END IF;
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN id;
END $$;
CREATE FUNCTION public.farmi_sync_local_pending_handoff_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; result jsonb;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS NOT NULL THEN RETURN NULL;END IF;
 SELECT frame INTO result FROM sync_handoff_candidate.local_pending_requests WHERE device=cfg.mirror_device AND epoch=a.epoch AND accepted_at IS NULL AND cancelled_at IS NULL;
 RETURN result;
END $$;
CREATE FUNCTION public.farmi_sync_local_accept_grant_candidate(p_grant jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; old sync_handoff_candidate.local_grants%rowtype; target_device uuid; new_epoch bigint; request_id uuid; admin uuid; baseline jsonb; previous text[]; pending sync_handoff_candidate.local_pending_requests%rowtype;
BEGIN
 IF jsonb_typeof(p_grant) IS DISTINCT FROM 'object' OR octet_length(p_grant::text)>4096 OR NOT(p_grant?&array['device','epoch','requestId','admin','baselineDigest','lastSequence']) OR (p_grant-array['device','epoch','requestId','admin','baselineDigest','lastSequence'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Invalid local grant';END IF;
 target_device:=(p_grant->>'device')::uuid;new_epoch:=(p_grant->>'epoch')::bigint;request_id:=(p_grant->>'requestId')::uuid;admin:=(p_grant->>'admin')::uuid;
 cfg:=sync_worker_candidate.require_local_config();
 IF cfg.mirror_device IS DISTINCT FROM target_device THEN RAISE EXCEPTION 'Grant device mismatch';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT g.* INTO old FROM sync_handoff_candidate.local_grants g WHERE g.request_id=(p_grant->>'requestId')::uuid;
 IF FOUND THEN
  IF old.grant_body IS DISTINCT FROM p_grant OR a.device IS DISTINCT FROM target_device OR a.epoch IS DISTINCT FROM new_epoch THEN RAISE EXCEPTION 'Local grant mismatch or stale authority';END IF;
  RETURN old.epoch;
 END IF;
 baseline:=public.farmi_sync_local_baseline_candidate();
 IF new_epoch IS DISTINCT FROM a.epoch+1 OR (p_grant->>'lastSequence')::bigint IS DISTINCT FROM a.applied OR p_grant->>'baselineDigest' IS DISTINCT FROM baseline->>'baselineDigest' THEN RAISE EXCEPTION 'Local grant baseline mismatch';END IF;
 SELECT r.* INTO pending FROM sync_handoff_candidate.local_pending_requests r WHERE r.request_id=(p_grant->>'requestId')::uuid FOR UPDATE;
 IF NOT FOUND OR pending.device IS DISTINCT FROM target_device OR pending.epoch IS DISTINCT FROM a.epoch OR pending.admin IS DISTINCT FROM admin OR pending.accepted_at IS NOT NULL OR pending.cancelled_at IS NOT NULL OR pending.frame#>>'{body,baselineDigest}' IS DISTINCT FROM p_grant->>'baselineDigest' THEN RAISE EXCEPTION 'No matching durable handoff request';END IF;
 previous:=sync_identity_candidate.enter_service_actor(admin);PERFORM private.farmi_require_backup_admin();
 PERFORM sync_candidate.grant_offline(target_device,a.epoch);
 INSERT INTO sync_handoff_candidate.local_grants VALUES(request_id,target_device,new_epoch,admin,p_grant);
 UPDATE sync_handoff_candidate.local_pending_requests r SET accepted_at=clock_timestamp() WHERE r.request_id=(p_grant->>'requestId')::uuid;
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN new_epoch;
END $$;
CREATE FUNCTION public.farmi_sync_local_seal_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; saved sync_handoff_candidate.local_grants%rowtype; previous text[]; result jsonb;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO saved FROM sync_handoff_candidate.local_grants WHERE device=a.device AND epoch=a.epoch;
 IF NOT FOUND OR a.device IS DISTINCT FROM cfg.mirror_device THEN RAISE EXCEPTION 'Local grant unavailable';END IF;
 previous:=sync_identity_candidate.enter_service_actor(saved.admin);
 result:=sync_transport_candidate.seal_local(a.device,a.epoch);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN result;
END $$;
CREATE FUNCTION public.farmi_sync_service_release_candidate(p_seal jsonb,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; d sync_identity_candidate.devices%rowtype; saved sync_handoff_candidate.cloud_grants%rowtype; previous text[]; result jsonb;
BEGIN
 IF jsonb_typeof(p_seal) IS DISTINCT FROM 'object' OR octet_length(p_seal::text)>200000 THEN RAISE EXCEPTION 'Invalid seal';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR cfg.mirror_device IS DISTINCT FROM (p_seal->>'device')::uuid THEN RAISE EXCEPTION 'Cloud mirror fence required';END IF;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=cfg.mirror_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Unknown or revoked device';END IF;
 SELECT * INTO saved FROM sync_handoff_candidate.cloud_grants WHERE device=d.id AND epoch=(p_seal->>'epoch')::bigint;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cloud grant unavailable';END IF;
 previous:=sync_identity_candidate.enter_service_actor(saved.admin);
 result:=sync_transport_candidate.release_cloud(p_seal);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN result;
END $$;
CREATE FUNCTION public.farmi_sync_local_complete_return_candidate(p_receipt jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; saved sync_handoff_candidate.local_grants%rowtype; previous text[];
BEGIN
 IF jsonb_typeof(p_receipt) IS DISTINCT FROM 'object' OR octet_length(p_receipt::text)>4096 THEN RAISE EXCEPTION 'Invalid return receipt';END IF;
 cfg:=sync_worker_candidate.require_local_config();
 IF cfg.mirror_device IS DISTINCT FROM (p_receipt->>'device')::uuid THEN RAISE EXCEPTION 'Return device mismatch';END IF;
 SELECT * INTO saved FROM sync_handoff_candidate.local_grants WHERE device=cfg.mirror_device AND epoch=(p_receipt->>'epoch')::bigint;
 IF NOT FOUND THEN RAISE EXCEPTION 'Local grant unavailable';END IF;
 previous:=sync_identity_candidate.enter_service_actor(saved.admin);
 PERFORM sync_transport_candidate.complete_return(p_receipt);
 PERFORM sync_identity_candidate.leave_service_actor(previous);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_handoff_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.farmi_sync_service_acquire_offline_candidate(uuid,jsonb,text),public.farmi_sync_service_recover_grant_candidate(uuid,uuid,text),public.farmi_sync_local_baseline_candidate(),public.farmi_sync_local_store_handoff_request_candidate(jsonb),public.farmi_sync_local_pending_handoff_candidate(),public.farmi_sync_local_accept_grant_candidate(jsonb),public.farmi_sync_local_seal_candidate(),public.farmi_sync_service_release_candidate(jsonb,text),public.farmi_sync_local_complete_return_candidate(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_acquire_offline_candidate(uuid,jsonb,text),public.farmi_sync_service_recover_grant_candidate(uuid,uuid,text),public.farmi_sync_local_baseline_candidate(),public.farmi_sync_local_store_handoff_request_candidate(jsonb),public.farmi_sync_local_pending_handoff_candidate(),public.farmi_sync_local_accept_grant_candidate(jsonb),public.farmi_sync_local_seal_candidate(),public.farmi_sync_service_release_candidate(jsonb,text),public.farmi_sync_local_complete_return_candidate(jsonb) TO service_role;

-- A restart may retry an already authorized seal, never initiate a new seal.
CREATE FUNCTION public.farmi_sync_local_read_seal_candidate(p_epoch bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS DISTINCT FROM cfg.mirror_device OR a.epoch IS DISTINCT FROM p_epoch OR a.sealed IS NULL THEN RAISE EXCEPTION 'No previously sealed authority';END IF;
 RETURN public.farmi_sync_local_seal_candidate();
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_local_read_seal_candidate(bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_local_read_seal_candidate(bigint) TO service_role;

-- A failed acquisition must not freeze the mirror indefinitely. Only the
-- cloud, under the authority lock, can certify that a particular signed
-- request did not acquire authority; the tombstone forbids later acquisition.
CREATE FUNCTION public.farmi_sync_service_cancel_handoff_candidate(p_admin uuid,p_request jsonb,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;d sync_identity_candidate.devices%rowtype;old sync_handoff_candidate.cloud_grants%rowtype;cancelled sync_handoff_candidate.cloud_cancelled_requests%rowtype;core jsonb;target uuid;id uuid;generation bigint;
BEGIN
 IF jsonb_typeof(p_request) IS DISTINCT FROM 'object' OR octet_length(p_request::text)>4096 OR NOT(p_request?&array['device','audience','requestId','action','issuedAt','expiresAt','admin','epoch','lastSequence','baselineDigest']) OR (p_request-array['device','audience','requestId','action','issuedAt','expiresAt','admin','epoch','lastSequence','baselineDigest'])<>'{}'::jsonb OR p_request->>'action' IS DISTINCT FROM 'cancel' OR p_request->>'admin' IS DISTINCT FROM p_admin::text THEN RAISE EXCEPTION 'Invalid cancellation request';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_admin);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 target:=(p_request->>'device')::uuid;id:=(p_request->>'requestId')::uuid;generation:=(p_request->>'epoch')::bigint;
 IF id IS NULL OR target IS NULL OR generation IS NULL THEN RAISE EXCEPTION 'Invalid cancellation context';END IF;
 core:=p_request-array['action','issuedAt','expiresAt','audience'];
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM target THEN RAISE EXCEPTION 'Cloud fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT x.* INTO d FROM sync_identity_candidate.devices x WHERE x.id=target FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Device revoked' USING ERRCODE='42501';END IF;
 SELECT * INTO old FROM sync_handoff_candidate.cloud_grants g WHERE g.request_id=id;
 IF FOUND THEN
  IF (old.request-array['action','issuedAt','expiresAt','audience']) IS DISTINCT FROM core OR old.admin IS DISTINCT FROM p_admin OR a.device IS DISTINCT FROM target OR a.epoch IS DISTINCT FROM old.epoch THEN RAISE EXCEPTION 'Existing grant mismatch';END IF;
  RETURN jsonb_build_object('status','granted','grant',old.grant_body);
 END IF;
 SELECT * INTO cancelled FROM sync_handoff_candidate.cloud_cancelled_requests c WHERE c.request_id=id;
 IF FOUND THEN
  IF cancelled.request IS DISTINCT FROM core OR cancelled.admin IS DISTINCT FROM p_admin THEN RAISE EXCEPTION 'Cancellation mismatch';END IF;
 ELSE
  IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM generation THEN RAISE EXCEPTION 'Cloud authority changed';END IF;
  INSERT INTO sync_handoff_candidate.cloud_cancelled_requests VALUES(id,target,p_admin,core);
 END IF;
 RETURN jsonb_build_object('status','cancelled','cancellation',core);
END $$;
CREATE FUNCTION public.farmi_sync_local_cancel_handoff_candidate(p_admin uuid,p_cancellation jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[];cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;pending sync_handoff_candidate.local_pending_requests%rowtype;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_admin);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 cfg:=sync_worker_candidate.require_local_config();SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO pending FROM sync_handoff_candidate.local_pending_requests p WHERE p.request_id=(p_cancellation->>'requestId')::uuid AND p.admin=p_admin FOR UPDATE;
 IF NOT FOUND OR pending.device IS DISTINCT FROM cfg.mirror_device OR ((pending.frame->'body')-array['action','issuedAt','expiresAt','audience']) IS DISTINCT FROM p_cancellation OR pending.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'Cancellation does not match pending acquisition';END IF;
 IF pending.cancelled_at IS NOT NULL THEN RETURN true;END IF;
 IF a.device IS NOT NULL OR a.epoch IS DISTINCT FROM pending.epoch THEN RAISE EXCEPTION 'Local acquisition already changed authority';END IF;
 UPDATE sync_handoff_candidate.local_pending_requests SET cancelled_at=clock_timestamp() WHERE request_id=pending.request_id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_service_cancel_handoff_candidate(uuid,jsonb,text),public.farmi_sync_local_cancel_handoff_candidate(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_cancel_handoff_candidate(uuid,jsonb,text),public.farmi_sync_local_cancel_handoff_candidate(uuid,jsonb) TO service_role;
