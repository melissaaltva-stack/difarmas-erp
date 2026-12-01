\set ON_ERROR_STOP on
-- Exercise exposed privileged RPCs as real database roles, with synthetic claims.
set role anon;
do $$ begin
 begin perform public.farmi_shared_inventory_read();raise exception 'Anonymous inventory read allowed';exception when insufficient_privilege then null;end;
 begin perform public.farmi_next_invoice_number('pos');raise exception 'Anonymous sequence allowed';exception when insufficient_privilege then null;end;
 begin perform public.farmi_shared_inventory_commit(null,null,'{}');raise exception 'Anonymous commit allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ declare actor uuid:='22222222-2222-4222-8222-222222222222'; r jsonb; begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Administrador"}' where id=actor;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'app_metadata',jsonb_build_object('farmi_active',true,'farmi_role','Administrador'))::text,true);
 begin perform public.farmi_shared_inventory_read();raise exception 'Disabled user read allowed';exception when insufficient_privilege then null;end;
 begin perform public.farmi_next_invoice_number('pos');raise exception 'Disabled user sequence allowed';exception when insufficient_privilege then null;end;
 begin perform public.farmi_shared_inventory_commit(null,null,'{}');raise exception 'Disabled user write allowed';exception when insufficient_privilege then null;end;
 execute 'reset role';
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Solo lectura"}' where id=actor;
 execute 'set local role authenticated';
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_next_invoice_number('pos');raise exception 'Read-only sequence allowed';exception when insufficient_privilege then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"expenses":[{"id":1}]}');raise exception 'Read-only write allowed';exception when insufficient_privilege then null;end;
 begin perform private.farmi_shared_inventory_commit_core(null,null,'{}');raise exception 'Internal bypass allowed';exception when insufficient_privilege then null;end;
 execute 'reset role';
 raise exception using errcode='P7777',message='rollback';
 exception when sqlstate 'P7777' then null;end;
end $$;
select 'RPC access boundaries passed' as result;
