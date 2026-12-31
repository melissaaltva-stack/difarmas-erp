-- CANDIDATE ONLY. A closed internal test seam, not an authenticated network API.
-- Device key registration, actor delegation, local writer fencing and release
-- reconciliation remain prerequisites. No endpoint grants, no arbitrary SQL.
CREATE SCHEMA sync_transport_candidate;
REVOKE ALL ON SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_transport_candidate.outbox(
 operation_id uuid PRIMARY KEY,device uuid NOT NULL,epoch bigint NOT NULL,sequence bigint NOT NULL,actor uuid NOT NULL, packet jsonb NOT NULL,
 acknowledged_at timestamptz, UNIQUE(device,epoch,sequence)
);
CREATE TABLE sync_transport_candidate.inbox(
 operation_id uuid PRIMARY KEY,device uuid NOT NULL,epoch bigint NOT NULL,sequence bigint NOT NULL,actor uuid NOT NULL,packet jsonb NOT NULL,receipt jsonb NOT NULL,
 UNIQUE(device,epoch,sequence)
);
CREATE TABLE sync_transport_candidate.portal_identity_projection(user_id uuid PRIMARY KEY REFERENCES private.farmi_store_customers(user_id) ON DELETE RESTRICT,email text NOT NULL CHECK(length(email) BETWEEN 3 AND 320));
ALTER TABLE sync_transport_candidate.portal_identity_projection ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_transport_candidate.portal_identity_projection FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_transport_candidate.store_policy_shadow(
 singleton boolean PRIMARY KEY CHECK(singleton),settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object'),payment_methods jsonb NOT NULL CHECK(jsonb_typeof(payment_methods)='array'));
ALTER TABLE sync_transport_candidate.store_policy_shadow ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_transport_candidate.store_policy_shadow FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_transport_candidate.hash_json(j jsonb) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$SELECT encode(sha256(convert_to(j::text,'UTF8')),'hex')$$;
-- Normalized business identity (not Auth secrets or provider/session state).
-- Inactive/banned/pending accounts can have different local login internals;
-- the effective authorization matches the source snapshot restore contract.
CREATE FUNCTION sync_transport_candidate.identity_projection(u auth.users) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('id',u.id,'email',u.email,'username',u.raw_user_meta_data->'username','name',u.raw_user_meta_data->'full_name','role',u.raw_app_meta_data->'farmi_role','active',coalesce(u.raw_app_meta_data->'farmi_active'='true'::jsonb,false) AND (u.banned_until IS NULL OR u.banned_until<=now()) AND u.deleted_at IS NULL,
 'permissions',u.raw_app_meta_data->'farmi_permissions','posEditProduct',coalesce(u.raw_app_meta_data->'farmi_active'='true'::jsonb,false) AND (u.banned_until IS NULL OR u.banned_until<=now()) AND u.deleted_at IS NULL AND
 (u.raw_app_meta_data->>'farmi_role'='Administrador' OR (u.raw_app_meta_data->>'farmi_role' IN ('Ventas','Supervisor') AND coalesce(u.raw_app_meta_data->'farmi_permissions'?'ventas',false))) AND (coalesce(u.raw_app_meta_data->'farmi_pos_edit_product'='true'::jsonb,false) OR (u.raw_app_meta_data->>'farmi_role'='Administrador' AND NOT coalesce(u.raw_app_meta_data?'farmi_pos_edit_product',false))))
$$;
CREATE FUNCTION sync_transport_candidate.identity_revision(p_target uuid) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$SELECT sync_transport_candidate.hash_json(sync_transport_candidate.identity_projection(u)) FROM auth.users u WHERE u.id=p_target AND u.raw_app_meta_data->>'farmi_role' IS NOT NULL$$;
CREATE FUNCTION sync_transport_candidate.identity_role_modules(p_role text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE p_role
 WHEN 'Administrador' THEN ARRAY['dashboard','facturacion_estandar','ventas','redes_sociales','inventario','clientes','cotizaciones','compras','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','proveedores','rrhh','configuracion']
 WHEN 'Supervisor' THEN ARRAY['dashboard','facturacion_estandar','ventas','redes_sociales','clientes','cotizaciones','inventario','compras','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','proveedores','rrhh']
 WHEN 'Ventas' THEN ARRAY['dashboard','facturacion_estandar','ventas','redes_sociales','clientes','cotizaciones']
 WHEN 'Compras' THEN ARRAY['dashboard','inventario','compras','proveedores']
 WHEN 'Finanzas' THEN ARRAY['dashboard','facturacion_estandar','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','compras']
 WHEN 'RRHH' THEN ARRAY['rrhh']
 WHEN 'Solo lectura' THEN ARRAY['dashboard','ventas','redes_sociales','clientes','cotizaciones','inventario','compras','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','proveedores']
 ELSE NULL END
$$;
CREATE FUNCTION sync_transport_candidate.identity_safe_permissions(p_role text,p_raw jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN p_role='Administrador' OR jsonb_typeof(p_raw) IS DISTINCT FROM 'array' THEN to_jsonb(sync_transport_candidate.identity_role_modules(p_role))
 ELSE (SELECT coalesce(jsonb_agg(to_jsonb(k) ORDER BY first_ord),'[]') FROM (SELECT k,min(ord) first_ord FROM jsonb_array_elements_text(p_raw) WITH ORDINALITY x(k,ord) WHERE k=ANY(sync_transport_candidate.identity_role_modules(p_role)) GROUP BY k) v) END
$$;
CREATE FUNCTION sync_transport_candidate.identity_user_view(u auth.users) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('id',u.id,'email',coalesce(u.email,''),'name',coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name',split_part(u.email,'@',1),'Usuario'),'username',coalesce(u.raw_user_meta_data->>'username',''),'createdAt',coalesce(to_jsonb(u)->>'created_at',''),'lastSignInAt',to_jsonb(u)->'last_sign_in_at','emailConfirmed',to_jsonb(u)->>'email_confirmed_at' IS NOT NULL,'role',u.raw_app_meta_data->>'farmi_role','permissions',sync_transport_candidate.identity_safe_permissions(u.raw_app_meta_data->>'farmi_role',u.raw_app_meta_data->'farmi_permissions'),'active',sync_transport_candidate.identity_projection(u)->'active','posEditProduct',sync_transport_candidate.identity_projection(u)->'posEditProduct','isAdmin',u.raw_app_meta_data->>'farmi_role'='Administrador' AND sync_transport_candidate.identity_projection(u)->>'active'='true','accessRevision',sync_transport_candidate.hash_json(sync_transport_candidate.identity_projection(u)))
$$;
CREATE FUNCTION public.farmi_sync_identity_read_candidate(p_action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path='' AS $$
DECLARE meta jsonb;role text;cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Identity authentication required' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton;
 IF NOT cfg.enabled OR NOT cfg.online_journal THEN RAISE EXCEPTION 'Identity candidate disabled';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton;
 meta:=sync_candidate.require_actor(NULL);role:=meta->>'farmi_role';
 IF p_action='status' THEN RETURN jsonb_build_object('isAdmin',role='Administrador','canBootstrap',false,'canManageAccess',role='Administrador' AND a.device IS NULL);END IF;
 IF p_action='list-sellers' THEN
  IF role='Solo lectura' OR NOT coalesce(sync_transport_candidate.identity_safe_permissions(role,meta->'farmi_permissions')?'clientes',false) THEN RAISE EXCEPTION 'Seller directory permission denied' USING ERRCODE='42501';END IF;
  RETURN jsonb_build_object('sellers',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name',split_part(u.email,'@',1),'Usuario')) ORDER BY u.id),'[]') FROM auth.users u WHERE u.raw_app_meta_data->>'farmi_role'='Ventas' AND sync_transport_candidate.identity_projection(u)->>'active'='true'));
 END IF;
 IF p_action<>'list' OR role IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Identity administrator required' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('users',(SELECT coalesce(jsonb_agg(sync_transport_candidate.identity_user_view(u) ORDER BY u.id),'[]') FROM auth.users u WHERE u.raw_app_meta_data->>'farmi_role' IS NOT NULL AND u.deleted_at IS NULL));
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_identity_read_candidate(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_identity_read_candidate(text) TO authenticated;
CREATE FUNCTION sync_transport_candidate.identity_write(p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE target auth.users%rowtype;projection jsonb;metadata jsonb;changes jsonb:=p_payload->'changes';role text;oldrole text;allowed text[];permissions jsonb;active boolean;eligible boolean;preserve_pending boolean;cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;uid uuid;admins bigint;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Identity administrator required' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR NOT(p_payload?&array['targetId','expectedRevision','changes']) OR (p_payload-array['targetId','expectedRevision','changes'])<>'{}' OR jsonb_typeof(changes) IS DISTINCT FROM 'object' OR NOT coalesce(p_payload->>'expectedRevision'~'^[0-9a-f]{64}$',false) THEN RAISE EXCEPTION 'Invalid identity command';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF NOT cfg.enabled OR NOT cfg.online_journal OR a.device IS NOT NULL OR NOT EXISTS(SELECT 1 FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.device=cfg.mirror_device AND x.epoch=a.epoch AND x.actor=auth.uid() AND (cfg.node_kind='cloud' AND NOT x.is_replay OR cfg.node_kind='local' AND x.is_replay)) THEN RAISE EXCEPTION 'Identity requires cloud authority';END IF;
 uid:=(p_payload->>'targetId')::uuid;
 SELECT * INTO target FROM auth.users WHERE id=uid FOR UPDATE;
 IF NOT FOUND OR target.raw_app_meta_data->>'farmi_role' IS NULL OR target.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Identity not found';END IF;
 projection:=sync_transport_candidate.identity_projection(target);
 IF p_payload->>'expectedRevision' IS DISTINCT FROM sync_transport_candidate.hash_json(projection) THEN RAISE EXCEPTION 'Identity revision conflict' USING ERRCODE='40001';END IF;
 metadata:=coalesce(target.raw_app_meta_data,'{}');oldrole:=metadata->>'farmi_role';
 IF (changes-array['posEditProduct'])='{}' AND jsonb_typeof(changes->'posEditProduct')='boolean' THEN
  IF (changes->>'posEditProduct')::boolean AND (projection->>'active' IS DISTINCT FROM 'true' OR NOT (oldrole='Administrador' OR (oldrole IN ('Ventas','Supervisor') AND coalesce(metadata->'farmi_permissions'?'ventas',false)))) THEN RAISE EXCEPTION 'POS permission requires active POS role' USING ERRCODE='42501';END IF;
  metadata:=metadata||jsonb_build_object('farmi_pos_edit_product',changes->'posEditProduct');
 ELSE
  IF NOT(changes?&array['role','permissions','active']) OR (changes-array['role','permissions','active'])<>'{}' OR jsonb_typeof(changes->'permissions') IS DISTINCT FROM 'array' OR jsonb_typeof(changes->'active') IS DISTINCT FROM 'boolean' OR jsonb_array_length(changes->'permissions')>64 THEN RAISE EXCEPTION 'Invalid identity permission scope';END IF;
  role:=changes->>'role';allowed:=sync_transport_candidate.identity_role_modules(role);
  IF allowed IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(changes->'permissions') x WHERE jsonb_typeof(x)<>'string') THEN RAISE EXCEPTION 'Invalid identity role or permissions';END IF;
  IF role='Administrador' THEN permissions:=to_jsonb(allowed);ELSE SELECT coalesce(jsonb_agg(to_jsonb(k) ORDER BY first_ord),'[]') INTO permissions FROM (SELECT k,min(ord) first_ord FROM jsonb_array_elements_text(changes->'permissions') WITH ORDINALITY x(k,ord) WHERE k=ANY(allowed) GROUP BY k) v;END IF;
  preserve_pending:=coalesce(metadata->'farmi_active','null'::jsonb)='null'::jsonb AND (target.banned_until IS NULL OR target.banned_until<=now()) AND changes->>'active'='false';
  active:=(changes->>'active')::boolean AND NOT preserve_pending;
  SELECT count(*) INTO admins FROM auth.users u WHERE u.raw_app_meta_data->>'farmi_role'='Administrador' AND u.raw_app_meta_data->'farmi_active'='true'::jsonb AND (u.banned_until IS NULL OR u.banned_until<=now()) AND u.deleted_at IS NULL;
  IF ((oldrole='Administrador' AND projection->>'active'='true' AND role<>'Administrador') OR NOT active) AND (uid=auth.uid() OR oldrole='Administrador' AND projection->>'active'='true' AND admins<=1) THEN RAISE EXCEPTION 'Last administrator or self access forbidden' USING ERRCODE='42501';END IF;
  IF cfg.node_kind='cloud' AND (role<>'Administrador' OR NOT active) AND EXISTS(SELECT 1 FROM sync_transport_candidate.identity_provision_intents i WHERE i.actor=uid AND i.finished_at IS NULL AND i.cancelled_at IS NULL) THEN RAISE EXCEPTION 'Pending identity provision must be reconciled';END IF;
  metadata:=metadata||jsonb_build_object('farmi_role',role,'farmi_admin',role='Administrador','farmi_permissions',permissions,'farmi_active',CASE WHEN preserve_pending THEN 'null'::jsonb ELSE to_jsonb(active) END);
  eligible:=role='Administrador' OR role IN ('Ventas','Supervisor') AND permissions?'ventas';
  IF NOT active OR NOT eligible THEN metadata:=metadata||'{"farmi_pos_edit_product":false}'::jsonb;
  ELSIF oldrole<>role THEN metadata:=metadata||jsonb_build_object('farmi_pos_edit_product',role='Administrador');END IF;
 END IF;
 UPDATE sync_gate_candidate.replay_context SET command_kind='identity.access' WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Identity requires trusted replay context';END IF;
 -- Preserve unrelated provider metadata and credentials. Existing access
 -- deactivation is a live ERP fence and GoTrue ban; do not journal passwords.
 IF changes?'role' THEN
  UPDATE auth.users SET raw_app_meta_data=metadata,banned_until=CASE WHEN active OR preserve_pending THEN NULL ELSE '9999-12-30T00:00:00Z'::timestamptz END WHERE id=uid;
  IF active AND role NOT IN ('RRHH','Solo lectura') THEN INSERT INTO public.erp_state(user_id,state) VALUES(uid,'{}') ON CONFLICT(user_id) DO NOTHING;END IF;
 ELSE UPDATE auth.users SET raw_app_meta_data=metadata WHERE id=uid;END IF;
END $$;
-- A durable cloud reservation precedes the external GoTrue create call.
-- A stage has no ERP role or permissions, so a crash cannot activate it.
CREATE TABLE sync_transport_candidate.identity_provision_intents(
 request_id uuid PRIMARY KEY,actor uuid NOT NULL,plan jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,cancelled_at timestamptz, CHECK(finished_at IS NULL OR cancelled_at IS NULL)
);
CREATE UNIQUE INDEX farmi_candidate_pending_email ON sync_transport_candidate.identity_provision_intents(lower(plan->>'email')) WHERE finished_at IS NULL AND cancelled_at IS NULL;
ALTER TABLE sync_transport_candidate.identity_provision_intents ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION sync_transport_candidate.identity_provision_plan(p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE email text;username text;display_name text;role text;permissions jsonb;
BEGIN
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR NOT(p_input?&array['email','username','name','role','permissions']) OR (p_input-array['email','username','name','role','permissions'])<>'{}' OR jsonb_typeof(p_input->'permissions') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'permissions')>64 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'permissions') a WHERE jsonb_typeof(a)<>'string') THEN RAISE EXCEPTION 'Invalid identity provision plan';END IF;
 email:=lower(btrim(p_input->>'email'));username:=lower(btrim(coalesce(p_input->>'username','')));display_name:=btrim(p_input->>'name');role:=p_input->>'role';
 IF email IS NULL OR email!~'^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' OR length(email)>254 OR display_name IS NULL OR length(display_name) NOT BETWEEN 1 AND 160 OR sync_transport_candidate.identity_role_modules(role) IS NULL OR (username<>'' AND (username!~'^[a-z0-9][a-z0-9._-]{2,29}$' OR email<>username||'@users.farmi.invalid')) THEN RAISE EXCEPTION 'Invalid identity provision fields';END IF;
 permissions:=sync_transport_candidate.identity_safe_permissions(role,p_input->'permissions');
 RETURN jsonb_build_object('email',email,'username',username,'name',display_name,'role',role,'permissions',permissions);
END $$;
CREATE FUNCTION sync_transport_candidate.identity_provision_write(p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE target_id_value uuid;plan jsonb;target auth.users%rowtype;cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;c sync_gate_candidate.replay_context%rowtype;reserved sync_transport_candidate.identity_provision_intents%rowtype;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Identity administrator required' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR NOT(p_payload?&array['targetId','plan']) OR (p_payload-array['targetId','plan'])<>'{}' THEN RAISE EXCEPTION 'Invalid identity provision';END IF;
 target_id_value:=(p_payload->>'targetId')::uuid;plan:=sync_transport_candidate.identity_provision_plan(p_payload->'plan');
 IF plan IS DISTINCT FROM p_payload->'plan' THEN RAISE EXCEPTION 'Noncanonical provision plan';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO c FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.device=cfg.mirror_device AND x.epoch=a.epoch AND x.actor=auth.uid() AND x.operation_id=target_id_value;
 IF NOT FOUND OR NOT cfg.enabled OR NOT cfg.online_journal OR a.device IS NOT NULL OR NOT (cfg.node_kind='cloud' AND NOT c.is_replay OR cfg.node_kind='local' AND c.is_replay) THEN RAISE EXCEPTION 'Provision requires cloud authority';END IF;
 IF cfg.node_kind='cloud' THEN
  SELECT * INTO reserved FROM sync_transport_candidate.identity_provision_intents i WHERE i.request_id=target_id_value FOR UPDATE;
  IF NOT FOUND OR reserved.finished_at IS NOT NULL OR reserved.cancelled_at IS NOT NULL OR reserved.actor IS DISTINCT FROM auth.uid() OR reserved.plan IS DISTINCT FROM plan THEN RAISE EXCEPTION 'Provision reservation mismatch';END IF;
 END IF;
 SELECT * INTO target FROM auth.users u WHERE u.id=target_id_value FOR UPDATE;
 IF NOT FOUND OR target.deleted_at IS NOT NULL OR target.raw_app_meta_data->>'farmi_role' IS NOT NULL OR target.raw_app_meta_data->>'farmi_sync_provision_id' IS DISTINCT FROM target_id_value::text OR target.email IS DISTINCT FROM plan->>'email' OR target.raw_user_meta_data->>'full_name' IS DISTINCT FROM plan->>'name' OR coalesce(target.raw_user_meta_data->>'username','') IS DISTINCT FROM plan->>'username' THEN RAISE EXCEPTION 'Provider stage identity mismatch';END IF;
 IF EXISTS(SELECT 1 FROM public.erp_state e WHERE e.user_id=target_id_value) THEN RAISE EXCEPTION 'Provision workspace already exists';END IF;
 UPDATE sync_gate_candidate.replay_context SET command_kind='identity.provision' WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
 UPDATE auth.users u SET raw_app_meta_data=coalesce(u.raw_app_meta_data,'{}')||jsonb_build_object('farmi_role',plan->>'role','farmi_admin',plan->>'role'='Administrador','farmi_permissions',plan->'permissions','farmi_active',true,'farmi_pos_edit_product',plan->>'role'='Administrador'),banned_until=NULL WHERE u.id=target_id_value;
 INSERT INTO public.erp_state(user_id,state) VALUES(target_id_value,'{}'::jsonb);
END $$;
CREATE FUNCTION sync_transport_candidate.state_digest(p_actor uuid) RETURNS text
LANGUAGE sql STABLE SET search_path='' SET timezone='UTC' AS $$
 SELECT sync_transport_candidate.hash_json(jsonb_build_object('owner',p_actor,'identities',(SELECT coalesce(jsonb_agg(sync_transport_candidate.identity_projection(u) ORDER BY u.id),'[]'::jsonb) FROM auth.users u WHERE u.raw_app_meta_data->>'farmi_role' IS NOT NULL),'workspaces',(SELECT coalesce(jsonb_object_agg(user_id::text,state),'{}'::jsonb) FROM public.erp_state),'accountWorkspaces',(SELECT coalesce(jsonb_agg(to_jsonb(w)-'updated_at' ORDER BY w.user_id,w.scope),'[]'::jsonb) FROM public.farmi_account_workspaces w),'hrEmployees',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id),'[]'::jsonb) FROM public.hr_employees e),'hrAttendance',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id),'[]'::jsonb) FROM public.hr_attendance a),'hrLeave',(SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id),'[]'::jsonb) FROM public.hr_leave_requests l),'portalProfiles',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.user_id),'[]'::jsonb) FROM private.farmi_store_customers c),'portalIdentities',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.user_id),'[]'::jsonb) FROM sync_transport_candidate.portal_identity_projection c),'storePolicy',(SELECT to_jsonb(s) FROM sync_transport_candidate.store_policy_shadow s WHERE singleton),'publication',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.product_id),'[]'::jsonb) FROM private.farmi_store_publication p),'sanitaryReviews',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.product_id),'[]'::jsonb) FROM private.farmi_store_sanitary_reviews r),'sanitaryHistory',(SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.id),'[]'::jsonb) FROM private.farmi_store_sanitary_history h),'webPayments',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id),'[]'::jsonb) FROM private.farmi_web_payment_events e),'deliveryZones',(SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.id),'[]'::jsonb) FROM private.farmi_delivery_zones z),'webRequests',(SELECT coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.id),'[]'::jsonb) FROM private.farmi_web_requests w),'webRequestHistory',(SELECT coalesce(jsonb_agg(to_jsonb(h)-'id' ORDER BY h.request_id,h.recorded_at,h.kind,h.next_status,h.previous_status),'[]'::jsonb) FROM private.farmi_web_request_history h),'branchDirectory',(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.id),'[]'::jsonb) FROM private.farmi_branch_directory b),'companyReceipts',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.request_id),'[]'::jsonb) FROM private.farmi_company_collection_receipts c),'historicalLinks',(SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.source_code),'[]'::jsonb) FROM private.farmi_historical_product_links h),'historicalReviews',(SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.source_code),'[]'::jsonb) FROM private.farmi_historical_link_reviews h),'assetKeys',(SELECT coalesce(jsonb_agg(jsonb_build_array(product_id,content_hash) ORDER BY product_id,content_hash),'[]'::jsonb) FROM private.farmi_catalog_image_assets),'shared',(SELECT state FROM private.farmi_shared_inventory WHERE singleton),
 'invoiceRegistry',(SELECT coalesce(jsonb_agg(to_jsonb(r)-'registered_at' ORDER BY r.invoice_number),'[]'::jsonb) FROM private.farmi_invoice_registry r),
 'cashShifts',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id),'[]'::jsonb) FROM private.farmi_cash_shifts s),
 'cashEntries',(SELECT coalesce(jsonb_agg(to_jsonb(e)-array['id','posted_at'] ORDER BY e.shift_id,e.kind,e.source_id,e.reference,e.amount),'[]'::jsonb) FROM private.farmi_cash_shift_entries e)))
$$;
CREATE FUNCTION sync_transport_candidate.hr_write(p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE mode text:=p_payload->>'mode';rowdata jsonb:=p_payload->'row';expected timestamptz;emp public.hr_employees%rowtype;att public.hr_attendance%rowtype;lv public.hr_leave_requests%rowtype;previous_leave public.hr_leave_requests%rowtype;keys text[];
BEGIN
 IF NOT private.farmi_live_scoped_access('rrhh') OR NOT EXISTS(SELECT 1 FROM sync_gate_candidate.replay_context c WHERE c.backend=pg_backend_pid() AND c.tx=txid_current() AND c.actor=auth.uid()) THEN RAISE EXCEPTION 'HR permission or trusted context required' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR NOT(p_payload?&array['mode','row','expectedUpdatedAt']) OR (p_payload-array['mode','row','expectedUpdatedAt'])<>'{}'::jsonb OR jsonb_typeof(rowdata) IS DISTINCT FROM 'object' OR octet_length(rowdata::text)>20000 OR nullif(btrim(rowdata->>'id'),'') IS NULL OR length(rowdata->>'id')>160 THEN RAISE EXCEPTION 'Invalid HR record';END IF;
 IF p_payload->'expectedUpdatedAt'<>'null'::jsonb THEN
  IF NOT pg_input_is_valid(p_payload->>'expectedUpdatedAt','timestamptz') THEN RAISE EXCEPTION 'Invalid HR revision';END IF;
  expected:=(p_payload->>'expectedUpdatedAt')::timestamptz;
 END IF;
 IF mode='employee' THEN
  keys:=array['id','employee_code','full_name','position','department','phone','email','hire_date','contract_type','status','emergency_contact','notes','created_at','updated_at'];
  IF NOT(rowdata?&keys) OR (rowdata-keys)<>'{}' OR nullif(btrim(rowdata->>'employee_code'),'') IS NULL OR nullif(btrim(rowdata->>'full_name'),'') IS NULL OR nullif(btrim(rowdata->>'position'),'') IS NULL THEN RAISE EXCEPTION 'Invalid employee record';END IF;
  emp:=jsonb_populate_record(NULL::public.hr_employees,rowdata);
  IF emp.created_at IS NULL OR emp.updated_at IS NULL OR emp.updated_at<emp.created_at THEN RAISE EXCEPTION 'Invalid employee timestamp';END IF;
  IF expected IS NULL THEN
   IF EXISTS(SELECT 1 FROM public.hr_employees e WHERE e.id=emp.id) THEN RAISE EXCEPTION 'Employee revision conflict' USING ERRCODE='40001';END IF;
   INSERT INTO public.hr_employees SELECT (emp).*;
  ELSE
   UPDATE public.hr_employees e SET employee_code=emp.employee_code,full_name=emp.full_name,position=emp.position,department=emp.department,phone=emp.phone,email=emp.email,hire_date=emp.hire_date,contract_type=emp.contract_type,status=emp.status,emergency_contact=emp.emergency_contact,notes=emp.notes,updated_at=emp.updated_at
    WHERE e.id=emp.id AND e.updated_at=expected AND e.created_at=emp.created_at AND emp.updated_at>expected;
   IF NOT FOUND THEN RAISE EXCEPTION 'Employee revision conflict' USING ERRCODE='40001';END IF;
  END IF;
 ELSIF mode='attendance' THEN
  keys:=array['id','employee_id','attendance_date','status','check_in','check_out','notes','created_at','updated_at'];
  IF NOT(rowdata?&keys) OR (rowdata-keys)<>'{}' THEN RAISE EXCEPTION 'Invalid attendance record';END IF;
  att:=jsonb_populate_record(NULL::public.hr_attendance,rowdata);
  IF att.created_at IS NULL OR att.updated_at IS NULL OR att.updated_at<att.created_at OR (att.status IN ('Ausente','Permiso','Vacaciones') AND (att.check_in IS NOT NULL OR att.check_out IS NOT NULL)) THEN RAISE EXCEPTION 'Invalid attendance timestamp or status';END IF;
  IF expected IS NULL THEN
   IF EXISTS(SELECT 1 FROM public.hr_attendance a WHERE a.id=att.id OR (a.employee_id,a.attendance_date)=(att.employee_id,att.attendance_date)) THEN RAISE EXCEPTION 'Attendance revision conflict' USING ERRCODE='40001';END IF;
   INSERT INTO public.hr_attendance SELECT (att).*;
  ELSE
   UPDATE public.hr_attendance a SET status=att.status,check_in=att.check_in,check_out=att.check_out,notes=att.notes,updated_at=att.updated_at
   WHERE a.id=att.id AND a.employee_id=att.employee_id AND a.attendance_date=att.attendance_date AND a.updated_at=expected AND a.created_at=att.created_at AND att.updated_at>expected;
   IF NOT FOUND THEN RAISE EXCEPTION 'Attendance revision conflict' USING ERRCODE='40001';END IF;
  END IF;
 ELSIF mode='leave.create' THEN
  keys:=array['id','employee_id','request_type','start_date','end_date','days','reason','status','requested_at','reviewed_at'];
  IF expected IS NOT NULL OR NOT(rowdata?&keys) OR (rowdata-keys)<>'{}' THEN RAISE EXCEPTION 'Invalid leave request';END IF;
  lv:=jsonb_populate_record(NULL::public.hr_leave_requests,rowdata);
  IF lv.status IS DISTINCT FROM 'Pendiente' OR lv.reviewed_at IS NOT NULL OR lv.requested_at IS NULL OR lv.days IS DISTINCT FROM lv.end_date-lv.start_date+1 THEN RAISE EXCEPTION 'Invalid leave dates or state';END IF;
  IF EXISTS(SELECT 1 FROM public.hr_leave_requests l WHERE l.employee_id=lv.employee_id AND l.status<>'Rechazado' AND lv.start_date<=l.end_date AND lv.end_date>=l.start_date) THEN RAISE EXCEPTION 'Overlapping leave request';END IF;
  INSERT INTO public.hr_leave_requests SELECT (lv).*;
 ELSIF mode='leave.review' THEN
  keys:=array['id','status','reviewed_at'];
  IF expected IS NOT NULL OR NOT(rowdata?&keys) OR (rowdata-keys)<>'{}' OR rowdata->>'status' NOT IN ('Aprobado','Rechazado') OR NOT coalesce(pg_input_is_valid(rowdata->>'reviewed_at','timestamptz'),false) THEN RAISE EXCEPTION 'Invalid leave review';END IF;
  SELECT * INTO previous_leave FROM public.hr_leave_requests l WHERE l.id=rowdata->>'id' FOR UPDATE;
  IF NOT FOUND OR previous_leave.status<>'Pendiente' OR previous_leave.reviewed_at IS NOT NULL OR (rowdata->>'reviewed_at')::timestamptz<previous_leave.requested_at THEN RAISE EXCEPTION 'Leave no longer pending' USING ERRCODE='40001';END IF;
  IF rowdata->>'status'='Aprobado' AND EXISTS(SELECT 1 FROM public.hr_leave_requests l WHERE l.id<>previous_leave.id AND l.employee_id=previous_leave.employee_id AND l.status='Aprobado' AND previous_leave.start_date<=l.end_date AND previous_leave.end_date>=l.start_date) THEN RAISE EXCEPTION 'Overlapping approved leave';END IF;
  UPDATE public.hr_leave_requests l SET status=rowdata->>'status',reviewed_at=(rowdata->>'reviewed_at')::timestamptz WHERE l.id=previous_leave.id;
 ELSE RAISE EXCEPTION 'Unsupported HR action';END IF;
END $$;
-- The existing directory RPC is reused, with deterministic ID/time only
-- inside a transaction-bound signed branch command. Pending branches keep
-- zero stock, and the current principal's inventory never moves.
CREATE FUNCTION sync_transport_candidate.branch_clock() RETURNS timestamptz
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT coalesce((SELECT event_time FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid() AND command_kind='branch.save'),clock_timestamp())
$$;
CREATE FUNCTION sync_transport_candidate.branch_id() RETURNS uuid
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT coalesce((SELECT operation_id FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid() AND command_kind='branch.save'),gen_random_uuid())
$$;
DO $candidate$
DECLARE original text:=pg_get_functiondef('public.farmi_branch_directory_save(uuid,text,text,text)'::regprocedure);
BEGIN
 IF position('insert into private.farmi_branch_directory(name,code,location,updated_by)' in original)=0 OR position('values(branch_name,branch_code,branch_location,auth.uid())' in original)=0 OR position('Cannot modify principal code' in original)=0 OR cardinality(string_to_array(original,'clock_timestamp()'))<>2 THEN RAISE EXCEPTION 'Branch directory validator changed';END IF;
 EXECUTE replace(replace(replace(original,'insert into private.farmi_branch_directory(name,code,location,updated_by)','insert into private.farmi_branch_directory(id,name,code,location,created_at,updated_at,updated_by)'),'values(branch_name,branch_code,branch_location,auth.uid())','values(sync_transport_candidate.branch_id(),branch_name,branch_code,branch_location,clock_timestamp(),clock_timestamp(),auth.uid())'),'clock_timestamp()','sync_transport_candidate.branch_clock()');
END $candidate$;
CREATE FUNCTION sync_transport_candidate.branch_write(p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE branch_id_value uuid;current_branch private.farmi_branch_directory%rowtype;input jsonb:=p_payload->'input';expected jsonb:=p_payload->'expected';stamp timestamptz;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Branch administrator required' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR NOT(p_payload?&array['id','input','expected','occurredAt']) OR (p_payload-array['id','input','expected','occurredAt'])<>'{}' OR jsonb_typeof(input) IS DISTINCT FROM 'object' OR NOT(input?&array['name','code','location']) OR (input-array['name','code','location'])<>'{}' OR NOT coalesce(pg_input_is_valid(p_payload->>'occurredAt','timestamptz'),false) THEN RAISE EXCEPTION 'Invalid branch command';END IF;
 branch_id_value:=(p_payload->>'id')::uuid;stamp:=(p_payload->>'occurredAt')::timestamptz;
 IF stamp>clock_timestamp()+interval '5 minutes' THEN RAISE EXCEPTION 'Branch timestamp invalid';END IF;
 IF branch_id_value IS NULL THEN
  IF expected IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Branch revision required';END IF;
 ELSE
  SELECT * INTO current_branch FROM private.farmi_branch_directory b WHERE b.id=branch_id_value FOR UPDATE;
  IF NOT FOUND OR expected IS DISTINCT FROM jsonb_build_object('name',current_branch.name,'code',current_branch.code,'location',current_branch.location) THEN RAISE EXCEPTION 'Branch revision conflict' USING ERRCODE='40001';END IF;
 END IF;
 UPDATE sync_gate_candidate.replay_context SET command_kind='branch.save',event_time=stamp WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Trusted branch context required';END IF;
 PERFORM public.farmi_branch_directory_save(branch_id_value,input->>'name',input->>'code',input->>'location');
END $$;
-- Only this candidate's private, transaction-bound loss replay can supply
-- the original clock. Normal RPC calls still use the live server clock.
CREATE FUNCTION sync_transport_candidate.loss_clock() RETURNS timestamptz
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT coalesce((SELECT event_time FROM sync_gate_candidate.replay_context x
 WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.actor=auth.uid()
 AND x.command_kind='inventory.loss' AND x.event_time IS NOT NULL),clock_timestamp())
$$;
DO $candidate$
DECLARE original text:=pg_get_functiondef('private.farmi_inventory_loss_patch(jsonb,jsonb,jsonb)'::regprocedure);
BEGIN
 IF cardinality(string_to_array(original,'clock_timestamp()'))<>4
 OR position('Administrator required for inventory loss' in original)=0
 OR position('Invalid loss date; refresh' in original)=0
 OR position('Product is not within upcoming expiry window' in original)=0 THEN RAISE EXCEPTION 'Loss validation baseline changed';END IF;
 EXECUTE replace(original,'clock_timestamp()','sync_transport_candidate.loss_clock()');
END $candidate$;
-- Validate the actual UI return patch in addition to the existing ERP
-- return/tax/cash/FEFO validators. In particular, the lot being returned
-- must have been sold on the original invoice, not merely be a valid lot.
-- FEFO validation uses the authoritative movement date, not the receiver's
-- current day. At initial journal admission the date must be near the
-- trusted local/server clock. Historic dates are accepted only in a
-- transaction-bound replay created by the authenticated protocol.
CREATE FUNCTION sync_transport_candidate.fefo_clock() RETURNS timestamptz
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT coalesce((SELECT event_time FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.actor=auth.uid() AND x.command_kind IN ('document.commit','inventory.transfer') AND x.event_time IS NOT NULL),clock_timestamp())
$$;
DO $candidate$
DECLARE original text:=pg_get_functiondef('private.farmi_validate_fefo(jsonb,jsonb,jsonb)'::regprocedure);
BEGIN
 IF cardinality(string_to_array(original,'clock_timestamp()'))<>2 OR position('FEFO requires earliest eligible lot' in original)=0 OR position('Expired lots cannot be sold or reserved' in original)=0 THEN RAISE EXCEPTION 'FEFO validation baseline changed';END IF;
 EXECUTE replace(original,'clock_timestamp()','sync_transport_candidate.fefo_clock()');
END $candidate$;
CREATE FUNCTION sync_transport_candidate.set_fefo_event(p_kind text,p_shared jsonb,p_patch jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE old_moves jsonb:=coalesce(p_shared->'lotKardex','[]');new_moves jsonb:=p_patch->'lotKardex';first_time timestamptz;last_time timestamptz; replay boolean;
BEGIN
 IF NOT(p_patch?'lotKardex') THEN RETURN;END IF;
 IF jsonb_typeof(new_moves) IS DISTINCT FROM 'array' OR jsonb_array_length(new_moves)<jsonb_array_length(old_moves) OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(old_moves)-1)i WHERE old_moves->i IS DISTINCT FROM new_moves->i) THEN RAISE EXCEPTION 'Invalid FEFO journal history';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(new_moves) WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(old_moves) AND x->>'type' IN ('Venta','Reserva') AND (jsonb_typeof(x->'date') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(x->>'date','timestamptz'))) THEN RAISE EXCEPTION 'Invalid FEFO event time';END IF;
 SELECT min((x->>'date')::timestamptz),max((x->>'date')::timestamptz) INTO first_time,last_time FROM jsonb_array_elements(new_moves) WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(old_moves) AND x->>'type' IN ('Venta','Reserva');
 IF first_time IS NULL THEN RETURN;END IF;
 SELECT is_replay INTO STRICT replay FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
 IF last_time>clock_timestamp()+interval '5 seconds' OR last_time-first_time>interval '5 minutes' OR (last_time AT TIME ZONE 'UTC')::date<>(first_time AT TIME ZONE 'UTC')::date OR (NOT replay AND first_time<clock_timestamp()-interval '5 minutes') OR EXISTS(SELECT 1 FROM jsonb_array_elements(new_moves) WITH ORDINALITY m(x,i) JOIN jsonb_array_elements(coalesce(p_shared->'inventoryLots','[]')) l ON l->>'id'=x->>'lotId' WHERE i>jsonb_array_length(old_moves) AND x->>'type' IN ('Venta','Reserva') AND (x->>'date')::timestamptz<(l->>'receivedAt')::timestamptz) THEN RAISE EXCEPTION 'Invalid FEFO event time or original lot date';END IF;
 UPDATE sync_gate_candidate.replay_context SET event_time=first_time,command_kind=p_kind WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.fefo_clock(),sync_transport_candidate.set_fefo_event(text,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_transport_candidate.validate_return_patch(p_shared jsonb,p_own jsonb,p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE patch jsonb:=p_payload->'patch'; changed jsonb:=p_payload->'changedProducts'; history jsonb:=coalesce(p_own->'saleAdjustments','[]'); new_adj jsonb; original jsonb; active jsonb:=coalesce(p_shared->'fefoProductIds','[]'); lots jsonb:=coalesce(p_shared->'inventoryLots','[]'); old_ledger jsonb:=coalesce(p_shared->'lotKardex','[]'); new_ledger jsonb; added_ledger jsonb; products jsonb:=private.farmi_expand_inventory_images(p_shared)->'products'; line jsonb; p jsonb; allocation jsonb; l jsonb; occurred timestamptz;
BEGIN
 IF NOT(p_payload?&array['patch','changedProducts']) OR (p_payload-array['patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(changed) IS DISTINCT FROM 'array' OR NOT(patch?'saleAdjustments') OR (patch-array['saleAdjustments','inventoryMovements','inventoryLots','lotKardex','receivables','cashMovements'])<>'{}'::jsonb OR jsonb_typeof(patch->'saleAdjustments') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid synchronized return patch';END IF;
 IF jsonb_array_length(patch->'saleAdjustments')<>jsonb_array_length(history)+1 OR EXISTS(SELECT 1 FROM jsonb_array_elements(history) o WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(patch->'saleAdjustments') n WHERE n=o)) OR (SELECT count(*) FROM jsonb_array_elements(patch->'saleAdjustments') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(history) o WHERE o->'id'=n->'id'))<>1 THEN RAISE EXCEPTION 'Return must append one adjustment';END IF;
 SELECT n INTO STRICT new_adj FROM jsonb_array_elements(patch->'saleAdjustments') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(history) o WHERE o->'id'=n->'id');
 SELECT s INTO original FROM jsonb_array_elements(coalesce(p_own->'sales','[]')) s WHERE s->'id'=new_adj->'saleId';
 IF original IS NULL OR original?'fiscalAuthorization' OR nullif(btrim(p_own#>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR original->>'invoiceNumber' IS DISTINCT FROM new_adj->>'invoiceNumber' OR original->>'payment' IS DISTINCT FROM new_adj->>'paymentMethod' OR jsonb_typeof(new_adj->'date') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(new_adj->>'date','timestamptz') THEN RAISE EXCEPTION 'Return original invoice, date or fiscal status invalid';END IF;
 occurred:=(new_adj->>'date')::timestamptz;
 IF occurred<(original->>'date')::timestamptz OR occurred>clock_timestamp()+interval '5 seconds' OR jsonb_typeof(new_adj->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(new_adj->'items')=0 THEN RAISE EXCEPTION 'Invalid return timestamp or lines';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(changed) n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'stock'=n-'stock')) OR (SELECT count(DISTINCT n->>'id') FROM jsonb_array_elements(changed)n)<>jsonb_array_length(changed) THEN RAISE EXCEPTION 'Return cannot change catalog metadata';END IF;
 FOR line IN SELECT value FROM jsonb_array_elements(new_adj->'items') LOOP
  IF jsonb_typeof(line->'returnToStock') IS DISTINCT FROM 'boolean' OR jsonb_typeof(line->'quantity') IS DISTINCT FROM 'number' OR (line->>'quantity')::numeric<=0 OR (line->>'quantity')::numeric<>trunc((line->>'quantity')::numeric) OR jsonb_typeof(coalesce(line->'baseUnitsPerSale','1')) IS DISTINCT FROM 'number' OR coalesce((line->>'baseUnitsPerSale')::numeric,1)<=0 OR coalesce((line->>'baseUnitsPerSale')::numeric,1)<>trunc(coalesce((line->>'baseUnitsPerSale')::numeric,1)) THEN RAISE EXCEPTION 'Invalid return line';END IF;
  SELECT o INTO p FROM jsonb_array_elements(products) o WHERE o->'id'=line->'productId';
  IF line->'returnToStock'='true'::jsonb AND (p IS NULL OR nullif(p->>'archivedAt','') IS NOT NULL) THEN RAISE EXCEPTION 'Return product unavailable';END IF;
  IF line->'returnToStock'='true'::jsonb AND active@>jsonb_build_array(line->'productId') THEN
   IF jsonb_typeof(line->'lotAllocations') IS DISTINCT FROM 'array' OR jsonb_array_length(line->'lotAllocations')=0 THEN RAISE EXCEPTION 'Return requires original lot allocation';END IF;
   FOR allocation IN SELECT value FROM jsonb_array_elements(line->'lotAllocations') LOOP
    SELECT x INTO l FROM jsonb_array_elements(lots) x WHERE x->>'id'=allocation->>'lotId' AND x->'productId'=line->'productId';
    IF l IS NULL OR jsonb_typeof(allocation->'quantity') IS DISTINCT FROM 'number' OR (allocation->>'quantity')::numeric<=0 OR (allocation->>'quantity')::numeric<>trunc((allocation->>'quantity')::numeric) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(original->'lotAllocations','[]')) s WHERE s->>'lotId'=allocation->>'lotId' AND s-'quantity'=allocation-'quantity') OR l->'lotCode' IS DISTINCT FROM allocation->'lotCode' OR l->'expiry' IS DISTINCT FROM allocation->'expiry' OR l->'unitCost' IS DISTINCT FROM allocation->'unitCost' THEN RAISE EXCEPTION 'Return lot not on original invoice';END IF;
   END LOOP;
   IF (SELECT sum((a->>'quantity')::numeric) FROM jsonb_array_elements(line->'lotAllocations') a) IS DISTINCT FROM (line->>'quantity')::numeric*coalesce((line->>'baseUnitsPerSale')::numeric,1) THEN RAISE EXCEPTION 'Return lot quantities do not reconcile';END IF;
  ELSIF coalesce(line->'lotAllocations','[]')<>'[]'::jsonb OR (line->'returnToStock'='true'::jsonb AND EXISTS(SELECT 1 FROM jsonb_array_elements(lots) x WHERE x->'productId'=line->'productId')) THEN RAISE EXCEPTION 'Unexpected or unactivated lot return';END IF;
 END LOOP;
 IF EXISTS(
  WITH sold AS (SELECT a->>'lotId' id,sum((a->>'quantity')::numeric) qty FROM jsonb_array_elements(coalesce(original->'lotAllocations','[]')) a GROUP BY 1),
  returned AS (SELECT a->>'lotId' id,sum((a->>'quantity')::numeric) qty FROM jsonb_array_elements(patch->'saleAdjustments') r CROSS JOIN LATERAL jsonb_array_elements(r->'items') z CROSS JOIN LATERAL jsonb_array_elements(coalesce(z->'lotAllocations','[]')) a WHERE r->'saleId'=new_adj->'saleId' GROUP BY 1)
  SELECT 1 FROM returned r LEFT JOIN sold s USING(id) WHERE s.qty IS NULL OR r.qty>s.qty
 ) THEN RAISE EXCEPTION 'Return exceeds original lot allocation';END IF;
 IF EXISTS(
  WITH expected AS (SELECT z->>'productId' id,sum((z->>'quantity')::numeric*coalesce((z->>'baseUnitsPerSale')::numeric,1)) q FROM jsonb_array_elements(new_adj->'items') z WHERE z->'returnToStock'='true'::jsonb GROUP BY 1),
  actual AS (SELECT n->>'id' id,(n->>'stock')::numeric-(o->>'stock')::numeric q FROM jsonb_array_elements(changed)n JOIN jsonb_array_elements(products)o ON o->'id'=n->'id')
  SELECT 1 FROM expected e FULL JOIN actual a USING(id) WHERE e.q IS DISTINCT FROM a.q
 ) THEN RAISE EXCEPTION 'Return stock delta mismatch';END IF;
 new_ledger:=coalesce(patch->'lotKardex',old_ledger);
 IF jsonb_typeof(new_ledger) IS DISTINCT FROM 'array' OR jsonb_array_length(new_ledger)<jsonb_array_length(old_ledger) OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(old_ledger)-1) i WHERE old_ledger->i IS DISTINCT FROM new_ledger->i) THEN RAISE EXCEPTION 'Return lot ledger cannot edit history';END IF;
 SELECT coalesce(jsonb_agg(x ORDER BY i),'[]') INTO added_ledger FROM jsonb_array_elements(new_ledger) WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(old_ledger);
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(added_ledger) m WHERE m->>'type' IS DISTINCT FROM 'Devolución' OR m->>'reference' IS DISTINCT FROM original->>'invoiceNumber') OR (jsonb_array_length(added_ledger)>0 AND NOT(patch?'inventoryLots')) OR (jsonb_array_length(added_ledger)=0 AND patch?'inventoryLots' AND patch->'inventoryLots' IS DISTINCT FROM lots) THEN RAISE EXCEPTION 'Unexpected return lot movement';END IF;
 IF EXISTS(
  WITH expected AS (SELECT a->>'lotId' id,sum((a->>'quantity')::numeric) q FROM jsonb_array_elements(new_adj->'items') z CROSS JOIN LATERAL jsonb_array_elements(coalesce(z->'lotAllocations','[]')) a GROUP BY 1),
  actual AS (SELECT m->>'lotId' id,sum((m->>'quantity')::numeric) q FROM jsonb_array_elements(added_ledger)m GROUP BY 1)
  SELECT 1 FROM expected e FULL JOIN actual a USING(id) WHERE e.q IS DISTINCT FROM a.q
 ) THEN RAISE EXCEPTION 'Return lot movements do not match allocation';END IF;
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.validate_return_patch(jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Deterministic business clock for the existing cross-workspace RPCs. The
-- source revision is checked under the original shared inventory mutex at
-- admission; on replay the signed global pre-digest binds both workspaces,
-- whose database-generated revision timestamps may legitimately differ.
CREATE FUNCTION sync_transport_candidate.company_clock() RETURNS timestamptz
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT coalesce((SELECT event_time FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.actor=auth.uid() AND x.command_kind='company.settlement' AND x.event_time IS NOT NULL),clock_timestamp())
$$;
DO $candidate$
DECLARE sig text;original text;fn text;
BEGIN
 FOREACH sig IN ARRAY ARRAY[
  'public.farmi_company_collect(uuid,uuid,bigint,text,timestamptz,numeric,text)',
  'public.farmi_company_pay_supplier(uuid,uuid,bigint,text,text,timestamptz,numeric,text)',
  'public.farmi_company_refund(uuid,uuid,bigint,text,timestamptz,numeric,text)',
  'public.farmi_company_collect_cash(uuid,uuid,bigint,text,timestamptz,timestamptz,numeric,text)'
 ] LOOP
  original:=pg_get_functiondef(sig::regprocedure);
  IF cardinality(string_to_array(original,'clock_timestamp()'))<>2 OR position('farmi_company_collection_receipts' in original)=0 OR position('stamp:=clock_timestamp()' in original)=0 THEN RAISE EXCEPTION 'Company settlement validation baseline changed';END IF;
  EXECUTE replace(original,'clock_timestamp()','sync_transport_candidate.company_clock()');
 END LOOP;
 -- Keep the legacy daily-opening behavior outside a configured synchronized
 -- profile. In an active profile, the new user-specific cash shift controls
 -- a cash collection, including a second shift on the same day.
 original:=pg_get_functiondef('private.farmi_require_open_collection_cash(jsonb,date)'::regprocedure);
 IF position('Confirmed receiving cash opening required' in original)=0 OR cardinality(string_to_array(original,E'\nbegin\n'))<>2 THEN RAISE EXCEPTION 'Company cash opening validation baseline changed';END IF;
 fn:=replace(original,E'\nbegin\n',E'\nbegin\n if exists(select 1 from sync_gate_candidate.control where singleton and enabled) and exists(select 1 from private.farmi_cash_shift_control where singleton and enabled) then\n  if not exists(select 1 from private.farmi_cash_shifts s where s.owner_id=auth.uid() and s.closed_at is null and s.opened_at<=sync_transport_candidate.company_clock()) or p_day is distinct from (sync_transport_candidate.company_clock() at time zone ''America/Tegucigalpa'')::date then raise exception ''Receiving cash shift required'' using errcode=''55000'';end if;\n  return;\n end if;\n');
 EXECUTE fn;
END $candidate$;
CREATE FUNCTION sync_transport_candidate.company_settlement(p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE ctx sync_gate_candidate.replay_context%rowtype; owner uuid; owner_rev timestamptz; collector_rev timestamptz; happened timestamptz; mode text; req uuid; account bigint; amount numeric; result jsonb;
BEGIN
 IF NOT(p_payload?&array['mode','requestId','ownerId','accountId','invoice','ownerRevision','cashRevision','supplier','amount','reference','occurredAt']) OR (p_payload-array['mode','requestId','ownerId','accountId','invoice','ownerRevision','cashRevision','supplier','amount','reference','occurredAt'])<>'{}'::jsonb OR jsonb_typeof(p_payload->'accountId') IS DISTINCT FROM 'number' OR jsonb_typeof(p_payload->'amount') IS DISTINCT FROM 'number' OR jsonb_typeof(p_payload->'invoice') IS DISTINCT FROM 'string' OR jsonb_typeof(p_payload->'reference') IS DISTINCT FROM 'string' OR jsonb_typeof(p_payload->'ownerRevision') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(p_payload->>'ownerRevision','timestamptz') OR jsonb_typeof(p_payload->'occurredAt') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(p_payload->>'occurredAt','timestamptz') THEN RAISE EXCEPTION 'Invalid company settlement command';END IF;
 mode:=p_payload->>'mode';owner:=(p_payload->>'ownerId')::uuid;req:=(p_payload->>'requestId')::uuid;account:=(p_payload->>'accountId')::bigint;amount:=(p_payload->>'amount')::numeric;happened:=(p_payload->>'occurredAt')::timestamptz;
 SELECT * INTO STRICT ctx FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.actor=auth.uid();
 IF req IS NULL OR req IS DISTINCT FROM ctx.operation_id OR owner IS NULL OR owner=auth.uid() OR coalesce(mode,'') NOT IN ('collection','supplier_payment','refund','cash_collection') OR happened>clock_timestamp()+interval '5 seconds' OR (NOT ctx.is_replay AND happened<clock_timestamp()-interval '5 minutes') THEN RAISE EXCEPTION 'Company settlement request, authority or event time mismatch';END IF;
 IF (mode='supplier_payment' AND jsonb_typeof(p_payload->'supplier') IS DISTINCT FROM 'string') OR (mode<>'supplier_payment' AND p_payload->'supplier'<>'null') OR (mode='cash_collection' AND (jsonb_typeof(p_payload->'cashRevision') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(p_payload->>'cashRevision','timestamptz'))) OR (mode<>'cash_collection' AND p_payload->'cashRevision'<>'null') THEN RAISE EXCEPTION 'Unexpected settlement scope';END IF;
 SELECT updated_at INTO STRICT owner_rev FROM public.erp_state WHERE user_id=owner FOR UPDATE;
 IF NOT ctx.is_replay AND owner_rev IS DISTINCT FROM (p_payload->>'ownerRevision')::timestamptz THEN RAISE EXCEPTION 'Owner revision conflict' USING ERRCODE='40001';END IF;
 IF mode='cash_collection' THEN
  SELECT updated_at INTO STRICT collector_rev FROM public.erp_state WHERE user_id=auth.uid() FOR UPDATE;
  IF NOT ctx.is_replay AND collector_rev IS DISTINCT FROM (p_payload->>'cashRevision')::timestamptz THEN RAISE EXCEPTION 'Receiving cash revision conflict' USING ERRCODE='40001';END IF;
  IF NOT EXISTS(SELECT 1 FROM private.farmi_cash_shifts s WHERE s.owner_id=auth.uid() AND s.closed_at IS NULL AND s.opened_at<=happened) THEN RAISE EXCEPTION 'Receiving cash shift required';END IF;
 END IF;
 UPDATE sync_gate_candidate.replay_context SET command_kind='company.settlement',event_time=happened WHERE backend=ctx.backend AND tx=ctx.tx;
 IF mode='collection' THEN result:=public.farmi_company_collect(req,owner,account,p_payload->>'invoice',owner_rev,amount,p_payload->>'reference');
 ELSIF mode='supplier_payment' THEN result:=public.farmi_company_pay_supplier(req,owner,account,p_payload->>'invoice',p_payload->>'supplier',owner_rev,amount,p_payload->>'reference');
 ELSIF mode='refund' THEN result:=public.farmi_company_refund(req,owner,account,p_payload->>'invoice',owner_rev,amount,p_payload->>'reference');
 ELSE result:=public.farmi_company_collect_cash(req,owner,account,p_payload->>'invoice',owner_rev,collector_rev,amount,p_payload->>'reference');END IF;
 IF result->>'requestId' IS DISTINCT FROM req::text OR result->>'ownerId' IS DISTINCT FROM owner::text OR result->'accountId' IS DISTINCT FROM to_jsonb(account) OR result->'amount' IS DISTINCT FROM to_jsonb(amount) THEN RAISE EXCEPTION 'Company settlement receipt mismatch';END IF;
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.company_clock(),sync_transport_candidate.company_settlement(jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Catalog fraction expiry uses the same transaction-bound event-time rule
-- as FEFO. Outside candidate dispatch the original live clock is unchanged.
CREATE FUNCTION sync_transport_candidate.fraction_clock() RETURNS timestamptz
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT coalesce((SELECT event_time FROM sync_gate_candidate.replay_context x WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.actor=auth.uid() AND x.command_kind='catalog.fraction' AND x.event_time IS NOT NULL),clock_timestamp())
$$;
DO $candidate$
DECLARE original text:=pg_get_functiondef('private.farmi_validate_fraction(jsonb,jsonb)'::regprocedure);
BEGIN
 IF cardinality(string_to_array(original,'clock_timestamp()'))<>2 OR position('Expired product cannot be fractioned' in original)=0 THEN RAISE EXCEPTION 'Fraction validation baseline changed';END IF;
 EXECUTE replace(original,'clock_timestamp()','sync_transport_candidate.fraction_clock()');
END $candidate$;
REVOKE ALL ON FUNCTION sync_transport_candidate.fraction_clock() FROM PUBLIC,anon,authenticated,service_role;

-- Cash edits use Farmi's existing immutable reversal + replacement pair.
-- The original cash trigger posts the two new rows to the current shift.
CREATE FUNCTION sync_transport_candidate.finance_patch(p_own jsonb,p_inventory uuid,p_revision timestamptz,p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE patch jsonb:=p_payload->'patch';field text;old_rows jsonb;new_rows jsonb;added jsonb;item jsonb;original jsonb;reversal jsonb;replacement jsonb;correction_id jsonb;shift private.farmi_cash_shifts%rowtype;item_date timestamptz;
BEGIN
 IF NOT(p_payload?'patch') OR (p_payload-'patch')<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR patch='{}'::jsonb OR (patch-array['expenses','cashMovements','cashOpenings','cashClosures','paymentTransactions','receivables','payables'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Invalid finance patch';END IF;
 PERFORM private.farmi_cash_shift_lock(auth.uid());
 SELECT * INTO shift FROM private.farmi_cash_shifts WHERE owner_id=auth.uid() AND closed_at IS NULL;
 FOREACH field IN ARRAY ARRAY['cashMovements','expenses'] LOOP
  IF NOT(patch?field) THEN CONTINUE;END IF;
  old_rows:=coalesce(p_own->field,'[]');new_rows:=patch->field;
  IF jsonb_typeof(new_rows) IS DISTINCT FROM 'array' OR EXISTS(SELECT 1 FROM jsonb_array_elements(old_rows)o WHERE NOT new_rows@>jsonb_build_array(o)) THEN RAISE EXCEPTION 'Cash history is immutable; use a reversal and replacement';END IF;
  SELECT coalesce(jsonb_agg(n),'[]') INTO added FROM jsonb_array_elements(new_rows)n WHERE NOT old_rows@>jsonb_build_array(n);
  FOR item IN SELECT value FROM jsonb_array_elements(added) LOOP
   IF item?|array['companyCashRequestId','refundAdjustmentId','refundReference'] THEN RAISE EXCEPTION 'Company or refund cash movements require dedicated workflow';END IF;
   IF (field='cashMovements' AND item->>'category' IS DISTINCT FROM 'Banco') OR (field='expenses' AND coalesce(item->>'paymentMethod','Efectivo')='Efectivo') THEN
    IF NOT pg_input_is_valid(item->>'date','timestamptz') THEN RAISE EXCEPTION 'Invalid cash movement date';END IF;
    item_date:=(item->>'date')::timestamptz;
    IF shift.id IS NULL OR item_date<shift.opened_at OR item_date>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Cash movement requires current open shift';END IF;
   END IF;
   IF item?|array['cashCorrectionKind','cashCorrectionOf'] AND (field<>'cashMovements' OR jsonb_typeof(item->'cashCorrectionOf') IS DISTINCT FROM 'number' OR coalesce(item->>'cashCorrectionKind','') NOT IN ('reversal','replacement')) THEN RAISE EXCEPTION 'Invalid cash correction markers';END IF;
  END LOOP;
  IF field='cashMovements' THEN
   FOR correction_id IN SELECT DISTINCT n->'cashCorrectionOf' FROM jsonb_array_elements(added)n WHERE n?'cashCorrectionOf' LOOP
    SELECT o INTO original FROM jsonb_array_elements(old_rows)o WHERE o->'id'=correction_id;
    IF original IS NULL OR original?|array['companyCashRequestId','refundAdjustmentId','refundReference'] OR coalesce(original->>'cashCorrectionKind','')='reversal' OR EXISTS(SELECT 1 FROM jsonb_array_elements(old_rows)o WHERE o->'cashCorrectionOf'=correction_id) OR (SELECT count(*) FROM jsonb_array_elements(added)n WHERE n->'cashCorrectionOf'=correction_id)<>2 THEN RAISE EXCEPTION 'Cash correction original or count invalid';END IF;
    SELECT n INTO reversal FROM jsonb_array_elements(added)n WHERE n->'cashCorrectionOf'=correction_id AND n->>'cashCorrectionKind'='reversal';
    SELECT n INTO replacement FROM jsonb_array_elements(added)n WHERE n->'cashCorrectionOf'=correction_id AND n->>'cashCorrectionKind'='replacement';
    IF reversal IS NULL OR replacement IS NULL OR reversal->'amount' IS DISTINCT FROM original->'amount' OR reversal->'category' IS DISTINCT FROM original->'category' OR reversal->>'type' IS DISTINCT FROM (CASE WHEN original->>'type'='Entrada' THEN 'Salida' ELSE 'Entrada' END) OR private.farmi_cash_day(original->>'date') IS DISTINCT FROM private.farmi_cash_day(reversal->>'date') OR private.farmi_cash_day(reversal->>'date') IS DISTINCT FROM private.farmi_cash_day(replacement->>'date') THEN RAISE EXCEPTION 'Cash correction reversal does not match original';END IF;
    IF original->>'category' IS DISTINCT FROM 'Banco' AND (shift.id IS NULL OR NOT EXISTS(SELECT 1 FROM private.farmi_cash_shift_entries e WHERE e.shift_id=shift.id AND e.kind='cash_movement' AND e.source_id=original->>'id') OR EXISTS(SELECT 1 FROM private.farmi_cash_shift_entries e JOIN private.farmi_cash_shifts s ON s.id=e.shift_id WHERE s.owner_id=auth.uid() AND e.kind='cash_movement' AND e.source_id=original->>'id' AND e.shift_id<>shift.id)) THEN RAISE EXCEPTION 'Cash correction belongs to a closed or different shift';END IF;
   END LOOP;
  END IF;
 END LOOP;
 IF patch?'paymentTransactions' THEN
  IF jsonb_typeof(patch->'paymentTransactions') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid settlement history';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(patch->'paymentTransactions') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(p_own->'paymentTransactions','[]')) o WHERE o->'id'=n->'id') AND n->>'type' IN ('Cobro','Pago proveedor') AND n->>'paymentMethod'='Efectivo' AND (shift.id IS NULL OR NOT pg_input_is_valid(n->>'date','timestamptz') OR (n->>'date')::timestamptz<shift.opened_at OR (n->>'date')::timestamptz>clock_timestamp()+interval '5 seconds')) THEN RAISE EXCEPTION 'Cash settlement requires current shift';END IF;
 END IF;
 PERFORM public.farmi_shared_inventory_commit(p_inventory,p_revision,patch);
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.finance_patch(jsonb,uuid,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- Bounded immutable transport staging. The signed journal carries the
-- exact manifest, not a partial commercial command. Only a closed set of
-- existing validators may consume complete staged bytes. Staging never
-- changes inventory, accounts, permissions, or commercial history.
CREATE TABLE sync_transport_candidate.payload_manifests(
 operation_id uuid PRIMARY KEY,actor uuid NOT NULL,kind text NOT NULL,manifest jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE sync_transport_candidate.payload_chunks(
 operation_id uuid NOT NULL REFERENCES sync_transport_candidate.payload_manifests(operation_id) ON DELETE RESTRICT,chunk_index integer NOT NULL,content bytea NOT NULL,PRIMARY KEY(operation_id,chunk_index),CHECK(chunk_index>=0),CHECK(octet_length(content) BETWEEN 1 AND 196608)
);
ALTER TABLE sync_transport_candidate.payload_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_transport_candidate.payload_chunks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_transport_candidate.payload_manifests,sync_transport_candidate.payload_chunks FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_transport_candidate.staged_kind(p_kind text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(p_kind IN ('catalog.batch','catalog.save','pos.product.edit','pos.sale','purchase.receive','workspace.records','workspace.personal','document.commit','inventory.maintenance','inventory.transfer','inventory.lots','inventory.loss','finance.patch','settlement.record','supplier.return','sale.return','customer.create'),false)
$$;
CREATE FUNCTION sync_transport_candidate.valid_manifest(m jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE n bigint;c integer;
BEGIN
 IF jsonb_typeof(m) IS DISTINCT FROM 'object' OR NOT(m?&array['sha256','bytes','chunks']) OR (m-array['sha256','bytes','chunks'])<>'{}' OR coalesce(m->>'sha256','')!~'^[0-9a-f]{64}$' OR jsonb_typeof(m->'bytes') IS DISTINCT FROM 'number' OR jsonb_typeof(m->'chunks') IS DISTINCT FROM 'number' OR NOT pg_input_is_valid(m->>'bytes','bigint') OR NOT pg_input_is_valid(m->>'chunks','integer') THEN RETURN false;END IF;
 n:=(m->>'bytes')::bigint;c:=(m->>'chunks')::integer;RETURN n BETWEEN 1 AND 67108864 AND c=(n+196607)/196608;
END $$;
CREATE FUNCTION sync_transport_candidate.store_payload_chunk(p_actor uuid,p_operation uuid,p_kind text,p_manifest jsonb,p_index integer,p_chunk text,p_replay boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE m sync_transport_candidate.payload_manifests%rowtype;c bytea;prior bytea;expected integer;
BEGIN
 IF p_actor IS NULL OR p_operation IS NULL OR NOT sync_transport_candidate.staged_kind(p_kind) OR NOT sync_transport_candidate.valid_manifest(p_manifest) OR p_index IS NULL OR p_index<0 OR p_index>=(p_manifest->>'chunks')::int OR p_chunk IS NULL OR length(p_chunk)>262144 OR p_chunk!~'^[A-Za-z0-9+/]+={0,2}$' THEN RAISE EXCEPTION 'Invalid staged payload chunk';END IF;
 c:=decode(p_chunk,'base64');expected:=least(196608,(p_manifest->>'bytes')::integer-p_index*196608);
 IF octet_length(c)<>expected OR replace(encode(c,'base64'),chr(10),'')<>p_chunk THEN RAISE EXCEPTION 'Invalid staged chunk encoding or length';END IF;
 -- Serialize manifest creation per operation; same actor/kind and exact
 -- content can retry but an operation id can never be reassigned.
 PERFORM pg_advisory_xact_lock(hashtextextended('farmi-stage:'||p_operation::text,0));
 SELECT * INTO m FROM sync_transport_candidate.payload_manifests WHERE operation_id=p_operation FOR UPDATE;
 IF NOT FOUND THEN
  IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=p_operation) OR EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Staged operation already exists';END IF;
  IF NOT p_replay THEN PERFORM pg_advisory_xact_lock(hashtextextended('farmi-stage-actor:'||p_actor::text,0));END IF;
  IF NOT p_replay AND (SELECT count(*) FROM sync_transport_candidate.payload_manifests x WHERE x.actor=p_actor AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.outbox o WHERE o.operation_id=x.operation_id) AND NOT EXISTS(SELECT 1 FROM sync_transport_candidate.inbox i WHERE i.operation_id=x.operation_id))>=4 THEN RAISE EXCEPTION 'Too many pending large operations';END IF;
  INSERT INTO sync_transport_candidate.payload_manifests(operation_id,actor,kind,manifest) VALUES(p_operation,p_actor,p_kind,p_manifest);
 ELSIF (m.actor,m.kind,m.manifest) IS DISTINCT FROM (p_actor,p_kind,p_manifest) THEN RAISE EXCEPTION 'Staged manifest conflict' USING ERRCODE='40001';END IF;
 SELECT content INTO prior FROM sync_transport_candidate.payload_chunks WHERE operation_id=p_operation AND chunk_index=p_index;
 IF FOUND THEN IF prior IS DISTINCT FROM c THEN RAISE EXCEPTION 'Staged chunk conflict' USING ERRCODE='40001';END IF;RETURN true;END IF;
 INSERT INTO sync_transport_candidate.payload_chunks VALUES(p_operation,p_index,c);RETURN true;
END $$;
CREATE FUNCTION sync_transport_candidate.read_payload_chunk(p_operation uuid,p_index integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('operationId',m.operation_id,'manifest',m.manifest,'index',c.chunk_index,'chunk',replace(encode(c.content,'base64'),chr(10),'')) FROM sync_transport_candidate.payload_manifests m JOIN sync_transport_candidate.payload_chunks c USING(operation_id) WHERE m.operation_id=p_operation AND c.chunk_index=p_index
$$;
CREATE FUNCTION sync_transport_candidate.resolve_payload(p_kind text,p_manifest jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE ctx sync_gate_candidate.replay_context%rowtype;m sync_transport_candidate.payload_manifests%rowtype;content bytea;pieces bigint;result jsonb;
BEGIN
 IF NOT sync_transport_candidate.staged_kind(p_kind) OR NOT sync_transport_candidate.valid_manifest(p_manifest) THEN RAISE EXCEPTION 'Invalid staged command';END IF;
 SELECT * INTO ctx FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
 IF NOT FOUND OR ctx.operation_id IS NULL THEN RAISE EXCEPTION 'Staged command requires journal context';END IF;
 SELECT * INTO m FROM sync_transport_candidate.payload_manifests WHERE operation_id=ctx.operation_id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Staged payload incomplete';END IF;
 IF (m.actor,m.kind,m.manifest) IS DISTINCT FROM (auth.uid(),p_kind,p_manifest) THEN RAISE EXCEPTION 'Staged operation conflict';END IF;
 SELECT count(*),string_agg(c.content,''::bytea ORDER BY c.chunk_index) INTO pieces,content FROM sync_transport_candidate.payload_chunks c WHERE c.operation_id=ctx.operation_id;
 IF pieces<>(p_manifest->>'chunks')::int OR octet_length(content) IS DISTINCT FROM (p_manifest->>'bytes')::int THEN RAISE EXCEPTION 'Staged payload incomplete';END IF;
 IF encode(sha256(content),'hex') IS DISTINCT FROM p_manifest->>'sha256' THEN RAISE EXCEPTION 'Staged payload hash mismatch';END IF;
 result:=convert_from(content,'UTF8')::jsonb;
 IF jsonb_typeof(result) IS DISTINCT FROM 'object' OR result?'staged' THEN RAISE EXCEPTION 'Invalid staged payload';END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.staged_kind(text),sync_transport_candidate.valid_manifest(jsonb),sync_transport_candidate.store_payload_chunk(uuid,uuid,text,jsonb,integer,text,boolean),sync_transport_candidate.read_payload_chunk(uuid,integer),sync_transport_candidate.resolve_payload(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- Preserve original historical equivalence checks and review scope. The
-- source proposal version is optimistic; the audit time is the signed event.
CREATE FUNCTION sync_transport_candidate.historical_review(p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE origin private.farmi_historical_product_links%rowtype;prior private.farmi_historical_link_reviews%rowtype;expected timestamptz;stamp timestamptz;result jsonb;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 IF NOT EXISTS(SELECT 1 FROM sync_gate_candidate.replay_context c WHERE c.backend=pg_backend_pid() AND c.tx=txid_current() AND c.actor=auth.uid()) THEN RAISE EXCEPTION 'Historical journal context required';END IF;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR NOT(p_payload?&array['source','candidate','name','unit','note','confirm','expectedReviewedAt','occurredAt']) OR (p_payload-array['source','candidate','name','unit','note','confirm','expectedReviewedAt','occurredAt'])<>'{}' OR jsonb_typeof(p_payload->'confirm') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_payload->'source') IS DISTINCT FROM 'string' OR jsonb_typeof(p_payload->'candidate') IS DISTINCT FROM 'string' OR jsonb_typeof(p_payload->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(p_payload->'unit') IS DISTINCT FROM 'string' OR jsonb_typeof(p_payload->'note') IS DISTINCT FROM 'string' OR jsonb_typeof(p_payload->'occurredAt') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(p_payload->>'occurredAt','timestamptz') OR length(p_payload->>'occurredAt')>40 THEN RAISE EXCEPTION 'Invalid historical review command';END IF;
 stamp:=(p_payload->>'occurredAt')::timestamptz;IF stamp>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid historical review time';END IF;
 IF p_payload->'expectedReviewedAt'<>'null'::jsonb THEN IF NOT pg_input_is_valid(p_payload->>'expectedReviewedAt','timestamptz') THEN RAISE EXCEPTION 'Invalid review revision';END IF;expected:=(p_payload->>'expectedReviewedAt')::timestamptz;END IF;
 LOCK TABLE private.farmi_historical_product_links IN SHARE ROW EXCLUSIVE MODE;
 SELECT * INTO origin FROM private.farmi_historical_product_links WHERE source_code=p_payload->>'source' FOR UPDATE;
 IF NOT FOUND OR origin.inventory_product_id IS NOT NULL THEN RAISE EXCEPTION 'Historical link unavailable' USING ERRCODE='40001';END IF;
 SELECT * INTO prior FROM private.farmi_historical_link_reviews WHERE source_code=origin.source_code FOR UPDATE;
 IF prior.reviewed_at IS DISTINCT FROM expected OR expected IS NOT NULL AND stamp<expected THEN RAISE EXCEPTION 'Historical review revision conflict' USING ERRCODE='40001';END IF;
 result:=public.farmi_review_historical_link(origin.source_code,p_payload->>'candidate',p_payload->>'name',p_payload->>'unit',p_payload->>'note',(p_payload->>'confirm')::boolean);
 IF result IS DISTINCT FROM jsonb_build_object('confirmed',p_payload->'confirm','source_code',origin.source_code,'candidate_id',p_payload->>'candidate') THEN RAISE EXCEPTION 'Historical review result mismatch';END IF;
 UPDATE private.farmi_historical_link_reviews SET reviewed_at=stamp WHERE source_code=origin.source_code AND reviewed_by=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Historical review not recorded';END IF;
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.historical_review(jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_transport_candidate.dispatch(p_kind text,p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; customers jsonb; movs jsonb; item jsonb; debt_field text; party_field text; debts jsonb; debt jsonb; next_debts jsonb; payments jsonb; occurred timestamptz; target_shift_id uuid; shift_row private.farmi_cash_shifts%rowtype; adjustment jsonb; original_sale jsonb; returns_history jsonb; products jsonb; product jsonb; line jsonb; movement_id jsonb; movement_index int:=0; quantity numeric; cash_refund numeric; credit_reduction numeric; patch jsonb; was_staged boolean:=false;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Actor required' USING ERRCODE='42501';END IF;
 PERFORM sync_candidate.require_actor(p_kind);
 IF p_payload?'staged' THEN IF (p_payload-'staged')<>'{}' THEN RAISE EXCEPTION 'Invalid staged wrapper';END IF;p_payload:=sync_transport_candidate.resolve_payload(p_kind,p_payload->'staged');was_staged:=true;END IF;
 IF p_kind='historical.review' THEN PERFORM sync_transport_candidate.historical_review(p_payload);RETURN;END IF;
 IF p_kind='hr.record' THEN PERFORM sync_transport_candidate.hr_write(p_payload);RETURN;END IF;
 IF p_kind='portal.register' THEN PERFORM sync_external_candidate.apply_portal_register(p_payload);RETURN;END IF;
 IF p_kind='portal.claim' THEN PERFORM sync_external_candidate.apply_portal_claim(p_payload);RETURN;END IF;
 IF p_kind='portal.email' THEN PERFORM sync_external_candidate.apply_portal_email(p_payload);RETURN;END IF;
 IF p_kind='portal.review' THEN PERFORM sync_external_candidate.write_portal_review(p_payload);RETURN;END IF;
 IF p_kind='web.policy' THEN PERFORM sync_external_candidate.write_store_policy(p_payload);RETURN;END IF;
 IF p_kind='web.payment' THEN PERFORM sync_external_candidate.write_web_payment(p_payload);RETURN;END IF;
 IF p_kind='web.zone' THEN PERFORM sync_external_candidate.write_delivery_zone(p_payload);RETURN;END IF;
 IF p_kind='web.admin' THEN PERFORM sync_external_candidate.write_web_admin(p_payload);RETURN;END IF;
 IF p_kind='web.intake' THEN PERFORM sync_external_candidate.apply_web_intake(p_payload);RETURN;END IF;
 IF p_kind='identity.provision' THEN PERFORM sync_transport_candidate.identity_provision_write(p_payload);RETURN;END IF;
 IF p_kind='identity.access' THEN PERFORM sync_transport_candidate.identity_write(p_payload);RETURN;END IF;
 IF p_kind='branch.save' THEN PERFORM sync_transport_candidate.branch_write(p_payload);RETURN;END IF;
 SELECT * INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
 SELECT * INTO STRICT own FROM public.erp_state WHERE user_id=auth.uid() FOR UPDATE;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>(CASE WHEN was_staged THEN 67108864 ELSE 1000000 END) THEN RAISE EXCEPTION 'Invalid command payload';END IF;
 IF p_kind='pos.sale' THEN
  IF NOT(p_payload ?& array['sale','movements']) OR (p_payload-array['sale','movements'])<>'{}' OR p_payload->'sale' ? 'fiscalAuthorization' OR nullif(btrim(own.state #>> '{settings,billingInfo,cai}'),'') IS NOT NULL THEN RAISE EXCEPTION 'Unsupported fiscal or POS command';END IF;
  SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE id=(p_payload#>>'{sale,cashShiftId}')::uuid AND owner_id=auth.uid();
  IF NOT FOUND OR (p_payload#>>'{sale,date}')::timestamptz<shift_row.opened_at OR (p_payload#>>'{sale,date}')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid shift time for sale';END IF;
  PERFORM public.farmi_save_pos_sale_delta(inv.revision,own.updated_at,p_payload->'sale',p_payload->'movements');
 ELSIF p_kind='customer.create' THEN
  item:=p_payload->'customer';
  IF (p_payload-'customer')<>'{}' OR jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT(item ?& array['id','name','active','code','phone']) OR (item-array['id','name','active','code','phone'])<>'{}' OR jsonb_typeof(item->'id') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'active') IS DISTINCT FROM 'boolean' OR length(btrim(item->>'name')) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Invalid customer command';END IF;
  customers:=coalesce(own.state->'customers','[]'::jsonb);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(customers) x WHERE x->'id'=item->'id' OR x->>'code'=item->>'code') THEN RAISE EXCEPTION 'Duplicate customer';END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('customers',customers||jsonb_build_array(item)));
 ELSIF p_kind IN ('cash.open','cash.close') THEN
  IF jsonb_typeof(p_payload->'occurredAt') IS DISTINCT FROM 'string' OR (p_payload->>'occurredAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$' OR NOT pg_input_is_valid(p_payload->>'occurredAt','timestamptz') THEN RAISE EXCEPTION 'Invalid shift time';END IF;
  occurred:=(p_payload->>'occurredAt')::timestamptz;
  IF occurred>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid shift time';END IF;
  target_shift_id:=(p_payload->>'id')::uuid;
  PERFORM private.farmi_cash_shift_lock(auth.uid());
  IF p_kind='cash.open' THEN
   IF NOT(p_payload ?& array['id','opening','occurredAt']) OR (p_payload-array['id','opening','occurredAt'])<>'{}' OR jsonb_typeof(p_payload->'opening') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid cash open command';END IF;
   IF EXISTS(SELECT 1 FROM private.farmi_cash_shifts s WHERE id=target_shift_id) THEN RAISE EXCEPTION 'Duplicate shift command';END IF;
   IF EXISTS(SELECT 1 FROM private.farmi_cash_shifts s WHERE owner_id=auth.uid() AND (closed_at IS NULL OR closed_at>occurred)) THEN RAISE EXCEPTION 'Invalid shift time or already open';END IF;
   PERFORM public.farmi_open_cash_shift(target_shift_id,(p_payload->>'opening')::numeric);
   -- Existing RPC performs the authorization, money and one-open-shift checks.
   -- Override only the newly created row's business timestamp in this same
   -- internal command transaction; never modify an existing closed shift.
   UPDATE private.farmi_cash_shifts SET opened_at=occurred WHERE id=target_shift_id AND owner_id=auth.uid() AND closed_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'Shift opening not recorded';END IF;
  ELSE
   IF NOT(p_payload ?& array['id','counted','note','denominations','occurredAt']) OR (p_payload-array['id','counted','note','denominations','occurredAt'])<>'{}' OR jsonb_typeof(p_payload->'counted') IS DISTINCT FROM 'number' OR jsonb_typeof(p_payload->'note') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Invalid cash close command';END IF;
   SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE id=target_shift_id AND owner_id=auth.uid() FOR UPDATE;
   IF NOT FOUND OR shift_row.closed_at IS NOT NULL OR occurred<shift_row.opened_at OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(own.state->'sales','[]'::jsonb)) s WHERE s->>'cashShiftId'=target_shift_id::text AND (s->>'date')::timestamptz>occurred) OR EXISTS(SELECT 1 FROM private.farmi_cash_shift_entries e CROSS JOIN LATERAL jsonb_array_elements(coalesce(own.state->'cashMovements','[]'::jsonb)) m WHERE e.shift_id=target_shift_id AND e.kind='cash_movement' AND m->>'id'=e.source_id AND (m->>'date')::timestamptz>occurred) THEN RAISE EXCEPTION 'Invalid shift time or already closed';END IF;
   PERFORM public.farmi_close_cash_shift(target_shift_id,(p_payload->>'counted')::numeric,p_payload->>'note',nullif(p_payload->'denominations','null'::jsonb));
   UPDATE private.farmi_cash_shifts SET closed_at=occurred WHERE id=target_shift_id AND owner_id=auth.uid() AND closed_at IS NOT NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'Shift closure not recorded';END IF;
  END IF;
 ELSIF p_kind='cash.movement' THEN
  item:=p_payload->'movement';
  IF (p_payload-'movement')<>'{}' OR jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT(item ?& array['id','date','description','category','amount','type']) OR (item-array['id','date','description','category','amount','type'])<>'{}' OR item->>'category'='Banco' THEN RAISE EXCEPTION 'Invalid cash movement command';END IF;
  IF NOT pg_input_is_valid(item->>'date','timestamptz') OR (item->>'date')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid cash movement time';END IF;
  SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE owner_id=auth.uid() AND closed_at IS NULL;
  IF NOT FOUND OR (item->>'date')::timestamptz<shift_row.opened_at THEN RAISE EXCEPTION 'Cash movement requires current shift';END IF;
  movs:=coalesce(own.state->'cashMovements','[]'::jsonb);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(movs) x WHERE x->'id'=item->'id') THEN RAISE EXCEPTION 'Duplicate cash movement';END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('cashMovements',movs||jsonb_build_array(item)));
 ELSIF p_kind='finance.patch' THEN
  PERFORM sync_transport_candidate.finance_patch(own.state,inv.revision,own.updated_at,p_payload);
 ELSIF p_kind='company.settlement' THEN
  PERFORM sync_transport_candidate.company_settlement(p_payload);
 ELSIF p_kind='settlement.record' THEN
  item:=p_payload->'transaction';
  IF (p_payload-'transaction')<>'{}' OR jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT(item ?& array['id','type','accountId','party','amount','paymentMethod','date']) OR (item-array['id','type','accountId','party','amount','paymentMethod','date','reference'])<>'{}' OR item->>'type' NOT IN ('Cobro','Pago proveedor') OR item->>'paymentMethod' NOT IN ('Efectivo','Transferencia') OR (item->>'paymentMethod'='Transferencia' AND nullif(btrim(item->>'reference'),'') IS NULL) OR jsonb_typeof(item->'amount') IS DISTINCT FROM 'number' OR (item->>'amount')::numeric<=0 THEN RAISE EXCEPTION 'Invalid settlement command';END IF;
  IF NOT pg_input_is_valid(item->>'date','timestamptz') OR (item->>'date')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid settlement time';END IF;
  IF item->>'paymentMethod'='Efectivo' THEN
   SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE owner_id=auth.uid() AND closed_at IS NULL;
   IF NOT FOUND OR (item->>'date')::timestamptz<shift_row.opened_at THEN RAISE EXCEPTION 'Cash settlement requires current shift';END IF;
  END IF;
  debt_field:=CASE WHEN item->>'type'='Cobro' THEN 'receivables' ELSE 'payables' END;
  party_field:=CASE WHEN debt_field='receivables' THEN 'customer' ELSE 'supplier' END;
  debts:=coalesce(own.state->debt_field,'[]'::jsonb);payments:=coalesce(own.state->'paymentTransactions','[]'::jsonb);
  IF (SELECT count(*) FROM jsonb_array_elements(debts) d WHERE d->'id'=item->'accountId')<>1 THEN RAISE EXCEPTION 'Invalid settlement account';END IF;
  SELECT d INTO debt FROM jsonb_array_elements(debts) d WHERE d->'id'=item->'accountId';
  IF debt->>party_field IS DISTINCT FROM item->>'party' OR (item->>'amount')::numeric>(debt->>'total')::numeric-(debt->>'paid')::numeric THEN RAISE EXCEPTION 'Settlement exceeds outstanding balance or party mismatch';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(payments) x WHERE x->'id'=item->'id' OR (nullif(btrim(item->>'reference'),'') IS NOT NULL AND lower(btrim(x->>'reference'))=lower(btrim(item->>'reference')))) THEN RAISE EXCEPTION 'Duplicate settlement';END IF;
  SELECT jsonb_agg(CASE WHEN d->'id'=item->'accountId' THEN d||jsonb_build_object('paid',(d->>'paid')::numeric+(item->>'amount')::numeric,'lastPaymentDate',item->>'date') ELSE d END ORDER BY ord) INTO next_debts FROM jsonb_array_elements(debts) WITH ORDINALITY a(d,ord);
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object(debt_field,next_debts,'paymentTransactions',payments||jsonb_build_array(item)));
 ELSIF p_kind='supplier.return' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['patch','changedProducts']) OR (p_payload-array['patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR NOT(patch?'supplierReturns') OR (patch-array['supplierReturns','inventoryMovements','inventoryLots','lotKardex','payables'])<>'{}'::jsonb OR jsonb_typeof(patch->'supplierReturns') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid supplier return patch';END IF;
  returns_history:=coalesce(own.state->'supplierReturns','[]'::jsonb);
  IF patch->'supplierReturns'=returns_history OR (SELECT count(*) FROM jsonb_array_elements(patch->'supplierReturns') n WHERE NOT returns_history@>jsonb_build_array(n))<>1 THEN RAISE EXCEPTION 'Expected one supplier return transition';END IF;
  SELECT n INTO STRICT adjustment FROM jsonb_array_elements(patch->'supplierReturns') n WHERE NOT returns_history@>jsonb_build_array(n);
  products:=private.farmi_expand_inventory_images(inv.state)->'products';
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-array['stock','cost']=n-array['stock','cost'])) OR (SELECT count(DISTINCT n->>'id') FROM jsonb_array_elements(p_payload->'changedProducts') n)<>jsonb_array_length(p_payload->'changedProducts') THEN RAISE EXCEPTION 'Supplier return cannot change catalog metadata';END IF;
  movs:=coalesce(inv.state->'lotKardex','[]');
  IF patch?'lotKardex' THEN
   IF jsonb_typeof(patch->'lotKardex') IS DISTINCT FROM 'array' OR jsonb_array_length(patch->'lotKardex')<jsonb_array_length(movs) OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(movs)-1)i WHERE movs->i IS DISTINCT FROM patch->'lotKardex'->i) THEN RAISE EXCEPTION 'Supplier return lot history cannot be edited';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(patch->'lotKardex') WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs) AND (adjustment->>'status' IS DISTINCT FROM 'Enviado al proveedor' OR x->>'type' IS DISTINCT FROM 'Devolución a proveedor' OR x->>'reference' IS DISTINCT FROM 'DEV-PROV-'||(adjustment->>'id'))) THEN RAISE EXCEPTION 'Supplier return lot movement mismatch';END IF;
  END IF;
  IF jsonb_array_length(p_payload->'changedProducts')>0 THEN PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',patch);
  ELSE PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);END IF;
 ELSIF p_kind='sale.return' AND p_payload?'patch' THEN
  PERFORM sync_transport_candidate.validate_return_patch(inv.state,own.state,p_payload);
  IF jsonb_array_length(p_payload->'changedProducts')>0 THEN
   PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',p_payload->'patch');
  ELSE PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,p_payload->'patch');END IF;
 ELSIF p_kind='sale.return' THEN
  adjustment:=p_payload->'adjustment';
  IF NOT(p_payload ?& array['adjustment','movementIds']) OR (p_payload-array['adjustment','movementIds'])<>'{}' OR jsonb_typeof(adjustment) IS DISTINCT FROM 'object' OR NOT(adjustment ?& array['id','saleId','invoiceNumber','date','type','reason','amount','netAmount','taxAmount','debtReduction','cashRefund','refundPending','paymentMethod','items']) OR (adjustment-array['id','saleId','invoiceNumber','date','type','reason','amount','netAmount','taxAmount','debtReduction','cashRefund','refundPending','paymentMethod','items','notes'])<>'{}' OR jsonb_typeof(p_payload->'movementIds') IS DISTINCT FROM 'array' OR jsonb_typeof(adjustment->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(adjustment->'items')=0 OR nullif(btrim(adjustment->>'reason'),'') IS NULL OR adjustment->>'type' NOT IN ('Devolución total','Devolución parcial','Anulación') THEN RAISE EXCEPTION 'Invalid return command';END IF;
  IF jsonb_typeof(adjustment->'date') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(adjustment->>'date','timestamptz') OR (adjustment->>'date')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid return time';END IF;
  occurred:=(adjustment->>'date')::timestamptz;
  SELECT v INTO original_sale FROM jsonb_array_elements(coalesce(own.state->'sales','[]')) v WHERE v->'id'=adjustment->'saleId';
  IF original_sale IS NULL OR original_sale?'fiscalAuthorization' OR nullif(btrim(own.state #>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR original_sale->>'invoiceNumber' IS DISTINCT FROM adjustment->>'invoiceNumber' OR original_sale->>'payment' IS DISTINCT FROM adjustment->>'paymentMethod' OR occurred<(original_sale->>'date')::timestamptz THEN RAISE EXCEPTION 'Invalid original return invoice or date';END IF;
  returns_history:=coalesce(own.state->'saleAdjustments','[]');
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(returns_history) a WHERE a->'id'=adjustment->'id' OR (a->'saleId'=adjustment->'saleId' AND a->>'type'='Anulación')) THEN RAISE EXCEPTION 'Duplicate return or voided invoice';END IF;
  IF jsonb_typeof(adjustment->'cashRefund') IS DISTINCT FROM 'number' OR jsonb_typeof(adjustment->'debtReduction') IS DISTINCT FROM 'number' OR jsonb_typeof(adjustment->'refundPending') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Return settlement breakdown required';END IF;
  cash_refund:=(adjustment->>'cashRefund')::numeric;credit_reduction:=(adjustment->>'debtReduction')::numeric;
  IF cash_refund<0 OR credit_reduction<0 OR (adjustment->>'refundPending')::numeric<0 THEN RAISE EXCEPTION 'Invalid return settlement';END IF;
  products:=coalesce(inv.state->'products','[]');movs:=coalesce(inv.state->'inventoryMovements','[]');
  FOR line IN SELECT value FROM jsonb_array_elements(adjustment->'items') LOOP
   IF jsonb_typeof(line->'returnToStock') IS DISTINCT FROM 'boolean' OR line?'lotAllocations' OR jsonb_typeof(line->'quantity') IS DISTINCT FROM 'number' OR (line->>'quantity')::numeric<=0 OR (line->>'quantity')::numeric<>trunc((line->>'quantity')::numeric) THEN RAISE EXCEPTION 'Invalid return line';END IF;
   IF line->'returnToStock'='true'::jsonb THEN
    SELECT v INTO product FROM jsonb_array_elements(products) v WHERE v->'id'=line->'productId';
    IF product IS NULL OR nullif(product->>'archivedAt','') IS NOT NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'fefoProductIds','[]')) v WHERE v=line->'productId') OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]')) v WHERE v->'productId'=line->'productId') THEN RAISE EXCEPTION 'Return requires supported non-lot inventory';END IF;
    quantity:=(line->>'quantity')::numeric*coalesce((line->>'baseUnitsPerSale')::numeric,1);
    IF quantity<=0 OR quantity<>trunc(quantity) THEN RAISE EXCEPTION 'Invalid return stock quantity';END IF;
    movement_id:=p_payload->'movementIds'->movement_index;movement_index:=movement_index+1;
    IF jsonb_typeof(movement_id) IS DISTINCT FROM 'number' OR EXISTS(SELECT 1 FROM jsonb_array_elements(movs) v WHERE v->'id'=movement_id) THEN RAISE EXCEPTION 'Invalid return movement ID';END IF;
    movs:=movs||jsonb_build_array(jsonb_build_object('id',movement_id,'productId',product->'id','productName',product->>'name','type','Ajuste','quantity',quantity,'stockBefore',product->'stock','stockAfter',(product->>'stock')::numeric+quantity,'unitCost',round((line->>'quantity')::numeric*(line->>'unitCost')::numeric/quantity,6),'referenceId',adjustment->'id','date',adjustment->>'date','note','Devolución de venta '|| (adjustment->>'invoiceNumber')));
    SELECT jsonb_agg(CASE WHEN v->'id'=product->'id' THEN jsonb_set(v,'{stock}',to_jsonb((product->>'stock')::numeric+quantity)) ELSE v END ORDER BY ord) INTO products FROM jsonb_array_elements(products) WITH ORDINALITY a(v,ord);
   END IF;
  END LOOP;
  IF movement_index<>jsonb_array_length(p_payload->'movementIds') THEN RAISE EXCEPTION 'Unexpected return movement IDs';END IF;
  patch:=jsonb_build_object('saleAdjustments',returns_history||jsonb_build_array(adjustment));
  IF movement_index>0 THEN patch:=patch||jsonb_build_object('products',products,'inventoryMovements',movs);END IF;
  IF credit_reduction>0 THEN
   debts:=coalesce(own.state->'receivables','[]');
   IF (SELECT count(*) FROM jsonb_array_elements(debts) d WHERE d->'saleId'=adjustment->'saleId')<>1 THEN RAISE EXCEPTION 'Return credit account mismatch';END IF;
   SELECT jsonb_agg(CASE WHEN d->'saleId'=adjustment->'saleId' THEN jsonb_set(d,'{total}',to_jsonb(round((d->>'total')::numeric-credit_reduction,2))) ELSE d END ORDER BY ord) INTO next_debts FROM jsonb_array_elements(debts) WITH ORDINALITY a(d,ord);
   patch:=patch||jsonb_build_object('receivables',next_debts);
  END IF;
  IF cash_refund>0 THEN
   SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE owner_id=auth.uid() AND closed_at IS NULL;
   IF NOT FOUND OR occurred<shift_row.opened_at THEN RAISE EXCEPTION 'Cash refund requires current shift';END IF;
   movs:=coalesce(own.state->'cashMovements','[]');
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(movs) v WHERE v->'id'=adjustment->'id') THEN RAISE EXCEPTION 'Duplicate refund movement';END IF;
   patch:=patch||jsonb_build_object('cashMovements',movs||jsonb_build_array(jsonb_build_object('id',adjustment->'id','type','Salida','description','Reembolso por '||(adjustment->>'type')||' '||(adjustment->>'invoiceNumber'),'amount',cash_refund,'category','Devoluciones de ventas','date',adjustment->>'date')));
  END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
 ELSIF p_kind='inventory.loss' THEN
  IF NOT(p_payload ?& array['movement','lotMovement']) OR (p_payload-array['movement','lotMovement'])<>'{}' OR jsonb_typeof(p_payload->'movement') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid loss command';END IF;
  IF jsonb_typeof(p_payload#>'{movement,date}') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(p_payload#>>'{movement,date}','timestamptz') THEN RAISE EXCEPTION 'Invalid loss time';END IF;
  occurred:=(p_payload#>>'{movement,date}')::timestamptz;
  IF occurred>clock_timestamp()+interval '5 seconds' OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]')) x WHERE x->>'id'=p_payload#>>'{movement,loss,lotId}' AND (x->>'receivedAt')::timestamptz>occurred) THEN RAISE EXCEPTION 'Invalid loss time';END IF;
  UPDATE sync_gate_candidate.replay_context SET command_kind='inventory.loss',event_time=occurred WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Authenticated sync loss context required';END IF;
  PERFORM public.farmi_register_inventory_loss(inv.revision,own.updated_at,p_payload->'movement',nullif(p_payload->'lotMovement','null'::jsonb));
 ELSIF p_kind='workspace.personal' THEN
  IF NOT(p_payload?&array['scope','payload','expectedRevision','newRevision']) OR (p_payload-array['scope','payload','expectedRevision','newRevision'])<>'{}'::jsonb OR coalesce(p_payload->>'scope','') NOT IN ('order_drafts','social_sales') OR jsonb_typeof(p_payload->'payload') IS DISTINCT FROM 'object' OR NOT private.farmi_live_scoped_access(p_payload->>'scope') THEN RAISE EXCEPTION 'Workspace scope permission or payload invalid' USING ERRCODE='42501';END IF;
  IF NOT EXISTS(SELECT 1 FROM sync_gate_candidate.replay_context c WHERE c.backend=pg_backend_pid() AND c.tx=txid_current() AND c.actor=auth.uid() AND c.operation_id=(p_payload->>'newRevision')::uuid) THEN RAISE EXCEPTION 'Workspace revision must match operation';END IF;
  IF p_payload->'expectedRevision'='null'::jsonb THEN
   IF EXISTS(SELECT 1 FROM public.farmi_account_workspaces w WHERE w.user_id=auth.uid() AND w.scope=p_payload->>'scope') THEN RAISE EXCEPTION 'Workspace revision conflict' USING ERRCODE='40001';END IF;
   INSERT INTO public.farmi_account_workspaces(user_id,scope,payload,revision) VALUES(auth.uid(),p_payload->>'scope',p_payload->'payload',(p_payload->>'newRevision')::uuid);
  ELSE
   UPDATE public.farmi_account_workspaces w SET payload=p_payload->'payload',revision=(p_payload->>'newRevision')::uuid WHERE w.user_id=auth.uid() AND w.scope=p_payload->>'scope' AND w.revision=(p_payload->>'expectedRevision')::uuid;
   IF NOT FOUND THEN RAISE EXCEPTION 'Workspace revision conflict' USING ERRCODE='40001';END IF;
  END IF;
 ELSIF p_kind='workspace.records' THEN
  patch:=p_payload->'patch';
  IF (p_payload-'patch')<>'{}' OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR patch='{}'::jsonb OR (patch-array['customers','quotes','suppliers','monthlyGoal','fixedExpenses','accountingAccounts','accountingEntries','missingProductRequests','purchaseLogistics','settings'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Unsupported workspace record patch';END IF;
  IF patch?'settings' AND (nullif(btrim(patch#>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR nullif(btrim(own.state#>>'{settings,billingInfo,cai}'),'') IS NOT NULL) THEN RAISE EXCEPTION 'Fiscal settings are not supported by sync';END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
 ELSIF p_kind='catalog.batch' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['mode','patch','changedProducts','addedProducts']) OR (p_payload-array['mode','patch','changedProducts','addedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR jsonb_typeof(p_payload->'addedProducts') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'changedProducts')+jsonb_array_length(p_payload->'addedProducts') NOT BETWEEN 1 AND (CASE WHEN was_staged AND p_payload->>'mode' IN ('import','archive') THEN 10000 ELSE 250 END) THEN RAISE EXCEPTION 'Invalid catalog batch';END IF;
  IF NOT private.farmi_has_module(private.farmi_current_erp_access(),array['inventario']) AND private.farmi_current_erp_access()->>'farmi_role'<>'Administrador' THEN RAISE EXCEPTION 'Catalog batch permission required' USING ERRCODE='42501';END IF;
  products:=private.farmi_expand_inventory_images(inv.state)->'products';item:=(p_payload->'changedProducts')||(p_payload->'addedProducts');
  IF (SELECT count(DISTINCT n->>'id') FROM jsonb_array_elements(item)n)<>jsonb_array_length(item) OR EXISTS(SELECT 1 FROM jsonb_array_elements(item)n WHERE jsonb_typeof(n->'id') IS DISTINCT FROM 'number' OR (n->>'id')::numeric<=0 OR (n->>'id')::numeric>9007199254740991 OR (n->>'id')::numeric<>trunc((n->>'id')::numeric) OR nullif(btrim(n->>'name'),'') IS NULL) OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts')n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products)o WHERE o->'id'=n->'id')) OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'addedProducts')n WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(products)o WHERE o->'id'=n->'id')) THEN RAISE EXCEPTION 'Catalog product identity mismatch';END IF;
  SELECT coalesce(jsonb_agg(coalesce((SELECT n FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE n->'id'=o->'id'),o) ORDER BY i),'[]')||(p_payload->'addedProducts') INTO next_debts FROM jsonb_array_elements(products) WITH ORDINALITY x(o,i);
  IF p_payload->>'mode'='import' THEN
   IF patch<>'{}'::jsonb OR jsonb_array_length(p_payload->'changedProducts')<>0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'addedProducts')n WHERE nullif(btrim(n->>'code'),'') IS NOT NULL AND (SELECT count(*) FROM jsonb_array_elements(next_debts)o WHERE lower(btrim(o->>'code'))=lower(btrim(n->>'code')))<>1) THEN RAISE EXCEPTION 'Invalid catalog import or duplicate product code';END IF;
  ELSIF p_payload->>'mode'='archive' THEN
   IF patch<>'{}'::jsonb OR jsonb_array_length(p_payload->'addedProducts')<>0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts')n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products)o WHERE o->'id'=n->'id' AND o-array['archivedAt','archiveReason']=n-array['archivedAt','archiveReason'])) THEN RAISE EXCEPTION 'Catalog archive cannot change other product fields';END IF;
  ELSIF p_payload->>'mode'='fraction' THEN
   movs:=coalesce(inv.state->'inventoryMovements','[]');
   IF NOT(patch?'inventoryMovements') OR (patch-'inventoryMovements')<>'{}'::jsonb OR jsonb_typeof(patch->'inventoryMovements') IS DISTINCT FROM 'array' OR jsonb_array_length(patch->'inventoryMovements')<>jsonb_array_length(movs)+2 OR jsonb_array_length(item)<>2 OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(movs)-1)i WHERE movs->i IS DISTINCT FROM patch->'inventoryMovements'->i) OR EXISTS(SELECT 1 FROM jsonb_array_elements(patch->'inventoryMovements') WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs) AND (jsonb_typeof(x->'fraction') IS DISTINCT FROM 'object' OR jsonb_typeof(x->'date') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(x->>'date','timestamptz'))) THEN RAISE EXCEPTION 'Invalid catalog fraction movements';END IF;
   SELECT min((x->>'date')::timestamptz) INTO occurred FROM jsonb_array_elements(patch->'inventoryMovements') WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs);
   IF occurred>clock_timestamp()+interval '5 seconds' OR EXISTS(SELECT 1 FROM jsonb_array_elements(patch->'inventoryMovements') WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs) AND ((x->>'date')::timestamptz>clock_timestamp()+interval '5 seconds' OR (x->>'date')::timestamptz-occurred>interval '5 minutes')) OR EXISTS(SELECT 1 FROM sync_gate_candidate.replay_context c WHERE c.backend=pg_backend_pid() AND c.tx=txid_current() AND NOT c.is_replay AND occurred<clock_timestamp()-interval '5 minutes') THEN RAISE EXCEPTION 'Invalid fraction event time';END IF;
   UPDATE sync_gate_candidate.replay_context SET command_kind='catalog.fraction',event_time=occurred WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
  ELSIF p_payload->>'mode'='product-lots' THEN
   IF jsonb_array_length(item)<>1 OR NOT(patch?|array['inventoryLots','lotKardex','fefoProductIds']) OR (patch-array['inventoryLots','lotKardex','fefoProductIds','inventoryMovements'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Product lot edit must be a single product';END IF;
   product:=item->0;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(patch->'inventoryLots',inv.state->'inventoryLots','[]'::jsonb)) l WHERE l->'productId' IS DISTINCT FROM product->'id' AND NOT coalesce(inv.state->'inventoryLots','[]'::jsonb)@>jsonb_build_array(l)) OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(patch->'fefoProductIds',inv.state->'fefoProductIds','[]'::jsonb)) f WHERE f IS DISTINCT FROM product->'id' AND NOT coalesce(inv.state->'fefoProductIds','[]'::jsonb)@>jsonb_build_array(f)) THEN RAISE EXCEPTION 'Product lot edit cannot affect unrelated products';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(patch->'fefoProductIds',inv.state->'fefoProductIds','[]'::jsonb)) f WHERE NOT coalesce(inv.state->'fefoProductIds','[]'::jsonb)@>jsonb_build_array(f) AND (EXISTS(SELECT 1 FROM public.erp_state w CROSS JOIN LATERAL jsonb_array_elements(coalesce(w.state->'orders','[]'))o CROSS JOIN LATERAL jsonb_array_elements(coalesce(o->'items','[]'))i WHERE o->>'status'='Pendiente' AND i->'id'=f) OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryTransfers','[]'))t WHERE t->>'status'='En tránsito' AND t->'productId'=f))) THEN RAISE EXCEPTION 'Product lot edit requires no pending reservations';END IF;
   FOREACH debt_field IN ARRAY ARRAY['lotKardex','inventoryMovements'] LOOP
    movs:=coalesce(inv.state->debt_field,'[]');line:=coalesce(patch->debt_field,movs);
    IF jsonb_typeof(line) IS DISTINCT FROM 'array' OR jsonb_array_length(line)<jsonb_array_length(movs) OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(movs)-1)i WHERE movs->i IS DISTINCT FROM line->i) OR EXISTS(SELECT 1 FROM jsonb_array_elements(line) WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs) AND (x->'productId' IS DISTINCT FROM product->'id' OR (debt_field='lotKardex' AND x->>'type' NOT IN ('Apertura','Ajuste')) OR (debt_field='inventoryMovements' AND (x->>'type' IS DISTINCT FROM 'Ajuste' OR x?'loss')))) THEN RAISE EXCEPTION 'Product lot history or movement scope invalid';END IF;
   END LOOP;
  ELSE RAISE EXCEPTION 'Unsupported catalog batch mode';END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch||jsonb_build_object('products',next_debts));
 ELSIF p_kind='catalog.save' THEN
  IF NOT(p_payload?&array['product','isNew','movement']) OR (p_payload-array['product','isNew','movement'])<>'{}'::jsonb OR jsonb_typeof(p_payload->'product') IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'isNew') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid catalog command';END IF;
  PERFORM public.farmi_save_shared_product_delta(inv.revision,own.updated_at,p_payload->'product',(p_payload->>'isNew')::boolean,nullif(p_payload->'movement','null'::jsonb));
 ELSIF p_kind='pos.product.edit' THEN
  IF NOT(p_payload?&array['productId','changes']) OR (p_payload-array['productId','changes'])<>'{}'::jsonb OR jsonb_typeof(p_payload->'productId') IS DISTINCT FROM 'number' OR jsonb_typeof(p_payload->'changes') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid POS product edit';END IF;
  PERFORM public.farmi_edit_pos_product(inv.revision,own.updated_at,(p_payload->>'productId')::bigint,p_payload->'changes');
 ELSIF p_kind='inventory.transfer' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['patch','changedProducts']) OR (p_payload-array['patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR NOT(patch?'inventoryTransfers') OR (patch-array['inventoryTransfers','inventoryMovements','inventoryLots','lotKardex'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Unsupported inventory transfer command';END IF;
  PERFORM sync_transport_candidate.set_fefo_event(p_kind,inv.state,patch);
  products:=private.farmi_expand_inventory_images(inv.state)->'products';
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'stock'=n-'stock')) THEN RAISE EXCEPTION 'Transfer cannot change catalog metadata';END IF;
  IF jsonb_array_length(p_payload->'changedProducts')>0 THEN
   PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',patch);
  ELSE PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);END IF;
 ELSIF p_kind='document.commit' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['patch','changedProducts']) OR (p_payload-array['patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR NOT(patch?|array['orders','sales']) OR (patch-array['orders','sales','quotes','inventoryMovements','inventoryLots','lotKardex','fefoProductIds','receivables','settings','cashMovements'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Unsupported document command';END IF;
  IF nullif(btrim(own.state#>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR nullif(btrim(patch#>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(patch->'sales','[]'::jsonb)) n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(own.state->'sales','[]'::jsonb)) o WHERE o=n) AND (coalesce(n->>'type','') NOT IN ('factura_estandar','minorista','mayorista') OR n?'fiscalAuthorization')) THEN RAISE EXCEPTION 'Unsupported fiscal or invoice command';END IF;
  FOR item IN SELECT n FROM jsonb_array_elements(coalesce(patch->'sales','[]')) n WHERE n->>'type' IN ('minorista','mayorista') AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(own.state->'sales','[]'))o WHERE o=n) LOOP
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(own.state->'sales','[]')) o WHERE o->'id'=item->'id') OR jsonb_typeof(item->'date') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(item->>'date','timestamptz') THEN RAISE EXCEPTION 'POS invoice cannot be edited or have invalid dates';END IF;
   SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE id=(item->>'cashShiftId')::uuid AND owner_id=auth.uid() AND closed_at IS NULL;
   IF NOT FOUND OR (item->>'date')::timestamptz<shift_row.opened_at OR (item->>'date')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'POS sale requires an open cash shift';END IF;
  END LOOP;
  PERFORM sync_transport_candidate.set_fefo_event(p_kind,inv.state,patch);
  products:=private.farmi_expand_inventory_images(inv.state)->'products';
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'stock'=n-'stock')) THEN RAISE EXCEPTION 'Document cannot change catalog metadata';END IF;
  IF jsonb_array_length(p_payload->'changedProducts')>0 THEN
   PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',patch);
  ELSE
   PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
  END IF;
 ELSIF p_kind='inventory.lots' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['patch','changedProducts']) OR (p_payload-array['patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR NOT(patch?|array['inventoryLots','lotKardex','fefoProductIds']) OR (patch-array['inventoryLots','lotKardex','fefoProductIds','inventoryMovements'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Invalid inventory lot command';END IF;
  IF NOT private.farmi_has_module(private.farmi_current_erp_access(),array['inventario']) AND private.farmi_current_erp_access()->>'farmi_role'<>'Administrador' THEN RAISE EXCEPTION 'Inventory lot permission required' USING ERRCODE='42501';END IF;
  products:=private.farmi_expand_inventory_images(inv.state)->'products';
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'stock'=n-'stock')) OR (SELECT count(DISTINCT n->>'id') FROM jsonb_array_elements(p_payload->'changedProducts') n)<>jsonb_array_length(p_payload->'changedProducts') THEN RAISE EXCEPTION 'Lot command cannot modify catalog metadata';END IF;
  movs:=coalesce(inv.state->'lotKardex','[]');item:=coalesce(patch->'lotKardex',movs);
  IF jsonb_typeof(item) IS DISTINCT FROM 'array' OR jsonb_array_length(item)<jsonb_array_length(movs) OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(movs)-1)i WHERE movs->i IS DISTINCT FROM item->i) THEN RAISE EXCEPTION 'Lot ledger cannot edit history';END IF;
  SELECT coalesce(jsonb_agg(x ORDER BY i),'[]') INTO adjustment FROM jsonb_array_elements(item) WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(adjustment)m WHERE coalesce(m->>'type','') NOT IN ('Apertura','Ajuste') OR (m->>'type'='Apertura' AND m->>'reference' IS DISTINCT FROM 'APERTURA') OR (m->>'type'='Ajuste' AND (m->>'reference' IS DISTINCT FROM 'AJUSTE MANUAL' OR nullif(btrim(m->>'note'),'') IS NULL))) THEN RAISE EXCEPTION 'Unexpected lot movement type';END IF;
  IF jsonb_array_length(adjustment)=0 AND NOT(patch?'fefoProductIds') THEN RAISE EXCEPTION 'Lot command requires an opening, adjustment or activation';END IF;
  IF EXISTS(
   WITH expected AS (SELECT m->>'productId' id,sum((m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric) q FROM jsonb_array_elements(adjustment)m WHERE m->>'type'='Ajuste' GROUP BY 1 HAVING sum((m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric)<>0),
   actual AS (SELECT n->>'id' id,(n->>'stock')::numeric-(o->>'stock')::numeric q FROM jsonb_array_elements(p_payload->'changedProducts') n JOIN jsonb_array_elements(products)o ON o->'id'=n->'id')
   SELECT 1 FROM expected e FULL JOIN actual a USING(id) WHERE e.q IS DISTINCT FROM a.q
  ) THEN RAISE EXCEPTION 'Lot stock adjustment mismatch';END IF;
  movs:=coalesce(inv.state->'inventoryMovements','[]');item:=coalesce(patch->'inventoryMovements',movs);
  IF jsonb_typeof(item) IS DISTINCT FROM 'array' OR jsonb_array_length(item)<jsonb_array_length(movs) OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(movs)-1)i WHERE movs->i IS DISTINCT FROM item->i) THEN RAISE EXCEPTION 'Lot inventory history cannot be edited';END IF;
  SELECT coalesce(jsonb_agg(x ORDER BY i),'[]') INTO line FROM jsonb_array_elements(item) WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(line)m WHERE m->>'type' IS DISTINCT FROM 'Ajuste' OR m?'loss' OR nullif(btrim(m->>'note'),'') IS NULL OR (m->>'quantity')::numeric IS DISTINCT FROM abs((m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric) OR EXISTS(SELECT 1 FROM jsonb_array_elements(movs)o WHERE o->'id'=m->'id')) OR (SELECT count(DISTINCT m->>'id') FROM jsonb_array_elements(line)m)<>jsonb_array_length(line) THEN RAISE EXCEPTION 'Invalid lot inventory adjustment';END IF;
  IF EXISTS(
   WITH expected AS (SELECT m->>'productId' id,sum((m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric) q FROM jsonb_array_elements(adjustment)m WHERE m->>'type'='Ajuste' GROUP BY 1),
   actual AS (SELECT m->>'productId' id,sum((m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric) q FROM jsonb_array_elements(line)m GROUP BY 1)
   SELECT 1 FROM expected e FULL JOIN actual a USING(id) WHERE e.q IS DISTINCT FROM a.q
  ) THEN RAISE EXCEPTION 'Lot adjustment inventory movements do not reconcile';END IF;
  IF EXISTS(WITH opening_totals AS (SELECT l->'productId' pid,sum((l->>'quantityReceived')::numeric) qty FROM jsonb_array_elements(coalesce(patch->'inventoryLots',inv.state->'inventoryLots','[]'::jsonb)) l WHERE l->'opening'='true'::jsonb AND NOT coalesce(inv.state->'fefoProductIds','[]'::jsonb)@>jsonb_build_array(l->'productId') GROUP BY 1) SELECT 1 FROM opening_totals t WHERE t.qty>coalesce((SELECT (n->>'stock')::numeric FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE n->'id'=t.pid),(SELECT (o->>'stock')::numeric FROM jsonb_array_elements(products)o WHERE o->'id'=t.pid))) THEN RAISE EXCEPTION 'Opening lots exceed catalog stock';END IF;
  IF patch?'fefoProductIds' AND (jsonb_typeof(patch->'fefoProductIds') IS DISTINCT FROM 'array' OR NOT patch->'fefoProductIds'@>coalesce(inv.state->'fefoProductIds','[]'::jsonb) OR EXISTS(SELECT 1 FROM jsonb_array_elements(patch->'fefoProductIds')f WHERE NOT coalesce(inv.state->'fefoProductIds','[]'::jsonb)@>jsonb_build_array(f) AND (EXISTS(SELECT 1 FROM public.erp_state w CROSS JOIN LATERAL jsonb_array_elements(coalesce(w.state->'orders','[]'))o CROSS JOIN LATERAL jsonb_array_elements(coalesce(o->'items','[]'))i WHERE o->>'status'='Pendiente' AND i->'id'=f) OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryTransfers','[]'))t WHERE t->>'status'='En tránsito' AND t->'productId'=f)))) THEN RAISE EXCEPTION 'Lot activation requires reconciled stock and no pending reservations';END IF;
  IF jsonb_array_length(p_payload->'changedProducts')>0 THEN PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',patch);
  ELSE PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);END IF;
 ELSIF p_kind='inventory.maintenance' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['mode','patch','changedProducts']) OR (p_payload-array['mode','patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'changedProducts') NOT BETWEEN 1 AND 250 OR (SELECT count(DISTINCT n->>'id') FROM jsonb_array_elements(p_payload->'changedProducts') n)<>jsonb_array_length(p_payload->'changedProducts') THEN RAISE EXCEPTION 'Invalid inventory maintenance command';END IF;
  IF NOT private.farmi_has_module(private.farmi_current_erp_access(),array['inventario']) AND private.farmi_current_erp_access()->>'farmi_role'<>'Administrador' THEN RAISE EXCEPTION 'Inventory maintenance permission denied' USING ERRCODE='42501';END IF;
  products:=private.farmi_expand_inventory_images(inv.state)->'products';
  IF p_payload->>'mode'='location' THEN
   IF patch<>'{}'::jsonb OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'physicalLocations'=n-'physicalLocations' AND nullif(o->>'archivedAt','') IS NULL) OR jsonb_typeof(n->'physicalLocations') IS DISTINCT FROM 'array' OR jsonb_array_length(n->'physicalLocations') NOT BETWEEN 1 AND 20) THEN RAISE EXCEPTION 'Invalid inventory location changes';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n CROSS JOIN LATERAL jsonb_array_elements(n->'physicalLocations') l WHERE jsonb_typeof(l) IS DISTINCT FROM 'object' OR NOT(l?&array['container','level','compartment']) OR (l-array['container','level','compartment'])<>'{}'::jsonb OR jsonb_typeof(l->'container') IS DISTINCT FROM 'string' OR jsonb_typeof(l->'level') IS DISTINCT FROM 'string' OR jsonb_typeof(l->'compartment') IS DISTINCT FROM 'string' OR length(btrim(l->>'container')) NOT BETWEEN 1 AND 80 OR length(l->>'level')>80 OR length(l->>'compartment')>80) THEN RAISE EXCEPTION 'Invalid physical location';END IF;
  ELSIF p_payload->>'mode'='count' THEN
   movs:=coalesce(inv.state->'inventoryMovements','[]'::jsonb);
   IF NOT(patch?'inventoryMovements') OR (patch-'inventoryMovements')<>'{}'::jsonb OR jsonb_typeof(patch->'inventoryMovements') IS DISTINCT FROM 'array' OR jsonb_array_length(patch->'inventoryMovements')<>jsonb_array_length(movs)+jsonb_array_length(p_payload->'changedProducts') OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(movs)-1) i WHERE movs->i IS DISTINCT FROM patch->'inventoryMovements'->i) THEN RAISE EXCEPTION 'Invalid physical count movement history';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'stock'=n-'stock' AND o->'stock'<>n->'stock' AND nullif(o->>'archivedAt','') IS NULL AND coalesce(o->>'itemType','')<>'Servicio' AND coalesce(o->>'unitInventoryEnabled','false')<>'true') OR jsonb_typeof(n->'stock') IS DISTINCT FROM 'number' OR (n->>'stock')::numeric<0 OR trunc((n->>'stock')::numeric)<>(n->>'stock')::numeric OR coalesce(inv.state->'fefoProductIds','[]'::jsonb)@>jsonb_build_array(n->'id') OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]'::jsonb)) l WHERE l->'productId'=n->'id') OR EXISTS(SELECT 1 FROM public.erp_state w CROSS JOIN LATERAL jsonb_array_elements(coalesce(w.state->'orders','[]'::jsonb)) ord CROSS JOIN LATERAL jsonb_array_elements(coalesce(ord->'items','[]'::jsonb)) it WHERE ord->>'status'='Pendiente' AND it->'id'=n->'id')) THEN RAISE EXCEPTION 'Invalid physical count product or reserved stock';END IF;
   FOR item IN SELECT n FROM jsonb_array_elements(p_payload->'changedProducts') n LOOP
    SELECT o INTO STRICT product FROM jsonb_array_elements(products) o WHERE o->'id'=item->'id';
    IF (SELECT count(*) FROM jsonb_array_elements(patch->'inventoryMovements') WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs) AND x->'productId'=item->'id' AND x->>'type'='Ajuste' AND x->'stockBefore'=product->'stock' AND x->'stockAfter'=item->'stock' AND x->'quantity'=to_jsonb(abs((item->>'stock')::numeric-(product->>'stock')::numeric)) AND x->'unitCost'=product->'cost' AND x->>'note' LIKE 'Conteo físico % · %' AND nullif(x->>'id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(movs) old WHERE old->'id'=x->'id'))<>1 THEN RAISE EXCEPTION 'Missing or invalid physical count movement';END IF;
   END LOOP;
   IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(patch->'inventoryMovements') WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs))<>jsonb_array_length(p_payload->'changedProducts') THEN RAISE EXCEPTION 'Duplicate physical count movement';END IF;
  ELSE RAISE EXCEPTION 'Unknown inventory maintenance mode';END IF;
  PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',patch);
 ELSIF p_kind='purchase.receive' THEN
  IF NOT(p_payload ?& array['changedProducts','patch','additions']) OR (p_payload-array['changedProducts','patch','additions'])<>'{}' THEN RAISE EXCEPTION 'Invalid purchase command';END IF;
  IF p_payload->'additions'='null'::jsonb THEN
   PERFORM public.farmi_save_purchase_delta(inv.revision,own.updated_at,p_payload->'changedProducts',p_payload->'patch');
  ELSE
   PERFORM public.farmi_candidate_purchase_incremental(inv.revision,own.updated_at,p_payload->'changedProducts',p_payload->'patch',p_payload->'additions');
  END IF;
 ELSE RAISE EXCEPTION 'Unsupported command';
 END IF;
END $$;
CREATE FUNCTION sync_transport_candidate.enqueue(p_device uuid,p_epoch bigint,p_operation uuid,p_kind text,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; existing sync_transport_candidate.outbox%rowtype; seq bigint; actor uuid:=auth.uid(); before_hash text; after_hash text; packet jsonb;
BEGIN
 PERFORM sync_candidate.require_actor(p_kind);
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS DISTINCT FROM p_device OR a.device IS NULL OR a.epoch IS DISTINCT FROM p_epoch OR a.sealed IS NOT NULL OR p_operation IS NULL THEN RAISE EXCEPTION 'Local authority mismatch';END IF;
 SELECT * INTO existing FROM sync_transport_candidate.outbox WHERE operation_id=p_operation;
 IF FOUND THEN
  IF (existing.device,existing.epoch,existing.actor,existing.packet->>'kind',existing.packet->'payload') IS DISTINCT FROM (p_device,p_epoch,actor,p_kind,p_payload) THEN RAISE EXCEPTION 'Operation mismatch';END IF;
  RETURN existing.packet;
 END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Operation already exists in other direction';END IF;
 SELECT coalesce(max(o.sequence),0)+1 INTO seq FROM sync_transport_candidate.outbox o WHERE o.device=p_device AND o.epoch=p_epoch;
 IF NOT (SELECT enabled AND node_kind='local' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Local write fence required';END IF;
 before_hash:=sync_transport_candidate.state_digest(actor);
 INSERT INTO sync_gate_candidate.replay_context(backend,tx,device,epoch,actor,operation_id) VALUES(pg_backend_pid(),txid_current(),p_device,p_epoch,actor,p_operation);
 PERFORM sync_transport_candidate.dispatch(p_kind,p_payload);
 DELETE FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current();
 after_hash:=sync_transport_candidate.state_digest(actor);
 packet:=jsonb_build_object('operationId',p_operation,'device',p_device,'epoch',p_epoch,'sequence',seq,'actor',actor,'kind',p_kind,'payload',p_payload,'preDigest',before_hash,'postDigest',after_hash);
 INSERT INTO sync_transport_candidate.outbox(operation_id,device,epoch,sequence,actor,packet) VALUES(p_operation,p_device,p_epoch,seq,actor,packet);
 RETURN packet;
END $$;
CREATE FUNCTION sync_transport_candidate.receive(p_packet jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; old sync_transport_candidate.inbox%rowtype; actor uuid:=auth.uid();
 operation uuid; device uuid; epoch bigint; seq bigint; receipt jsonb; required constant text[]:=array['operationId','device','epoch','sequence','actor','kind','payload','preDigest','postDigest'];
BEGIN
 PERFORM sync_candidate.require_actor(p_packet->>'kind');
 IF jsonb_typeof(p_packet) IS DISTINCT FROM 'object' OR NOT(p_packet ?& required) OR (p_packet-required)<>'{}' OR octet_length(p_packet::text)>1200000 THEN RAISE EXCEPTION 'Invalid packet';END IF;
 IF actor IS NULL OR actor IS DISTINCT FROM (p_packet->>'actor')::uuid THEN RAISE EXCEPTION 'Actor mismatch' USING ERRCODE='42501';END IF;
 operation:=(p_packet->>'operationId')::uuid;device:=(p_packet->>'device')::uuid;epoch:=(p_packet->>'epoch')::bigint;seq:=(p_packet->>'sequence')::bigint;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM sync_transport_candidate.inbox WHERE operation_id=operation;
 IF FOUND THEN
  IF old.packet IS DISTINCT FROM p_packet THEN RAISE EXCEPTION 'Operation mismatch';END IF;
  RETURN old.receipt;
 END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=operation) THEN RAISE EXCEPTION 'Operation already exists in other direction';END IF;
 IF a.device IS NULL OR a.device IS DISTINCT FROM device OR a.epoch IS DISTINCT FROM epoch OR operation IS NULL THEN RAISE EXCEPTION 'Cloud authority mismatch';END IF;
 IF seq IS DISTINCT FROM a.applied+1 OR (a.sealed IS NOT NULL AND seq>a.sealed) THEN RAISE EXCEPTION 'Sequence gap';END IF;
 IF NOT (SELECT enabled AND node_kind='cloud' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Cloud write fence required';END IF;
 IF p_packet->>'preDigest' IS DISTINCT FROM sync_transport_candidate.state_digest(actor) THEN RAISE EXCEPTION 'State conflict before replay' USING ERRCODE='40001';END IF;
 -- This private context is bound to transaction and actor; no GUC bypass.
 INSERT INTO sync_gate_candidate.replay_context(backend,tx,device,epoch,actor,is_replay,operation_id) VALUES(pg_backend_pid(),txid_current(),device,epoch,actor,true,operation);
 PERFORM sync_transport_candidate.dispatch(p_packet->>'kind',p_packet->'payload');
 IF p_packet->>'postDigest' IS DISTINCT FROM sync_transport_candidate.state_digest(actor) THEN RAISE EXCEPTION 'State conflict after replay' USING ERRCODE='40001';END IF;
 DELETE FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current();
 receipt:=jsonb_build_object('operationId',operation,'device',device,'epoch',epoch,'sequence',seq,'packetHash',sync_transport_candidate.hash_json(p_packet),'postDigest',p_packet->>'postDigest');
 INSERT INTO sync_transport_candidate.inbox(operation_id,device,epoch,sequence,actor,packet,receipt) VALUES(operation,device,epoch,seq,actor,p_packet,receipt);
 UPDATE sync_candidate.authority SET applied=seq WHERE singleton;
 RETURN receipt;
END $$;
CREATE FUNCTION sync_transport_candidate.acknowledge(p_receipt jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE o sync_transport_candidate.outbox%rowtype; expected jsonb;
BEGIN
 PERFORM sync_candidate.require_actor(NULL);
 SELECT * INTO STRICT o FROM sync_transport_candidate.outbox WHERE operation_id=(p_receipt->>'operationId')::uuid FOR UPDATE;
 IF o.actor IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Actor mismatch';END IF;
 expected:=jsonb_build_object('operationId',o.operation_id,'device',o.device,'epoch',o.epoch,'sequence',o.sequence,'packetHash',sync_transport_candidate.hash_json(o.packet),'postDigest',o.packet->>'postDigest');
 IF expected IS DISTINCT FROM p_receipt THEN RAISE EXCEPTION 'Receipt mismatch';END IF;
 UPDATE sync_transport_candidate.outbox SET acknowledged_at=coalesce(acknowledged_at,clock_timestamp()) WHERE operation_id=o.operation_id;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;

-- Fixed transport handoff. Do not use the generic demonstration journal's
-- return_to_cloud to release real transport commands.
CREATE TABLE sync_transport_candidate.handoff_receipts(
 device uuid NOT NULL,epoch bigint NOT NULL,seal jsonb NOT NULL,receipt jsonb NOT NULL,PRIMARY KEY(device,epoch)
);
CREATE FUNCTION sync_transport_candidate.seal_local(p_device uuid,p_epoch bigint) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; last_seq bigint; n bigint; pending bigint; packet_hash text; states jsonb;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Administrator required';END IF;
 IF NOT (SELECT enabled AND node_kind='local' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Local write fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS NULL OR a.device IS DISTINCT FROM p_device OR a.epoch IS DISTINCT FROM p_epoch THEN RAISE EXCEPTION 'Authority mismatch';END IF;
 SELECT coalesce(max(sequence),0),count(*),count(*) FILTER(WHERE acknowledged_at IS NULL),
 sync_transport_candidate.hash_json(coalesce(jsonb_agg(packet ORDER BY sequence),'[]'::jsonb))
 INTO last_seq,n,pending,packet_hash FROM sync_transport_candidate.outbox WHERE device=p_device AND epoch=p_epoch;
 IF pending<>0 THEN RAISE EXCEPTION 'Pending acknowledgements';END IF;
 IF n<>last_seq OR (a.sealed IS NOT NULL AND a.sealed IS DISTINCT FROM last_seq) THEN RAISE EXCEPTION 'Local receipt sequence mismatch';END IF;
 SELECT coalesce(jsonb_object_agg(actor::text,sync_transport_candidate.state_digest(actor)),'{}'::jsonb) INTO states FROM (SELECT DISTINCT actor FROM sync_transport_candidate.outbox WHERE device=p_device AND epoch=p_epoch) x;
 UPDATE sync_candidate.authority SET sealed=last_seq WHERE singleton;
 RETURN jsonb_build_object('device',p_device,'epoch',p_epoch,'lastSequence',last_seq,'packetDigest',packet_hash,'stateDigests',states,'globalDigest',sync_transport_candidate.state_digest('00000000-0000-4000-8000-000000000000'::uuid));
END $$;
CREATE FUNCTION sync_transport_candidate.release_cloud(p_seal jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; old sync_transport_candidate.handoff_receipts%rowtype;
 holder uuid; generation bigint; last_seq bigint; n bigint; packet_hash text; states jsonb; receipt jsonb;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Administrator required';END IF;
 IF NOT (SELECT enabled AND node_kind='cloud' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Cloud write fence required';END IF;
 holder:=(p_seal->>'device')::uuid;generation:=(p_seal->>'epoch')::bigint;last_seq:=(p_seal->>'lastSequence')::bigint;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM sync_transport_candidate.handoff_receipts WHERE device=holder AND epoch=generation;
 IF FOUND THEN IF old.seal IS DISTINCT FROM p_seal THEN RAISE EXCEPTION 'Handoff mismatch';END IF;RETURN old.receipt;END IF;
 IF holder IS NULL OR a.device IS DISTINCT FROM holder OR a.epoch IS DISTINCT FROM generation OR last_seq IS NULL OR last_seq<0 THEN RAISE EXCEPTION 'Authority mismatch';END IF;
 SELECT count(*),sync_transport_candidate.hash_json(coalesce(jsonb_agg(packet ORDER BY sequence),'[]'::jsonb))
 INTO n,packet_hash FROM sync_transport_candidate.inbox WHERE device=holder AND epoch=generation;
 IF n<>last_seq OR a.applied<>last_seq OR packet_hash IS DISTINCT FROM p_seal->>'packetDigest' THEN RAISE EXCEPTION 'Receipt sequence or digest mismatch';END IF;
 SELECT coalesce(jsonb_object_agg(actor::text,sync_transport_candidate.state_digest(actor)),'{}'::jsonb) INTO states FROM (SELECT DISTINCT actor FROM sync_transport_candidate.inbox WHERE device=holder AND epoch=generation) x;
 IF states IS DISTINCT FROM p_seal->'stateDigests' OR sync_transport_candidate.state_digest('00000000-0000-4000-8000-000000000000'::uuid) IS DISTINCT FROM p_seal->>'globalDigest' THEN RAISE EXCEPTION 'Handoff state mismatch';END IF;
 receipt:=jsonb_build_object('device',holder,'epoch',generation,'releasedEpoch',generation+1,'sealHash',sync_transport_candidate.hash_json(p_seal));
 INSERT INTO sync_transport_candidate.handoff_receipts VALUES(holder,generation,p_seal,receipt);
 UPDATE sync_candidate.authority SET device=NULL,epoch=epoch+1,sealed=NULL,applied=0 WHERE singleton;
 RETURN receipt;
END $$;
CREATE FUNCTION sync_transport_candidate.complete_return(p_receipt jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; old sync_transport_candidate.handoff_receipts%rowtype; seal jsonb; holder uuid; generation bigint; expected jsonb;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Administrator required';END IF;
 IF NOT (SELECT enabled AND node_kind='local' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Local write fence required';END IF;
 holder:=(p_receipt->>'device')::uuid;generation:=(p_receipt->>'epoch')::bigint;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM sync_transport_candidate.handoff_receipts WHERE device=holder AND epoch=generation;
 IF FOUND THEN IF old.receipt IS DISTINCT FROM p_receipt THEN RAISE EXCEPTION 'Handoff mismatch';END IF;RETURN;END IF;
 IF holder IS NULL OR a.device IS DISTINCT FROM holder OR a.epoch IS DISTINCT FROM generation OR a.sealed IS NULL THEN RAISE EXCEPTION 'Authority mismatch';END IF;
 seal:=sync_transport_candidate.seal_local(holder,generation);
 expected:=jsonb_build_object('device',holder,'epoch',generation,'releasedEpoch',generation+1,'sealHash',sync_transport_candidate.hash_json(seal));
 IF p_receipt IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Handoff receipt mismatch';END IF;
 INSERT INTO sync_transport_candidate.handoff_receipts VALUES(holder,generation,seal,p_receipt);
 UPDATE sync_candidate.authority SET device=NULL,epoch=epoch+1,sealed=NULL,applied=0 WHERE singleton;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;

-- Owner-only activation preflight. It does not switch authority, change an
-- account's permissions, import credentials, or replace any existing state.
-- Both replicas must run this while frozen, and the digest must then agree.
CREATE FUNCTION sync_transport_candidate.prepare_existing_workspaces() RETURNS integer
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; n integer;
BEGIN
 PERFORM private.farmi_require_backup_admin();
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR UPDATE;
 IF cfg.enabled OR EXISTS(SELECT 1 FROM sync_transport_candidate.outbox) OR EXISTS(SELECT 1 FROM sync_transport_candidate.inbox) THEN RAISE EXCEPTION 'Workspace initialization requires disabled pristine journal';END IF;
 IF EXISTS(SELECT 1 FROM auth.users u WHERE u.raw_app_meta_data->>'farmi_role' IS NOT NULL AND u.banned_until>clock_timestamp() AND u.banned_until<'9999-01-01'::timestamptz) THEN RAISE EXCEPTION 'Finite ERP ban requires review before activation';END IF;
 IF EXISTS(SELECT 1 FROM auth.users u WHERE u.raw_app_meta_data->>'farmi_role' IS NOT NULL AND sync_transport_candidate.identity_role_modules(u.raw_app_meta_data->>'farmi_role') IS NULL) THEN RAISE EXCEPTION 'Unknown ERP role requires review';END IF;
 INSERT INTO public.erp_state(user_id,state)
 SELECT u.id,'{}'::jsonb FROM auth.users u WHERE u.raw_app_meta_data->>'farmi_role' NOT IN ('RRHH','Solo lectura') AND u.raw_app_meta_data->'farmi_active'='true'::jsonb AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
 ON CONFLICT(user_id) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n;
END $$;
REVOKE ALL ON FUNCTION sync_transport_candidate.prepare_existing_workspaces() FROM PUBLIC,anon,authenticated,service_role;
