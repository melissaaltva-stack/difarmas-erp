-- Additive read APIs: existing clients and backups continue using the expanded snapshot.
CREATE FUNCTION public.farmi_shared_inventory_read_compact()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE meta jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF meta->>'farmi_role'<>'Solo lectura' AND NOT private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) THEN RAISE EXCEPTION 'Inventory read permission required' USING ERRCODE='42501'; END IF;
 SELECT * INTO inv FROM private.farmi_shared_inventory WHERE singleton;
 IF NOT FOUND THEN RAISE EXCEPTION 'Shared inventory not initialized' USING ERRCODE='55000';END IF;
 SELECT * INTO own FROM public.erp_state WHERE user_id=auth.uid();
 RETURN jsonb_build_object('state',coalesce(own.state,'{}'::jsonb)||inv.state,'inventory_revision',inv.revision,'personal_revision',own.updated_at);
END $$;

CREATE FUNCTION public.farmi_catalog_image_read(p_product_id bigint,p_reference text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE meta jsonb; product jsonb; source text;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF meta->>'farmi_role'<>'Solo lectura' AND NOT private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) THEN RAISE EXCEPTION 'Inventory read permission required' USING ERRCODE='42501';END IF;
 IF p_product_id IS NULL OR p_product_id<1 OR p_reference IS NULL OR p_reference !~ '^farmi-image:v1:[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid image reference' USING ERRCODE='22023';END IF;
 -- Authorize only the current asset of the exact product, not historical hashes
 -- or another product's image. No direct access to private image rows.
 SELECT p INTO product FROM private.farmi_shared_inventory i CROSS JOIN LATERAL jsonb_array_elements(i.state->'products') p
 WHERE i.singleton AND p->'id'=to_jsonb(p_product_id) AND p->>'imageUrl'=p_reference;
 IF NOT FOUND THEN RETURN NULL;END IF;
 source:=private.farmi_resolve_product_image(product);
 RETURN source;
END $$;
REVOKE ALL ON FUNCTION public.farmi_shared_inventory_read_compact(),public.farmi_catalog_image_read(bigint,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_shared_inventory_read_compact(),public.farmi_catalog_image_read(bigint,text) TO authenticated;

