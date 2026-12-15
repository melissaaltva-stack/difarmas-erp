\set ON_ERROR_STOP on
-- CI only: extract image helpers and compact read APIs from repository migrations.
-- Do NOT replace the fiscal commit/backup wrappers with older V1 definitions.
savepoint fiscal_image_backup;
CREATE TABLE private.farmi_catalog_image_assets (
 product_id text NOT NULL, content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 image_source text NOT NULL, PRIMARY KEY(product_id,content_hash)
);
ALTER TABLE private.farmi_catalog_image_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.farmi_catalog_image_assets FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.farmi_resolve_product_image(p jsonb) RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN p->>'imageUrl' LIKE 'farmi-image:v1:%'
 THEN (SELECT a.image_source FROM private.farmi_catalog_image_assets a WHERE a.product_id=p->>'id' AND a.content_hash=split_part(p->>'imageUrl',':',3))
 ELSE p->>'imageUrl' END
$$;
CREATE OR REPLACE FUNCTION private.farmi_expand_inventory_images(p_state jsonb) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
 SELECT CASE WHEN jsonb_typeof(p_state->'products')='array' THEN jsonb_set(p_state,'{products}',coalesce((
 SELECT jsonb_agg(CASE WHEN a.image_source IS NOT NULL THEN jsonb_set(p,'{imageUrl}',to_jsonb(a.image_source)) ELSE p END ORDER BY ord)
 FROM jsonb_array_elements(p_state->'products') WITH ORDINALITY t(p,ord)
 LEFT JOIN private.farmi_catalog_image_assets a ON p->>'imageUrl' LIKE 'farmi-image:v1:%' AND a.product_id=p->>'id' AND a.content_hash=split_part(p->>'imageUrl',':',3)
 ),'[]'::jsonb)) ELSE p_state END
$$;
CREATE FUNCTION private.farmi_pack_catalog_images(p_products jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' SET work_mem TO '16MB' AS $$
DECLARE packed jsonb;
BEGIN
 IF jsonb_typeof(p_products) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid product array' USING ERRCODE='22023';END IF;
 INSERT INTO private.farmi_catalog_image_assets(product_id,content_hash,image_source)
 SELECT DISTINCT p->>'id',encode(extensions.digest(convert_to(p->>'imageUrl','UTF8'),'sha256'),'hex'),p->>'imageUrl'
 FROM jsonb_array_elements(p_products) p
 WHERE jsonb_typeof(p->'id')='number' AND jsonb_typeof(p->'imageUrl')='string' AND p->>'imageUrl' LIKE 'data:image/%'
 ON CONFLICT DO NOTHING;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_products) p WHERE p->>'imageUrl' LIKE 'farmi-image:v1:%' AND NOT EXISTS(
 SELECT 1 FROM private.farmi_catalog_image_assets a WHERE a.product_id=p->>'id' AND a.content_hash=split_part(p->>'imageUrl',':',3) AND p->>'imageUrl'='farmi-image:v1:'||a.content_hash))
 THEN RAISE EXCEPTION 'Invalid or missing image reference' USING ERRCODE='22023';END IF;
 SELECT coalesce(jsonb_agg(CASE WHEN jsonb_typeof(p->'id')='number' AND jsonb_typeof(p->'imageUrl')='string' AND p->>'imageUrl' LIKE 'data:image/%'
 THEN jsonb_set(p,'{imageUrl}',to_jsonb('farmi-image:v1:'||encode(extensions.digest(convert_to(p->>'imageUrl','UTF8'),'sha256'),'hex'))) ELSE p END ORDER BY ord),'[]'::jsonb)
 INTO packed FROM jsonb_array_elements(p_products) WITH ORDINALITY t(p,ord);
 RETURN packed;
END $$;
REVOKE ALL ON FUNCTION private.farmi_resolve_product_image(jsonb),private.farmi_expand_inventory_images(jsonb),private.farmi_pack_catalog_images(jsonb) FROM PUBLIC,anon,authenticated;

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


do $test$
declare a constant uuid:='11111111-1111-4111-8111-111111111111'; b constant uuid:='22222222-2222-4222-8222-222222222222'; p jsonb; original jsonb; compact jsonb; expanded jsonb; image1 text:='data:image/png;base64,CI-image-one'; image2 text:='data:image/png;base64,CI-image-two'; ref1 text; ref2 text; r jsonb; backup_id uuid; stored jsonb; stored_hash text; export_data jsonb; exported jsonb; registry_count bigint; fiscal_count bigint; n bigint;
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=b;
 select count(*) into registry_count from private.farmi_invoice_registry;
 select count(*) into fiscal_count from private.farmi_internal_fiscal_snapshots;
 select state into original from private.farmi_shared_inventory where singleton;
 -- Synthetic images are opaque test strings, never decoded or published.
 original:=jsonb_set(original,'{products}',coalesce(original->'products','[]')||jsonb_build_array(
 jsonb_build_object('id',99706681,'name','Synthetic image one','imageUrl',image1,'stock',4,'cost',10,'retail',20),
 jsonb_build_object('id',99706682,'name','Synthetic image two','imageUrl',image2,'stock',3,'cost',10,'retail',20)));
 compact:=jsonb_set(original,'{products}',private.farmi_pack_catalog_images(original->'products'));
 if private.farmi_expand_inventory_images(compact) is distinct from original then raise exception 'Image pack/expand changed original state';end if;
 select x->>'imageUrl' into ref1 from jsonb_array_elements(compact->'products') x where x->>'id'='99706681';
 select x->>'imageUrl' into ref2 from jsonb_array_elements(compact->'products') x where x->>'id'='99706682';
 if ref1 is null or ref2 is null or ref1=ref2 or ref1 not like 'farmi-image:v1:%' or ref2 not like 'farmi-image:v1:%' then raise exception 'Invalid compact references';end if;
 begin perform private.farmi_pack_catalog_images(jsonb_build_array(jsonb_build_object('id',99706681,'imageUrl',ref2)));raise exception 'Foreign product image accepted';exception when invalid_parameter_value then null;end;
 update private.farmi_shared_inventory set state=compact where singleton;
 if exists(select 1 from unnest(array['anon','authenticated']) r(role_name) where has_table_privilege(r.role_name,'private.farmi_catalog_image_assets','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(r.role_name,'private.farmi_pack_catalog_images(jsonb)','EXECUTE') or has_function_privilege(r.role_name,'private.farmi_expand_inventory_images(jsonb)','EXECUTE') or has_function_privilege(r.role_name,'private.farmi_resolve_product_image(jsonb)','EXECUTE')) then raise exception 'Private image access exposed';end if;
 if has_function_privilege('anon','public.farmi_catalog_image_read(bigint,text)','EXECUTE') or has_function_privilege('anon','public.farmi_shared_inventory_read_compact()','EXECUTE') then raise exception 'Anonymous image access exposed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 execute 'set local role authenticated';
 r:=public.farmi_shared_inventory_read_compact();
 if not exists(select 1 from jsonb_array_elements(r->'state'->'products') x where x->>'id'='99706681' and x->>'imageUrl'=ref1) then raise exception 'Compact read missing reference';end if;
 if public.farmi_catalog_image_read(99706681,ref1) is distinct from image1 or public.farmi_catalog_image_read(99706681,ref2) is not null then raise exception 'Image lookup not product scoped';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 if public.farmi_catalog_image_read(99706682,ref2) is distinct from image2 then raise exception 'Authorized seller image lookup failed';end if;
 execute 'reset role';
 update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=b;
 execute 'set local role authenticated';
 begin perform public.farmi_catalog_image_read(99706682,ref2);raise exception 'Inactive account image read accepted';exception when insufficient_privilege then null;end;
 begin perform public.farmi_shared_inventory_read_compact();raise exception 'Inactive compact read accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';
 -- Exercise the existing V2 writers, not the older backup implementation.
 backup_id:=private.farmi_make_backup('automatic',null);
 select payload,checksum into stored,stored_hash from private.farmi_backups where id=backup_id;
 if stored->>'format' is distinct from 'farmi-logical-backup-v2' or stored_hash is distinct from encode(extensions.digest(convert_to(stored::text,'UTF8'),'sha256'),'hex') or stored->'shared_inventory'->0->'state' is distinct from original then raise exception 'Stored fiscal backup failed image expansion';end if;
 select count(*) into n from private.farmi_backups;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 execute 'set local role authenticated';
 export_data:=public.farmi_export_current_backup_verified();
 execute 'reset role';
 exported:=(export_data->>'payloadText')::jsonb;
 if exported->>'format' is distinct from 'farmi-logical-backup-v2' or export_data->>'checksum' is distinct from encode(extensions.digest(convert_to(export_data->>'payloadText','UTF8'),'sha256'),'hex') or exported->'shared_inventory'->0->'state' is distinct from original then raise exception 'Direct fiscal export failed image expansion';end if;
 if (select count(*) from private.farmi_backups)<>n or (select state from private.farmi_shared_inventory where singleton) is distinct from compact then raise exception 'Export changed compact state or stored backups';end if;
 if (select count(*) from private.farmi_invoice_registry)<>registry_count or (select count(*) from private.farmi_internal_fiscal_snapshots)<>fiscal_count then raise exception 'Image backup altered fiscal history';end if;
 -- Recover the current expanded image values from the verified payload,
 -- in the same fixture only; this does not establish a real asset restore.
 expanded:=exported->'shared_inventory'->0->'state';
 if private.farmi_expand_inventory_images(jsonb_set(expanded,'{products}',private.farmi_pack_catalog_images(expanded->'products'))) is distinct from expanded then raise exception 'Exported image roundtrip mismatch';end if;
end $test$;
rollback to savepoint fiscal_image_backup;
release savepoint fiscal_image_backup;
select 'Compact catalog image authorization and V2 stored/direct backup expansion passed' as result;
