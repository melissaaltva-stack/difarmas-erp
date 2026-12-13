\set ON_ERROR_STOP on
savepoint current_export_fiscal_guard;
do $test$
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id='11111111-1111-4111-8111-111111111111';
 execute 'set local role authenticated';
 perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
 begin perform public.farmi_export_current_backup_verified();raise exception 'V1 direct export allowed after fiscal installation';exception when object_not_in_prerequisite_state then if SQLERRM<>'Direct V2 export required' then raise;end if;end;
 execute 'reset role';
end $test$;
rollback to savepoint current_export_fiscal_guard;
release savepoint current_export_fiscal_guard;
