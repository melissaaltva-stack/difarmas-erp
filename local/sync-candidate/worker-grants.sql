-- Candidate local durable authorization. The trusted local process verifies
-- the pinned cloud key's signatures before storing grants. Local user token
-- is verified by its local Auth server before enqueue; the DB rechecks live
-- role/permission, authority, epoch and grant in the mutation transaction.
CREATE TABLE sync_worker_candidate.device_binding(
 singleton boolean PRIMARY KEY CHECK(singleton),device uuid NOT NULL UNIQUE,device_fingerprint text NOT NULL CHECK(device_fingerprint~'^[0-9a-f]{64}$'),
 cloud_fingerprint text NOT NULL CHECK(cloud_fingerprint~'^[0-9a-f]{64}$'),cloud_origin text NOT NULL CHECK(cloud_origin~'^https://[a-z0-9.-]+(:[0-9]{1,5})?$'),registered_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sync_worker_candidate.signed_actor_grants(
 id uuid PRIMARY KEY REFERENCES sync_identity_candidate.actor_grants(id),envelope jsonb NOT NULL
);
ALTER TABLE sync_worker_candidate.device_binding ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_worker_candidate.signed_actor_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_worker_candidate.device_binding,sync_worker_candidate.signed_actor_grants FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.farmi_sync_local_bind_device_candidate(p_admin uuid,p_device uuid,p_spki_hex text,p_cloud_fingerprint text,p_cloud_origin text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; previous text[]; fingerprint text; existing sync_worker_candidate.device_binding%rowtype;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();
 IF cfg.mirror_device IS DISTINCT FROM p_device OR p_spki_hex IS NULL OR p_spki_hex!~'^302a300506032b6570032100[a-f0-9]{64}$' OR p_cloud_fingerprint IS NULL OR p_cloud_fingerprint!~'^[a-f0-9]{64}$' OR p_cloud_origin IS NULL OR p_cloud_origin!~'^https://[a-z0-9.-]+(:[0-9]{1,5})?$' THEN RAISE EXCEPTION 'Invalid local device binding';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_admin);PERFORM private.farmi_require_backup_admin();
 fingerprint:=encode(sha256(decode(p_spki_hex,'hex')),'hex');
 SELECT * INTO existing FROM sync_worker_candidate.device_binding WHERE singleton FOR UPDATE;
 IF FOUND THEN
  IF existing.device IS DISTINCT FROM p_device OR existing.device_fingerprint IS DISTINCT FROM fingerprint OR existing.cloud_fingerprint IS DISTINCT FROM p_cloud_fingerprint OR existing.cloud_origin IS DISTINCT FROM p_cloud_origin THEN RAISE EXCEPTION 'Local device already bound; rotation requires review';END IF;
 ELSE
  INSERT INTO sync_identity_candidate.devices(id,public_spki,fingerprint,registered_by) VALUES(p_device,decode(p_spki_hex,'hex'),fingerprint,p_admin);
  INSERT INTO sync_worker_candidate.device_binding(singleton,device,device_fingerprint,cloud_fingerprint,cloud_origin,registered_by) VALUES(true,p_device,fingerprint,p_cloud_fingerprint,p_cloud_origin,p_admin);
 END IF;
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN fingerprint;
END $$;
CREATE FUNCTION public.farmi_sync_local_save_grant_candidate(p_envelope jsonb,p_cloud_fingerprint text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; binding sync_worker_candidate.device_binding%rowtype; a sync_candidate.authority%rowtype; b jsonb; id uuid; actor uuid; kinds text[]; issued timestamptz; expires timestamptz; previous text[]; meta jsonb; existing sync_worker_candidate.signed_actor_grants%rowtype;
BEGIN
 IF jsonb_typeof(p_envelope) IS DISTINCT FROM 'object' OR octet_length(p_envelope::text)>8192 OR NOT(p_envelope?&array['format','body','signature']) OR (p_envelope-array['format','body','signature'])<>'{}'::jsonb OR p_envelope->>'format' IS DISTINCT FROM 'farmi-sync-actor-grant-v1' OR NOT coalesce(p_envelope->>'signature'~'^[A-Za-z0-9_-]{86}$',false) THEN RAISE EXCEPTION 'Invalid signed local grant';END IF;
 b:=p_envelope->'body';
 IF jsonb_typeof(b) IS DISTINCT FROM 'object' OR NOT(b?&array['grantId','actor','device','epoch','allowedKinds','issuedAt','expiresAt']) OR (b-array['grantId','actor','device','epoch','allowedKinds','issuedAt','expiresAt'])<>'{}'::jsonb OR jsonb_typeof(b->'allowedKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid local grant body';END IF;
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO binding FROM sync_worker_candidate.device_binding WHERE singleton FOR SHARE;
 IF NOT FOUND OR binding.device IS DISTINCT FROM cfg.mirror_device OR binding.cloud_fingerprint IS DISTINCT FROM p_cloud_fingerprint OR a.device IS NULL OR a.device IS DISTINCT FROM cfg.mirror_device OR a.device IS DISTINCT FROM (b->>'device')::uuid OR a.epoch IS DISTINCT FROM (b->>'epoch')::bigint THEN RAISE EXCEPTION 'Local grant authority or key mismatch';END IF;
 id:=(b->>'grantId')::uuid;actor:=(b->>'actor')::uuid;issued:=to_timestamp((b->>'issuedAt')::bigint/1000.0);expires:=to_timestamp((b->>'expiresAt')::bigint/1000.0);
 SELECT array_agg(k ORDER BY ord) INTO kinds FROM jsonb_array_elements_text(b->'allowedKinds') WITH ORDINALITY x(k,ord);
 IF id IS NULL OR actor IS NULL OR issued IS NULL OR expires IS NULL OR expires<=clock_timestamp() OR issued>clock_timestamp() OR expires>issued+interval '24 hours' OR expires<=issued OR cardinality(kinds) NOT BETWEEN 1 AND 21 OR (SELECT count(DISTINCT k) FROM unnest(kinds) k)<>cardinality(kinds) THEN RAISE EXCEPTION 'Invalid local grant time or scope';END IF;
 previous:=sync_identity_candidate.enter_service_actor(actor);meta:=private.farmi_current_erp_access();
 IF EXISTS(SELECT 1 FROM unnest(kinds) k WHERE NOT coalesce(sync_identity_candidate.permits(meta,k),false)) THEN RAISE EXCEPTION 'Local actor permission denied';END IF;
 SELECT * INTO existing FROM sync_worker_candidate.signed_actor_grants g WHERE g.id=(b->>'grantId')::uuid FOR UPDATE;
 IF FOUND THEN
  IF existing.envelope IS DISTINCT FROM p_envelope THEN RAISE EXCEPTION 'Local grant identity mismatch';END IF;
 ELSE
  INSERT INTO sync_identity_candidate.actor_grants(id,device,actor,epoch,allowed_kinds,issued_at,expires_at) VALUES(id,a.device,actor,a.epoch,kinds,issued,expires);
  INSERT INTO sync_worker_candidate.signed_actor_grants VALUES(id,p_envelope);
 END IF;
 PERFORM sync_identity_candidate.require_registered_grant(b,a.device,a.epoch,actor,kinds[1]);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN id;
END $$;
CREATE FUNCTION public.farmi_sync_local_grant_candidate(p_actor uuid,p_epoch bigint,p_kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; g record;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS NULL OR a.device IS DISTINCT FROM cfg.mirror_device OR a.epoch IS DISTINCT FROM p_epoch THEN RETURN NULL;END IF;
 SELECT s.envelope,stored.id INTO g FROM sync_worker_candidate.signed_actor_grants s JOIN sync_identity_candidate.actor_grants stored ON stored.id=s.id
 WHERE stored.device=a.device AND stored.epoch=a.epoch AND stored.actor=p_actor AND stored.revoked_at IS NULL AND stored.issued_at<=clock_timestamp() AND stored.expires_at>clock_timestamp() AND p_kind=ANY(stored.allowed_kinds) ORDER BY stored.issued_at DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL;END IF;
 PERFORM sync_identity_candidate.require_actor_grant(g.id,a.device,a.epoch,p_actor,p_kind);
 RETURN g.envelope;
END $$;
CREATE FUNCTION public.farmi_sync_local_enqueue_candidate(p_actor uuid,p_operation uuid,p_kind text,p_payload jsonb,p_grant jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; previous text[]; result jsonb;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS NULL OR a.device IS DISTINCT FROM cfg.mirror_device OR a.sealed IS NOT NULL THEN RAISE EXCEPTION 'Local write authority required';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_actor);
 PERFORM sync_identity_candidate.require_registered_grant(p_grant,a.device,a.epoch,p_actor,p_kind);
 IF NOT EXISTS(SELECT 1 FROM sync_worker_candidate.signed_actor_grants g WHERE g.id=(p_grant->>'grantId')::uuid AND g.envelope->'body'=p_grant) THEN RAISE EXCEPTION 'Signed local grant unavailable';END IF;
 result:=sync_transport_candidate.enqueue(a.device,a.epoch,p_operation,p_kind,p_payload);
 PERFORM sync_identity_candidate.leave_service_actor(previous);RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_local_bind_device_candidate(uuid,uuid,text,text,text),public.farmi_sync_local_save_grant_candidate(jsonb,text),public.farmi_sync_local_grant_candidate(uuid,bigint,text),public.farmi_sync_local_enqueue_candidate(uuid,uuid,text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_local_bind_device_candidate(uuid,uuid,text,text,text),public.farmi_sync_local_save_grant_candidate(jsonb,text),public.farmi_sync_local_grant_candidate(uuid,bigint,text),public.farmi_sync_local_enqueue_candidate(uuid,uuid,text,jsonb,jsonb) TO service_role;

-- Startup check for the protected machine identity; no secrets are returned.
CREATE FUNCTION public.farmi_sync_local_binding_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; b sync_worker_candidate.device_binding%rowtype;
BEGIN
 cfg:=sync_worker_candidate.require_local_config();
 SELECT * INTO STRICT b FROM sync_worker_candidate.device_binding WHERE singleton FOR SHARE;
 IF b.device IS DISTINCT FROM cfg.mirror_device OR NOT EXISTS(SELECT 1 FROM sync_identity_candidate.devices d WHERE d.id=b.device AND d.fingerprint=b.device_fingerprint AND d.revoked_at IS NULL) THEN RAISE EXCEPTION 'Local device binding unavailable';END IF;
 RETURN jsonb_build_object('device',b.device,'deviceFingerprint',b.device_fingerprint,'cloudFingerprint',b.cloud_fingerprint,'cloudOrigin',b.cloud_origin);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_local_binding_candidate() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_local_binding_candidate() TO service_role;
