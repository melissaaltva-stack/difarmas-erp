-- Disposable, synthetic protocol model. Not an ERP migration. No browser grants.
CREATE SCHEMA sync_candidate;
REVOKE ALL ON SCHEMA sync_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_candidate.authority (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 epoch bigint NOT NULL DEFAULT 0 CHECK(epoch>=0),
 device uuid,
 applied bigint NOT NULL DEFAULT 0 CHECK(applied>=0),
 sealed bigint CHECK(sealed>=applied)
);
INSERT INTO sync_candidate.authority DEFAULT VALUES;
CREATE TABLE sync_candidate.demo_inventory(product_id text PRIMARY KEY,quantity integer NOT NULL CHECK(quantity>=0));
INSERT INTO sync_candidate.demo_inventory VALUES ('TEST',5);
CREATE TABLE sync_candidate.journal(
 operation_id uuid PRIMARY KEY,device uuid NOT NULL,epoch bigint NOT NULL,
 sequence bigint NOT NULL CHECK(sequence>0),product_id text NOT NULL,quantity integer NOT NULL CHECK(quantity>0),
 UNIQUE(epoch,sequence),UNIQUE(device,epoch,sequence)
);
CREATE FUNCTION sync_candidate.cloud_write_allowed() RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$SELECT device IS NULL FROM sync_candidate.authority WHERE singleton$$;
CREATE FUNCTION sync_candidate.grant_offline(p_device uuid,p_expected_epoch bigint) RETURNS bigint
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype;
BEGIN
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS NOT NULL THEN RAISE EXCEPTION 'authority held';END IF;
 IF p_device IS NULL OR p_expected_epoch IS DISTINCT FROM a.epoch THEN RAISE EXCEPTION 'authority mismatch';END IF;
 UPDATE sync_candidate.authority SET device=p_device,epoch=epoch+1,applied=0,sealed=NULL WHERE singleton RETURNING epoch INTO a.epoch;
 RETURN a.epoch;
END $$;
CREATE FUNCTION sync_candidate.accept_demo(p_device uuid,p_epoch bigint,p_sequence bigint,p_operation uuid,p_product text,p_qty integer) RETURNS text
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype;j sync_candidate.journal%rowtype;
BEGIN
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO j FROM sync_candidate.journal WHERE operation_id=p_operation;
 IF FOUND THEN
  IF (j.device,j.epoch,j.sequence,j.product_id,j.quantity) IS DISTINCT FROM (p_device,p_epoch,p_sequence,p_product,p_qty) THEN RAISE EXCEPTION 'operation mismatch';END IF;
  RETURN 'duplicate';
 END IF;
 IF a.device IS NULL OR p_device IS DISTINCT FROM a.device OR p_epoch IS DISTINCT FROM a.epoch THEN RAISE EXCEPTION 'authority mismatch';END IF;
 IF p_sequence IS NULL OR (a.sealed IS NOT NULL AND p_sequence>a.sealed) THEN RAISE EXCEPTION 'sealed range';END IF;
 IF p_sequence IS DISTINCT FROM a.applied+1 THEN RAISE EXCEPTION 'sequence gap';END IF;
 IF p_operation IS NULL OR p_qty IS NULL OR p_qty<=0 OR p_product IS NULL THEN RAISE EXCEPTION 'invalid operation';END IF;
 UPDATE sync_candidate.demo_inventory SET quantity=quantity-p_qty WHERE product_id=p_product AND quantity>=p_qty;
 IF NOT FOUND THEN RAISE EXCEPTION 'insufficient inventory';END IF;
 INSERT INTO sync_candidate.journal VALUES(p_operation,p_device,p_epoch,p_sequence,p_product,p_qty);
 UPDATE sync_candidate.authority SET applied=p_sequence WHERE singleton;
 RETURN 'applied';
END $$;
CREATE FUNCTION sync_candidate.seal_offline(p_device uuid,p_epoch bigint,p_last bigint) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype;
BEGIN
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS NULL OR p_device IS DISTINCT FROM a.device OR p_epoch IS DISTINCT FROM a.epoch THEN RAISE EXCEPTION 'authority mismatch';END IF;
 IF p_last IS NULL OR p_last<a.applied OR (a.sealed IS NOT NULL AND p_last IS DISTINCT FROM a.sealed) THEN RAISE EXCEPTION 'invalid seal';END IF;
 UPDATE sync_candidate.authority SET sealed=p_last WHERE singleton;
END $$;
CREATE FUNCTION sync_candidate.journal_digest(p_device uuid,p_epoch bigint) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(operation_id,device,epoch,sequence,product_id,quantity) ORDER BY sequence),'[]'::jsonb)::text,'UTF8')),'hex') FROM sync_candidate.journal WHERE device=p_device AND epoch=p_epoch
$$;
CREATE FUNCTION sync_candidate.return_to_cloud(p_device uuid,p_epoch bigint,p_expected_digest text) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype;
BEGIN
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS NULL OR p_device IS DISTINCT FROM a.device OR p_epoch IS DISTINCT FROM a.epoch THEN RAISE EXCEPTION 'authority mismatch';END IF;
 IF a.sealed IS NULL THEN RAISE EXCEPTION 'not sealed';END IF;
 IF a.applied<>a.sealed THEN RAISE EXCEPTION 'incomplete journal';END IF;
 IF p_expected_digest IS DISTINCT FROM sync_candidate.journal_digest(p_device,p_epoch) THEN RAISE EXCEPTION 'digest mismatch';END IF;
 UPDATE sync_candidate.authority SET device=NULL,epoch=epoch+1,sealed=NULL,applied=0 WHERE singleton;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_candidate FROM PUBLIC,anon,authenticated,service_role;

-- Preserve the original ERP role boundary. RRHH is admitted ONLY to its
-- existing live scoped HR policy and scoped transport metadata/receipts;
-- this helper never changes private.farmi_current_erp_access itself.
CREATE FUNCTION sync_candidate.require_actor(p_kind text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE meta jsonb;
BEGIN
 IF p_kind IN ('web.intake','portal.register','portal.claim','portal.email') THEN
  IF auth.uid() IS DISTINCT FROM '00000000-0000-4000-8000-000000000000'::uuid OR EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid()) THEN RAISE EXCEPTION 'External intake requires the reserved system actor' USING ERRCODE='42501';END IF;
  RETURN jsonb_build_object('farmi_role','sync_external_system');
 END IF;
 IF p_kind='hr.record' THEN
  IF NOT private.farmi_live_scoped_access('rrhh') THEN RAISE EXCEPTION 'HR permission required' USING ERRCODE='42501';END IF;
  SELECT raw_app_meta_data INTO STRICT meta FROM auth.users WHERE id=auth.uid();RETURN meta;
 END IF;
 IF p_kind IS NULL AND private.farmi_live_scoped_access('rrhh') THEN
  SELECT raw_app_meta_data INTO STRICT meta FROM auth.users WHERE id=auth.uid();
  IF meta->>'farmi_role'='RRHH' THEN RETURN meta;END IF;
 END IF;
 RETURN private.farmi_current_erp_access();
END $$;
REVOKE ALL ON FUNCTION sync_candidate.require_actor(text) FROM PUBLIC,anon,authenticated,service_role;
