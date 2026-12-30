-- Additive POS-specific editor. No general inventory rights or changes to the existing commit paths.
-- Current Auth metadata is consulted at the database, not a stale JWT or a client setting.
CREATE OR REPLACE FUNCTION public.farmi_edit_pos_product(
 p_inventory_revision uuid, p_personal_revision timestamptz, p_product_id bigint, p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout='25s' AS $$
DECLARE
 meta jsonb; observed jsonb; inv_rev uuid; personal_rev timestamptz;
 old_product jsonb; new_product jsonb; next_products jsonb; field text; val jsonb;
 clean text; price numeric; new_rev uuid;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF NOT private.farmi_has_module(meta,ARRAY['ventas']) OR
    NOT (meta->'farmi_pos_edit_product' IS NOT DISTINCT FROM 'true'::jsonb OR
         (meta->>'farmi_role'='Administrador' AND NOT meta?'farmi_pos_edit_product')) OR
    meta->>'farmi_role' NOT IN ('Administrador','Supervisor','Ventas') THEN
   RAISE EXCEPTION 'Edición de productos desde POS no autorizada' USING ERRCODE='42501';
 END IF;
 IF p_product_id IS NULL OR p_product_id<=0 OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object'
    OR p_changes='{}'::jsonb OR octet_length(p_changes::text)>8192
    OR p_changes-ARRAY['name','code','laboratory','category','presentation','retail','wholesale']<>'{}'::jsonb THEN
   RAISE EXCEPTION 'Campos de producto no válidos para POS' USING ERRCODE='22023';
 END IF;
 -- Same lock order as the existing shared inventory transaction.
 SELECT revision,state INTO inv_rev,observed FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
 IF NOT FOUND OR inv_rev IS DISTINCT FROM p_inventory_revision THEN RAISE EXCEPTION 'Inventory revision conflict' USING ERRCODE='40001'; END IF;
 SELECT updated_at INTO personal_rev FROM public.erp_state WHERE user_id=auth.uid() FOR UPDATE;
 IF personal_rev IS DISTINCT FROM p_personal_revision THEN RAISE EXCEPTION 'Personal revision conflict' USING ERRCODE='40001'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(observed->'products') p WHERE p->'id'=to_jsonb(p_product_id))<>1 THEN
   RAISE EXCEPTION 'Producto no encontrado' USING ERRCODE='22023';
 END IF;
 SELECT p INTO old_product FROM jsonb_array_elements(observed->'products') p WHERE p->'id'=to_jsonb(p_product_id);
 IF nullif(old_product->>'archivedAt','') IS NOT NULL THEN RAISE EXCEPTION 'Producto inactivo' USING ERRCODE='22023'; END IF;
 new_product:=old_product;
 FOR field,val IN SELECT key,value FROM jsonb_each(p_changes) LOOP
   IF field IN ('retail','wholesale') THEN
     IF jsonb_typeof(val) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Precio no válido' USING ERRCODE='22023';END IF;
     price:=(val#>>'{}')::numeric;
     IF price<=0 OR price>900719925474.09 OR round(price,2)<>price THEN RAISE EXCEPTION 'Precio no válido' USING ERRCODE='22023';END IF;
     IF val IS DISTINCT FROM old_product->field AND (old_product->'promotion'->'active'='true'::jsonb OR old_product->'unitInventoryEnabled'='true'::jsonb OR old_product->'priceIncludesTax'='true'::jsonb) THEN
       RAISE EXCEPTION 'Edita estos precios desde Inventario' USING ERRCODE='22023';
     END IF;
     new_product:=jsonb_set(new_product,ARRAY[field],val,true);
   ELSE
     IF jsonb_typeof(val) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Dato de producto no válido' USING ERRCODE='22023'; END IF;
     clean:=btrim(val#>>'{}');
     IF length(clean)>(CASE WHEN field='code' THEN 120 ELSE 240 END) OR (field='name' AND clean='') THEN
       RAISE EXCEPTION 'Dato de producto no válido' USING ERRCODE='22023';
     END IF;
     IF field='code' AND clean<>'' AND clean IS DISTINCT FROM old_product->>'code' AND EXISTS(
       SELECT 1 FROM jsonb_array_elements(observed->'products') p
       WHERE p->'id'<>to_jsonb(p_product_id) AND upper(btrim(p->>'code'))=upper(clean)
     ) THEN RAISE EXCEPTION 'Código de producto duplicado' USING ERRCODE='22023'; END IF;
     new_product:=jsonb_set(new_product,ARRAY[field],to_jsonb(clean),true);
   END IF;
 END LOOP;
 IF new_product=old_product THEN RETURN jsonb_build_object('inventory_revision',inv_rev,'personal_revision',personal_rev); END IF;
 -- Preserve every field outside the allowlist, every other product, lots and all ledgers.
 SELECT jsonb_agg(CASE WHEN p->'id'=to_jsonb(p_product_id) THEN new_product ELSE p END ORDER BY ord)
 INTO next_products FROM jsonb_array_elements(observed->'products') WITH ORDINALITY AS x(p,ord);
 new_rev:=gen_random_uuid();
 UPDATE private.farmi_shared_inventory SET state=jsonb_set(observed,'{products}',next_products),revision=new_rev,updated_at=clock_timestamp() WHERE singleton;
 INSERT INTO private.farmi_inventory_audit(actor_id,old_revision,new_revision,changed_fields) VALUES(auth.uid(),inv_rev,new_rev,ARRAY['products']);
 RETURN jsonb_build_object('inventory_revision',new_rev,'personal_revision',personal_rev);
END $$;
REVOKE ALL ON FUNCTION public.farmi_edit_pos_product(uuid,timestamptz,bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.farmi_edit_pos_product(uuid,timestamptz,bigint,jsonb) TO authenticated;
