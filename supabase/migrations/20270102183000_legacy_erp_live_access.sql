-- Require a current active account and a matching, active token for the
-- legacy per-account ERP path. Existing ownership and operation ceilings stay.
-- A role or permission change requires a fresh session; stale elevated JWTs cannot read or write.
-- No ERP business records, sessions, schema data or shared-inventory contracts change.
create schema if not exists private;

create or replace function private.farmi_live_legacy_erp_access(p_write boolean)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(exists(
    select 1 from auth.users u
    where u.id=auth.uid()
      and (u.banned_until is null or u.banned_until<=now())
      and u.raw_app_meta_data->'farmi_active'='true'::jsonb
      and auth.jwt()->'app_metadata'->'farmi_active'='true'::jsonb
      and u.raw_app_meta_data->>'farmi_role'=auth.jwt()->'app_metadata'->>'farmi_role'
      and (u.raw_app_meta_data->'farmi_permissions') is not distinct from (auth.jwt()->'app_metadata'->'farmi_permissions')
      and (
        u.raw_app_meta_data->>'farmi_role' in ('Administrador','Supervisor','Ventas','Compras','Finanzas')
        or (p_write is false and u.raw_app_meta_data->>'farmi_role'='Solo lectura')
      )
      and p_write is not null
  ),false);
$$;
revoke all on function private.farmi_live_legacy_erp_access(boolean) from public,anon,authenticated,service_role;
grant execute on function private.farmi_live_legacy_erp_access(boolean) to authenticated;

alter policy "erp_state_select_own" on public.erp_state
  using ((select auth.uid())=user_id and (select private.farmi_live_legacy_erp_access(false)));

alter policy "erp_state_insert_own" on public.erp_state
  with check ((select auth.uid())=user_id and (select private.farmi_live_legacy_erp_access(true)));

alter policy "erp_state_update_own" on public.erp_state
  using ((select auth.uid())=user_id and (select private.farmi_live_legacy_erp_access(true)))
  with check ((select auth.uid())=user_id and (select private.farmi_live_legacy_erp_access(true)));

-- No DELETE policy/grant is added. Shared-inventory SECURITY DEFINER RPCs
-- retain their separate live-role/module authorization and ledger validators.
