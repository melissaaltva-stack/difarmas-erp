\set ON_ERROR_STOP on
-- CI only, synthetic source with the original pre-fiscal schema.
do $seed$
declare a constant uuid:='11111111-1111-4111-8111-111111111111'; b constant uuid:='22222222-2222-4222-8222-222222222222';
begin
 if current_database()<>'farmi_v1_encrypted_source' or to_regclass('private.farmi_fiscal_runtime') is not null then raise exception 'Disposable V1 source required';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador","farmi_permissions":[]}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas","redes_sociales"]}' where id=b;
 -- Use the normal authenticated access paths, not a bypass of RLS.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 execute 'set local role authenticated';
 insert into public.hr_employees(id,employee_code,full_name,position,hire_date,contract_type,status)
 values('restore-v1-employee','RESTORE-V1-EMP','Synthetic recovery employee','Test','2026-01-01','Permanente','Activo');
 insert into public.hr_attendance(id,employee_id,attendance_date,status,check_in,check_out)
 values('restore-v1-attendance','restore-v1-employee','2026-12-01','Presente','08:00','17:00');
 insert into public.hr_leave_requests(id,employee_id,request_type,start_date,end_date,days,status)
 values('restore-v1-leave','restore-v1-employee','Vacaciones','2026-12-02','2026-12-03',2,'Aprobado');
 insert into public.farmi_account_workspaces(user_id,scope,payload) values(a,'order_drafts','{"fixture":"v1-admin-order"}');
 execute 'reset role';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 execute 'set local role authenticated';
 insert into public.farmi_account_workspaces(user_id,scope,payload) values
 (b,'order_drafts','{"fixture":"v1-sales-order"}'),(b,'social_sales','{"fixture":"v1-sales-social"}');
 execute 'reset role';
end $seed$;
