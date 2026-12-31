-- CANDIDATE ONLY. Must be applied only after review in an isolated schema.
-- Routes deliberately do not retain business payloads server-side; receipts
-- contain metadata only. The browser must verify and encrypt before saving.
CREATE TABLE sync_bootstrap_candidate.export_audit(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 checksum text NOT NULL CHECK(checksum~'^[0-9a-f]{64}$'),
 bytes bigint NOT NULL CHECK(bytes BETWEEN 1 AND 67108864)
);
ALTER TABLE sync_bootstrap_candidate.export_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_bootstrap_candidate.export_audit FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.farmi_sync_bootstrap_export_candidate() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout='120s' AS $$
DECLARE v_actor uuid; v_envelope jsonb; v_bytes bigint; v_id uuid;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 v_actor:=auth.uid();
 IF v_actor IS NULL THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501';END IF;
 -- Same mutex as the existing backup pipeline.
 IF NOT pg_try_advisory_xact_lock(823041,1) THEN RAISE EXCEPTION 'Another backup operation is running' USING ERRCODE='55P03';END IF;
 IF EXISTS(SELECT 1 FROM sync_bootstrap_candidate.export_audit WHERE created_at>now()-interval '5 minutes') THEN RAISE EXCEPTION 'Wait five minutes between sync exports' USING ERRCODE='55000';END IF;
 v_envelope:=sync_bootstrap_candidate.export_snapshot();
 v_bytes:=octet_length(convert_to(v_envelope->>'payloadText','UTF8'));
 IF v_bytes NOT BETWEEN 1 AND 67108864 THEN RAISE EXCEPTION 'Export exceeds safe response size' USING ERRCODE='54000';END IF;
 INSERT INTO sync_bootstrap_candidate.export_audit(actor_id,checksum,bytes) VALUES(v_actor,v_envelope->>'checksum',v_bytes) RETURNING id INTO v_id;
 RETURN jsonb_build_object('exportId',v_id,'envelope',v_envelope);
END $$;
CREATE FUNCTION public.farmi_sync_bootstrap_receipt_candidate(p_export_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_result jsonb;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 SELECT jsonb_build_object('exportId',id,'actorId',actor_id,'checksum',checksum,'bytes',bytes,'createdAt',created_at)
 INTO v_result FROM sync_bootstrap_candidate.export_audit WHERE id=p_export_id AND actor_id=auth.uid();
 IF v_result IS NULL THEN RAISE EXCEPTION 'Export receipt not found' USING ERRCODE='22023';END IF;
 RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_bootstrap_export_candidate(),public.farmi_sync_bootstrap_receipt_candidate(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_bootstrap_export_candidate(),public.farmi_sync_bootstrap_receipt_candidate(uuid) TO authenticated;
