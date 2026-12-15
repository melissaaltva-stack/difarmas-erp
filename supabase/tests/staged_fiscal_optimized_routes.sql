\set ON_ERROR_STOP on
-- CI only: exact schema definitions retrieved by name from Testing, no commercial data.
-- Roll back definitions, grants and synthetic records; not a migration or parity claim.
savepoint fiscal_optimized_routes;
-- Include compact assets only inside this fixture. Preserve fiscal wrappers.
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



-- Apply only the image-normalization step from the Testing migration
-- to the existing pre-fiscal candidate, AFTER the revision locks.
-- No replacement with an older commit body or bypass of fiscal checks.
do $image_candidate$
declare d text; anchor text:=' old_sales:=coalesce(old_sales,''[]''::jsonb);'; replacement text;
begin
 d:=pg_get_functiondef('private.farmi_pre_fiscal_shared_commit(uuid,timestamptz,jsonb)'::regprocedure);
 if d is null or (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 or position('private.farmi_pack_catalog_images' in d)>0 or position('Personal revision conflict' in d)=0 then raise exception 'Unexpected pre-fiscal commit definition';end if;
 replacement:=$pack$ if p_patch?'products' then p_patch:=jsonb_set(p_patch,'{products}',private.farmi_pack_catalog_images(p_patch->'products'));end if;
$pack$||anchor;
 execute replace(d,anchor,replacement);
end $image_candidate$;
-- Testing definition MD5: 8ef1b1ab82bda331ce0d10d210b5d50f
CREATE OR REPLACE FUNCTION public.farmi_build_product_patch(p_state jsonb, p_product jsonb, p_is_new boolean, p_movement jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare products jsonb:=coalesce(p_state->'products','[]'::jsonb); movements jsonb:=coalesce(p_state->'inventoryMovements','[]'::jsonb); matches int; patch jsonb;
begin
 if jsonb_typeof(p_product) is distinct from 'object' or jsonb_typeof(p_product->'id') is distinct from 'number' or (p_product->>'id')::numeric<=0 or (p_product->>'id')::numeric<>trunc((p_product->>'id')::numeric) or nullif(btrim(p_product->>'name'),'') is null or p_is_new is null then raise exception 'Invalid product' using errcode='22023';end if;
 select count(*) into matches from jsonb_array_elements(products) p where p->'id'=p_product->'id';
 if (p_is_new and matches<>0) or (not p_is_new and matches<>1) then raise exception 'Product identifier conflict' using errcode='40001';end if;
 if p_is_new then products:=products||jsonb_build_array(p_product);
 else select coalesce(jsonb_agg(case when p->'id'=p_product->'id' then p_product else p end order by ord),'[]'::jsonb) into products from jsonb_array_elements(products) with ordinality as x(p,ord);end if;
 patch:=jsonb_build_object('products',products);
 if p_movement is not null and p_movement<>'null'::jsonb then
  if jsonb_typeof(p_movement) is distinct from 'object' or p_movement->'productId' is distinct from p_product->'id' or p_movement->>'type' is distinct from 'Ajuste' or p_movement->'id' is null or exists(select 1 from jsonb_array_elements(movements) m where m->'id'=p_movement->'id') then raise exception 'Invalid product movement' using errcode='22023';end if;
  patch:=patch||jsonb_build_object('inventoryMovements',movements||jsonb_build_array(p_movement));
 end if;
 return patch;
end;$function$;

-- Testing definition MD5: 91c80f4fdb603eea667bd6e5020558c8
CREATE OR REPLACE FUNCTION public.farmi_merge_purchase_products(p_products jsonb, p_changed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare merged jsonb;
begin
 if jsonb_typeof(p_products) is distinct from 'array' or jsonb_typeof(p_changed) is distinct from 'array' or jsonb_array_length(p_changed)=0 then raise exception 'Invalid purchase product delta' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_changed) p where jsonb_typeof(p->'id') is distinct from 'number') or exists(select 1 from jsonb_array_elements(p_changed) p group by p->'id' having count(*)>1) then raise exception 'Invalid or duplicate product identifier' using errcode='22023';end if;
 if exists(with existing as materialized (select p->'id' id from jsonb_array_elements(p_products) p) select 1 from jsonb_array_elements(p_changed) c left join existing e on e.id=c->'id' where e.id is null) then raise exception 'Purchase cannot add catalog products' using errcode='22023';end if;
 select jsonb_agg(coalesce(c.product,p.product) order by p.ord) into merged from jsonb_array_elements(p_products) with ordinality p(product,ord) left join (select x as product,x->'id' as id from jsonb_array_elements(p_changed) x) c on c.id=p.product->'id';
 return merged;
end;$function$;

-- Testing definition MD5: 3a7c84e6a4ae651a777a8ede71ed7250
CREATE OR REPLACE FUNCTION public.farmi_save_catalog_delta(p_inventory_revision uuid, p_personal_revision timestamp with time zone, p_changed_products jsonb, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '25s'
 SET work_mem TO '16MB'
AS $function$
declare meta jsonb; inv_revision uuid; personal_revision timestamptz; compact_products jsonb; merged jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 if jsonb_typeof(p_patch) is distinct from 'object' or p_patch?'products' then raise exception 'Invalid catalog patch' using errcode='22023';end if;
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Solo lectura' and not private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) then raise exception 'Inventory read permission required' using errcode='42501';end if;
 select revision,state->'products' into inv_revision,compact_products from private.farmi_shared_inventory where singleton for update;
 if not found or inv_revision is distinct from p_inventory_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 select updated_at into personal_revision from public.erp_state where user_id=auth.uid() for update;
 if personal_revision is distinct from p_personal_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 -- Merge only the changed rows into the compact catalog; the existing commit
 -- still normalizes incoming images, checks all commercial rules and audits.
 merged:=public.farmi_merge_purchase_products(compact_products,p_changed_products);
 return public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,p_patch||jsonb_build_object('products',merged));
end;$function$;

-- Testing definition MD5: 827b475b3e89913c772a50908cc5349c
CREATE OR REPLACE FUNCTION public.farmi_save_purchase_delta(p_inventory_revision uuid, p_personal_revision timestamp with time zone, p_changed_products jsonb, p_patch jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '25s'
AS $function$
declare meta jsonb; inv_revision uuid; personal_revision timestamptz; compact_products jsonb; merged jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 if jsonb_typeof(p_patch) is distinct from 'object' or p_patch?'products' or not (p_patch?'purchases') or exists(select 1 from jsonb_object_keys(p_patch) k where k not in ('purchases','purchaseCostHistory','inventoryMovements','inventoryLots','lotKardex','payables')) then raise exception 'Invalid purchase patch' using errcode='22023';end if;
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Solo lectura' and not private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) then raise exception 'Inventory read permission required' using errcode='42501';end if;
 select revision,state->'products' into inv_revision,compact_products from private.farmi_shared_inventory where singleton for update;
 if not found or inv_revision is distinct from p_inventory_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 select updated_at into personal_revision from public.erp_state where user_id=auth.uid() for update;
 if personal_revision is distinct from p_personal_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 -- Merge only the changed rows into the compact catalog; the existing commit
 -- still normalizes incoming images, checks all commercial rules and audits.
 merged:=public.farmi_merge_purchase_products(compact_products,p_changed_products);
 return public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,p_patch||jsonb_build_object('products',merged));
end;$function$;

-- Testing definition MD5: e38d15fe88b895df30945e1a6f5fbaa1
CREATE OR REPLACE FUNCTION public.farmi_save_shared_product_delta(p_inventory_revision uuid, p_personal_revision timestamp with time zone, p_product jsonb, p_is_new boolean, p_movement jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '25s'
AS $function$
declare meta jsonb; observed jsonb; inv_revision uuid; personal_revision timestamptz; patch jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Solo lectura' and not private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) then raise exception 'Inventory read permission required' using errcode='42501';end if;
 select revision,state into inv_revision,observed from private.farmi_shared_inventory where singleton for update;
 if not found or inv_revision is distinct from p_inventory_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 select updated_at into personal_revision from public.erp_state where user_id=auth.uid() for update;
 if personal_revision is distinct from p_personal_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 patch:=public.farmi_build_product_patch(observed,p_product,p_is_new,p_movement);
 return public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,patch);
end;$function$;

revoke all on function public.farmi_save_catalog_delta(uuid,timestamptz,jsonb,jsonb),public.farmi_save_purchase_delta(uuid,timestamptz,jsonb,jsonb),public.farmi_save_shared_product_delta(uuid,timestamptz,jsonb,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.farmi_save_catalog_delta(uuid,timestamptz,jsonb,jsonb),public.farmi_save_purchase_delta(uuid,timestamptz,jsonb,jsonb),public.farmi_save_shared_product_delta(uuid,timestamptz,jsonb,boolean,jsonb) to authenticated;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='22222222-2222-4222-8222-222222222222'; r jsonb; c jsonb; s jsonb; m jsonb; p jsonb; cfg jsonb; next_products jsonb; patch jsonb; day date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; stamp timestamptz:=clock_timestamp(); v uuid; n text; old_standard jsonb; before_read jsonb; receipt jsonb; debt jsonb; h jsonb; pm jsonb; qty numeric; cst numeric; next_number jsonb; fiscal_count bigint; registry_count bigint; image1 text:='data:image/png;base64,CI-fiscal-original'; image2 text:='data:image/png;base64,CI-fiscal-updated'; rejected_image text:='data:image/png;base64,CI-fiscal-rejected'; ref1 text; ref2 text; assets_before bigint; pos_number jsonb; pos_sale jsonb; pos_move jsonb; pos_result jsonb; pos_before jsonb; pos_qty numeric;
begin
 if private.farmi_fiscal_runtime_enabled() then raise exception 'Runtime must remain disabled outside fixtures';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["facturacion_estandar"]}' where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read_compact();
 cfg:=coalesce(r->'state'->'settings','{}')||jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','invoiceSeries','777-890-01','authorizedRangeStart','00000001','authorizedRangeEnd','00000002','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 cfg:=cfg||jsonb_build_object('documentNumbering',coalesce(cfg->'documentNumbering','{}')||jsonb_build_object('factura',jsonb_build_object('prefix','FAC-','nextNumber',1)));
 p:='{"id":99709801,"code":"AUDIT-FISCAL-SHARED","name":"Synthetic fiscal shared","stock":4,"cost":10,"retail":20,"wholesale":20,"taxEnabled":false}';
 p:=p||jsonb_build_object('imageUrl',image1);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg,'products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 r:=public.farmi_shared_inventory_read_compact();
 select x into p from jsonb_array_elements(r->'state'->'products') x where x->>'id'='99709801';
 ref1:=p->>'imageUrl';
 if ref1 is null or ref1 not like 'farmi-image:v1:%' or public.farmi_catalog_image_read(99709801,ref1) is distinct from image1 then raise exception 'Initial product image not packed';end if;

 v:=public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-890-01','00000001','00000002',to_char(day+30,'YYYY-MM-DD'));
 execute 'reset role';
 update public.erp_state set state=jsonb_set(state,'{settings}',cfg) where user_id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 c:=public.farmi_next_invoice_number('standard');
 execute 'reset role';
 if c is distinct from private.farmi_pre_fiscal_invoice_candidate('standard') or c->>'number' like '777-890-%' then raise exception 'Disabled standard candidate changed';end if;
 update private.farmi_fiscal_runtime set enabled=true where singleton;
 execute 'set local role authenticated';
 c:=public.farmi_next_invoice_number('standard');n:=c->>'number';
 if n is distinct from '777-890-0100000001' then raise exception 'Standard shared candidate wrong';end if;
 begin perform public.farmi_next_invoice_number('pos');raise exception 'Standard-only role obtained POS candidate';exception when insufficient_privilege then null;end;
 r:=public.farmi_shared_inventory_read_compact();
 s:=jsonb_build_object('id',99709810,'type','factura_estandar','invoiceNumber',n,'payment','Efectivo','date',stamp,'customer','Audit fiscal','priceList','Precio de venta 1','total',20,'cost',10,'profit',10,'taxTotal',0,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('productId',99709801,'qty',1,'baseUnitsPerSale',1,'unitPrice',20,'baseUnitPrice',20,'unitCost',10,'revenue',20,'cost',10,'profit',10,'discountPercent',0,'discountAmount',0,'taxAmount',0,'taxPercent',0,'lineTotal',20)));
 m:=jsonb_build_object('id',99709811,'productId',99709801,'productName','Synthetic fiscal shared','type','Venta','quantity',1,'stockBefore',4,'stockAfter',3,'unitCost',10,'referenceId',99709810,'date',stamp);
 select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}','3') else x end order by ord) into next_products from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
 patch:=jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s),'products',next_products,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(m));
 -- A sale cannot change the image metadata; failed packing is rolled back
 -- together with the rejected commercial operation.
 execute 'reset role';
 select count(*) into assets_before from private.farmi_catalog_image_assets;
 execute 'set local role authenticated';
 begin
  perform public.farmi_save_catalog_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_array(p||jsonb_build_object('stock',3,'imageUrl',rejected_image)),patch-'products');
  raise exception 'Fiscal sale accepted changed product image';
 exception when insufficient_privilege then null;end;
 if public.farmi_shared_inventory_read_compact() is distinct from r or public.farmi_next_invoice_number('standard') is distinct from c then raise exception 'Rejected image sale changed state or number';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_catalog_image_assets)<>assets_before then raise exception 'Rejected image sale left orphan asset';end if;
 execute 'set local role authenticated';
 -- Issue the same valid sale via the optimized catalog entrypoint.
 perform public.farmi_save_catalog_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_array(p||'{"stock":3}'),patch-'products');
 r:=public.farmi_shared_inventory_read_compact();
 if not (r->'state'->'sales' @> jsonb_build_array(s)) then raise exception 'Standard sale missing';end if;
 if public.farmi_catalog_image_read(99709801,ref1) is distinct from image1 then raise exception 'Sale changed original image';end if;

 if (public.farmi_read_internal_fiscal_snapshot(n,'99709810')->'authorization'->>'id') is distinct from v::text then raise exception 'Owner historical read failed';end if;
 begin perform public.farmi_read_internal_fiscal_snapshot(n,'99709811');raise exception 'Wrong sale ID accepted';exception when insufficient_privilege then null;end;
 select jsonb_agg(case when x->'id'=s->'id' then x||'{"notes":"changed"}'::jsonb else x end order by ord) into old_standard from jsonb_array_elements(r->'state'->'sales') with ordinality z(x,ord);
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',old_standard));raise exception 'Linked standard invoice editable';exception when insufficient_privilege then null;end;

 -- A catalog patch cannot bypass the linked fiscal immutability guard.
 begin
  perform public.farmi_save_catalog_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_array(p||'{"stock":3}'),jsonb_build_object('sales',old_standard));
  raise exception 'Optimized catalog edited linked invoice';
 exception when insufficient_privilege then null;end;
 if public.farmi_shared_inventory_read_compact() is distinct from r then raise exception 'Rejected catalog edit changed state';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_internal_fiscal_snapshots f where f.invoice_number=n and f.authorization_id=v)<>1 then raise exception 'Catalog route missing unique fiscal link';end if;
 select count(*) into fiscal_count from private.farmi_internal_fiscal_snapshots;
 select count(*) into registry_count from private.farmi_invoice_registry;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read_compact();next_number:=public.farmi_next_invoice_number('standard');
 select x into p from jsonb_array_elements(r->'state'->'products') x where x->'id'='99709801'::jsonb;
 p:=p||jsonb_build_object('name','Synthetic fiscal shared updated','imageUrl',image2);
 perform public.farmi_save_shared_product_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,p,false,null);
 before_read:=r;r:=public.farmi_shared_inventory_read_compact();
 ref2:='farmi-image:v1:'||encode(sha256(convert_to(image2,'UTF8')),'hex');
 p:=jsonb_set(p,'{imageUrl}',to_jsonb(ref2));
 if public.farmi_catalog_image_read(99709801,ref2) is distinct from image2 or public.farmi_catalog_image_read(99709801,ref1) is not null then raise exception 'Current image lookup or historical image denial failed';end if;
 if not (r->'state'->'products' @> jsonb_build_array(p)) or r->'state'->'sales' is distinct from before_read->'state'->'sales' or r->'state'->'inventoryMovements' is distinct from before_read->'state'->'inventoryMovements' then raise exception 'Product delta changed unrelated history';end if;
 begin
  perform public.farmi_save_shared_product_delta((before_read->>'inventory_revision')::uuid,(before_read->>'personal_revision')::timestamptz,p,false,null);
  raise exception 'Stale product delta accepted';
 exception when serialization_failure then null;end;
 if public.farmi_shared_inventory_read_compact() is distinct from r then raise exception 'Stale product delta changed state';end if;
 qty:=(p->>'stock')::numeric;cst:=(p->>'cost')::numeric;
 receipt:=jsonb_build_object('id',99709851,'supplier','Synthetic fiscal purchase supplier','total',2*cst,'paymentMethod','Crédito','invoiceNumber','INC-99709851','dueDate','2099-12-31');
 debt:=jsonb_build_object('id',99709852,'purchaseId',99709851,'supplier','Synthetic fiscal purchase supplier','total',2*cst,'paid',0,'dueDate','2099-12-31','invoiceNumber','INC-99709851');
 h:=jsonb_build_object('id',99709853,'purchaseId',99709851,'productId',99709801,'supplier','Synthetic fiscal purchase supplier','unitCost',cst,'quantity',2);
 pm:=jsonb_build_object('id',99709854,'productId',99709801,'type','Compra','quantity',2,'stockBefore',qty,'stockAfter',qty+2,'unitCost',cst,'referenceId',99709851);
 patch:=jsonb_build_object('purchases',jsonb_build_array(receipt)||coalesce(r->'state'->'purchases','[]'),'purchaseCostHistory',jsonb_build_array(h)||coalesce(r->'state'->'purchaseCostHistory','[]'),'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(pm),'payables',coalesce(r->'state'->'payables','[]')||jsonb_build_array(debt));
 begin
  perform public.farmi_save_purchase_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_array(p||jsonb_build_object('stock',qty+2)),patch||jsonb_build_object('sales',r->'state'->'sales'));
  raise exception 'Purchase delta accepted sales field';
 exception when invalid_parameter_value then if SQLERRM is distinct from 'Invalid purchase patch' then raise;end if;end;
 if public.farmi_shared_inventory_read_compact() is distinct from r then raise exception 'Rejected purchase changed state';end if;
 perform public.farmi_save_purchase_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_array(p||jsonb_build_object('stock',qty+2)),patch);
 before_read:=r;r:=public.farmi_shared_inventory_read_compact();
 if not (r->'state'->'products' @> jsonb_build_array(p||jsonb_build_object('stock',qty+2))) or not (r->'state'->'purchases' @> jsonb_build_array(receipt)) or not (r->'state'->'purchaseCostHistory' @> jsonb_build_array(h)) or not (r->'state'->'inventoryMovements' @> jsonb_build_array(pm)) or not (r->'state'->'payables' @> jsonb_build_array(debt)) or r->'state'->'sales' is distinct from before_read->'state'->'sales' then raise exception 'Purchase delta did not reconcile';end if;
 if public.farmi_catalog_image_read(99709801,ref2) is distinct from image2 then raise exception 'Purchase altered current image';end if;
 if public.farmi_next_invoice_number('standard') is distinct from next_number then raise exception 'Non-sale delta consumed fiscal number';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_internal_fiscal_snapshots)<>fiscal_count or (select count(*) from private.farmi_invoice_registry)<>registry_count then raise exception 'Non-sale delta changed fiscal records';end if;
 -- After a standard sale and a purchase, the fast POS delta must use the
 -- same fiscal series and preserve compact product metadata and images.
 select count(*) into assets_before from private.farmi_catalog_image_assets;
 execute 'set local role authenticated';
 pos_before:=public.farmi_shared_inventory_read_compact();
 pos_number:=public.farmi_next_invoice_number('pos');
 if pos_number->>'number' is distinct from next_number->>'number' or pos_number->>'number' is distinct from '777-890-0100000002' then raise exception 'POS and standard sequences diverged';end if;
 select x into p from jsonb_array_elements(pos_before->'state'->'products') x where x->>'id'='99709801';
 pos_qty:=(p->>'stock')::numeric;
 pos_sale:=s||jsonb_build_object('id',99709860,'type','minorista','invoiceNumber',pos_number->>'number');
 pos_move:=jsonb_build_object('id',99709861,'productId',99709801,'productName',p->>'name','type','Venta','quantity',1,'stockBefore',pos_qty,'stockAfter',pos_qty-1,'unitCost',p->'cost','referenceId',99709860,'date',stamp);
 -- An incorrect movement must leave both snapshots and the next number intact.
 begin
  perform public.farmi_save_pos_sale_delta((pos_before->>'inventory_revision')::uuid,(pos_before->>'personal_revision')::timestamptz,pos_sale,jsonb_build_array(pos_move||jsonb_build_object('stockAfter',pos_qty)));
  raise exception 'Invalid POS movement accepted';
 exception when invalid_parameter_value then null;end;
 if public.farmi_shared_inventory_read_compact() is distinct from pos_before or public.farmi_next_invoice_number('pos') is distinct from pos_number then raise exception 'Rejected POS movement altered state or sequence';end if;

 -- CI-only benchmark, using the same valid POS sale on identical snapshots.
 -- Each measured transaction is rolled back, including fiscal and audit rows.
 -- Timings are server-side wall time, not browser/network latency.
 declare
  baseline jsonb; bench_before jsonb; bench_after jsonb; bench_products jsonb; bench_patch jsonb; bench_settings jsonb;
  sample_started timestamptz; elapsed_ms numeric; full_ms numeric[]:=array[]::numeric[]; delta_ms numeric[]:=array[]::numeric[];
  trial int; route_index int; route_name text; extra_count int; total_count int; full_bytes bigint; delta_bytes bigint;
  full_median numeric; delta_median numeric;
 begin
  execute 'reset role';
  select state into baseline from private.farmi_shared_inventory where singleton;
  extra_count:=1754-jsonb_array_length(baseline->'products');
  if extra_count<255 then raise exception 'Unexpected synthetic baseline size';end if;
  select (baseline->'products')||jsonb_agg(jsonb_build_object(
   'id',998100000+g,'code','CI-BENCH-'||g,'name','Synthetic benchmark product '||g,
   'stock',20,'cost',10,'retail',20,'wholesale',20,'taxEnabled',false
  )||case when g<=255 then jsonb_build_object('imageUrl','data:image/png;base64,'||repeat(md5(g::text),256)) else '{}'::jsonb end order by g)
  into bench_products from generate_series(1,extra_count) g;
  update private.farmi_shared_inventory set state=jsonb_set(baseline,'{products}',private.farmi_pack_catalog_images(bench_products)),revision=gen_random_uuid() where singleton;
  execute 'set local role authenticated';
  bench_before:=public.farmi_shared_inventory_read_compact();
  total_count:=jsonb_array_length(bench_before->'state'->'products');
  if total_count<>1754 then raise exception 'Benchmark catalog size mismatch';end if;
  select jsonb_agg(case when x->>'id'='99709801' then jsonb_set(x,'{stock}',to_jsonb(pos_qty-1)) else x end order by ord)
   into bench_products from jsonb_array_elements(bench_before->'state'->'products') with ordinality z(x,ord);
  bench_settings:=jsonb_set(bench_before->'state'->'settings','{documentNumbering,factura,nextNumber}',to_jsonb((pos_number->>'sequence')::bigint+1));
  bench_patch:=jsonb_build_object('sales',coalesce(bench_before->'state'->'sales','[]')||jsonb_build_array(pos_sale),
   'products',bench_products,'inventoryMovements',coalesce(bench_before->'state'->'inventoryMovements','[]')||jsonb_build_array(pos_move),'settings',bench_settings);
  full_bytes:=octet_length(bench_patch::text);
  delta_bytes:=octet_length(jsonb_build_object('sale',pos_sale,'movements',jsonb_build_array(pos_move))::text);
  -- Alternate order to reduce systematic warm-cache bias. Trial 0 is warm-up.
  for trial in 0..3 loop
   for route_index in 0..1 loop
    route_name:=case when (trial+route_index)%2=0 then 'full' else 'delta' end;
    begin
     sample_started:=clock_timestamp();
     if route_name='full' then
      perform public.farmi_shared_inventory_commit((bench_before->>'inventory_revision')::uuid,(bench_before->>'personal_revision')::timestamptz,bench_patch);
     else
      perform public.farmi_save_pos_sale_delta((bench_before->>'inventory_revision')::uuid,(bench_before->>'personal_revision')::timestamptz,pos_sale,jsonb_build_array(pos_move));
     end if;
     elapsed_ms:=round(extract(epoch from clock_timestamp()-sample_started)*1000,3);
     bench_after:=public.farmi_shared_inventory_read_compact();
     if bench_after->'state'->'sales' is distinct from bench_patch->'sales'
      or bench_after->'state'->'products' is distinct from bench_patch->'products'
      or bench_after->'state'->'inventoryMovements' is distinct from bench_patch->'inventoryMovements'
      or bench_after->'state'->'settings'->'documentNumbering'->'factura'->'nextNumber' is distinct from bench_settings->'documentNumbering'->'factura'->'nextNumber'
      or (public.farmi_read_internal_fiscal_snapshot(pos_number->>'number','99709860')->'authorization'->>'id') is distinct from v::text
      or public.farmi_catalog_image_read(99709801,ref2) is distinct from image2 then raise exception 'Benchmark route failed correctness check';end if;
     raise exception using errcode='P7061',message='Rollback measured synthetic transaction';
    exception when sqlstate 'P7061' then null;end;
    if public.farmi_shared_inventory_read_compact() is distinct from bench_before or public.farmi_next_invoice_number('pos') is distinct from pos_number then raise exception 'Benchmark rollback changed state or number';end if;
    if trial>0 then
     if route_name='full' then full_ms:=array_append(full_ms,elapsed_ms);else delta_ms:=array_append(delta_ms,elapsed_ms);end if;
    end if;
   end loop;
  end loop;
  select round(percentile_cont(0.5) within group(order by t)::numeric,3) into full_median from unnest(full_ms) t;
  select round(percentile_cont(0.5) within group(order by t)::numeric,3) into delta_median from unnest(delta_ms) t;
  raise notice 'FARMI_POS_BENCH_V1 %',jsonb_build_object('products',total_count,'addedSyntheticImages',255,'samplesPerRoute',3,'warmupPerRoute',1,
   'fullMs',full_ms,'deltaMs',delta_ms,'fullMedianMs',full_median,'deltaMedianMs',delta_median,'fullPayloadBytes',full_bytes,'deltaPayloadBytes',delta_bytes,
   'scope','server-only; synthetic compact catalog; no network or transaction commit latency');
  raise exception using errcode='P7062',message='Rollback benchmark catalog';
 exception when sqlstate 'P7062' then null;end;
 if public.farmi_shared_inventory_read_compact() is distinct from pos_before or public.farmi_next_invoice_number('pos') is distinct from pos_number then raise exception 'Benchmark catalog rollback changed original fixture';end if;
 pos_result:=public.farmi_save_pos_sale_delta((pos_before->>'inventory_revision')::uuid,(pos_before->>'personal_revision')::timestamptz,pos_sale,jsonb_build_array(pos_move));
 r:=public.farmi_shared_inventory_read_compact();
 if pos_result->>'inventory_revision' is distinct from r->>'inventory_revision' or pos_result->>'personal_revision' is distinct from r->>'personal_revision' or r->>'inventory_revision' is not distinct from pos_before->>'inventory_revision' then raise exception 'POS revision response mismatch';end if;
 if not (r->'state'->'sales' @> jsonb_build_array(pos_sale)) or not (r->'state'->'inventoryMovements' @> jsonb_build_array(pos_move)) or not (r->'state'->'products' @> jsonb_build_array(p||jsonb_build_object('stock',pos_qty-1))) or r->'state'->'purchases' is distinct from pos_before->'state'->'purchases' then raise exception 'POS commercial state mismatch';end if;
 if public.farmi_catalog_image_read(99709801,ref2) is distinct from image2 or public.farmi_catalog_image_read(99709801,ref1) is not null then raise exception 'POS altered image authorization';end if;
 if (public.farmi_read_internal_fiscal_snapshot(pos_number->>'number','99709860')->'authorization'->>'id') is distinct from v::text then raise exception 'POS fiscal linkage missing';end if;
 begin
  perform public.farmi_save_pos_sale_delta((pos_before->>'inventory_revision')::uuid,(pos_before->>'personal_revision')::timestamptz,pos_sale,jsonb_build_array(pos_move));
  raise exception 'Repeated stale POS accepted';
 exception when serialization_failure then null;end;
 if public.farmi_shared_inventory_read_compact() is distinct from r then raise exception 'Repeated POS modified committed state';end if;
 begin perform public.farmi_next_invoice_number('standard');raise exception 'Standard exhausted range accepted';exception when invalid_parameter_value then if SQLERRM is distinct from 'Invoice range exhausted' then raise;end if;end;
 begin perform public.farmi_next_invoice_number('pos');raise exception 'POS exhausted range accepted';exception when invalid_parameter_value then if SQLERRM is distinct from 'Invoice range exhausted' then raise;end if;end;
 execute 'reset role';
 if (select count(*) from private.farmi_catalog_image_assets)<>assets_before or (select count(*) from private.farmi_internal_fiscal_snapshots)<>fiscal_count+1 or (select count(*) from private.farmi_invoice_registry)<>registry_count+1 then raise exception 'POS image or fiscal record count mismatch';end if;
end $test$;
rollback to savepoint fiscal_optimized_routes;
release savepoint fiscal_optimized_routes;
select 'Optimized standard sale, catalog, purchase and POS deltas preserve images and common fiscal boundary' as result;
