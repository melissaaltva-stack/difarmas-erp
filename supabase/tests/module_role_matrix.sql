\set ON_ERROR_STOP on
do $$ declare actor uuid:='22222222-2222-4222-8222-222222222222'; r jsonb; begin
 begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Compras","farmi_permissions":["compras","proveedores"]}' where id=actor;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"expenses":[{"id":98001}]}');raise exception 'Purchasing role changed expenses';exception when insufficient_privilege then null;end;
 begin perform public.farmi_next_invoice_number('pos');raise exception 'Purchasing role can issue POS';exception when insufficient_privilege then null;end;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('suppliers',coalesce(r->'state'->'suppliers','[]')||'[{"id":98001,"name":"Audit"}]'::jsonb));
 execute 'reset role';
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Finanzas","farmi_permissions":["finanzas","cuentas_pagar","cuentas_cobrar"]}' where id=actor;
 execute 'set local role authenticated';
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"purchases":[{"id":98001}]}');raise exception 'Finance role changed purchases without permission';exception when insufficient_privilege then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"products":[]}');raise exception 'Finance role changed stock';exception when insufficient_privilege then null;end;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('expenses',coalesce(r->'state'->'expenses','[]')||'[{"id":98001,"amount":10}]'::jsonb));
 execute 'reset role';
 raise exception using errcode='P7777',message='rollback role fixtures';
 exception when sqlstate 'P7777' then null;end;
end $$;
select 'Purchasing and finance module permission boundaries passed' as result;
