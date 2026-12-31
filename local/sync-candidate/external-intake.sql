-- CANDIDATE ONLY. External requests are non-reserving, and cannot be
-- commercial writes while the device has exclusive inventory authority.
-- Preserve verified challenge, original product/quantity/price and delivery
-- rules, exact request idempotence and combined queue/rate limits.
CREATE SCHEMA sync_external_candidate;
REVOKE ALL ON SCHEMA sync_external_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_external_candidate.pending_web_requests (LIKE private.farmi_web_requests INCLUDING ALL);
ALTER TABLE sync_external_candidate.pending_web_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_external_candidate.pending_web_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_external_candidate.pending_portal_profiles (LIKE private.farmi_store_customers INCLUDING ALL);
ALTER TABLE sync_external_candidate.pending_portal_profiles ADD COLUMN operation_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE, ADD COLUMN email text NOT NULL CHECK(length(email) BETWEEN 3 AND 320), ADD CONSTRAINT pending_portal_auth_fk FOREIGN KEY(user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE sync_external_candidate.pending_portal_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_external_candidate.pending_portal_profiles FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_external_candidate.pending_portal_claims(request_id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES private.farmi_store_customers(user_id) ON DELETE RESTRICT,operation_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,accepted_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE sync_external_candidate.pending_portal_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_external_candidate.pending_portal_claims FROM PUBLIC,anon,authenticated,service_role;
CREATE VIEW sync_external_candidate.all_web_requests AS
 SELECT * FROM private.farmi_web_requests
 UNION ALL SELECT * FROM sync_external_candidate.pending_web_requests;
REVOKE ALL ON sync_external_candidate.all_web_requests FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sync_external_candidate.stage_web_request(p_key uuid,p_name text,p_phone text,p_delivery text,p_items jsonb,p_consent boolean,p_zone_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout='5s' AS $$
DECLARE v_phone text; v_name text; v_existing private.farmi_web_requests%rowtype; v_catalog jsonb; v_item jsonb; v_product jsonb; v_lines jsonb:='[]'; v_seen text[]:='{}'; v_qty integer; v_id text; v_total numeric:=0; v_units integer:=0; v_new uuid; z private.farmi_delivery_zones%rowtype; f numeric;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM sync_gate_candidate.control WHERE singleton AND enabled AND online_journal AND node_kind='cloud') THEN RAISE EXCEPTION 'Verified external queue unavailable' USING ERRCODE='55000';END IF;
 v_name:=btrim(coalesce(p_name,''));v_phone:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
 IF length(v_phone)=11 AND left(v_phone,3)='504' THEN v_phone:=right(v_phone,8);END IF;
 IF p_consent IS DISTINCT FROM true OR p_key IS NULL OR length(v_name) NOT BETWEEN 2 AND 100 OR length(coalesce(p_phone,''))>25 OR v_phone !~ '^[0-9]{8}$' OR p_delivery IS NULL OR p_delivery NOT IN ('Consultar entrega o retiro','Consultar entrega a domicilio','Consultar retiro en farmacia') OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Datos de solicitud inválidos' USING ERRCODE='22023';END IF;
 IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 20 OR pg_column_size(p_items)>12000 THEN RAISE EXCEPTION 'Máximo 20 productos por solicitud' USING ERRCODE='22023';END IF;
 IF p_zone_id IS NOT NULL AND p_delivery IS DISTINCT FROM 'Consultar entrega a domicilio' THEN RAISE EXCEPTION 'La zona solo corresponde a domicilio' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(823041,3);
 SELECT * INTO v_existing FROM sync_external_candidate.all_web_requests WHERE request_key=p_key;
 IF FOUND THEN
  IF NOT v_existing.delivery_quote_set OR v_existing.delivery_zone_id IS DISTINCT FROM p_zone_id OR v_existing.phone<>v_phone OR v_existing.customer_name<>v_name OR v_existing.delivery<>p_delivery OR (SELECT jsonb_agg(jsonb_build_object('id',x->>'id','qty',x->'qty') ORDER BY x->>'id') FROM jsonb_array_elements(v_existing.items) x) IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_object('id',x->>'id','qty',x->'qty') ORDER BY x->>'id') FROM jsonb_array_elements(p_items) x) THEN RAISE EXCEPTION 'Solicitud ya utilizada' USING ERRCODE='22023';END IF;
  RETURN jsonb_build_object('reference',v_existing.id,'deliveryFee',v_existing.delivery_fee);
 END IF;
 IF NOT (SELECT requests_enabled FROM private.farmi_store_settings WHERE singleton) THEN RAISE EXCEPTION 'Recepción de solicitudes pausada; contacta por WhatsApp' USING ERRCODE='22023';END IF;
 IF (SELECT count(*) FROM sync_external_candidate.all_web_requests WHERE created_at>now()-interval '1 hour')>=30 OR (SELECT count(*) FROM sync_external_candidate.all_web_requests WHERE phone=v_phone AND created_at>now()-interval '1 hour')>=3 THEN RAISE EXCEPTION 'Límite temporal de solicitudes; contacta por WhatsApp' USING ERRCODE='54000';END IF;
 IF (SELECT count(*) FROM sync_external_candidate.all_web_requests WHERE status IN ('Pendiente','En revisión'))>=300 THEN RAISE EXCEPTION 'Bandeja llena; contacta por WhatsApp' USING ERRCODE='54000';END IF;
 IF p_zone_id IS NOT NULL THEN SELECT * INTO z FROM private.farmi_delivery_zones WHERE id=p_zone_id AND active;IF NOT FOUND THEN RAISE EXCEPTION 'Zona de entrega no disponible' USING ERRCODE='22023';END IF;END IF;
 v_catalog:=public.farmi_public_store_catalog();
 IF (v_catalog->>'enabled') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Catálogo desactivado' USING ERRCODE='22023';END IF;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
  v_id:=v_item->>'id';
  IF v_id IS NULL OR v_id !~ '^[0-9]{1,16}$' OR v_id=ANY(v_seen) OR jsonb_typeof(v_item->'qty') IS DISTINCT FROM 'number' OR (v_item->>'qty') !~ '^[0-9]{1,3}$' THEN RAISE EXCEPTION 'Producto o cantidad inválida' USING ERRCODE='22023';END IF;
  v_qty:=(v_item->>'qty')::integer;v_units:=v_units+v_qty;
  IF v_qty NOT BETWEEN 1 AND 99 OR v_units>200 THEN RAISE EXCEPTION 'Cantidad máxima excedida' USING ERRCODE='22023';END IF;
  v_seen:=array_append(v_seen,v_id);
  SELECT x INTO v_product FROM jsonb_array_elements(v_catalog->'products') x WHERE x->>'id'=v_id AND x->>'available'='true';
  IF NOT FOUND THEN RAISE EXCEPTION 'Producto no disponible; actualiza el catálogo' USING ERRCODE='22023';END IF;
  v_total:=v_total+coalesce((v_product->>'price')::numeric,0)*v_qty;
  v_lines:=v_lines||jsonb_build_array(jsonb_build_object('id',v_id,'name',v_product->>'name','presentation',v_product->>'description','qty',v_qty,'price',v_product->'price'));
 END LOOP;
 IF p_delivery='Consultar retiro en farmacia' THEN f:=0;
 ELSIF p_zone_id IS NOT NULL THEN
  f:=CASE WHEN z.free_from IS NOT NULL AND v_total>=z.free_from AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_lines) x WHERE x->'price' IS NULL OR x->'price'='null'::jsonb) THEN 0 ELSE z.fee END;
 END IF;
 INSERT INTO sync_external_candidate.pending_web_requests(request_key,customer_name,phone,delivery,items,subtotal,delivery_zone_id,delivery_zone_name,delivery_fee,delivery_quote_set)
 VALUES(p_key,v_name,v_phone,p_delivery,v_lines,v_total,p_zone_id,z.name,f,true) RETURNING id INTO v_new;
 RETURN jsonb_build_object('reference',v_new,'deliveryFee',f);
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.stage_web_request(uuid,text,text,text,jsonb,boolean,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.farmi_web_verified_submit(p_token_hash text,p_key uuid,p_name text,p_phone text,p_delivery text,p_items jsonb,p_consent boolean,p_zone_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout='5s' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;
BEGIN
 IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Verificación inválida' USING ERRCODE='22023';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF cfg.enabled AND cfg.node_kind<>'cloud' THEN RAISE EXCEPTION 'Recepción externa solo en Farmi Testing' USING ERRCODE='55000';END IF;
 PERFORM pg_advisory_xact_lock(823041,3);
 DELETE FROM private.farmi_web_challenge_receipts WHERE created_at<now()-interval '1 day';
 INSERT INTO private.farmi_web_challenge_receipts(token_hash) VALUES(p_token_hash) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RAISE EXCEPTION 'Verificación ya utilizada' USING ERRCODE='22023';END IF;
 IF cfg.enabled THEN RETURN sync_external_candidate.stage_web_request(p_key,p_name,p_phone,p_delivery,p_items,p_consent,p_zone_id);END IF;
 RETURN public.farmi_web_request_submit_delivery(p_key,p_name,p_phone,p_delivery,p_items,p_consent,p_zone_id);
END $$;
REVOKE ALL ON FUNCTION public.farmi_web_verified_submit(text,uuid,text,text,text,jsonb,boolean,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_web_verified_submit(text,uuid,text,text,text,jsonb,boolean,uuid) TO service_role;
-- Preserve the random capability and the minimal public tracking shape.
CREATE OR REPLACE FUNCTION public.farmi_web_request_track(p_key uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='3s' AS $$
 SELECT jsonb_build_object('reference',left(id::text,8),'status',status,'updatedAt',updated_at,'logisticsStatus',logistics_status,'fulfillmentMode',fulfillment_mode)
 FROM sync_external_candidate.all_web_requests WHERE request_key=p_key AND created_at>=now()-interval '90 days'
$$;

-- This is the only command allowed to use the reserved, non-Auth system
-- principal. It is cloud-to-local only; no ordinary user or device grant
-- may create one. The source row must match a verified staged request.
CREATE FUNCTION sync_external_candidate.apply_web_intake(p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE row_json jsonb;r private.farmi_web_requests%rowtype; cfg sync_gate_candidate.control%rowtype;ctx sync_gate_candidate.replay_context%rowtype;
BEGIN
 PERFORM sync_candidate.require_actor('web.intake');
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR (p_payload-'requestText')<>'{}' OR jsonb_typeof(p_payload->'requestText') IS DISTINCT FROM 'string' OR pg_column_size(p_payload)>24000 THEN RAISE EXCEPTION 'Invalid web intake command';END IF;
 row_json:=(p_payload->>'requestText')::jsonb;IF jsonb_typeof(row_json) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid external intake row';END IF;
 r:=jsonb_populate_record(NULL::private.farmi_web_requests,row_json);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO ctx FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid() AND device=cfg.mirror_device AND operation_id=r.id;
 IF NOT FOUND OR NOT cfg.enabled OR NOT cfg.online_journal OR NOT (cfg.node_kind='cloud' AND NOT ctx.is_replay OR cfg.node_kind='local' AND ctx.is_replay) THEN RAISE EXCEPTION 'External intake requires trusted mirror context';END IF;
 IF to_jsonb(r) IS DISTINCT FROM row_json OR r.request_key IS NULL OR r.status<>'Pendiente' OR r.logistics_status<>'Sin iniciar' OR r.portal_customer_id IS NOT NULL OR r.updated_by IS NOT NULL OR r.draft_prepared_at IS NOT NULL OR r.fulfillment_mode IS NOT NULL OR r.note<>'' OR r.courier<>'' OR NOT r.delivery_quote_set OR r.created_at IS DISTINCT FROM r.updated_at THEN RAISE EXCEPTION 'External intake not an untouched verified draft';END IF;
 IF cfg.node_kind='cloud' AND NOT EXISTS(SELECT 1 FROM sync_external_candidate.pending_web_requests p WHERE p.id=r.id AND to_jsonb(p)=to_jsonb(r)) THEN RAISE EXCEPTION 'External intake was not verified and staged';END IF;
 INSERT INTO private.farmi_web_requests SELECT (r).*;
 -- Original trigger creates the initial request history, with no user actor.
 -- Preserve the source event time, independent of mirror delivery delay.
 UPDATE private.farmi_web_request_history SET recorded_at=r.created_at WHERE request_id=r.id AND kind='Solicitud' AND previous_status IS NULL AND next_status='Pendiente' AND actor IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'External intake history missing';END IF;
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.apply_web_intake(jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- When a verified paired worker pulls after a local-authority return,
-- drain accepted external drafts atomically into commercial journal order.
-- No web product availability is recomputed and no stock is reserved.
CREATE OR REPLACE FUNCTION public.farmi_sync_service_mirror_pull_candidate(p_device uuid,p_epoch bigint,p_after bigint,p_limit integer,p_fingerprint text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE result jsonb;r sync_external_candidate.pending_web_requests%rowtype;previous text[];profile record;claimed record;email_row record;drained integer:=0;
BEGIN
 IF p_after IS NULL OR p_after<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid mirror cursor';END IF;
 PERFORM 1 FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 PERFORM sync_identity_candidate.require_mirror_device(p_device,p_epoch,p_fingerprint);
 PERFORM pg_advisory_xact_lock(823041,3);
 previous:=sync_identity_candidate.enter_service_actor('00000000-0000-4000-8000-000000000000'::uuid);
 FOR profile IN SELECT * FROM sync_external_candidate.pending_portal_profiles ORDER BY created_at,user_id LIMIT p_limit FOR UPDATE LOOP
  PERFORM sync_mirror_candidate.enqueue_cloud(p_device,p_epoch,profile.operation_id,'portal.register',jsonb_build_object('profileText',(to_jsonb(profile)-ARRAY['operation_id','email'])::text,'email',profile.email,'userId',profile.user_id));
  DELETE FROM sync_external_candidate.pending_portal_profiles WHERE user_id=profile.user_id;drained:=drained+1;
 END LOOP;
 FOR r IN SELECT * FROM sync_external_candidate.pending_web_requests ORDER BY created_at,id LIMIT greatest(0,p_limit-drained) FOR UPDATE LOOP
  PERFORM sync_mirror_candidate.enqueue_cloud(p_device,p_epoch,r.id,'web.intake',jsonb_build_object('requestText',to_jsonb(r)::text));
  DELETE FROM sync_external_candidate.pending_web_requests WHERE id=r.id;drained:=drained+1;
 END LOOP;
 FOR claimed IN SELECT p.* FROM sync_external_candidate.pending_portal_claims p JOIN private.farmi_web_requests w ON w.id=p.request_id ORDER BY p.accepted_at,p.request_id LIMIT greatest(0,p_limit-drained) FOR UPDATE OF p LOOP
  PERFORM sync_mirror_candidate.enqueue_cloud(p_device,p_epoch,claimed.operation_id,'portal.claim',jsonb_build_object('userId',claimed.user_id,'requestId',claimed.request_id,'acceptedAt',claimed.accepted_at));
  DELETE FROM sync_external_candidate.pending_portal_claims WHERE request_id=claimed.request_id;drained:=drained+1;
 END LOOP;
 FOR email_row IN SELECT p.user_id,p.email AS old_email,u.email AS new_email FROM sync_transport_candidate.portal_identity_projection p JOIN auth.users u ON u.id=p.user_id WHERE u.email IS DISTINCT FROM p.email AND u.email_confirmed_at IS NOT NULL AND length(coalesce(u.email,'')) BETWEEN 3 AND 320 AND u.deleted_at IS NULL AND NOT u.is_anonymous AND NOT(coalesce(u.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active']) ORDER BY p.user_id LIMIT greatest(0,p_limit-drained) FOR SHARE OF u LOOP
  PERFORM sync_mirror_candidate.enqueue_cloud(p_device,p_epoch,gen_random_uuid(),'portal.email',jsonb_build_object('userId',email_row.user_id,'expected',email_row.old_email,'email',email_row.new_email));
 END LOOP;
 PERFORM sync_identity_candidate.leave_service_actor(previous);
 SELECT coalesce(jsonb_agg(packet ORDER BY sequence),'[]'::jsonb) INTO result
 FROM (SELECT packet,sequence,sum(octet_length(packet::text)) OVER(ORDER BY sequence) AS bytes
       FROM (SELECT packet,sequence FROM sync_transport_candidate.outbox WHERE device=p_device AND epoch=p_epoch AND sequence>p_after AND packet->>'direction'='cloud-to-local' ORDER BY sequence LIMIT p_limit)x)y
 WHERE bytes<=1200000;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_service_mirror_pull_candidate(uuid,bigint,bigint,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_service_mirror_pull_candidate(uuid,bigint,bigint,integer,text) TO service_role;

-- Cloud employees can see accepted requests during an offline-authority
-- period, but cannot process an unmirrored draft. Keep existing admin scope,
-- pagination and response columns; never expose request capability keys.
CREATE OR REPLACE FUNCTION public.farmi_web_requests_list(p_status text,p_offset integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.farmi_require_store_admin();
 IF p_status IS NULL OR p_status NOT IN ('Todos','Pendiente','En revisión','Atendida','Rechazada','Confirmado','En preparación','Listo para despacho','En camino','Listo para retiro','Entregado','Cancelado') OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Filtro inválido' USING ERRCODE='22023';END IF;
 RETURN jsonb_build_object('total',(SELECT count(*) FROM sync_external_candidate.all_web_requests WHERE p_status='Todos' OR status=p_status OR logistics_status=p_status),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC,r.id) FROM
 (SELECT w.id,w.created_at,w.customer_name,w.phone,w.delivery,w.items,w.subtotal,w.status,w.updated_at,w.note,w.logistics_status,w.fulfillment_mode,w.courier,w.draft_prepared_at,w.draft_prepared_by,w.draft_customer_id,w.delivery_zone_name,w.delivery_fee,w.delivery_quote_set,
 EXISTS(SELECT 1 FROM sync_external_candidate.pending_web_requests p WHERE p.id=w.id) sync_pending
 FROM sync_external_candidate.all_web_requests w WHERE p_status='Todos' OR w.status=p_status OR w.logistics_status=p_status ORDER BY w.created_at DESC,w.id LIMIT 20 OFFSET p_offset) r),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.farmi_web_requests_list(text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_web_requests_list(text,integer) TO authenticated;

-- Existing administrator operations travel in the same journal as stock
-- changes, preserving the original transition validators. Status/history
-- times are frozen to the signed event, rather than replay time.
CREATE FUNCTION sync_external_candidate.write_web_admin(p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE r private.farmi_web_requests%rowtype; mode text; stamp timestamptz; before_history bigint;
BEGIN
 PERFORM private.farmi_require_store_admin();
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR NOT (p_payload?&array['mode','id','expectedUpdatedAt','expected','occurredAt']) OR NOT pg_input_is_valid(p_payload->>'occurredAt','timestamptz') OR NOT pg_input_is_valid(p_payload->>'expectedUpdatedAt','timestamptz') THEN RAISE EXCEPTION 'Invalid web administration command';END IF;
 mode:=p_payload->>'mode';stamp:=(p_payload->>'occurredAt')::timestamptz;
 IF stamp>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid web event time';END IF;
 SELECT * INTO r FROM private.farmi_web_requests WHERE id=(p_payload->>'id')::uuid FOR UPDATE;
 IF NOT FOUND OR r.updated_at IS DISTINCT FROM (p_payload->>'expectedUpdatedAt')::timestamptz OR stamp<r.updated_at THEN RAISE EXCEPTION 'Web request conflict' USING ERRCODE='40001';END IF;
 IF NOT EXISTS(SELECT 1 FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid()) THEN RAISE EXCEPTION 'Web command requires journal';END IF;
 SELECT coalesce(max(id),0) INTO before_history FROM private.farmi_web_request_history WHERE request_id=r.id;
 IF mode='status' THEN
  IF (p_payload-array['mode','id','expectedUpdatedAt','expected','occurredAt','next','note'])<>'{}' OR NOT(p_payload?&array['next','note']) OR jsonb_typeof(p_payload->'note') IS DISTINCT FROM 'string' OR r.status IS DISTINCT FROM p_payload->>'expected' OR r.status=p_payload->>'next' THEN RAISE EXCEPTION 'Web status conflict';END IF;
  PERFORM public.farmi_web_request_update(r.id,r.status,p_payload->>'next',p_payload->>'note');
  UPDATE private.farmi_web_requests SET updated_at=stamp WHERE id=r.id;
 ELSIF mode='logistics' THEN
  IF (p_payload-array['mode','id','expectedUpdatedAt','expected','occurredAt','next','fulfillmentMode','courier'])<>'{}' OR NOT(p_payload?&array['next','fulfillmentMode','courier']) OR r.logistics_status IS DISTINCT FROM p_payload->>'expected' THEN RAISE EXCEPTION 'Web logistics conflict';END IF;
  PERFORM public.farmi_web_logistics_update(r.id,r.logistics_status,p_payload->>'next',p_payload->>'fulfillmentMode',p_payload->>'courier');
  UPDATE private.farmi_web_requests SET updated_at=stamp WHERE id=r.id;
 ELSIF mode='prepare' THEN
  IF (p_payload-array['mode','id','expectedUpdatedAt','expected','occurredAt','customerId'])<>'{}' OR NOT(p_payload?'customerId') OR r.status IS DISTINCT FROM p_payload->>'expected' OR r.draft_prepared_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.erp_state e CROSS JOIN LATERAL jsonb_array_elements(coalesce(e.state->'customers','[]')) c WHERE e.user_id=auth.uid() AND c->>'id'=p_payload->>'customerId' AND c->>'active'='true') THEN RAISE EXCEPTION 'Web preparation conflict';END IF;
  PERFORM public.farmi_web_prepare_draft(r.id,p_payload->>'customerId');
  UPDATE private.farmi_web_requests SET draft_prepared_at=stamp WHERE id=r.id;
 ELSE RAISE EXCEPTION 'Unsupported web administration mode';END IF;
 UPDATE private.farmi_web_request_history SET recorded_at=stamp WHERE request_id=r.id AND id>before_history;
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.write_web_admin(jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Delivery pricing changes public offers, so they are cloud-authoritative
-- only. Reuse the original bounds and optimistic version, but derive the
-- new row id and timestamp from the signed command.
CREATE FUNCTION sync_external_candidate.write_delivery_zone(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;ctx sync_gate_candidate.replay_context%rowtype;stamp timestamptz;n text;fee_value numeric;free_from_value numeric;active_value boolean;zone_id uuid;
BEGIN
 PERFORM private.farmi_require_store_admin();
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p?&array['id','expected','name','fee','freeFrom','active','occurredAt']) OR (p-array['id','expected','name','fee','freeFrom','active','occurredAt'])<>'{}' OR jsonb_typeof(p->'fee') IS DISTINCT FROM 'number' OR jsonb_typeof(p->'active') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p->'freeFrom') NOT IN ('null','number') OR NOT pg_input_is_valid(p->>'occurredAt','timestamptz') THEN RAISE EXCEPTION 'Invalid delivery command';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO ctx FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid() AND device=cfg.mirror_device AND epoch=a.epoch;
 IF NOT FOUND OR NOT cfg.enabled OR NOT cfg.online_journal OR a.device IS NOT NULL OR NOT(cfg.node_kind='cloud' AND NOT ctx.is_replay OR cfg.node_kind='local' AND ctx.is_replay) THEN RAISE EXCEPTION 'Cloud delivery authority required';END IF;
 n:=btrim(coalesce(p->>'name',''));fee_value:=(p->>'fee')::numeric;free_from_value:=(p->>'freeFrom')::numeric;active_value:=(p->>'active')::boolean;stamp:=(p->>'occurredAt')::timestamptz;zone_id:=(p->>'id')::uuid;
 IF length(n) NOT BETWEEN 2 AND 100 OR fee_value IS NULL OR fee_value NOT BETWEEN 0 AND 100000 OR fee_value<>round(fee_value,2) OR free_from_value IS NOT NULL AND (free_from_value<=0 OR free_from_value>1000000 OR free_from_value<>round(free_from_value,2)) OR stamp>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Tarifa o zona inválida';END IF;
 PERFORM pg_advisory_xact_lock(823041,3);
 IF zone_id IS NULL THEN
  IF p->>'expected' IS NOT NULL OR (SELECT count(*) FROM private.farmi_delivery_zones)>=100 THEN RAISE EXCEPTION 'Máximo 100 zonas';END IF;
  INSERT INTO private.farmi_delivery_zones(id,name,fee,free_from,active,updated_at,updated_by) VALUES(ctx.operation_id,n,fee_value,free_from_value,active_value,stamp,auth.uid());
 ELSE
  UPDATE private.farmi_delivery_zones SET name=n,fee=fee_value,free_from=free_from_value,active=active_value,updated_at=stamp,updated_by=auth.uid() WHERE id=zone_id AND updated_at=(p->>'expected')::timestamptz AND stamp>=updated_at;
  IF NOT FOUND THEN RAISE EXCEPTION 'Delivery zone conflict' USING ERRCODE='40001';END IF;
 END IF;
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.write_delivery_zone(jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Initialize once under a disabled authority gate. The Local profile reads
-- ONLY verified source snapshot policy metadata, never enabling the target's
-- actual public storefront, portal, or payment methods.
CREATE FUNCTION sync_external_candidate.initialize_policy_shadow() RETURNS boolean
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; source jsonb; settings_json jsonb; methods_json jsonb; item jsonb;
BEGIN
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR UPDATE;
 IF cfg.enabled OR EXISTS(SELECT 1 FROM sync_transport_candidate.store_policy_shadow) THEN RAISE EXCEPTION 'Policy shadow initialization requires disabled pristine fence';END IF;
 IF cfg.node_kind='cloud' THEN
  SELECT to_jsonb(s) INTO STRICT settings_json FROM private.farmi_store_settings s WHERE singleton;
  SELECT jsonb_agg(to_jsonb(m) ORDER BY m.code) INTO methods_json FROM private.farmi_web_payment_methods m;
 ELSE
  IF to_regclass('farmi_restore_target_v1.source_policy') IS NULL THEN RAISE EXCEPTION 'Verified restore policy unavailable';END IF;
  SELECT p.source_policy INTO STRICT source FROM farmi_restore_target_v1.source_policy p JOIN farmi_restore_target_v1.marker m ON m.singleton=p.singleton AND m.restored_checksum=p.source_checksum WHERE p.singleton;
  FOR item IN SELECT value FROM jsonb_each(source) LOOP
   IF encode(sha256(convert_to(item->>'rowsText','UTF8')),'hex') IS DISTINCT FROM item->>'sha256' OR jsonb_array_length((item->>'rowsText')::jsonb) IS DISTINCT FROM (item->>'count')::integer THEN RAISE EXCEPTION 'Verified source policy mismatch';END IF;
  END LOOP;
  SELECT to_jsonb(s) INTO STRICT settings_json FROM jsonb_populate_recordset(NULL::private.farmi_store_settings,(source->'private.farmi_store_settings'->>'rowsText')::jsonb) s WHERE singleton;
  SELECT jsonb_agg(to_jsonb(m) ORDER BY m.code) INTO methods_json FROM jsonb_populate_recordset(NULL::private.farmi_web_payment_methods,(source->'private.farmi_web_payment_methods'->>'rowsText')::jsonb) m;
  IF EXISTS(SELECT 1 FROM private.farmi_store_settings WHERE enabled OR requests_enabled OR wholesale_enabled OR promotions_enabled OR customer_portal_enabled) OR EXISTS(SELECT 1 FROM private.farmi_web_payment_methods WHERE enabled) THEN RAISE EXCEPTION 'Local network publication policy must remain disabled';END IF;
 END IF;
 IF settings_json IS NULL OR jsonb_array_length(methods_json) IS DISTINCT FROM 3 OR (SELECT array_agg(m->>'code' ORDER BY m->>'code') FROM jsonb_array_elements(methods_json)m) IS DISTINCT FROM ARRAY['efectivo_domicilio','efectivo_retiro','transferencia'] THEN RAISE EXCEPTION 'Invalid effective cloud policy';END IF;
 INSERT INTO sync_transport_candidate.store_policy_shadow VALUES(true,settings_json,methods_json);
 INSERT INTO sync_transport_candidate.portal_identity_projection(user_id,email) SELECT c.user_id,u.email FROM private.farmi_store_customers c JOIN auth.users u ON u.id=c.user_id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.initialize_policy_shadow() FROM PUBLIC,anon,authenticated,service_role;

-- Publication policy is an administrator-only cloud mirror. The shadow is
-- the sole policy read by Local admin controls. Local public RPCs keep using
-- the permanently disabled real settings and real payment methods.
CREATE FUNCTION sync_external_candidate.store_policy_revision() RETURNS text
LANGUAGE sql STABLE SET search_path='' SET timezone='UTC' AS $$
 SELECT sync_transport_candidate.hash_json(jsonb_build_object('policy',(SELECT to_jsonb(s) FROM sync_transport_candidate.store_policy_shadow s WHERE singleton),'publication',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.product_id),'[]'::jsonb) FROM private.farmi_store_publication p),'sanitary',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.product_id),'[]'::jsonb) FROM private.farmi_store_sanitary_reviews r)))
$$;
REVOKE ALL ON FUNCTION sync_external_candidate.store_policy_revision() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.farmi_sync_store_policy_read_candidate() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE s sync_transport_candidate.store_policy_shadow%rowtype;
BEGIN
 PERFORM private.farmi_require_store_admin();
 SELECT * INTO STRICT s FROM sync_transport_candidate.store_policy_shadow WHERE singleton;
 RETURN jsonb_build_object('revision',sync_external_candidate.store_policy_revision(),'intake',s.settings->'requests_enabled','portal',s.settings->'customer_portal_enabled',
 'methods',(SELECT jsonb_agg(jsonb_build_object('code',m->'code','enabled',m->'enabled') ORDER BY m->>'code') FROM jsonb_array_elements(s.payment_methods)m),
 'settings',jsonb_build_object('publicationMode','manual','enabled',s.settings->'enabled','wholesaleEnabled',s.settings->'wholesale_enabled','promotionsEnabled',s.settings->'promotions_enabled',
 'pendingConfirmationIds',(SELECT coalesce(jsonb_agg(product_id ORDER BY product_id),'[]') FROM private.farmi_store_publication WHERE NOT manually_confirmed),
 'approvedIds',(SELECT coalesce(jsonb_agg(product_id ORDER BY product_id),'[]') FROM private.farmi_store_publication WHERE manually_confirmed),
 'wholesaleRules',(SELECT coalesce(jsonb_object_agg(product_id,wholesale_min_qty),'{}') FROM private.farmi_store_publication WHERE manually_confirmed AND wholesale_min_qty IS NOT NULL),
 'promotionIds',(SELECT coalesce(jsonb_agg(product_id ORDER BY product_id),'[]') FROM private.farmi_store_publication WHERE manually_confirmed AND promotion_version IS NOT NULL)));
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_store_policy_read_candidate() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_store_policy_read_candidate() TO authenticated;

CREATE FUNCTION sync_external_candidate.write_store_policy(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype; a sync_candidate.authority%rowtype; ctx sync_gate_candidate.replay_context%rowtype; s sync_transport_candidate.store_policy_shadow%rowtype; stamp timestamptz; mode text; field text; enabled_value boolean; product_id_value text; v jsonb; version_value text; min_value integer;review private.farmi_store_sanitary_reviews%rowtype;decision_value text;evidence_value text;valid_value date;today_value date;
BEGIN
 PERFORM private.farmi_require_store_admin();
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p?&array['mode','expectedRevision','occurredAt']) OR NOT pg_input_is_valid(p->>'occurredAt','timestamptz') OR coalesce(p->>'expectedRevision','')!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid store policy command';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO ctx FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid() AND device=cfg.mirror_device AND epoch=a.epoch;
 IF NOT FOUND OR NOT cfg.enabled OR NOT cfg.online_journal OR a.device IS NOT NULL OR NOT(cfg.node_kind='cloud' AND NOT ctx.is_replay OR cfg.node_kind='local' AND ctx.is_replay) THEN RAISE EXCEPTION 'Cloud store authority required';END IF;
 SELECT * INTO STRICT s FROM sync_transport_candidate.store_policy_shadow WHERE singleton FOR UPDATE;
 IF sync_external_candidate.store_policy_revision() IS DISTINCT FROM p->>'expectedRevision' THEN RAISE EXCEPTION 'Store policy conflict' USING ERRCODE='40001';END IF;
 IF cfg.node_kind='cloud' AND (s.settings IS DISTINCT FROM (SELECT to_jsonb(t) FROM private.farmi_store_settings t WHERE singleton) OR s.payment_methods IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.code) FROM private.farmi_web_payment_methods m)) THEN RAISE EXCEPTION 'Cloud publication policy diverged';END IF;
 IF cfg.node_kind='local' AND (EXISTS(SELECT 1 FROM private.farmi_store_settings WHERE enabled OR requests_enabled OR wholesale_enabled OR promotions_enabled OR customer_portal_enabled) OR EXISTS(SELECT 1 FROM private.farmi_web_payment_methods WHERE enabled)) THEN RAISE EXCEPTION 'Local public policy must stay disabled';END IF;
 stamp:=(p->>'occurredAt')::timestamptz;IF stamp>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid store policy event time';END IF;mode:=p->>'mode';
 PERFORM pg_advisory_xact_lock(823041,2);PERFORM pg_advisory_xact_lock(823041,3);
 IF mode='flag' THEN
  IF (p-array['mode','field','enabled','expectedRevision','occurredAt'])<>'{}' OR NOT(p?&array['field','enabled']) OR jsonb_typeof(p->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid store flag';END IF;
  field:=p->>'field';enabled_value:=(p->>'enabled')::boolean;
  IF field IS NULL OR field NOT IN ('enabled','requests_enabled','wholesale_enabled','promotions_enabled','customer_portal_enabled') THEN RAISE EXCEPTION 'Unknown store flag';END IF;
  IF cfg.node_kind='cloud' THEN EXECUTE format('UPDATE private.farmi_store_settings SET %I=$1 WHERE singleton',field) USING enabled_value; END IF;
  UPDATE sync_transport_candidate.store_policy_shadow SET settings=jsonb_set(settings,ARRAY[field],to_jsonb(enabled_value),false) WHERE singleton;
 ELSIF mode='method' THEN
  IF (p-array['mode','code','enabled','expectedRevision','occurredAt'])<>'{}' OR NOT(p?&array['enabled','code']) OR jsonb_typeof(p->'enabled') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid payment method policy';END IF;
  field:=p->>'code';enabled_value:=(p->>'enabled')::boolean;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.payment_methods)m WHERE m->>'code'=field AND (m->>'updated_at')::timestamptz<=stamp) THEN RAISE EXCEPTION 'Invalid payment method or time';END IF;
  IF cfg.node_kind='cloud' THEN UPDATE private.farmi_web_payment_methods SET enabled=enabled_value,updated_at=stamp,updated_by=auth.uid() WHERE code=field; END IF;
  UPDATE sync_transport_candidate.store_policy_shadow SET payment_methods=(SELECT jsonb_agg(CASE WHEN m->>'code'=field THEN m||jsonb_build_object('enabled',enabled_value,'updated_at',stamp,'updated_by',auth.uid()) ELSE m END ORDER BY m->>'code') FROM jsonb_array_elements(s.payment_methods)m) WHERE singleton;
 ELSIF mode='sanitary' THEN
  IF (p-array['mode','productId','decision','evidence','validUntil','expected','expectedRevision','occurredAt'])<>'{}' OR NOT(p?&array['productId','decision','evidence','validUntil','expected']) OR jsonb_typeof(p->'evidence') IS DISTINCT FROM 'string' OR p->>'expected' IS NOT NULL AND NOT pg_input_is_valid(p->>'expected','timestamptz') OR p->>'validUntil' IS NOT NULL AND NOT pg_input_is_valid(p->>'validUntil','date') THEN RAISE EXCEPTION 'Invalid sanitary review';END IF;
  product_id_value:=p->>'productId';decision_value:=p->>'decision';evidence_value:=btrim(p->>'evidence');valid_value:=(p->>'validUntil')::date;today_value:=(stamp AT TIME ZONE 'America/Tegucigalpa')::date;
  IF product_id_value IS NULL OR product_id_value!~'^[0-9]{1,16}$' OR decision_value IS NULL OR decision_value NOT IN ('Venta libre revisada','Producto no medicinal revisado','Restringido / no publicar','Pendiente de revisión') OR length(evidence_value) NOT BETWEEN 10 AND 300 THEN RAISE EXCEPTION 'Invalid sanitary evidence';END IF;
  IF decision_value IN ('Venta libre revisada','Producto no medicinal revisado') AND (valid_value IS NULL OR valid_value<today_value OR valid_value>today_value+365 OR cfg.node_kind='cloud' AND valid_value<(now() AT TIME ZONE 'America/Tegucigalpa')::date) THEN RAISE EXCEPTION 'Invalid sanitary validity';END IF;
  IF decision_value IN ('Restringido / no publicar','Pendiente de revisión') THEN valid_value:=NULL;END IF;
  SELECT x INTO v FROM private.farmi_shared_inventory i CROSS JOIN LATERAL jsonb_array_elements(i.state->'products') x WHERE i.singleton AND x->>'id'=product_id_value AND coalesce(x->>'archivedAt','')='' AND coalesce(x->>'itemType','Producto')<>'Servicio';
  IF v IS NULL THEN RAISE EXCEPTION 'Product unavailable';END IF;
  SELECT * INTO review FROM private.farmi_store_sanitary_reviews WHERE product_id=product_id_value;
  IF review.reviewed_at IS DISTINCT FROM (p->>'expected')::timestamptz OR review.reviewed_at IS NOT NULL AND stamp<review.reviewed_at THEN RAISE EXCEPTION 'Sanitary review conflict' USING ERRCODE='40001';END IF;
  INSERT INTO private.farmi_store_sanitary_reviews(product_id,decision,evidence,valid_until,version,reviewed_at,reviewed_by) VALUES(product_id_value,decision_value,evidence_value,valid_value,private.farmi_store_sanitary_version(v),stamp,auth.uid()) ON CONFLICT(product_id) DO UPDATE SET decision=excluded.decision,evidence=excluded.evidence,valid_until=excluded.valid_until,version=excluded.version,reviewed_at=excluded.reviewed_at,reviewed_by=excluded.reviewed_by RETURNING * INTO review;
  INSERT INTO private.farmi_store_sanitary_history(id,product_id,decision,evidence,valid_until,version,reviewed_at,reviewed_by) VALUES(ctx.operation_id,review.product_id,review.decision,review.evidence,review.valid_until,review.version,review.reviewed_at,review.reviewed_by);
 ELSIF mode IN ('product','wholesale','promotion') THEN
  product_id_value:=p->>'productId';IF product_id_value IS NULL OR product_id_value!~'^[0-9]{1,16}$' THEN RAISE EXCEPTION 'Invalid publication product';END IF;
  SELECT x INTO v FROM private.farmi_shared_inventory i CROSS JOIN LATERAL jsonb_array_elements(i.state->'products') x WHERE i.singleton AND x->>'id'=product_id_value AND coalesce(x->>'archivedAt','')='' AND coalesce(x->>'itemType','Producto')<>'Servicio';
  IF mode='wholesale' THEN
   IF (p-array['mode','productId','minQty','expectedRevision','occurredAt'])<>'{}' OR NOT(p?'minQty') OR jsonb_typeof(p->'minQty') NOT IN ('number','null') OR p->>'minQty' IS NOT NULL AND NOT pg_input_is_valid(p->>'minQty','integer') THEN RAISE EXCEPTION 'Invalid wholesale rule';END IF;
   min_value:=(p->>'minQty')::int;
   IF min_value IS NOT NULL AND (min_value NOT BETWEEN 2 AND 99 OR v IS NULL OR jsonb_typeof(v->'wholesale') IS DISTINCT FROM 'number' OR jsonb_typeof(v->'retail') IS DISTINCT FROM 'number' OR round((v->>'wholesale')::numeric,2)<=0 OR (v->>'wholesale')::numeric>=(v->>'retail')::numeric) THEN RAISE EXCEPTION 'Invalid wholesale pricing';END IF;
   UPDATE private.farmi_store_publication SET wholesale_min_qty=min_value WHERE product_id=product_id_value;IF NOT FOUND THEN RAISE EXCEPTION 'Authorize product first';END IF;
  ELSE
   IF (p-array['mode','productId','approved','expectedRevision','occurredAt'])<>'{}' OR NOT(p?'approved') OR jsonb_typeof(p->'approved') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid product approval';END IF;
   enabled_value:=(p->>'approved')::boolean;
   IF mode='product' THEN
    IF enabled_value THEN
     IF v IS NULL OR ((SELECT count(*) FROM private.farmi_store_publication)>=500 AND NOT EXISTS(SELECT 1 FROM private.farmi_store_publication WHERE product_id=product_id_value)) THEN RAISE EXCEPTION 'Product unavailable or publication limit';END IF;
     INSERT INTO private.farmi_store_publication(product_id,approved_at,approved_by,manually_confirmed) VALUES(product_id_value,stamp,auth.uid(),true) ON CONFLICT(product_id) DO UPDATE SET manually_confirmed=true,approved_at=excluded.approved_at,approved_by=excluded.approved_by WHERE NOT farmi_store_publication.manually_confirmed;
    ELSE DELETE FROM private.farmi_store_publication WHERE product_id=product_id_value;END IF;
   ELSE
    IF enabled_value THEN
     IF v IS NULL OR private.farmi_store_promotion_offer(v,(stamp AT TIME ZONE 'America/Tegucigalpa')::date,false) IS NULL OR (cfg.node_kind='cloud' AND private.farmi_store_promotion_offer(v,(now() AT TIME ZONE 'America/Tegucigalpa')::date,false) IS NULL) THEN RAISE EXCEPTION 'Promotion expired or invalid';END IF;
     version_value:=private.farmi_store_promotion_version(v);
    END IF;
    UPDATE private.farmi_store_publication SET promotion_version=version_value WHERE product_id=product_id_value;IF NOT FOUND THEN RAISE EXCEPTION 'Authorize product first';END IF;
   END IF;
  END IF;
 ELSE RAISE EXCEPTION 'Unsupported store policy mode';END IF;
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.write_store_policy(jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Manual verification only: no accounting collection, sale, payment gateway,
-- invoice or external money movement. Existing append-only event rules and
-- unique transfer reference constraints remain authoritative.
CREATE FUNCTION sync_external_candidate.write_web_payment(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE w private.farmi_web_requests%rowtype;e private.farmi_web_payment_events%rowtype;ctx sync_gate_candidate.replay_context%rowtype;cfg sync_gate_candidate.control%rowtype; s sync_transport_candidate.store_policy_shadow%rowtype;stamp timestamptz;act text;method_value text;amount_value numeric;ref_value text;reason_value text;
BEGIN
 PERFORM private.farmi_require_store_admin();
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p?&array['id','expected','action','method','amount','reference','reason','occurredAt']) OR (p-array['id','expected','action','method','amount','reference','reason','occurredAt'])<>'{}' OR NOT pg_input_is_valid(p->>'occurredAt','timestamptz') OR jsonb_typeof(p->'reason') IS DISTINCT FROM 'string' OR jsonb_typeof(p->'reference') NOT IN ('string','null') OR jsonb_typeof(p->'amount') NOT IN ('number','null') THEN RAISE EXCEPTION 'Invalid web payment';END IF;
 SELECT * INTO ctx FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();IF NOT FOUND THEN RAISE EXCEPTION 'Web payment requires journal';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO STRICT s FROM sync_transport_candidate.store_policy_shadow WHERE singleton;
 IF cfg.node_kind='cloud' AND s.payment_methods IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.code) FROM private.farmi_web_payment_methods m) THEN RAISE EXCEPTION 'Cloud payment policy diverged';END IF;
 act:=p->>'action';stamp:=(p->>'occurredAt')::timestamptz;method_value:=p->>'method';amount_value:=(p->>'amount')::numeric;ref_value:=nullif(btrim(coalesce(p->>'reference','')),'');reason_value:=btrim(p->>'reason');
 IF act IS NULL OR act NOT IN ('Confirmado','Revertido') OR length(reason_value) NOT BETWEEN 5 AND 240 OR length(coalesce(ref_value,''))>80 OR stamp>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid payment evidence';END IF;
 SELECT * INTO w FROM private.farmi_web_requests WHERE id=(p->>'id')::uuid FOR UPDATE;IF NOT FOUND OR stamp<w.created_at THEN RAISE EXCEPTION 'Web request not found or invalid time';END IF;
 SELECT * INTO e FROM private.farmi_web_payment_events WHERE request_id=w.id ORDER BY created_at DESC,id DESC LIMIT 1;
 IF e.id IS DISTINCT FROM (p->>'expected')::uuid OR e.created_at IS NOT NULL AND stamp<=e.created_at THEN RAISE EXCEPTION 'Web payment conflict' USING ERRCODE='40001';END IF;
 IF act='Confirmado' THEN
  IF e.action='Confirmado' OR w.status<>'Atendida' OR w.logistics_status='Cancelado' THEN RAISE EXCEPTION 'Request unavailable for payment confirmation';END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s.payment_methods)m WHERE m->>'code'=method_value AND m->>'enabled'='true') THEN RAISE EXCEPTION 'Payment method not enabled';END IF;
  IF amount_value IS NULL OR amount_value<=0 OR amount_value>1000000 OR amount_value<>round(amount_value,2) OR method_value='transferencia' AND (ref_value IS NULL OR length(ref_value)<3) OR method_value='efectivo_retiro' AND w.fulfillment_mode IS DISTINCT FROM 'Retiro' OR method_value='efectivo_domicilio' AND w.fulfillment_mode IS DISTINCT FROM 'Domicilio' THEN RAISE EXCEPTION 'Invalid payment details';END IF;
 ELSE
  IF e.action IS DISTINCT FROM 'Confirmado' OR method_value IS NOT NULL OR amount_value IS NOT NULL OR ref_value IS NOT NULL THEN RAISE EXCEPTION 'No current confirmation or unexpected reversal fields';END IF;
  method_value:=e.method;amount_value:=e.amount;ref_value:=e.external_reference;
 END IF;
 INSERT INTO private.farmi_web_payment_events(id,request_id,created_at,actor,action,method,amount,external_reference,reason,previous_event) VALUES(ctx.operation_id,w.id,stamp,auth.uid(),act,method_value,amount_value,ref_value,reason_value,e.id);
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.write_web_payment(jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Public customer portal authentication remains exclusively hosted by Testing.
-- A profile/claim is accepted only by its verified Auth owner, independently
-- of ERP commercial authority. It is queued until the paired pull can journal
-- it; the Local public portal stays disabled even while admin parity is kept.
CREATE OR REPLACE FUNCTION public.farmi_portal_register(p_name text,p_type text,p_consent boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v uuid:=private.farmi_require_portal_identity();n text:=btrim(coalesce(p_name,''));cfg sync_gate_candidate.control%rowtype;email_value text;
BEGIN
 IF p_consent IS DISTINCT FROM true OR length(n) NOT BETWEEN 2 AND 100 OR p_type IS NULL OR p_type NOT IN ('Minorista','Mayorista') THEN RAISE EXCEPTION 'Datos inválidos' USING ERRCODE='22023';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled THEN
  INSERT INTO private.farmi_store_customers(user_id,display_name,requested_type) VALUES(v,n,p_type) ON CONFLICT(user_id) DO NOTHING;
 ELSE
  IF cfg.node_kind<>'cloud' OR NOT cfg.online_journal THEN RAISE EXCEPTION 'Portal de clientes desactivado';END IF;
  PERFORM pg_advisory_xact_lock(823041,3);
  SELECT email INTO STRICT email_value FROM auth.users WHERE id=v AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL;
  IF NOT EXISTS(SELECT 1 FROM private.farmi_store_customers WHERE user_id=v) THEN
   INSERT INTO sync_external_candidate.pending_portal_profiles(user_id,display_name,requested_type,email) VALUES(v,n,p_type,email_value) ON CONFLICT(user_id) DO NOTHING;
  END IF;
 END IF;
 RETURN public.farmi_portal_profile();
END $$;
CREATE OR REPLACE FUNCTION public.farmi_portal_profile() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v uuid:=private.farmi_require_portal_identity();
BEGIN
 RETURN (SELECT jsonb_build_object('name',display_name,'requestedType',requested_type,'accountType',account_type,'status',status) FROM
 (SELECT user_id,display_name,requested_type,account_type,status FROM private.farmi_store_customers UNION ALL SELECT user_id,display_name,requested_type,account_type,status FROM sync_external_candidate.pending_portal_profiles) c WHERE c.user_id=v);
END $$;
CREATE OR REPLACE FUNCTION public.farmi_portal_claim_request(p_key uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v uuid:=private.farmi_require_active_portal_customer();r private.farmi_web_requests%rowtype;cfg sync_gate_candidate.control%rowtype;prior uuid;
BEGIN
 IF p_key IS NULL THEN RETURN false;END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 IF NOT cfg.enabled THEN
  SELECT * INTO r FROM private.farmi_web_requests WHERE request_key=p_key AND created_at>=now()-interval '90 days' FOR UPDATE;
  IF NOT FOUND OR (r.portal_customer_id IS NOT NULL AND r.portal_customer_id<>v) THEN RETURN false;END IF;
  UPDATE private.farmi_web_requests SET portal_customer_id=v WHERE id=r.id;RETURN true;
 END IF;
 IF cfg.node_kind<>'cloud' OR NOT cfg.online_journal THEN RAISE EXCEPTION 'Portal de clientes desactivado';END IF;
 PERFORM pg_advisory_xact_lock(823041,3);
 SELECT * INTO r FROM sync_external_candidate.all_web_requests WHERE request_key=p_key AND created_at>=now()-interval '90 days';
 IF NOT FOUND THEN RETURN false;END IF;
 IF r.portal_customer_id IS NOT NULL THEN RETURN r.portal_customer_id=v;END IF;
 SELECT user_id INTO prior FROM sync_external_candidate.pending_portal_claims WHERE request_id=r.id;
 IF FOUND THEN RETURN prior=v;END IF;
 INSERT INTO sync_external_candidate.pending_portal_claims(request_id,user_id) VALUES(r.id,v);
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.farmi_portal_history(p_offset integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='5s' AS $$
DECLARE v uuid:=private.farmi_require_active_portal_customer();
BEGIN
 IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Página inválida';END IF;
 RETURN jsonb_build_object('total',(SELECT count(*) FROM sync_external_candidate.all_web_requests w LEFT JOIN sync_external_candidate.pending_portal_claims c ON c.request_id=w.id WHERE coalesce(w.portal_customer_id,c.user_id)=v),
 'rows',coalesce((SELECT jsonb_agg(jsonb_build_object('reference',left(r.id::text,8),'createdAt',r.created_at,'status',r.status,'logisticsStatus',r.logistics_status,'fulfillmentMode',r.fulfillment_mode,'updatedAt',r.updated_at) ORDER BY r.created_at DESC,r.id) FROM (SELECT w.id,w.created_at,w.status,w.logistics_status,w.fulfillment_mode,w.updated_at FROM sync_external_candidate.all_web_requests w LEFT JOIN sync_external_candidate.pending_portal_claims c ON c.request_id=w.id WHERE coalesce(w.portal_customer_id,c.user_id)=v ORDER BY w.created_at DESC,w.id LIMIT 20 OFFSET p_offset)r),'[]'));
END $$;
CREATE OR REPLACE FUNCTION public.farmi_portal_admin_list(p_offset integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE enabled_value boolean;
BEGIN
 PERFORM private.farmi_require_store_admin();
 IF p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Página inválida';END IF;
 SELECT (settings->>'customer_portal_enabled')::boolean INTO enabled_value FROM sync_transport_candidate.store_policy_shadow WHERE singleton;
 IF NOT FOUND THEN SELECT customer_portal_enabled INTO enabled_value FROM private.farmi_store_settings WHERE singleton;END IF;
 RETURN jsonb_build_object('enabled',enabled_value,'total',((SELECT count(*) FROM private.farmi_store_customers)+(SELECT count(*) FROM sync_external_candidate.pending_portal_profiles)),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC,r.user_id) FROM (
 SELECT * FROM (SELECT c.user_id,c.display_name,c.requested_type,c.account_type,c.status,c.created_at,c.directory_customer_id,c.directory_owner,coalesce(p.email,u.email) email,c.updated_at,false sync_pending FROM private.farmi_store_customers c JOIN auth.users u ON u.id=c.user_id LEFT JOIN sync_transport_candidate.portal_identity_projection p ON p.user_id=c.user_id
 UNION ALL SELECT q.user_id,q.display_name,q.requested_type,q.account_type,q.status,q.created_at,q.directory_customer_id,q.directory_owner,q.email,q.updated_at,true FROM sync_external_candidate.pending_portal_profiles q) both_profiles ORDER BY created_at DESC,user_id LIMIT 20 OFFSET p_offset)r),'[]'));
END $$;
REVOKE ALL ON FUNCTION public.farmi_portal_register(text,text,boolean),public.farmi_portal_profile(),public.farmi_portal_claim_request(uuid),public.farmi_portal_history(integer),public.farmi_portal_admin_list(integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_portal_register(text,text,boolean),public.farmi_portal_profile(),public.farmi_portal_claim_request(uuid),public.farmi_portal_history(integer),public.farmi_portal_admin_list(integer) TO authenticated;

-- The system actor is never a real login and is accepted only inside the
-- verified cloud-to-local replay context. A Local provider placeholder
-- has an independently random credential and no ERP claim.
CREATE FUNCTION sync_external_candidate.portal_system_context(p_kind text) RETURNS sync_gate_candidate.replay_context
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;ctx sync_gate_candidate.replay_context%rowtype;
BEGIN
 PERFORM sync_candidate.require_actor(p_kind);
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 SELECT * INTO ctx FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid() AND device=cfg.mirror_device;
 IF NOT FOUND OR NOT cfg.enabled OR NOT cfg.online_journal OR NOT (cfg.node_kind='cloud' AND NOT ctx.is_replay OR cfg.node_kind='local' AND ctx.is_replay) THEN RAISE EXCEPTION 'Trusted portal mirror context required';END IF;
 RETURN ctx;
END $$;
CREATE FUNCTION sync_external_candidate.apply_portal_register(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE ctx sync_gate_candidate.replay_context%rowtype;c private.farmi_store_customers%rowtype;row_json jsonb; email_value text;uid uuid;
BEGIN
 ctx:=sync_external_candidate.portal_system_context('portal.register');
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p?&array['profileText','email','userId']) OR (p-array['profileText','email','userId'])<>'{}' OR jsonb_typeof(p->'profileText') IS DISTINCT FROM 'string' OR jsonb_typeof(p->'email') IS DISTINCT FROM 'string' OR length(p->>'email') NOT BETWEEN 3 AND 320 THEN RAISE EXCEPTION 'Invalid portal registration';END IF;
 row_json:=(p->>'profileText')::jsonb;c:=jsonb_populate_record(NULL::private.farmi_store_customers,row_json);uid:=(p->>'userId')::uuid;email_value:=p->>'email';
 IF to_jsonb(c) IS DISTINCT FROM row_json OR c.user_id IS DISTINCT FROM uid OR c.status<>'Pendiente' OR c.account_type<>'Minorista' OR c.directory_owner IS NOT NULL OR c.directory_customer_id IS NOT NULL OR c.reviewed_at IS NOT NULL OR c.reviewed_by IS NOT NULL OR c.created_at IS DISTINCT FROM c.updated_at THEN RAISE EXCEPTION 'Invalid pending portal profile';END IF;
 IF NOT ctx.is_replay THEN
  IF NOT EXISTS(SELECT 1 FROM sync_external_candidate.pending_portal_profiles q WHERE q.user_id=uid AND q.operation_id=ctx.operation_id AND q.email=email_value AND (to_jsonb(q)-ARRAY['operation_id','email'])=row_json) OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=uid AND u.deleted_at IS NULL AND NOT(coalesce(u.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active'])) THEN RAISE EXCEPTION 'Portal registration was not verified and staged';END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=uid AND u.email=email_value AND u.raw_app_meta_data->>'farmi_sync_portal_shadow'=uid::text AND NOT(coalesce(u.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active','farmi_admin','farmi_permissions'])) THEN RAISE EXCEPTION 'Independent portal placeholder not confirmed';END IF;
 END IF;
 INSERT INTO private.farmi_store_customers SELECT (c).*;
 INSERT INTO sync_transport_candidate.portal_identity_projection(user_id,email) VALUES(uid,email_value);
END $$;
CREATE FUNCTION sync_external_candidate.apply_portal_claim(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE ctx sync_gate_candidate.replay_context%rowtype;uid uuid;rid uuid;stamp timestamptz;
BEGIN
 ctx:=sync_external_candidate.portal_system_context('portal.claim');
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p?&array['userId','requestId','acceptedAt']) OR (p-array['userId','requestId','acceptedAt'])<>'{}' OR NOT pg_input_is_valid(p->>'acceptedAt','timestamptz') THEN RAISE EXCEPTION 'Invalid portal claim';END IF;
 uid:=(p->>'userId')::uuid;rid:=(p->>'requestId')::uuid;stamp:=(p->>'acceptedAt')::timestamptz;
 IF NOT ctx.is_replay AND NOT EXISTS(SELECT 1 FROM sync_external_candidate.pending_portal_claims c WHERE c.request_id=rid AND c.user_id=uid AND c.operation_id=ctx.operation_id AND c.accepted_at=stamp) THEN RAISE EXCEPTION 'Portal claim not verified and staged';END IF;
 -- Claim authorization was verified before staging. A later suspension
 -- hides the history, but never allows another account to claim it.
 UPDATE private.farmi_web_requests SET portal_customer_id=uid WHERE id=rid AND portal_customer_id IS NULL AND created_at>=stamp-interval '90 days' AND created_at<=stamp;
 IF NOT FOUND THEN RAISE EXCEPTION 'Portal claim conflict';END IF;
END $$;
CREATE FUNCTION sync_external_candidate.apply_portal_email(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE ctx sync_gate_candidate.replay_context%rowtype;uid uuid;email_value text;
BEGIN
 ctx:=sync_external_candidate.portal_system_context('portal.email');
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p?&array['userId','expected','email']) OR (p-array['userId','expected','email'])<>'{}' OR jsonb_typeof(p->'email') IS DISTINCT FROM 'string' OR length(p->>'email') NOT BETWEEN 3 AND 320 THEN RAISE EXCEPTION 'Invalid portal email projection';END IF;
 uid:=(p->>'userId')::uuid;email_value:=p->>'email';
 IF NOT ctx.is_replay AND NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=uid AND u.email=email_value AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL AND NOT u.is_anonymous AND NOT(coalesce(u.raw_app_meta_data,'{}')?|array['farmi_role','farmi_active'])) THEN RAISE EXCEPTION 'Unverified portal email';END IF;
 UPDATE sync_transport_candidate.portal_identity_projection SET email=email_value WHERE user_id=uid AND email=p->>'expected';
 IF NOT FOUND THEN RAISE EXCEPTION 'Portal email conflict';END IF;
END $$;
CREATE FUNCTION sync_external_candidate.write_portal_review(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' SET timezone='UTC' AS $$
DECLARE cfg sync_gate_candidate.control%rowtype;a sync_candidate.authority%rowtype;ctx sync_gate_candidate.replay_context%rowtype;r private.farmi_store_customers%rowtype;stamp timestamptz;uid uuid;
BEGIN
 PERFORM private.farmi_require_store_admin();
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p?&array['id','expected','expectedUpdatedAt','status','type','customerId','occurredAt']) OR (p-array['id','expected','expectedUpdatedAt','status','type','customerId','occurredAt'])<>'{}' OR NOT pg_input_is_valid(p->>'expectedUpdatedAt','timestamptz') OR NOT pg_input_is_valid(p->>'occurredAt','timestamptz') THEN RAISE EXCEPTION 'Invalid portal review';END IF;
 SELECT * INTO STRICT cfg FROM sync_gate_candidate.control WHERE singleton FOR SHARE;SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO ctx FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid() AND device=cfg.mirror_device AND epoch=a.epoch;
 IF NOT FOUND OR NOT cfg.enabled OR NOT cfg.online_journal OR a.device IS NOT NULL OR NOT(cfg.node_kind='cloud' AND NOT ctx.is_replay OR cfg.node_kind='local' AND ctx.is_replay) THEN RAISE EXCEPTION 'Cloud portal authority required';END IF;
 uid:=(p->>'id')::uuid;stamp:=(p->>'occurredAt')::timestamptz;SELECT * INTO r FROM private.farmi_store_customers WHERE user_id=uid FOR UPDATE;
 IF NOT FOUND OR r.status IS DISTINCT FROM p->>'expected' OR r.updated_at IS DISTINCT FROM (p->>'expectedUpdatedAt')::timestamptz OR stamp<r.updated_at OR stamp>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Portal review conflict' USING ERRCODE='40001';END IF;
 PERFORM public.farmi_portal_admin_review(uid,r.status,p->>'status',p->>'type',p->>'customerId');
 UPDATE private.farmi_store_customers SET reviewed_at=stamp,updated_at=stamp WHERE user_id=uid;
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.portal_system_context(text),sync_external_candidate.apply_portal_register(jsonb),sync_external_candidate.apply_portal_claim(jsonb),sync_external_candidate.apply_portal_email(jsonb),sync_external_candidate.write_portal_review(jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- If a confirmed marker survived a browser crash before the second draft
-- workspace write, only its original administrator may recover that exact
-- existing intent. An issued/cancelled/removed order is never reproduced.
CREATE FUNCTION public.farmi_sync_web_draft_recovery_candidate(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r private.farmi_web_requests%rowtype;
BEGIN
 PERFORM private.farmi_require_store_admin();
 SELECT * INTO r FROM private.farmi_web_requests WHERE id=p_id;
 IF NOT FOUND OR r.draft_prepared_at IS NULL OR r.draft_prepared_by IS DISTINCT FROM auth.uid() OR r.draft_customer_id IS NULL OR r.status<>'Atendida' OR r.logistics_status NOT IN ('Sin iniciar','Confirmado') OR r.erp_order_id IS NOT NULL OR r.erp_order_number IS NOT NULL OR r.erp_order_state IS NOT NULL OR r.erp_invoice_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.erp_state e CROSS JOIN LATERAL jsonb_array_elements(coalesce(e.state->'customers','[]')) c WHERE e.user_id=auth.uid() AND c->>'id'=r.draft_customer_id AND c->>'active'='true')
 OR EXISTS(SELECT 1 FROM public.farmi_account_workspaces w CROSS JOIN LATERAL jsonb_array_elements(coalesce(w.payload->'drafts','[]')) d WHERE w.user_id=auth.uid() AND w.scope='order_drafts' AND d->>'id'='web-'||r.id::text) THEN RAISE EXCEPTION 'Prepared request already linked, present or unavailable';END IF;
 RETURN jsonb_build_object('draftId','web-'||r.id::text,'customerId',r.draft_customer_id,'items',r.items);
END $$;
REVOKE ALL ON FUNCTION public.farmi_sync_web_draft_recovery_candidate(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_sync_web_draft_recovery_candidate(uuid) TO authenticated;
