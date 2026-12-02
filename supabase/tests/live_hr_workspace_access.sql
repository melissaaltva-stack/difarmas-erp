\set ON_ERROR_STOP on
-- Isolated CI only; all changes roll back.
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111';b uuid:='22222222-2222-4222-8222-222222222222';scenario text;meta jsonb; hr boolean; orders boolean; social boolean; n integer;
begin
 if has_function_privilege('anon','private.farmi_live_scoped_access(text)','EXECUTE') or has_table_privilege('authenticated','public.hr_employees','DELETE') or has_table_privilege('authenticated','public.hr_attendance','DELETE') or has_table_privilege('authenticated','public.hr_leave_requests','DELETE') then raise exception 'Unexpected HR privilege';end if;
 begin
 insert into public.hr_employees(id,employee_code,full_name,position,hire_date,contract_type,status) values('audit-live-hr','AUDIT-LIVE-HR','Synthetic employee','Test','2026-01-01','Permanente','Activo');
 insert into public.hr_attendance(id,employee_id,attendance_date,status) values('audit-live-attendance','audit-live-hr','2026-12-01','Presente');
 insert into public.hr_leave_requests(id,employee_id,request_type,start_date,end_date,days) values('audit-live-leave','audit-live-hr','Vacaciones','2026-12-01','2026-12-01',1);
 insert into public.farmi_account_workspaces(user_id,scope,payload) values(b,'order_drafts','{}'),(b,'social_sales','{}') on conflict(user_id,scope) do nothing;
 foreach scenario in array array['admin','hr','supervisor','sales','social','missing','readonly','finance','disabled','banned','malformed'] loop
  meta:=case scenario
   when 'admin' then '{"farmi_active":true,"farmi_role":"Administrador"}'
   when 'hr' then '{"farmi_active":true,"farmi_role":"RRHH","farmi_permissions":["rrhh","ventas"]}'
   when 'supervisor' then '{"farmi_active":true,"farmi_role":"Supervisor","farmi_permissions":["rrhh","ventas","redes_sociales"]}'
   when 'sales' then '{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas","rrhh"]}'
   when 'social' then '{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["redes_sociales"]}'
   when 'missing' then '{"farmi_active":true,"farmi_role":"RRHH","farmi_permissions":[]}'
   when 'readonly' then '{"farmi_active":true,"farmi_role":"Solo lectura","farmi_permissions":["rrhh","ventas","redes_sociales"]}'
   when 'finance' then '{"farmi_active":true,"farmi_role":"Finanzas","farmi_permissions":["rrhh","ventas","redes_sociales"]}'
   when 'disabled' then '{"farmi_active":false,"farmi_role":"Administrador"}'
   when 'malformed' then '{"farmi_active":true,"farmi_role":"Supervisor","farmi_permissions":{"rrhh":true,"ventas":true,"redes_sociales":true}}'
   else '{"farmi_active":true,"farmi_role":"Administrador"}' end;
  update auth.users set raw_app_meta_data=meta,banned_until=case when scenario='banned' then now()+interval '1 day' else null end where id=b;
  hr:=scenario in ('admin','hr','supervisor');orders:=scenario in ('admin','supervisor','sales');social:=scenario in ('admin','supervisor','social');
  execute 'set local role authenticated';
  -- Deliberately keep an old administrator token even after the database role changes.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata','{"farmi_active":true,"farmi_role":"Administrador"}'::jsonb)::text,true);
  if exists(select 1 from public.hr_employees where id='audit-live-hr') is distinct from hr or exists(select 1 from public.hr_attendance where id='audit-live-attendance') is distinct from hr or exists(select 1 from public.hr_leave_requests where id='audit-live-leave') is distinct from hr then raise exception 'HR visibility mismatch: %',scenario;end if;
  update public.hr_employees set notes=scenario where id='audit-live-hr';get diagnostics n=row_count;
  if n<>(case when hr then 1 else 0 end) then raise exception 'HR update mismatch: %',scenario;end if;
  if exists(select 1 from public.farmi_account_workspaces where user_id=a) then raise exception 'Cross-owner access: %',scenario;end if;
  if exists(select 1 from public.farmi_account_workspaces where user_id=b and scope='order_drafts') is distinct from orders or exists(select 1 from public.farmi_account_workspaces where user_id=b and scope='social_sales') is distinct from social then raise exception 'Workspace visibility mismatch: %',scenario;end if;
  update public.farmi_account_workspaces set revision=gen_random_uuid() where user_id=b and scope='order_drafts';get diagnostics n=row_count;
  if n<>(case when orders then 1 else 0 end) then raise exception 'Workspace update mismatch: %',scenario;end if;
  if not hr then
   begin insert into public.hr_employees(id,employee_code,full_name,position,hire_date,contract_type,status) values('audit-forbidden','AUDIT-FORBIDDEN','Synthetic','Test','2026-01-01','Permanente','Activo');raise exception 'Forbidden HR insert: %',scenario;exception when insufficient_privilege then null;end;
  end if;
  execute 'reset role';
 end loop;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"RRHH","farmi_permissions":["rrhh"]}',banned_until=null where id=b;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata','{"farmi_active":false}'::jsonb)::text,true);
 insert into public.hr_employees(id,employee_code,full_name,position,hire_date,contract_type,status) values('audit-live-allowed','AUDIT-LIVE-ALLOWED','Synthetic','Test','2026-01-01','Permanente','Activo');
 begin delete from public.hr_employees where id='audit-live-hr';raise exception 'Physical HR deletion allowed';exception when insufficient_privilege then null;end;
 execute 'reset role';
 raise exception using errcode='P7788',message='Rollback live-scope fixtures';
 exception when sqlstate 'P7788' then null;end;
end $test$;
select 'Live HR and workspace authorization, stale claims, role removal, bans and deletion controls passed' as result;
