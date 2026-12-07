-- Avoid expanding the image assets during write-only catalog operations.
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
end;$function$
;
REVOKE ALL ON FUNCTION public.farmi_save_catalog_delta(uuid,timestamptz,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_save_catalog_delta(uuid,timestamptz,jsonb,jsonb) TO authenticated;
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
end;$function$
;
REVOKE ALL ON FUNCTION public.farmi_save_purchase_delta(uuid,timestamptz,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_save_purchase_delta(uuid,timestamptz,jsonb,jsonb) TO authenticated;

