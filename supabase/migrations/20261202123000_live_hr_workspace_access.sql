-- Enforce the live account state for each HR or workspace statement.
-- Token role and permission claims may be stale. Return only a boolean for the caller.
create or replace function private.farmi_live_scoped_access(p_scope text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(exists(
  select 1 from auth.users u
  where u.id=auth.uid() and (u.banned_until is null or u.banned_until<=now())
  and u.raw_app_meta_data->'farmi_active'='true'::jsonb
  and p_scope in ('rrhh','order_drafts','social_sales')
  and (
   u.raw_app_meta_data->>'farmi_role'='Administrador'
   or (
    jsonb_typeof(u.raw_app_meta_data->'farmi_permissions')='array'
    and case p_scope
     when 'rrhh' then u.raw_app_meta_data->>'farmi_role' in ('Supervisor','RRHH') and u.raw_app_meta_data->'farmi_permissions' @> '["rrhh"]'::jsonb
     when 'order_drafts' then u.raw_app_meta_data->>'farmi_role' in ('Supervisor','Ventas') and u.raw_app_meta_data->'farmi_permissions' @> '["ventas"]'::jsonb
     when 'social_sales' then u.raw_app_meta_data->>'farmi_role' in ('Supervisor','Ventas') and u.raw_app_meta_data->'farmi_permissions' @> '["redes_sociales"]'::jsonb
     else false end
   )
  )
 ),false);
$$;
revoke all on function private.farmi_live_scoped_access(text) from public,anon,authenticated,service_role;
grant execute on function private.farmi_live_scoped_access(text) to authenticated;

alter policy farmi_workspace_select on public.farmi_account_workspaces using (
 user_id=(select auth.uid()) and private.farmi_live_scoped_access(scope));
alter policy farmi_workspace_insert on public.farmi_account_workspaces with check (
 user_id=(select auth.uid()) and private.farmi_live_scoped_access(scope));
alter policy farmi_workspace_update on public.farmi_account_workspaces using (
 user_id=(select auth.uid()) and private.farmi_live_scoped_access(scope))
 with check (user_id=(select auth.uid()) and private.farmi_live_scoped_access(scope));

alter policy hr_employees_authorized_access on public.hr_employees
 using ((select private.farmi_live_scoped_access('rrhh')))
 with check ((select private.farmi_live_scoped_access('rrhh')));
alter policy hr_attendance_authorized_access on public.hr_attendance
 using ((select private.farmi_live_scoped_access('rrhh')))
 with check ((select private.farmi_live_scoped_access('rrhh')));
alter policy hr_leave_requests_authorized_access on public.hr_leave_requests
 using ((select private.farmi_live_scoped_access('rrhh')))
 with check ((select private.farmi_live_scoped_access('rrhh')));

-- The HR UI uses logical deactivation; ordinary clients must not cascade-delete records.
revoke delete on public.hr_employees,public.hr_attendance,public.hr_leave_requests from public,anon,authenticated;
