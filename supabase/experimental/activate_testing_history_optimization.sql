-- Testing-only activation package. Never apply automatically to production.
-- Derived from passing disposable contracts; no synthetic fixtures or data mutations.
LOCK TABLE private.farmi_shared_inventory IN SHARE ROW EXCLUSIVE MODE;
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


REVOKE ALL ON FUNCTION public.farmi_candidate_core() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_core() TO authenticated;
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


DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM private.farmi_shared_inventory WHERE singleton AND coalesce(nullif(state->'lotKardex','null'::jsonb),'[]') IS DISTINCT FROM (SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') FROM private.farmi_lot_kardex_rows)) THEN RAISE EXCEPTION 'Lot ledger backfill mismatch';END IF;
END $$;
CREATE FUNCTION public.farmi_candidate_purchase_incremental(p_inventory_revision uuid,p_personal_revision timestamptz,p_changed_products jsonb,p_patch jsonb,p_additions jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; meta jsonb; k text; base jsonb; added jsonb; merged jsonb; products jsonb; combined jsonb;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF auth.uid() IS NULL OR meta->>'farmi_role'='Solo lectura' OR NOT private.farmi_has_module(meta,array['compras']) THEN RAISE EXCEPTION 'Purchase permission required' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_additions) IS DISTINCT FROM 'object' OR jsonb_typeof(p_changed_products) IS DISTINCT FROM 'array' OR octet_length(p_patch::text)+octet_length(p_additions::text)+octet_length(p_changed_products::text)>25000000 THEN RAISE EXCEPTION 'Invalid purchase delta' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_patch) x WHERE x NOT IN ('inventoryLots','payables')) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_additions) x WHERE x NOT IN ('purchases','purchaseCostHistory','inventoryMovements','lotKardex')) OR NOT (p_additions ?& array['purchases','purchaseCostHistory','inventoryMovements']) THEN RAISE EXCEPTION 'Invalid purchase delta fields' USING ERRCODE='22023'; END IF;
 SELECT * INTO inv FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
 IF NOT FOUND OR inv.revision IS DISTINCT FROM p_inventory_revision THEN RAISE EXCEPTION 'Inventory revision conflict' USING ERRCODE='40001'; END IF;
 SELECT * INTO own FROM public.erp_state WHERE user_id=auth.uid() FOR UPDATE;
 IF own.updated_at IS DISTINCT FROM p_personal_revision THEN RAISE EXCEPTION 'Personal revision conflict' USING ERRCODE='40001'; END IF;
 products:=coalesce(inv.state->'products','[]');
 IF jsonb_array_length(p_changed_products)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_changed_products) d WHERE jsonb_typeof(d->'id') IS DISTINCT FROM 'number' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) p WHERE p->'id'=d->'id')) OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_changed_products) d GROUP BY d->>'id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Invalid changed products' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(coalesce(d.v,p.v) ORDER BY p.n),'[]') INTO merged FROM jsonb_array_elements(products) WITH ORDINALITY p(v,n) LEFT JOIN LATERAL (SELECT value v FROM jsonb_array_elements(p_changed_products) WHERE value->'id'=p.v->'id') d ON true;
 p_patch:=p_patch||jsonb_build_object('products',merged);
 FOR k IN SELECT jsonb_object_keys(p_additions) LOOP
  base:=coalesce(CASE WHEN k IN ('inventoryMovements','lotKardex') THEN inv.state->k ELSE own.state->k END,'[]');
  added:=p_additions->k;
  IF jsonb_typeof(base) IS DISTINCT FROM 'array' OR jsonb_typeof(added) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid history' USING ERRCODE='22023'; END IF;
  IF jsonb_array_length(added)=0 OR (k='purchases' AND jsonb_array_length(added)<>1) THEN RAISE EXCEPTION 'Invalid addition count' USING ERRCODE='22023'; END IF;
  combined:=CASE WHEN k IN ('purchases','purchaseCostHistory') THEN added||base ELSE base||added END;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(combined) r WHERE coalesce(jsonb_typeof(r->'id'),'') NOT IN ('string','number') OR btrim(coalesce(r->>'id',''))='') THEN RAISE EXCEPTION 'Invalid identifier' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(combined) r GROUP BY r->>'id' HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate identifier' USING ERRCODE='23505'; END IF;
  p_patch:=p_patch||jsonb_build_object(k,combined);
 END LOOP;
 -- All existing permissions, stock, weighted cost, debt and invoice checks remain authoritative.
 RETURN public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,p_patch);
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_purchase_incremental(uuid,timestamptz,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_purchase_incremental(uuid,timestamptz,jsonb,jsonb,jsonb) TO authenticated;

CREATE FUNCTION public.farmi_candidate_report_period(p_scope text,p_inventory_revision uuid,p_personal_revision timestamptz,p_from text,p_to text,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE meta jsonb; inv_rev uuid; own_rev timestamptz; result jsonb;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF auth.uid() IS NULL OR NOT private.farmi_has_module(meta,array['reportes']) THEN RAISE EXCEPTION 'Report permission required' USING ERRCODE='42501'; END IF;
 IF p_scope IS NULL OR p_scope NOT IN ('purchases','inventoryMovements','paymentTransactions','cashMovements','cashClosures') OR p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 250 OR (coalesce(p_from,'')<>'' AND p_from !~ '^\d{4}-\d{2}-\d{2}$') OR (coalesce(p_to,'')<>'' AND p_to !~ '^\d{4}-\d{2}-\d{2}$') THEN RAISE EXCEPTION 'Invalid report period' USING ERRCODE='22023'; END IF;
 SELECT revision INTO inv_rev FROM private.farmi_shared_inventory WHERE singleton;
 IF NOT FOUND OR inv_rev IS DISTINCT FROM p_inventory_revision THEN RAISE EXCEPTION 'Inventory revision conflict' USING ERRCODE='40001'; END IF;
 SELECT updated_at INTO own_rev FROM public.erp_state WHERE user_id=auth.uid();
 IF own_rev IS DISTINCT FROM p_personal_revision THEN RAISE EXCEPTION 'Personal revision conflict' USING ERRCODE='40001'; END IF;
 WITH source AS (
  SELECT ordinal,payload FROM private.farmi_purchase_history_rows WHERE owner_id=auth.uid() AND p_scope='purchases'
  UNION ALL SELECT ordinal,payload FROM private.farmi_inventory_movement_rows WHERE p_scope='inventoryMovements'
  UNION ALL SELECT ordinal,payload FROM private.farmi_financial_history_rows WHERE owner_id=auth.uid() AND scope=p_scope
 ), days AS (
  SELECT ordinal,payload,CASE WHEN payload->>'date' ~ '^\d{4}-\d{2}-\d{2}$' THEN payload->>'date'
  WHEN pg_input_is_valid(payload->>'date','timestamp with time zone') THEN to_char((payload->>'date')::timestamptz AT TIME ZONE 'America/Tegucigalpa','YYYY-MM-DD') ELSE '' END AS day
  FROM source
 ), selected AS MATERIALIZED (
  SELECT ordinal,payload FROM days WHERE day<>'' AND (coalesce(p_from,'')='' OR day>=p_from) AND (coalesce(p_to,'')='' OR day<=p_to)
 ), page AS (SELECT ordinal,payload FROM selected ORDER BY ordinal OFFSET p_offset LIMIT p_limit)
 SELECT jsonb_build_object('scope',p_scope,'inventory_revision',inv_rev,'personal_revision',own_rev,'offset',p_offset,'total',(SELECT count(*) FROM selected),'rows',coalesce((SELECT jsonb_agg(payload ORDER BY ordinal) FROM page),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_report_period(text,uuid,timestamptz,text,text,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_report_period(text,uuid,timestamptz,text,text,integer,integer) TO authenticated;


