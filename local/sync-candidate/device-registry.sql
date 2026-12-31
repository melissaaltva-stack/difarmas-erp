-- Candidate internal device and actor grant registry. No API grants.
-- The trusted TLS gateway must verify Ed25519 challenge and packet signatures
-- before invoking this SQL. Nonce possession alone is NOT device authentication.
CREATE SCHEMA sync_identity_candidate;
REVOKE ALL ON SCHEMA sync_identity_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_identity_candidate.devices(
 id uuid PRIMARY KEY,public_spki bytea NOT NULL CHECK(octet_length(public_spki)=44 AND substring(public_spki FROM 1 FOR 12)=decode('302a300506032b6570032100','hex')),
 fingerprint text NOT NULL UNIQUE CHECK(fingerprint~'^[0-9a-f]{64}$'),registered_by uuid NOT NULL,registered_at timestamptz NOT NULL DEFAULT now(),revoked_at timestamptz
);
CREATE TABLE sync_identity_candidate.pairing_challenges(
 id uuid PRIMARY KEY,device uuid NOT NULL,admin uuid NOT NULL,public_spki bytea NOT NULL CHECK(octet_length(public_spki)=44 AND substring(public_spki FROM 1 FOR 12)=decode('302a300506032b6570032100','hex')),
 nonce_hash bytea NOT NULL CHECK(octet_length(nonce_hash)=32),created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,consumed_at timestamptz,
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '5 minutes')
);
CREATE TABLE sync_identity_candidate.actor_grants(
 id uuid PRIMARY KEY,device uuid NOT NULL REFERENCES sync_identity_candidate.devices(id),actor uuid NOT NULL,epoch bigint NOT NULL CHECK(epoch>=0),
 allowed_kinds text[] NOT NULL CHECK(cardinality(allowed_kinds) BETWEEN 1 AND 64),issued_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,revoked_at timestamptz,
 CHECK(expires_at>issued_at AND expires_at<=issued_at+interval '24 hours')
);
ALTER TABLE sync_identity_candidate.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_identity_candidate.pairing_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_identity_candidate.actor_grants ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION sync_identity_candidate.begin_pairing(p_challenge uuid,p_device uuid,p_public_spki bytea,p_nonce_hash bytea) RETURNS uuid
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM private.farmi_require_backup_admin();
 IF p_challenge IS NULL OR p_device IS NULL OR p_public_spki IS NULL OR octet_length(p_public_spki)<>44 OR substring(p_public_spki FROM 1 FOR 12)<>decode('302a300506032b6570032100','hex') OR p_nonce_hash IS NULL OR octet_length(p_nonce_hash)<>32 THEN RAISE EXCEPTION 'Invalid device pairing';END IF;
 IF EXISTS(SELECT 1 FROM sync_identity_candidate.devices WHERE id=p_device OR fingerprint=encode(sha256(p_public_spki),'hex')) THEN RAISE EXCEPTION 'Device already registered; key rotation requires review';END IF;
 INSERT INTO sync_identity_candidate.pairing_challenges(id,device,admin,public_spki,nonce_hash,expires_at) VALUES(p_challenge,p_device,auth.uid(),p_public_spki,p_nonce_hash,now()+interval '5 minutes');
 RETURN p_challenge;
END $$;
CREATE FUNCTION sync_identity_candidate.finish_pairing(p_challenge uuid,p_device uuid,p_nonce bytea) RETURNS text
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c sync_identity_candidate.pairing_challenges%rowtype; fingerprint text;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 SELECT * INTO c FROM sync_identity_candidate.pairing_challenges WHERE id=p_challenge FOR UPDATE;
 IF NOT FOUND OR c.device IS DISTINCT FROM p_device OR c.admin IS DISTINCT FROM auth.uid() OR c.consumed_at IS NOT NULL OR c.expires_at<=clock_timestamp() OR p_nonce IS NULL OR octet_length(p_nonce)<>32 OR c.nonce_hash IS DISTINCT FROM sha256(p_nonce) THEN RAISE EXCEPTION 'Device pairing invalid or expired';END IF;
 fingerprint:=encode(sha256(c.public_spki),'hex');
 INSERT INTO sync_identity_candidate.devices(id,public_spki,fingerprint,registered_by) VALUES(c.device,c.public_spki,fingerprint,c.admin);
 UPDATE sync_identity_candidate.pairing_challenges SET consumed_at=clock_timestamp() WHERE id=p_challenge;
 RETURN fingerprint;
END $$;
CREATE FUNCTION sync_identity_candidate.permits(meta jsonb,kind text) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN kind NOT IN ('pos.sale','customer.create','purchase.receive','cash.open','cash.close','cash.movement','inventory.loss','sale.return','settlement.record','workspace.records','catalog.save','pos.product.edit','document.commit','inventory.transfer','inventory.maintenance','supplier.return','company.settlement','inventory.lots','catalog.batch','finance.patch','workspace.personal','hr.record','branch.save','web.admin','web.payment','historical.review') THEN false
 WHEN kind='hr.record' THEN private.farmi_live_scoped_access('rrhh')
 WHEN meta->>'farmi_role'='RRHH' THEN false
 WHEN meta->>'farmi_role'='Administrador' THEN true
 WHEN kind IN ('inventory.loss','branch.save','web.admin','web.payment','historical.review') THEN false
 WHEN kind='workspace.personal' THEN private.farmi_live_scoped_access('order_drafts') OR private.farmi_live_scoped_access('social_sales')
 ELSE private.farmi_has_module(meta,CASE kind
 WHEN 'pos.sale' THEN array['ventas'] WHEN 'cash.open' THEN array['ventas'] WHEN 'cash.close' THEN array['ventas']
 WHEN 'customer.create' THEN array['clientes','ventas','facturacion_estandar','cotizaciones']
 WHEN 'purchase.receive' THEN array['compras'] WHEN 'cash.movement' THEN array['ventas','finanzas']
 WHEN 'sale.return' THEN array['ventas','facturacion_estandar']
 WHEN 'settlement.record' THEN array['finanzas','cuentas_cobrar','cuentas_pagar','clientes','ventas']
 WHEN 'workspace.records' THEN array['clientes','cotizaciones','proveedores','compras','finanzas','contabilidad','ventas','inventario','configuracion','dashboard']
 WHEN 'catalog.save' THEN array['inventario'] WHEN 'pos.product.edit' THEN array['ventas'] WHEN 'document.commit' THEN array['ventas','facturacion_estandar'] WHEN 'inventory.transfer' THEN array['inventario'] WHEN 'inventory.maintenance' THEN array['inventario'] WHEN 'supplier.return' THEN array['compras','proveedores'] WHEN 'company.settlement' THEN array['finanzas','cuentas_cobrar','cuentas_pagar','reportes'] WHEN 'inventory.lots' THEN array['inventario'] WHEN 'catalog.batch' THEN array['inventario'] WHEN 'finance.patch' THEN array['finanzas','cuentas_cobrar','cuentas_pagar','clientes','ventas']
 ELSE array[]::text[] END) END
$$;
CREATE FUNCTION sync_identity_candidate.register_actor_grant(p_grant uuid,p_device uuid,p_epoch bigint,p_kinds text[]) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE meta jsonb; a sync_candidate.authority%rowtype; d sync_identity_candidate.devices%rowtype; stamp timestamptz:=date_trunc('milliseconds',clock_timestamp()); kinds text[];
BEGIN
 meta:=sync_candidate.require_actor(NULL);
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS DISTINCT FROM p_device OR a.device IS NULL OR a.epoch IS DISTINCT FROM p_epoch THEN RAISE EXCEPTION 'Offline authority unavailable';END IF;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=p_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Device revoked or unknown';END IF;
 IF p_grant IS NULL OR p_kinds IS NULL OR cardinality(p_kinds) NOT BETWEEN 1 AND 64 OR (SELECT count(DISTINCT k) FROM unnest(p_kinds) k)<>cardinality(p_kinds) OR EXISTS(SELECT 1 FROM unnest(p_kinds) k WHERE NOT coalesce(sync_identity_candidate.permits(meta,k),false)) THEN RAISE EXCEPTION 'Actor command permission denied';END IF;
 SELECT array_agg(k ORDER BY k) INTO kinds FROM unnest(p_kinds) k;
 INSERT INTO sync_identity_candidate.actor_grants VALUES(p_grant,p_device,auth.uid(),p_epoch,kinds,stamp,stamp+interval '24 hours',NULL);
 RETURN jsonb_build_object('grantId',p_grant,'actor',auth.uid(),'device',p_device,'epoch',p_epoch,'allowedKinds',kinds,'issuedAt',floor(extract(epoch from stamp)*1000)::bigint,'expiresAt',floor(extract(epoch from stamp+interval '24 hours')*1000)::bigint);
END $$;
CREATE FUNCTION sync_identity_candidate.require_actor_grant(p_grant uuid,p_device uuid,p_epoch bigint,p_actor uuid,p_kind text) RETURNS boolean
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; d sync_identity_candidate.devices%rowtype; g sync_identity_candidate.actor_grants%rowtype; meta jsonb;
BEGIN
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR SHARE;
 IF a.device IS NULL OR a.device IS DISTINCT FROM p_device OR a.epoch IS DISTINCT FROM p_epoch THEN RAISE EXCEPTION 'Actor grant authority mismatch';END IF;
 SELECT * INTO d FROM sync_identity_candidate.devices WHERE id=p_device FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'Device revoked or unknown';END IF;
 SELECT * INTO g FROM sync_identity_candidate.actor_grants WHERE id=p_grant FOR SHARE;
 IF NOT FOUND OR g.device IS DISTINCT FROM p_device OR g.epoch IS DISTINCT FROM p_epoch OR g.actor IS DISTINCT FROM p_actor OR g.revoked_at IS NOT NULL OR g.issued_at>clock_timestamp() OR g.expires_at<=clock_timestamp() OR NOT coalesce(p_kind=ANY(g.allowed_kinds),false) THEN RAISE EXCEPTION 'Actor grant invalid, revoked or expired';END IF;
 SELECT raw_app_meta_data INTO meta FROM auth.users WHERE id=p_actor AND (banned_until IS NULL OR banned_until<=clock_timestamp()) FOR SHARE;
 IF NOT FOUND OR meta->'farmi_active' IS DISTINCT FROM 'true'::jsonb OR NOT coalesce(sync_identity_candidate.permits(meta,p_kind),false) THEN RAISE EXCEPTION 'Live actor permission denied' USING ERRCODE='42501';END IF;
 RETURN true;
END $$;
CREATE FUNCTION sync_identity_candidate.revoke_device(p_device uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM private.farmi_require_backup_admin();
 -- Share authority lock order with the receiver; revocation must NOT transfer authority.
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR SHARE;
 UPDATE sync_identity_candidate.devices SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE id=p_device;
 IF NOT FOUND THEN RAISE EXCEPTION 'Device unknown';END IF;
 UPDATE sync_identity_candidate.actor_grants SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE device=p_device;
END $$;
CREATE FUNCTION sync_identity_candidate.revoke_actor_grant(p_grant uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE meta jsonb; g sync_identity_candidate.actor_grants%rowtype;
BEGIN
 meta:=sync_candidate.require_actor(NULL);
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR SHARE;
 SELECT * INTO g FROM sync_identity_candidate.actor_grants WHERE id=p_grant;
 IF NOT FOUND OR (g.actor IS DISTINCT FROM auth.uid() AND meta->>'farmi_role'<>'Administrador') THEN RAISE EXCEPTION 'Actor grant revocation forbidden' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM sync_identity_candidate.devices WHERE id=g.device FOR SHARE;
 UPDATE sync_identity_candidate.actor_grants SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE id=p_grant;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_identity_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_identity_candidate FROM PUBLIC,anon,authenticated,service_role;
