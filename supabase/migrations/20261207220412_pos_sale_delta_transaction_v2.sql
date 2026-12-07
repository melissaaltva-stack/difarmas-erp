CREATE OR REPLACE FUNCTION public.farmi_save_pos_sale_delta(p_inventory_revision uuid,p_personal_revision timestamptz,p_sale jsonb,p_movements jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' SET statement_timeout TO '25s' SET work_mem TO '16MB' AS $$
DECLARE
 actor uuid:=auth.uid(); meta jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 candidate jsonb; cfg jsonb; numbering jsonb; old_products jsonb; next_products jsonb; selected_products jsonb;
 old_sales jsonb; old_moves jsonb; next_rev uuid; next_personal timestamptz; l jsonb; m jsonb; p jsonb; q numeric; bal numeric;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF NOT private.farmi_has_module(meta,array['ventas']) THEN RAISE EXCEPTION 'POS permission required' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_sale) IS DISTINCT FROM 'object' OR jsonb_typeof(p_movements) IS DISTINCT FROM 'array'
 OR octet_length(p_sale::text)+octet_length(p_movements::text)>1000000
 OR coalesce(p_sale->>'type','') NOT IN ('minorista','mayorista') OR coalesce(p_sale->>'payment','') NOT IN ('Efectivo','Transferencia')
 OR p_sale?'payments' OR nullif(p_sale->>'dueDate','') IS NOT NULL OR coalesce(p_sale->'lotAllocations','[]') IS DISTINCT FROM '[]'::jsonb
 OR jsonb_typeof(p_sale->'id') IS DISTINCT FROM 'number' OR jsonb_typeof(p_sale->'date') IS DISTINCT FROM 'string'
 OR jsonb_typeof(p_sale->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Unsupported POS delta' USING ERRCODE='22023';END IF;
 IF (p_sale->>'id')::numeric NOT BETWEEN 1 AND 9007199254740991 OR (p_sale->>'id')::numeric<>trunc((p_sale->>'id')::numeric)
 OR NOT isfinite((p_sale->>'date')::timestamptz) OR jsonb_array_length(p_sale->'items') NOT BETWEEN 1 AND 500
 OR jsonb_array_length(p_movements)<>jsonb_array_length(p_sale->'items') THEN RAISE EXCEPTION 'Invalid POS sale' USING ERRCODE='22023';END IF;
 SELECT * INTO inv FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
 IF NOT FOUND OR inv.revision IS DISTINCT FROM p_inventory_revision THEN RAISE EXCEPTION 'Inventory revision conflict' USING ERRCODE='40001';END IF;
 SELECT * INTO own FROM public.erp_state WHERE user_id=actor FOR UPDATE;
 IF NOT FOUND OR own.updated_at IS DISTINCT FROM p_personal_revision THEN RAISE EXCEPTION 'Personal revision conflict' USING ERRCODE='40001';END IF;
 cfg:=own.state->'settings'; 
 IF jsonb_typeof(cfg) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'POS settings required' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(cfg->'paymentMethods','[]')) x WHERE x->>'name'=p_sale->>'payment' AND x->>'kind'='credit') THEN RAISE EXCEPTION 'Credit sale not supported' USING ERRCODE='22023';END IF;
 candidate:=private.farmi_invoice_candidate('pos');
 IF lower(btrim(p_sale->>'invoiceNumber')) IS DISTINCT FROM lower(candidate->>'number') THEN RAISE EXCEPTION 'Invoice number changed' USING ERRCODE='40001';END IF;
 old_sales:=coalesce(own.state->'sales','[]'); old_moves:=coalesce(inv.state->'inventoryMovements','[]'); old_products:=inv.state->'products';
 IF jsonb_typeof(old_sales) IS DISTINCT FROM 'array' OR jsonb_typeof(old_moves) IS DISTINCT FROM 'array' OR jsonb_typeof(old_products) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid stored state' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(old_sales) x WHERE x->'id'=p_sale->'id') THEN RAISE EXCEPTION 'Duplicate sale' USING ERRCODE='23505';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_sale->'items') x WHERE jsonb_typeof(x->'productId') IS DISTINCT FROM 'number' OR jsonb_typeof(x->'qty') IS DISTINCT FROM 'number' OR jsonb_typeof(coalesce(x->'baseUnitsPerSale','1')) IS DISTINCT FROM 'number')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_sale->'items') x GROUP BY x->'productId' HAVING count(*)>1)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_movements) x GROUP BY x->'id' HAVING count(*)>1)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_movements) x GROUP BY x->'productId' HAVING count(*)>1) THEN RAISE EXCEPTION 'Invalid or duplicate lines' USING ERRCODE='22023';END IF;
 WITH wanted AS MATERIALIZED(SELECT x->'productId' id,(x->>'qty')::numeric*coalesce((x->>'baseUnitsPerSale')::numeric,1) units FROM jsonb_array_elements(p_sale->'items') x),
 rows AS MATERIALIZED(SELECT x.product,x.ord,w.units FROM jsonb_array_elements(old_products) WITH ORDINALITY x(product,ord) LEFT JOIN wanted w ON w.id=x.product->'id')
 SELECT jsonb_agg(CASE WHEN units IS NULL THEN product ELSE jsonb_set(product,'{stock}',to_jsonb((product->>'stock')::numeric-units)) END ORDER BY ord),coalesce(jsonb_agg(product) FILTER(WHERE units IS NOT NULL),'[]')
 INTO next_products,selected_products FROM rows;
 IF jsonb_array_length(selected_products)<>jsonb_array_length(p_sale->'items') THEN RAISE EXCEPTION 'Missing product' USING ERRCODE='22023';END IF;
 PERFORM private.farmi_validate_sale_pricing(selected_products,p_sale);
 FOR l IN SELECT value FROM jsonb_array_elements(p_sale->'items') LOOP
 SELECT x INTO p FROM jsonb_array_elements(selected_products) x WHERE x->'id'=l->'productId';
 SELECT x INTO m FROM jsonb_array_elements(p_movements) x WHERE x->'productId'=l->'productId';
 q:=(l->>'qty')::numeric*coalesce((l->>'baseUnitsPerSale')::numeric,1);bal:=(p->>'stock')::numeric;
 IF p IS NULL OR nullif(p->>'archivedAt','') IS NOT NULL OR jsonb_typeof(p->'stock') IS DISTINCT FROM 'number'
 OR bal<>trunc(bal) OR bal>9007199254740991 OR q<1 OR q<>trunc(q) OR q>bal
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'fefoProductIds','[]')) x WHERE x=l->'productId')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]')) x WHERE x->'productId'=l->'productId') THEN RAISE EXCEPTION 'Invalid stock or lot-controlled product' USING ERRCODE='22023';END IF;
 IF m IS NULL OR jsonb_typeof(m->'id') IS DISTINCT FROM 'number' OR (m->>'id')::numeric NOT BETWEEN 1 AND 9007199254740991 OR (m->>'id')::numeric<>trunc((m->>'id')::numeric)
 OR m->>'type' IS DISTINCT FROM 'Venta' OR m->'referenceId' IS DISTINCT FROM p_sale->'id' OR m->'quantity' IS DISTINCT FROM to_jsonb(q)
 OR m->'stockBefore' IS DISTINCT FROM to_jsonb(bal) OR m->'stockAfter' IS DISTINCT FROM to_jsonb(bal-q) OR m->'unitCost' IS DISTINCT FROM p->'cost'
 OR m->>'productName' IS DISTINCT FROM p->>'name' OR jsonb_typeof(m->'date') IS DISTINCT FROM 'string' OR NOT isfinite((m->>'date')::timestamptz)
 OR (m-array['id','productId','productName','type','quantity','stockBefore','stockAfter','unitCost','referenceId','date'])<>'{}'::jsonb
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(old_moves) x WHERE x->'id'=m->'id') THEN RAISE EXCEPTION 'Invalid movement' USING ERRCODE='22023';END IF;
 END LOOP;
 numbering:=coalesce(cfg->'documentNumbering','{"factura":{"prefix":"FAC-","nextNumber":1},"orden_compra":{"prefix":"OC-","nextNumber":1},"nota_debito":{"prefix":"ND-","nextNumber":1},"nota_credito":{"prefix":"NC-","nextNumber":1},"orden_entrega":{"prefix":"OE-","nextNumber":1}}');
 cfg:=jsonb_set(cfg,'{documentNumbering}',numbering||jsonb_build_object('factura',coalesce(numbering->'factura','{}')||jsonb_build_object('prefix',coalesce(numbering->'factura'->>'prefix','FAC-'),'nextNumber',(candidate->>'sequence')::bigint+1)));
 next_rev:=gen_random_uuid();next_personal:=greatest(clock_timestamp(),own.updated_at+interval '1 microsecond');
 UPDATE private.farmi_shared_inventory SET state=inv.state||jsonb_build_object('products',next_products,'inventoryMovements',old_moves||p_movements),revision=next_rev,updated_at=clock_timestamp() WHERE singleton;
 INSERT INTO private.farmi_inventory_audit(actor_id,old_revision,new_revision,changed_fields) VALUES(actor,inv.revision,next_rev,array['products','inventoryMovements']);
 UPDATE public.erp_state SET state=own.state||jsonb_build_object('sales',old_sales||jsonb_build_array(p_sale),'settings',cfg),updated_at=next_personal WHERE user_id=actor;
 RETURN jsonb_build_object('inventory_revision',next_rev,'personal_revision',next_personal);
END;
$$;
REVOKE ALL ON FUNCTION public.farmi_save_pos_sale_delta(uuid,timestamptz,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_save_pos_sale_delta(uuid,timestamptz,jsonb,jsonb) TO authenticated;
