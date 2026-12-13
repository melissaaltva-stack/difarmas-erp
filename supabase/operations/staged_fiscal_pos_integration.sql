-- STAGED: isolated CI only. No official fiscal emission.
-- Preserve the existing sale transactions, validate against locked pre-sale settings,
-- and attach an unverified snapshot before the transaction returns.
alter function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) set schema private;
alter function private.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) rename to farmi_pre_fiscal_shared_commit;
revoke all on function private.farmi_pre_fiscal_shared_commit(uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
create function public.farmi_shared_inventory_commit(p_inventory_revision uuid,p_personal_revision timestamptz,p_patch jsonb)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='25s' set work_mem='16MB' as $$
declare rev uuid; own public.erp_state%rowtype; sale jsonb; result jsonb;
begin
 if not private.farmi_fiscal_runtime_enabled() then
  return private.farmi_pre_fiscal_shared_commit(p_inventory_revision,p_personal_revision,p_patch);
 end if;
 perform private.farmi_current_erp_access();
 if p_patch?'sales' then
  select revision into rev from private.farmi_shared_inventory where singleton for update;
  if not found or rev is distinct from p_inventory_revision then raise exception 'Inventory revision conflict' using errcode='40001';end if;
  select * into own from public.erp_state where user_id=auth.uid() for update;
  if not found or own.updated_at is distinct from p_personal_revision then raise exception 'Personal revision conflict' using errcode='40001';end if;
  if jsonb_typeof(p_patch->'sales')='array' then
   select n into sale from jsonb_array_elements(p_patch->'sales') n where n->>'type' in ('minorista','mayorista')
   and not exists(select 1 from jsonb_array_elements(coalesce(own.state->'sales','[]')) o where o->'id'=n->'id');
  end if;
 end if;
 result:=private.farmi_pre_fiscal_shared_commit(p_inventory_revision,p_personal_revision,p_patch);
 if sale is not null then
  perform private.farmi_attach_internal_pos_fiscal(sale->>'id',sale->>'invoiceNumber',own.state->'settings');
 end if;
 return result;
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;

alter function public.farmi_save_pos_sale_delta(uuid,timestamptz,jsonb,jsonb) set schema private;
alter function private.farmi_save_pos_sale_delta(uuid,timestamptz,jsonb,jsonb) rename to farmi_pre_fiscal_pos_delta;
revoke all on function private.farmi_pre_fiscal_pos_delta(uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated,service_role;
create function public.farmi_save_pos_sale_delta(p_inventory_revision uuid,p_personal_revision timestamptz,p_sale jsonb,p_movements jsonb)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='25s' set work_mem='16MB' as $$
declare rev uuid; own public.erp_state%rowtype; result jsonb; meta jsonb;
begin
 if not private.farmi_fiscal_runtime_enabled() then
  return private.farmi_pre_fiscal_pos_delta(p_inventory_revision,p_personal_revision,p_sale,p_movements);
 end if;
 meta:=private.farmi_current_erp_access();
 if not private.farmi_has_module(meta,array['ventas']) then raise exception 'POS permission required' using errcode='42501';end if;
 select revision into rev from private.farmi_shared_inventory where singleton for update;
 if not found or rev is distinct from p_inventory_revision then raise exception 'Inventory revision conflict' using errcode='40001';end if;
 select * into own from public.erp_state where user_id=auth.uid() for update;
 if not found or own.updated_at is distinct from p_personal_revision then raise exception 'Personal revision conflict' using errcode='40001';end if;
 result:=private.farmi_pre_fiscal_pos_delta(p_inventory_revision,p_personal_revision,p_sale,p_movements);
 perform private.farmi_attach_internal_pos_fiscal(p_sale->>'id',p_sale->>'invoiceNumber',own.state->'settings');
 return result;
end $$;
revoke all on function public.farmi_save_pos_sale_delta(uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.farmi_save_pos_sale_delta(uuid,timestamptz,jsonb,jsonb) to authenticated;
