-- CANDIDATE ONLY. External requests are non-reserving, and cannot be
-- commercial writes while the device has exclusive inventory authority.
-- Preserve verified challenge, original product/quantity/price and delivery
-- rules, exact request idempotence and combined queue/rate limits.
CREATE SCHEMA sync_external_candidate;
REVOKE ALL ON SCHEMA sync_external_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_external_candidate.pending_web_requests (LIKE private.farmi_web_requests INCLUDING ALL);
ALTER TABLE sync_external_candidate.pending_web_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_external_candidate.pending_web_requests FROM PUBLIC,anon,authenticated,service_role;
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
DECLARE result jsonb;r sync_external_candidate.pending_web_requests%rowtype;previous text[];
BEGIN
 IF p_after IS NULL OR p_after<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid mirror cursor';END IF;
 PERFORM 1 FROM sync_gate_candidate.control WHERE singleton FOR SHARE;
 PERFORM 1 FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 PERFORM sync_identity_candidate.require_mirror_device(p_device,p_epoch,p_fingerprint);
 PERFORM pg_advisory_xact_lock(823041,3);
 previous:=sync_identity_candidate.enter_service_actor('00000000-0000-4000-8000-000000000000'::uuid);
 FOR r IN SELECT * FROM sync_external_candidate.pending_web_requests ORDER BY created_at,id LIMIT p_limit FOR UPDATE LOOP
  PERFORM sync_mirror_candidate.enqueue_cloud(p_device,p_epoch,r.id,'web.intake',jsonb_build_object('requestText',to_jsonb(r)::text));
  DELETE FROM sync_external_candidate.pending_web_requests WHERE id=r.id;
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
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION sync_external_candidate.initialize_policy_shadow() FROM PUBLIC,anon,authenticated,service_role;
