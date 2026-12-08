-- Experimental read contract. Disposable database only. Not a migration.
-- No partial snapshot may enter the existing write path.
BEGIN;
CREATE FUNCTION private.farmi_candidate_snapshot() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE meta jsonb; result jsonb;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF meta->>'farmi_role'<>'Solo lectura' AND NOT private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) THEN
  RAISE EXCEPTION 'Inventory read permission required' USING ERRCODE='42501';
 END IF;
 -- One statement: both revisions and payload originate from the same MVCC snapshot.
 SELECT jsonb_build_object('state',coalesce(o.state,'{}'::jsonb)||i.state,
  'inventory_revision',i.revision,'personal_revision',o.updated_at)
 INTO result FROM private.farmi_shared_inventory i
 LEFT JOIN public.erp_state o ON o.user_id=auth.uid() WHERE i.singleton;
 IF result IS NULL THEN RAISE EXCEPTION 'Shared inventory not initialized' USING ERRCODE='55000'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.farmi_candidate_snapshot() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.farmi_candidate_core() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE snapshot jsonb:=private.farmi_candidate_snapshot(); manifest jsonb:='{}'; k text;
 keys constant text[]:=array['sales','purchases','purchaseCostHistory','inventoryMovements','lotKardex','accountingEntries','paymentTransactions','cashMovements'];
BEGIN
 FOREACH k IN ARRAY keys LOOP
  IF snapshot->'state' ? k THEN
   IF jsonb_typeof(snapshot->'state'->k) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid history' USING ERRCODE='22023'; END IF;
   manifest:=manifest||jsonb_build_object(k,jsonb_array_length(snapshot->'state'->k));
  END IF;
 END LOOP;
 RETURN (snapshot-'state')||jsonb_build_object('state',(snapshot->'state')-keys,'history_counts',manifest,'complete',false);
END $$;

CREATE FUNCTION public.farmi_candidate_history_legacy(p_scope text,p_inventory_revision uuid,p_personal_revision timestamptz,p_offset integer,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE snapshot jsonb:=private.farmi_candidate_snapshot(); records jsonb; result jsonb;
BEGIN
 IF p_scope IS NULL OR p_scope NOT IN ('sales','purchases','purchaseCostHistory','inventoryMovements','lotKardex','accountingEntries','paymentTransactions','cashMovements')
 OR p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 250 THEN
  RAISE EXCEPTION 'Invalid history page' USING ERRCODE='22023';
 END IF;
 IF (snapshot->>'inventory_revision')::uuid IS DISTINCT FROM p_inventory_revision OR (snapshot->>'personal_revision')::timestamptz IS DISTINCT FROM p_personal_revision THEN
  RAISE EXCEPTION 'Snapshot revision conflict' USING ERRCODE='40001';
 END IF;
 records:=snapshot->'state'->p_scope;
 IF jsonb_typeof(records) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Unavailable history' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(payload ORDER BY n),'[]'::jsonb) INTO result
 FROM jsonb_array_elements(records) WITH ORDINALITY t(payload,n)
 WHERE n>p_offset AND n<=p_offset::bigint+p_limit;
 RETURN jsonb_build_object('scope',p_scope,'offset',p_offset,'total',jsonb_array_length(records),'rows',result,
  'inventory_revision',p_inventory_revision,'personal_revision',p_personal_revision);
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_core(),public.farmi_candidate_history_legacy(text,uuid,timestamptz,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_core(),public.farmi_candidate_history_legacy(text,uuid,timestamptz,integer,integer) TO authenticated;


-- Disposable lot-ledger projection. Existing rows remain authoritative.
CREATE TABLE private.farmi_lot_kardex_rows(ordinal bigint PRIMARY KEY CHECK(ordinal>0),payload jsonb NOT NULL);
ALTER TABLE private.farmi_lot_kardex_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.farmi_lot_kardex_rows FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.farmi_sync_lot_kardex_rows() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE records jsonb;
BEGIN
 IF TG_OP='DELETE' THEN DELETE FROM private.farmi_lot_kardex_rows;RETURN OLD;END IF;
 IF TG_OP='UPDATE' AND NEW.state->'lotKardex' IS NOT DISTINCT FROM OLD.state->'lotKardex' THEN RETURN NEW;END IF;
 records:=coalesce(nullif(NEW.state->'lotKardex','null'::jsonb),'[]');
 IF jsonb_typeof(records) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid lot ledger' USING ERRCODE='22023';END IF;
 INSERT INTO private.farmi_lot_kardex_rows(ordinal,payload)
 SELECT n,r FROM jsonb_array_elements(records) WITH ORDINALITY t(r,n)
 LEFT JOIN private.farmi_lot_kardex_rows existing ON existing.ordinal=n
 WHERE existing.ordinal IS NULL OR existing.payload IS DISTINCT FROM r
 ON CONFLICT(ordinal) DO UPDATE SET payload=EXCLUDED.payload;
 DELETE FROM private.farmi_lot_kardex_rows WHERE ordinal>jsonb_array_length(records);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.farmi_sync_lot_kardex_rows() FROM PUBLIC,anon,authenticated;
INSERT INTO private.farmi_lot_kardex_rows(ordinal,payload)
SELECT n,r FROM private.farmi_shared_inventory i CROSS JOIN LATERAL jsonb_array_elements(coalesce(nullif(i.state->'lotKardex','null'::jsonb),'[]')) WITH ORDINALITY t(r,n) WHERE i.singleton;
CREATE TRIGGER farmi_lot_kardex_rows_sync AFTER INSERT OR UPDATE OF state OR DELETE ON private.farmi_shared_inventory FOR EACH ROW EXECUTE FUNCTION private.farmi_sync_lot_kardex_rows();

-- Pages now use indexed ordinal bounds, not a reconstruction of the entire JSON
-- snapshot. The core manifest remains authoritative and independently checked.
CREATE FUNCTION public.farmi_candidate_history(p_scope text,p_inventory_revision uuid,p_personal_revision timestamptz,p_offset integer,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE meta jsonb; inv_rev uuid; own_rev timestamptz; total bigint; result jsonb; hi bigint;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF meta->>'farmi_role'<>'Solo lectura' AND NOT private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) THEN RAISE EXCEPTION 'Inventory read permission required' USING ERRCODE='42501';END IF;
 IF p_scope IS NULL OR p_scope NOT IN ('sales','purchases','purchaseCostHistory','inventoryMovements','lotKardex','accountingEntries','paymentTransactions','cashMovements') OR p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Invalid history page' USING ERRCODE='22023';END IF;
 SELECT revision INTO inv_rev FROM private.farmi_shared_inventory WHERE singleton;
 IF NOT FOUND OR inv_rev IS DISTINCT FROM p_inventory_revision THEN RAISE EXCEPTION 'Snapshot revision conflict' USING ERRCODE='40001';END IF;
 SELECT updated_at INTO own_rev FROM public.erp_state WHERE user_id=auth.uid();
 IF own_rev IS DISTINCT FROM p_personal_revision THEN RAISE EXCEPTION 'Snapshot revision conflict' USING ERRCODE='40001';END IF;
 hi:=p_offset::bigint+p_limit;
 CASE p_scope
 WHEN 'sales' THEN
  SELECT coalesce(max(ordinal),0) INTO total FROM private.farmi_sale_history_rows WHERE owner_id=auth.uid();
  SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') INTO result FROM private.farmi_sale_history_rows WHERE owner_id=auth.uid() AND ordinal>p_offset AND ordinal<=hi;
 WHEN 'purchases' THEN
  SELECT coalesce(max(ordinal),0) INTO total FROM private.farmi_purchase_history_rows WHERE owner_id=auth.uid();
  SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') INTO result FROM private.farmi_purchase_history_rows WHERE owner_id=auth.uid() AND ordinal>p_offset AND ordinal<=hi;
 WHEN 'purchaseCostHistory' THEN
  SELECT coalesce(max(ordinal),0) INTO total FROM private.farmi_purchase_cost_rows WHERE owner_id=auth.uid();
  SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') INTO result FROM private.farmi_purchase_cost_rows WHERE owner_id=auth.uid() AND ordinal>p_offset AND ordinal<=hi;
 WHEN 'inventoryMovements' THEN
  SELECT coalesce(max(ordinal),0) INTO total FROM private.farmi_inventory_movement_rows;
  SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') INTO result FROM private.farmi_inventory_movement_rows WHERE ordinal>p_offset AND ordinal<=hi;
 WHEN 'lotKardex' THEN
  SELECT coalesce(max(ordinal),0) INTO total FROM private.farmi_lot_kardex_rows;
  SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') INTO result FROM private.farmi_lot_kardex_rows WHERE ordinal>p_offset AND ordinal<=hi;
 WHEN 'accountingEntries' THEN
  SELECT coalesce(max(ordinal),0) INTO total FROM private.farmi_accounting_history_rows WHERE owner_id=auth.uid() AND scope=p_scope;
  SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') INTO result FROM private.farmi_accounting_history_rows WHERE owner_id=auth.uid() AND scope=p_scope AND ordinal>p_offset AND ordinal<=hi;
 ELSE
  SELECT coalesce(max(ordinal),0) INTO total FROM private.farmi_financial_history_rows WHERE owner_id=auth.uid() AND scope=p_scope;
  SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') INTO result FROM private.farmi_financial_history_rows WHERE owner_id=auth.uid() AND scope=p_scope AND ordinal>p_offset AND ordinal<=hi;
 END CASE;
 IF jsonb_array_length(result)<>least(p_limit,greatest(0,total-p_offset)) THEN RAISE EXCEPTION 'Incomplete history projection' USING ERRCODE='55000';END IF;
 RETURN jsonb_build_object('scope',p_scope,'offset',p_offset,'total',total,'rows',result,'inventory_revision',inv_rev,'personal_revision',own_rev);
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_history(text,uuid,timestamptz,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_history(text,uuid,timestamptz,integer,integer) TO authenticated;

UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' WHERE id='11111111-1111-4111-8111-111111111111';
UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' WHERE id='22222222-2222-4222-8222-222222222222';
INSERT INTO public.erp_state(user_id,state) VALUES
 ('11111111-1111-4111-8111-111111111111',jsonb_build_object(
 'sales',(SELECT jsonb_agg(jsonb_build_object('id',n,'invoiceNumber','PROJ-'||n,'items',jsonb_build_array(jsonb_build_object('productId',1,'qty',1))) ORDER BY n) FROM generate_series(1,2500)n),
 'purchases',(SELECT jsonb_agg(jsonb_build_object('id',n,'total',10) ORDER BY n) FROM generate_series(1,501)n),
 'purchaseCostHistory',(SELECT jsonb_agg(jsonb_build_object('id',n,'cost',10) ORDER BY n) FROM generate_series(1,501)n),
 'accountingEntries',(SELECT jsonb_agg(jsonb_build_object('id','A-'||n,'lines','[]'::jsonb) ORDER BY n) FROM generate_series(1,501)n),
 'paymentTransactions',(SELECT jsonb_agg(jsonb_build_object('id',n,'amount',10) ORDER BY n) FROM generate_series(1,501)n),
 'cashMovements',(SELECT jsonb_agg(jsonb_build_object('id',n,'amount',10) ORDER BY n) FROM generate_series(1,501)n))),
 ('22222222-2222-4222-8222-222222222222','{"sales":[{"id":99999,"invoiceNumber":"PROJ-OTHER"}],"purchaseCostHistory":[{"id":99999}]}');
UPDATE private.farmi_shared_inventory SET state=jsonb_build_object('products','[]'::jsonb,
 'inventoryMovements',(SELECT jsonb_agg(jsonb_build_object('id',n,'referenceId',n,'note',repeat('X',80)) ORDER BY n) FROM generate_series(1,10000)n),
 'lotKardex',(SELECT jsonb_agg(jsonb_build_object('id','L-'||n,'quantity',1) ORDER BY n) FROM generate_series(1,501)n)),revision=gen_random_uuid() WHERE singleton;

SET ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
DO $$ DECLARE core jsonb; p jsonb; old_page jsonb; rows jsonb; full_read jsonb; inv uuid; personal timestamptz; k text; n integer; started timestamptz; legacy_ms numeric; projected_ms numeric; BEGIN
 core:=public.farmi_candidate_core();full_read:=public.farmi_shared_inventory_read();
 inv:=(core->>'inventory_revision')::uuid;personal:=(core->>'personal_revision')::timestamptz;
 FOR k IN SELECT jsonb_object_keys(core->'history_counts') LOOP
  rows:='[]';n:=0;
  WHILE n<(core->'history_counts'->>k)::int LOOP
   p:=public.farmi_candidate_history(k,inv,personal,n,250);
   old_page:=public.farmi_candidate_history_legacy(k,inv,personal,n,250);
   IF p IS DISTINCT FROM old_page THEN RAISE EXCEPTION 'Projection page mismatch: % offset %',k,n;END IF;
   rows:=rows||(p->'rows');n:=n+250;
  END LOOP;
  IF rows IS DISTINCT FROM full_read->'state'->k THEN RAISE EXCEPTION 'Projection reconstruction mismatch: %',k;END IF;
 END LOOP;
 BEGIN PERFORM public.farmi_candidate_history('sales',gen_random_uuid(),personal,0,250);RAISE EXCEPTION 'Stale revision accepted';EXCEPTION WHEN serialization_failure THEN NULL;END;
 BEGIN PERFORM public.farmi_candidate_history('sales',inv,personal,0,251);RAISE EXCEPTION 'Oversized page accepted';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 started:=clock_timestamp();
 FOR n IN 0..39 LOOP PERFORM public.farmi_candidate_history_legacy('inventoryMovements',inv,personal,n*250,250);END LOOP;
 legacy_ms:=extract(epoch FROM clock_timestamp()-started)*1000;
 started:=clock_timestamp();
 FOR n IN 0..39 LOOP PERFORM public.farmi_candidate_history('inventoryMovements',inv,personal,n*250,250);END LOOP;
 projected_ms:=extract(epoch FROM clock_timestamp()-started)*1000;
 RAISE NOTICE 'FARMI_PROJECTED_HYDRATION movements=10000 pages=40 legacy_ms=% indexed_ms=%',legacy_ms,projected_ms;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
DO $$ DECLARE c jsonb;p jsonb;BEGIN
 c:=public.farmi_candidate_core();
 p:=public.farmi_candidate_history('sales',(c->>'inventory_revision')::uuid,(c->>'personal_revision')::timestamptz,0,250);
 IF p->'rows' IS DISTINCT FROM '[{"id":99999,"invoiceNumber":"PROJ-OTHER"}]'::jsonb THEN RAISE EXCEPTION 'Projected account isolation failed';END IF;
 BEGIN PERFORM count(*) FROM private.farmi_sale_history_rows;RAISE EXCEPTION 'Direct access permitted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $$;
RESET ROLE;
-- Exercise projection synchronization after append, prepend and truncation.
UPDATE private.farmi_shared_inventory SET state=jsonb_set(state,'{lotKardex}',(state->'lotKardex')||'[{"id":"L-new","quantity":2}]'::jsonb),revision=gen_random_uuid() WHERE singleton;
UPDATE public.erp_state SET state=jsonb_set(state,'{purchaseCostHistory}','[{"id":90001}]'::jsonb||(state->'purchaseCostHistory')),updated_at=clock_timestamp() WHERE user_id='11111111-1111-4111-8111-111111111111';
DO $$ BEGIN
 IF (SELECT jsonb_agg(payload ORDER BY ordinal) FROM private.farmi_lot_kardex_rows) IS DISTINCT FROM (SELECT state->'lotKardex' FROM private.farmi_shared_inventory WHERE singleton) THEN RAISE EXCEPTION 'Appended lot ledger mismatch';END IF;
 IF (SELECT jsonb_agg(payload ORDER BY ordinal) FROM private.farmi_purchase_cost_rows WHERE owner_id='11111111-1111-4111-8111-111111111111') IS DISTINCT FROM (SELECT state->'purchaseCostHistory' FROM public.erp_state WHERE user_id='11111111-1111-4111-8111-111111111111') THEN RAISE EXCEPTION 'Prepended cost history mismatch';END IF;
END $$;
UPDATE private.farmi_shared_inventory SET state=jsonb_set(state,'{lotKardex}','[]'),revision=gen_random_uuid() WHERE singleton;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM private.farmi_lot_kardex_rows) THEN RAISE EXCEPTION 'Lot projection restore mismatch';END IF;END $$;
SET ROLE anon;
DO $$ BEGIN BEGIN PERFORM public.farmi_candidate_history('sales',gen_random_uuid(),NULL,0,250);RAISE EXCEPTION 'Anonymous projection allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END $$;
RESET ROLE;
ROLLBACK;
