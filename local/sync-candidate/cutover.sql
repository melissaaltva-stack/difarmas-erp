-- CANDIDATE ONLY. Install after the tested transport, external policies and
-- bootstrap metadata functions. This file never starts a cutover by itself.
-- Source freeze is an explicit owner action; the two signed confirmations
-- bind a single encrypted export to the paired device and restored digest.
CREATE SCHEMA sync_cutover_candidate;
REVOKE ALL ON SCHEMA sync_cutover_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_cutover_candidate.activation (
 singleton boolean PRIMARY KEY CHECK(singleton),
 node_kind text NOT NULL CHECK(node_kind IN ('cloud','local')),
 phase text NOT NULL CHECK(phase IN ('frozen','prepared','active','cancelled')),
 ticket uuid NOT NULL UNIQUE,admin uuid NOT NULL,device uuid NOT NULL,
 device_fingerprint text NOT NULL CHECK(device_fingerprint~'^[a-f0-9]{64}$'),
 cloud_fingerprint text NOT NULL CHECK(cloud_fingerprint~'^[a-f0-9]{64}$'),
 cloud_origin text NOT NULL CHECK(cloud_origin~'^https://[a-z0-9.-]+(:[0-9]{1,5})?$'),
 digest text NOT NULL CHECK(digest~'^[a-f0-9]{64}$'),
 manifest jsonb,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(phase NOT IN ('prepared','active') OR manifest IS NOT NULL),
 CHECK((node_kind='cloud' AND phase<>'prepared') OR (node_kind='local' AND phase IN ('prepared','active')))
);
ALTER TABLE sync_cutover_candidate.activation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_cutover_candidate.activation FROM PUBLIC,anon,authenticated,service_role;

-- The legacy SQL gate is enabled at freeze; this second barrier denies even
-- valid candidate replay and authority changes until the handshake completes.
-- No marker means the pre-cutover installation remains legacy-compatible.
CREATE FUNCTION sync_cutover_candidate.require_active() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM sync_cutover_candidate.activation WHERE phase<>'active') THEN
  RAISE EXCEPTION 'Farmi: activation pending; commercial operations are blocked' USING ERRCODE='55000';
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER cutover_replay_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON sync_gate_candidate.replay_context FOR EACH STATEMENT EXECUTE FUNCTION sync_cutover_candidate.require_active();
CREATE TRIGGER cutover_authority_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON sync_candidate.authority FOR EACH STATEMENT EXECUTE FUNCTION sync_cutover_candidate.require_active();
CREATE TRIGGER cutover_intent_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON sync_transport_candidate.online_local_intents FOR EACH STATEMENT EXECUTE FUNCTION sync_cutover_candidate.require_active();
CREATE TRIGGER cutover_online_intent_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON sync_transport_candidate.online_cloud_intents FOR EACH STATEMENT EXECUTE FUNCTION sync_cutover_candidate.require_active();
CREATE TRIGGER cutover_staging_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON sync_transport_candidate.payload_manifests FOR EACH STATEMENT EXECUTE FUNCTION sync_cutover_candidate.require_active();
CREATE TRIGGER cutover_identity_stage_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON sync_transport_candidate.identity_provision_intents FOR EACH STATEMENT EXECUTE FUNCTION sync_cutover_candidate.require_active();
CREATE TRIGGER cutover_invitation_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON sync_transport_candidate.identity_invitation_attempts FOR EACH STATEMENT EXECUTE FUNCTION sync_cutover_candidate.require_active();
CREATE TRIGGER cutover_pending_handoff_gate BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON sync_handoff_candidate.local_pending_requests FOR EACH STATEMENT EXECUTE FUNCTION sync_cutover_candidate.require_active();

-- Existing portal identities are part of the snapshot. Prevent email/deletion
-- drift during the short freeze without restricting password/session changes.
CREATE FUNCTION sync_cutover_candidate.guard_existing_portal_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF EXISTS(SELECT 1 FROM sync_cutover_candidate.activation WHERE phase IN ('frozen','prepared'))
 AND EXISTS(SELECT 1 FROM private.farmi_store_customers WHERE user_id=OLD.id) THEN
  IF TG_OP='DELETE' OR (OLD.id,OLD.email,OLD.banned_until,OLD.deleted_at) IS DISTINCT FROM (NEW.id,NEW.email,NEW.banned_until,NEW.deleted_at) THEN
   RAISE EXCEPTION 'Portal identity held for initial transfer' USING ERRCODE='55000';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cutover_portal_identity_gate BEFORE UPDATE OF id,email,banned_until,deleted_at OR DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION sync_cutover_candidate.guard_existing_portal_identity();

CREATE FUNCTION sync_cutover_candidate.pristine() RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM sync_candidate.authority WHERE singleton AND epoch=0 AND applied=0 AND device IS NULL AND sealed IS NULL)
 AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.outbox)
 AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.inbox)
 AND NOT EXISTS(SELECT 1 FROM sync_gate_candidate.replay_context)
 AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.online_local_intents)
 AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.online_cloud_intents)
 AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.payload_manifests)
 AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.identity_provision_intents)
 AND NOT EXISTS(SELECT 1 FROM sync_identity_candidate.actor_grants)
 AND NOT EXISTS(SELECT 1 FROM sync_handoff_candidate.cloud_grants)
 AND NOT EXISTS(SELECT 1 FROM sync_handoff_candidate.local_grants)
 AND NOT EXISTS(SELECT 1 FROM sync_handoff_candidate.local_pending_requests)
$$;
CREATE FUNCTION sync_cutover_candidate.valid_manifest(p_manifest jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
SELECT coalesce(jsonb_typeof(p_manifest)='object'
 AND p_manifest?&array['format','ticket','admin','device','deviceFingerprint','cloudFingerprint','cloudOrigin','epoch','digest','exportId','checksum','bytes']
 AND (p_manifest-array['format','ticket','admin','device','deviceFingerprint','cloudFingerprint','cloudOrigin','epoch','digest','exportId','checksum','bytes'])='{}'::jsonb
 AND p_manifest->>'format'='farmi-sync-cutover-manifest-v1'
 AND p_manifest->'epoch'='0'::jsonb
 AND (p_manifest->>'ticket')~'^[a-f0-9-]{36}$' AND (p_manifest->>'admin')~'^[a-f0-9-]{36}$' AND (p_manifest->>'device')~'^[a-f0-9-]{36}$' AND (p_manifest->>'exportId')~'^[a-f0-9-]{36}$'
 AND (p_manifest->>'deviceFingerprint')~'^[a-f0-9]{64}$' AND (p_manifest->>'cloudFingerprint')~'^[a-f0-9]{64}$'
 AND (p_manifest->>'cloudOrigin')~'^https://[a-z0-9.-]+(:[0-9]{1,5})?$'
 AND (p_manifest->>'digest')~'^[a-f0-9]{64}$' AND (p_manifest->>'checksum')~'^[a-f0-9]{64}$'
 AND jsonb_typeof(p_manifest->'bytes')='number' AND (p_manifest->>'bytes')~'^[0-9]{1,8}$'
 AND (CASE WHEN (p_manifest->>'bytes')~'^[0-9]{1,8}$' THEN (p_manifest->>'bytes')::bigint BETWEEN 1 AND 67108864 ELSE false END),false)
$$;

-- OWNER-ONLY, after explicit maintenance approval. Before the lock is released,
-- the old client is fenced, workspaces are normalized, source policy captured.
CREATE FUNCTION sync_cutover_candidate.freeze_source(p_ticket uuid,p_admin uuid,p_device uuid,p_cloud_fingerprint text,p_cloud_origin text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; d sync_identity_candidate.devices%rowtype; old sync_cutover_candidate.activation%rowtype; h text;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 IF p_admin IS DISTINCT FROM auth.uid() OR p_ticket IS NULL OR p_device IS NULL OR p_cloud_fingerprint IS NULL OR p_cloud_fingerprint!~'^[a-f0-9]{64}$'
 OR p_cloud_origin IS NULL OR p_cloud_origin!~'^https://[a-z0-9.-]+(:[0-9]{1,5})?$' THEN RAISE EXCEPTION 'Invalid source freeze parameters';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR UPDATE;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM sync_cutover_candidate.activation WHERE singleton FOR UPDATE;
 IF FOUND THEN
  IF old.node_kind='cloud' AND old.phase='frozen' AND old.ticket=p_ticket AND old.admin=p_admin AND old.device=p_device AND old.cloud_fingerprint=p_cloud_fingerprint AND old.cloud_origin=p_cloud_origin THEN
   RETURN jsonb_build_object('ticket',old.ticket,'digest',old.digest,'phase',old.phase);
  END IF;
  RAISE EXCEPTION 'Cutover already reserved';
 END IF;
 IF cfg.node_kind<>'cloud' OR cfg.enabled OR cfg.online_journal OR cfg.mirror_device IS NOT NULL OR NOT sync_cutover_candidate.pristine()
 OR EXISTS(SELECT 1 FROM sync_transport_candidate.store_policy_shadow) THEN RAISE EXCEPTION 'Source must have a pristine disabled candidate';END IF;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=p_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR d.registered_by IS DISTINCT FROM p_admin THEN RAISE EXCEPTION 'Paired administrator device required';END IF;
 PERFORM sync_transport_candidate.prepare_existing_workspaces();
 PERFORM sync_external_candidate.initialize_policy_shadow();
 h:=sync_handoff_candidate.global_digest();
 UPDATE sync_gate_candidate.control SET enabled=true,node_kind='cloud',online_journal=true,mirror_device=p_device WHERE singleton;
 INSERT INTO sync_cutover_candidate.activation(singleton,node_kind,phase,ticket,admin,device,device_fingerprint,cloud_fingerprint,cloud_origin,digest)
 VALUES(true,'cloud','frozen',p_ticket,p_admin,p_device,d.fingerprint,p_cloud_fingerprint,p_cloud_origin,h);
 RETURN jsonb_build_object('ticket',p_ticket,'digest',h,'phase','frozen');
END $$;

-- Replace only the candidate export RPC. Historical ordinary backup routines
-- are untouched. An old candidate export cannot activate the new protocol.
CREATE OR REPLACE FUNCTION public.farmi_sync_bootstrap_export_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout='120s' AS $$
DECLARE c sync_cutover_candidate.activation%rowtype; cfg sync_gate_candidate.control%rowtype; v_envelope jsonb; v_bytes bigint; v_id uuid; m jsonb;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR SHARE;
 SELECT * INTO c FROM sync_cutover_candidate.activation WHERE singleton FOR UPDATE;
 IF NOT FOUND OR c.node_kind<>'cloud' OR c.phase<>'frozen' OR c.admin IS DISTINCT FROM auth.uid() OR NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM c.device
 OR NOT sync_cutover_candidate.pristine() OR sync_handoff_candidate.global_digest() IS DISTINCT FROM c.digest THEN RAISE EXCEPTION 'Verified source freeze required' USING ERRCODE='55000';END IF;
 IF NOT pg_try_advisory_xact_lock(823041,1) THEN RAISE EXCEPTION 'Another backup operation is running' USING ERRCODE='55P03';END IF;
 IF EXISTS(SELECT 1 FROM sync_bootstrap_candidate.export_audit WHERE created_at>now()-interval '5 minutes') THEN RAISE EXCEPTION 'Wait five minutes between sync exports' USING ERRCODE='55000';END IF;
 v_envelope:=sync_bootstrap_candidate.export_snapshot();
 v_bytes:=octet_length(convert_to(v_envelope->>'payloadText','UTF8'));
 IF v_bytes NOT BETWEEN 1 AND 67108864 THEN RAISE EXCEPTION 'Export exceeds safe response size' USING ERRCODE='54000';END IF;
 INSERT INTO sync_bootstrap_candidate.export_audit(actor_id,checksum,bytes) VALUES(c.admin,v_envelope->>'checksum',v_bytes) RETURNING id INTO v_id;
 m:=jsonb_build_object('format','farmi-sync-cutover-manifest-v1','ticket',c.ticket,'admin',c.admin,'device',c.device,'deviceFingerprint',c.device_fingerprint,'cloudFingerprint',c.cloud_fingerprint,'cloudOrigin',c.cloud_origin,'epoch',0,'digest',c.digest,'exportId',v_id,'checksum',v_envelope->>'checksum','bytes',v_bytes);
 IF NOT sync_cutover_candidate.valid_manifest(m) THEN RAISE EXCEPTION 'Invalid manifest';END IF;
 UPDATE sync_cutover_candidate.activation SET manifest=m WHERE singleton;
 RETURN jsonb_build_object('exportId',v_id,'envelope',v_envelope);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_bootstrap_export_candidate() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_bootstrap_export_candidate() TO authenticated;

-- Trusted gateway only: it signs the returned metadata with the pinned
-- cloud key; no credential or business payload is contained in this manifest.
CREATE FUNCTION public.farmi_sync_cutover_manifest_candidate(p_admin uuid,p_device uuid,p_export uuid,p_cloud_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c sync_cutover_candidate.activation%rowtype; previous text[];
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_admin);PERFORM private.farmi_require_backup_admin();
 PERFORM 1 FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO c FROM sync_cutover_candidate.activation WHERE singleton FOR SHARE;
 IF NOT FOUND OR c.node_kind<>'cloud' OR c.phase NOT IN ('frozen','active') OR c.admin IS DISTINCT FROM p_admin OR c.device IS DISTINCT FROM p_device OR c.cloud_fingerprint IS DISTINCT FROM p_cloud_fingerprint
 OR NOT sync_cutover_candidate.valid_manifest(c.manifest) OR c.manifest->>'exportId' IS DISTINCT FROM p_export::text OR NOT EXISTS(SELECT 1 FROM sync_identity_candidate.devices WHERE id=c.device AND fingerprint=c.device_fingerprint AND revoked_at IS NULL) THEN RAISE EXCEPTION 'Matching export and device required';END IF;
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN c.manifest;
END $$;

-- Trusted local process verifies the cloud signature before calling. The
-- restored profile's original hold remains in place in the prepared phase.
CREATE FUNCTION public.farmi_sync_cutover_local_prepare_candidate(p_manifest jsonb,p_spki_hex text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; c sync_cutover_candidate.activation%rowtype; previous text[]; ck text; fp text; actor uuid; dev uuid;
BEGIN
 IF NOT sync_cutover_candidate.valid_manifest(p_manifest) OR p_spki_hex IS NULL OR p_spki_hex!~'^302a300506032b6570032100[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid verified manifest';END IF;
 IF to_regclass('farmi_restore_target_v1.marker') IS NULL OR to_regprocedure('private.farmi_local_no_cai()') IS NULL OR to_regprocedure('farmi_restore_target_v1.snapshot_is_held()') IS NULL THEN RAISE EXCEPTION 'Separate held restore profile required';END IF;
 actor:=(p_manifest->>'admin')::uuid;dev:=(p_manifest->>'device')::uuid;
 fp:=encode(sha256(decode(p_spki_hex,'hex')),'hex');
 IF fp IS DISTINCT FROM p_manifest->>'deviceFingerprint' THEN RAISE EXCEPTION 'Local key does not match the paired device';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR UPDATE;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO c FROM sync_cutover_candidate.activation WHERE singleton FOR UPDATE;
 IF FOUND THEN
  IF c.node_kind='local' AND c.phase IN ('prepared','active') AND c.manifest IS NOT DISTINCT FROM p_manifest AND EXISTS(SELECT 1 FROM sync_worker_candidate.device_binding WHERE device=dev AND device_fingerprint=fp AND cloud_fingerprint=c.cloud_fingerprint AND cloud_origin=c.cloud_origin) THEN RETURN c.manifest;END IF;
  RAISE EXCEPTION 'Different local cutover already reserved';
 END IF;
 IF cfg.enabled OR cfg.online_journal OR cfg.mirror_device IS NOT NULL OR NOT sync_cutover_candidate.pristine() OR EXISTS(SELECT 1 FROM sync_transport_candidate.store_policy_shadow) OR EXISTS(SELECT 1 FROM sync_worker_candidate.device_binding) THEN RAISE EXCEPTION 'Local candidate not pristine';END IF;
 SELECT restored_checksum INTO STRICT ck FROM farmi_restore_target_v1.marker WHERE singleton AND profile='farmi-testing-restore-isolated-v1' FOR SHARE;
 IF ck IS DISTINCT FROM p_manifest->>'checksum' OR NOT farmi_restore_target_v1.snapshot_is_held() THEN RAISE EXCEPTION 'Restored checksum or hold mismatch';END IF;
 IF (SELECT count(*) FROM pg_trigger WHERE tgname='farmi_initial_snapshot_hold' AND tgenabled='O')<>36 OR (SELECT count(*) FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND tgname IN ('farmi_initial_identity_hold','farmi_initial_identity_truncate_hold') AND tgenabled='O')<>2 THEN RAISE EXCEPTION 'Restore hold incomplete';END IF;
 previous:=sync_identity_candidate.enter_service_actor(actor);PERFORM private.farmi_require_backup_admin();PERFORM sync_identity_candidate.leave_service_actor(previous);
 UPDATE sync_gate_candidate.control SET node_kind='local' WHERE singleton;
 PERFORM sync_external_candidate.initialize_policy_shadow();
 IF sync_handoff_candidate.global_digest() IS DISTINCT FROM p_manifest->>'digest' THEN RAISE EXCEPTION 'Restored semantic digest mismatch';END IF;
 UPDATE sync_gate_candidate.control SET enabled=true,online_journal=true,mirror_device=dev WHERE singleton;
 IF public.farmi_sync_local_bind_device_candidate(actor,dev,p_spki_hex,p_manifest->>'cloudFingerprint',p_manifest->>'cloudOrigin') IS DISTINCT FROM fp THEN RAISE EXCEPTION 'Local binding failed';END IF;
 INSERT INTO sync_cutover_candidate.activation(singleton,node_kind,phase,ticket,admin,device,device_fingerprint,cloud_fingerprint,cloud_origin,digest,manifest)
 VALUES(true,'local','prepared',(p_manifest->>'ticket')::uuid,actor,dev,fp,p_manifest->>'cloudFingerprint',p_manifest->>'cloudOrigin',p_manifest->>'digest',p_manifest);
 RETURN p_manifest;
END $$;

-- Trusted cloud gateway verifies the device's signed ready manifest first.
-- A lost answer is safe: exact repeated readiness returns the same receipt.
CREATE FUNCTION public.farmi_sync_cutover_activate_candidate(p_admin uuid,p_manifest jsonb,p_device_fingerprint text,p_cloud_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; c sync_cutover_candidate.activation%rowtype; previous text[];
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_admin);PERFORM private.farmi_require_backup_admin();
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR UPDATE;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO c FROM sync_cutover_candidate.activation WHERE singleton FOR UPDATE;
 IF NOT FOUND OR c.node_kind<>'cloud' OR c.phase NOT IN ('frozen','active') OR c.admin IS DISTINCT FROM p_admin OR NOT sync_cutover_candidate.valid_manifest(p_manifest) OR c.manifest IS DISTINCT FROM p_manifest
 OR c.device_fingerprint IS DISTINCT FROM p_device_fingerprint OR c.cloud_fingerprint IS DISTINCT FROM p_cloud_fingerprint OR NOT cfg.enabled OR cfg.node_kind<>'cloud' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM c.device
 OR NOT EXISTS(SELECT 1 FROM sync_identity_candidate.devices WHERE id=c.device AND fingerprint=c.device_fingerprint AND revoked_at IS NULL) THEN RAISE EXCEPTION 'Matching paired readiness proof required';END IF;
 IF c.phase='frozen' THEN
  IF NOT sync_cutover_candidate.pristine() OR sync_handoff_candidate.global_digest() IS DISTINCT FROM c.digest THEN RAISE EXCEPTION 'Frozen source baseline changed';END IF;
  UPDATE sync_cutover_candidate.activation SET phase='active' WHERE singleton;
 END IF;
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN c.manifest;
END $$;
-- Cloud receipt must be verified by the trusted local process before this RPC.
-- The original immutable hold triggers remain installed: the hold predicate
-- now allows journalled work ONLY after this exact transition.
CREATE FUNCTION public.farmi_sync_cutover_local_complete_candidate(p_manifest jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; c sync_cutover_candidate.activation%rowtype;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR UPDATE;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO c FROM sync_cutover_candidate.activation WHERE singleton FOR UPDATE;
 IF NOT FOUND OR c.node_kind<>'local' OR c.phase NOT IN ('prepared','active') OR NOT sync_cutover_candidate.valid_manifest(p_manifest) OR c.manifest IS DISTINCT FROM p_manifest
 OR NOT cfg.enabled OR cfg.node_kind<>'local' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM c.device
 OR NOT EXISTS(SELECT 1 FROM sync_worker_candidate.device_binding WHERE device=c.device AND device_fingerprint=c.device_fingerprint AND cloud_fingerprint=c.cloud_fingerprint AND cloud_origin=c.cloud_origin) THEN RAISE EXCEPTION 'Matching confirmed activation required';END IF;
 IF c.phase='prepared' THEN
  IF NOT sync_cutover_candidate.pristine() OR sync_handoff_candidate.global_digest() IS DISTINCT FROM c.digest OR NOT farmi_restore_target_v1.snapshot_is_held() THEN RAISE EXCEPTION 'Prepared local baseline changed';END IF;
  UPDATE sync_cutover_candidate.activation SET phase='active' WHERE singleton;
  IF farmi_restore_target_v1.snapshot_is_held() THEN RAISE EXCEPTION 'Local hold transition failed';END IF;
 END IF;
 RETURN c.manifest;
END $$;
-- Install the new hold predicate ONLY where an actual isolated restore hold
-- already exists. Disabling authority later automatically restores the hold.
DO $hold_upgrade$
BEGIN
 IF to_regprocedure('farmi_restore_target_v1.snapshot_is_held()') IS NOT NULL THEN
 EXECUTE $ddl$CREATE OR REPLACE FUNCTION farmi_restore_target_v1.snapshot_is_held() RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
 DECLARE checksum text;
 BEGIN
  SELECT restored_checksum INTO STRICT checksum FROM farmi_restore_target_v1.marker WHERE singleton FOR SHARE;
  IF checksum IS NULL THEN RETURN false;END IF;
  RETURN NOT EXISTS(SELECT 1 FROM sync_cutover_candidate.activation c JOIN sync_gate_candidate.control g ON g.singleton=c.singleton
   WHERE c.singleton AND c.node_kind='local' AND c.phase='active' AND c.manifest->>'checksum'=checksum AND g.enabled AND g.node_kind='local' AND g.online_journal AND g.mirror_device=c.device);
 END $body$$ddl$;
 END IF;
END $hold_upgrade$;
-- Owner-only rollback before activation. Never abandon accepted external
-- inquiries or release authority by time or after even one journal commit.
CREATE FUNCTION sync_cutover_candidate.cancel_source(p_ticket uuid) RETURNS boolean
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c sync_cutover_candidate.activation%rowtype;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 PERFORM 1 FROM sync_gate_candidate.control WHERE singleton FOR UPDATE;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO c FROM sync_cutover_candidate.activation WHERE singleton FOR UPDATE;
 IF NOT FOUND OR c.node_kind<>'cloud' OR c.phase<>'frozen' OR c.ticket IS DISTINCT FROM p_ticket OR c.admin IS DISTINCT FROM auth.uid()
 OR NOT sync_cutover_candidate.pristine() OR sync_handoff_candidate.global_digest() IS DISTINCT FROM c.digest
 OR EXISTS(SELECT 1 FROM sync_external_candidate.pending_web_requests) OR EXISTS(SELECT 1 FROM sync_external_candidate.pending_portal_profiles) OR EXISTS(SELECT 1 FROM sync_external_candidate.pending_portal_claims) THEN RAISE EXCEPTION 'Cancellation requires reconciliation; source remains frozen';END IF;
 UPDATE sync_cutover_candidate.activation SET phase='cancelled' WHERE singleton;
 UPDATE sync_gate_candidate.control SET enabled=false,online_journal=false,mirror_device=NULL WHERE singleton;
 RETURN true;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_cutover_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.farmi_sync_cutover_manifest_candidate(uuid,uuid,uuid,text),public.farmi_sync_cutover_local_prepare_candidate(jsonb,text),public.farmi_sync_cutover_activate_candidate(uuid,jsonb,text,text),public.farmi_sync_cutover_local_complete_candidate(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_cutover_manifest_candidate(uuid,uuid,uuid,text),public.farmi_sync_cutover_local_prepare_candidate(jsonb,text),public.farmi_sync_cutover_activate_candidate(uuid,jsonb,text,text),public.farmi_sync_cutover_local_complete_candidate(jsonb) TO service_role;

-- Read-only paired-device check to recover a lost registration response. Only
-- the registering administrator may see whether this exact key was paired.
CREATE FUNCTION public.farmi_sync_cutover_pair_status_candidate(p_admin uuid,p_device uuid,p_fingerprint text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[]; d sync_identity_candidate.devices%rowtype;
BEGIN
 IF p_device IS NULL OR p_fingerprint IS NULL OR p_fingerprint!~'^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid paired device';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_admin);PERFORM private.farmi_require_backup_admin();
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=p_device;
 IF NOT FOUND THEN PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN false;END IF;
 IF d.registered_by IS DISTINCT FROM p_admin OR d.fingerprint IS DISTINCT FROM p_fingerprint OR d.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Paired device mismatch';END IF;
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN true;
END $$;
CREATE FUNCTION public.farmi_sync_cutover_local_state_candidate() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c sync_cutover_candidate.activation%rowtype; cfg sync_gate_candidate.control%rowtype;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton;
 SELECT * INTO c FROM sync_cutover_candidate.activation WHERE singleton;
 IF NOT FOUND THEN RETURN jsonb_build_object('phase','held');END IF;
 IF c.node_kind<>'local' OR NOT cfg.enabled OR cfg.node_kind<>'local' OR NOT cfg.online_journal OR cfg.mirror_device IS DISTINCT FROM c.device OR NOT sync_cutover_candidate.valid_manifest(c.manifest)
 OR NOT EXISTS(SELECT 1 FROM sync_worker_candidate.device_binding WHERE device=c.device AND device_fingerprint=c.device_fingerprint AND cloud_fingerprint=c.cloud_fingerprint AND cloud_origin=c.cloud_origin) THEN RAISE EXCEPTION 'Local cutover state mismatch';END IF;
 RETURN jsonb_build_object('phase',c.phase,'manifest',c.manifest);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_cutover_pair_status_candidate(uuid,uuid,text),public.farmi_sync_cutover_local_state_candidate() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_cutover_pair_status_candidate(uuid,uuid,text),public.farmi_sync_cutover_local_state_candidate() TO service_role;

-- A small read-only status query for active browsers. Detect changes received
-- by the worker without transferring the whole catalog on every poll or
-- giving browsers any ability to change authority. During source freeze the
-- status is still visible, but writes remain fenced.
CREATE FUNCTION public.farmi_sync_browser_cutover_state_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; c sync_cutover_candidate.activation%rowtype; inv uuid; personal timestamptz;
BEGIN
 PERFORM sync_candidate.require_actor(NULL);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 SELECT * INTO c FROM sync_cutover_candidate.activation WHERE singleton FOR SHARE;
 IF NOT FOUND OR c.phase='cancelled' OR NOT cfg.enabled OR NOT cfg.online_journal OR cfg.node_kind IS DISTINCT FROM c.node_kind OR cfg.mirror_device IS DISTINCT FROM c.device
 THEN RAISE EXCEPTION 'Candidate cutover status unavailable' USING ERRCODE='55000';END IF;
 SELECT revision INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton FOR SHARE;
 SELECT updated_at INTO personal FROM public.erp_state WHERE user_id=auth.uid() FOR SHARE;
 RETURN jsonb_build_object('nodeKind',cfg.node_kind,'authority',CASE WHEN c.phase<>'active' THEN 'frozen' WHEN a.sealed IS NOT NULL THEN 'returning' WHEN a.device IS NULL THEN 'cloud' ELSE 'local' END,
 'inventory_revision',inv,'personal_revision',personal);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_browser_cutover_state_candidate() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_browser_cutover_state_candidate() TO authenticated;
