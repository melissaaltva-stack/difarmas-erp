-- CANDIDATE ONLY. Trusted server RPCs; the HTTPS gateway must authenticate
-- user sessions and verify Ed25519 challenges/frames/grants before calling.
-- Never expose a service-role key to browsers/devices. The database then
-- revalidates the persisted grant, key, authority, and live user permission
-- under locks in the SAME transaction as the original commercial RPC.
CREATE FUNCTION sync_identity_candidate.require_registered_grant(p_body jsonb,p_device uuid,p_epoch bigint,p_actor uuid,p_kind text) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE g sync_identity_candidate.actor_grants%rowtype; expected jsonb;
BEGIN
 IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR octet_length(p_body::text)>4096 OR NOT (p_body?&array['grantId','actor','device','epoch','allowedKinds','issuedAt','expiresAt']) OR (p_body-array['grantId','actor','device','epoch','allowedKinds','issuedAt','expiresAt'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Invalid actor grant body';END IF;
 PERFORM sync_identity_candidate.require_actor_grant((p_body->>'grantId')::uuid,p_device,p_epoch,p_actor,p_kind);
 SELECT * INTO STRICT g FROM sync_identity_candidate.actor_grants WHERE id=(p_body->>'grantId')::uuid;
 expected:=jsonb_build_object('grantId',g.id,'actor',g.actor,'device',g.device,'epoch',g.epoch,'allowedKinds',g.allowed_kinds,'issuedAt',floor(extract(epoch from g.issued_at)*1000)::bigint,'expiresAt',floor(extract(epoch from g.expires_at)*1000)::bigint);
 IF expected IS DISTINCT FROM p_body THEN RAISE EXCEPTION 'Actor grant body differs from registered grant' USING ERRCODE='42501';END IF;
END $$;
-- Acquire control then authority write-lock before the grant check. Do not
-- first take FOR SHARE on authority and then attempt to upgrade it: two
-- receivers could deadlock under concurrent replay.
CREATE FUNCTION sync_identity_candidate.receive_authorized(p_packet jsonb,p_grant jsonb,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE device uuid; actor uuid; epoch bigint; d sync_identity_candidate.devices%rowtype; cfg sync_gate_candidate.control%rowtype;
BEGIN
 IF jsonb_typeof(p_packet) IS DISTINCT FROM 'object' OR octet_length(p_packet::text)>1200000 THEN RAISE EXCEPTION 'Invalid packet';END IF;
 device:=(p_packet->>'device')::uuid;actor:=(p_packet->>'actor')::uuid;epoch:=(p_packet->>'epoch')::bigint;
 IF actor IS NULL OR auth.uid() IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Actor mismatch' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled OR cfg.node_kind<>'cloud' THEN RAISE EXCEPTION 'Cloud write fence required';END IF;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT x.* INTO d FROM sync_identity_candidate.devices x WHERE x.id=device FOR SHARE;
 IF NOT FOUND OR d.fingerprint IS DISTINCT FROM p_fingerprint THEN RAISE EXCEPTION 'Device fingerprint mismatch' USING ERRCODE='42501';END IF;
 IF d.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Device revoked' USING ERRCODE='42501';END IF;
 PERFORM sync_identity_candidate.require_registered_grant(p_grant,device,epoch,actor,p_packet->>'kind');
 RETURN sync_transport_candidate.receive(p_packet);
END $$;
-- Helpers are private, callable by these fixed definer functions only.
-- No generic SQL invocation and no user-facing ability to set actor claims.
CREATE FUNCTION sync_identity_candidate.enter_service_actor(p_actor uuid) RETURNS text[]
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE previous text[]:=ARRAY[current_setting('request.jwt.claims',true),current_setting('request.jwt.claim.sub',true)];
BEGIN
 IF p_actor IS NULL THEN RAISE EXCEPTION 'Missing service actor';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated')::text,true);
 PERFORM set_config('request.jwt.claim.sub',p_actor::text,true);
 RETURN previous;
END $$;
CREATE FUNCTION sync_identity_candidate.leave_service_actor(p_previous text[]) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM set_config('request.jwt.claims',coalesce(p_previous[1],''),true);
 PERFORM set_config('request.jwt.claim.sub',coalesce(p_previous[2],''),true);
END $$;
CREATE FUNCTION public.farmi_sync_service_begin_pairing_candidate(p_admin uuid,p_challenge uuid,p_device uuid,p_spki_hex text,p_nonce_hash_hex text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[]; result uuid;
BEGIN
 IF p_spki_hex IS NULL OR p_spki_hex!~'^[0-9a-f]{88}$' OR p_nonce_hash_hex IS NULL OR p_nonce_hash_hex!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid pairing encoding';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_admin);
 result:=sync_identity_candidate.begin_pairing(p_challenge,p_device,decode(p_spki_hex,'hex'),decode(p_nonce_hash_hex,'hex'));
 PERFORM sync_identity_candidate.leave_service_actor(previous); RETURN result;
END $$;
CREATE FUNCTION public.farmi_sync_service_finish_pairing_candidate(p_admin uuid,p_challenge uuid,p_device uuid,p_nonce_hex text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[]; result text;
BEGIN
 IF p_nonce_hex IS NULL OR p_nonce_hex!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid pairing encoding';END IF;
 previous:=sync_identity_candidate.enter_service_actor(p_admin);
 result:=sync_identity_candidate.finish_pairing(p_challenge,p_device,decode(p_nonce_hex,'hex'));
 PERFORM sync_identity_candidate.leave_service_actor(previous); RETURN result;
END $$;
CREATE FUNCTION public.farmi_sync_service_device_candidate(p_device uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' STABLE AS $$
 SELECT jsonb_build_object('device',d.id,'publicSpkiHex',encode(d.public_spki,'hex'),'fingerprint',d.fingerprint,'revoked',d.revoked_at IS NOT NULL)
 FROM sync_identity_candidate.devices d WHERE d.id=p_device
$$;
CREATE FUNCTION public.farmi_sync_service_grant_candidate(p_actor uuid,p_grant uuid,p_device uuid,p_epoch bigint,p_kinds text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[]; result jsonb;
BEGIN
 previous:=sync_identity_candidate.enter_service_actor(p_actor);
 result:=sync_identity_candidate.register_actor_grant(p_grant,p_device,p_epoch,p_kinds);
 PERFORM sync_identity_candidate.leave_service_actor(previous); RETURN result;
END $$;
CREATE FUNCTION public.farmi_sync_service_receive_candidate(p_packet jsonb,p_grant jsonb,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous text[]; result jsonb;
BEGIN
 IF jsonb_typeof(p_grant) IS DISTINCT FROM 'object' OR octet_length(p_grant::text)>4096 THEN RAISE EXCEPTION 'Invalid grant';END IF;
 previous:=sync_identity_candidate.enter_service_actor((p_grant->>'actor')::uuid);
 result:=sync_identity_candidate.receive_authorized(p_packet,p_grant,p_fingerprint);
 PERFORM sync_identity_candidate.leave_service_actor(previous); RETURN result;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_identity_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.farmi_sync_service_begin_pairing_candidate(uuid,uuid,uuid,text,text),public.farmi_sync_service_finish_pairing_candidate(uuid,uuid,uuid,text),public.farmi_sync_service_device_candidate(uuid),public.farmi_sync_service_grant_candidate(uuid,uuid,uuid,bigint,text[]),public.farmi_sync_service_receive_candidate(jsonb,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_begin_pairing_candidate(uuid,uuid,uuid,text,text),public.farmi_sync_service_finish_pairing_candidate(uuid,uuid,uuid,text),public.farmi_sync_service_device_candidate(uuid),public.farmi_sync_service_grant_candidate(uuid,uuid,uuid,bigint,text[]),public.farmi_sync_service_receive_candidate(jsonb,jsonb,text) TO service_role;
