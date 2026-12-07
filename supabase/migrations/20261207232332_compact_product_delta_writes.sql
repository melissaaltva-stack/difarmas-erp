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
end;$function$
;
REVOKE ALL ON FUNCTION public.farmi_save_shared_product_delta(uuid,timestamptz,jsonb,boolean,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_save_shared_product_delta(uuid,timestamptz,jsonb,boolean,jsonb) TO authenticated;
