-- Disposable integration only; not a migration. No hosted database changes.
BEGIN;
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
DO $$
DECLARE actor uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; after_read jsonb; p jsonb; pid bigint; qty numeric; cst numeric; changes jsonb; additions jsonb; patch jsonb; receipt jsonb; debt jsonb; started timestamptz;
BEGIN
 UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Compras","farmi_permissions":["compras","proveedores"]}' WHERE id=actor;
 UPDATE private.farmi_shared_inventory SET state=jsonb_set(state,'{products,0,cost}','10') WHERE singleton AND (state->'products'->0->'cost') IS NULL;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();
 SELECT x INTO p FROM jsonb_array_elements(r->'state'->'products') x WHERE (x->>'stock')::numeric>=1 AND (x->>'cost')::numeric>0 ORDER BY (x->>'id')::bigint LIMIT 1;
 IF p IS NULL THEN RAISE EXCEPTION 'Missing purchase fixture'; END IF;
 pid:=(p->>'id')::bigint;qty:=(p->>'stock')::numeric;cst:=(p->>'cost')::numeric;
 changes:=jsonb_build_array(p||jsonb_build_object('stock',qty+2));
 receipt:=jsonb_build_object('id',99502,'supplier','Incremental test supplier','total',2*cst,'paymentMethod','Crédito','invoiceNumber','INC-99502','dueDate','2099-12-31');
 debt:=jsonb_build_object('id',99503,'purchaseId',99502,'supplier','Incremental test supplier','total',2*cst,'paid',0,'dueDate','2099-12-31','invoiceNumber','INC-99502');
 additions:=jsonb_build_object('purchases',jsonb_build_array(receipt),'purchaseCostHistory',jsonb_build_array(jsonb_build_object('id',99504,'purchaseId',99502,'productId',pid,'supplier','Incremental test supplier','unitCost',cst,'quantity',2)),'inventoryMovements',jsonb_build_array(jsonb_build_object('id',99501,'productId',pid,'type','Compra','quantity',2,'stockBefore',qty,'stockAfter',qty+2,'unitCost',cst,'referenceId',99502)));
 patch:=jsonb_build_object('payables',coalesce(r->'state'->'payables','[]')||jsonb_build_array(debt));
 BEGIN
  PERFORM public.farmi_candidate_purchase_incremental((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,changes,patch,additions||jsonb_build_object('purchaseCostHistory',jsonb_build_array(additions->'purchaseCostHistory'->0||'{"quantity":999}')));
  RAISE EXCEPTION 'Invalid purchase accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF public.farmi_shared_inventory_read() IS DISTINCT FROM r THEN RAISE EXCEPTION 'Rejected purchase changed state'; END IF;
 started:=clock_timestamp();
 PERFORM public.farmi_candidate_purchase_incremental((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,changes,patch,additions);
 RAISE NOTICE 'FARMI_PURCHASE_INCREMENTAL elapsed_ms=%',extract(epoch FROM clock_timestamp()-started)*1000;
 after_read:=public.farmi_shared_inventory_read();
 IF (after_read->'state'->'purchases') IS DISTINCT FROM ((additions->'purchases')||coalesce(r->'state'->'purchases','[]')) THEN RAISE EXCEPTION 'Purchase document mismatch'; END IF;
 IF (after_read->'state'->'purchaseCostHistory') IS DISTINCT FROM ((additions->'purchaseCostHistory')||coalesce(r->'state'->'purchaseCostHistory','[]')) THEN RAISE EXCEPTION 'Cost history mismatch'; END IF;
 IF (after_read->'state'->'inventoryMovements') IS DISTINCT FROM (coalesce(r->'state'->'inventoryMovements','[]')||(additions->'inventoryMovements')) THEN RAISE EXCEPTION 'Movement history mismatch'; END IF;
 IF NOT coalesce((after_read->'state'->'payables') @> jsonb_build_array(debt),false) THEN RAISE EXCEPTION 'Debt mismatch'; END IF;
 BEGIN
  PERFORM public.farmi_candidate_purchase_incremental((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,changes,patch,additions);
  RAISE EXCEPTION 'Stale revision accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 IF public.farmi_shared_inventory_read() IS DISTINCT FROM after_read THEN RAISE EXCEPTION 'Stale write changed state'; END IF;
 RESET ROLE;
 RAISE NOTICE 'FARMI_PURCHASE_INCREMENTAL valid purchase, atomic rejection and stale revision passed';
END $$;
ROLLBACK;
