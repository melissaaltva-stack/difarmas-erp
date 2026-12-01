\set ON_ERROR_STOP on
-- Actual authenticated RPC, audit identity, report authorization and rollback of all fixtures.
do $test$
declare a uuid;b uuid;r jsonb;report jsonb; old_expenses jsonb; e jsonb; audit_row jsonb; month_key text:=to_char(clock_timestamp() at time zone 'America/Tegucigalpa','YYYY-MM'); stamp text:=clock_timestamp()::text; event_count bigint; marker bigint:=99460001;
begin
 select id into a from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id into b from auth.users where id<>a order by id limit 1;
 if a is null or b is null then raise exception 'Two accounts required';end if;
 if has_table_privilege('authenticated','private.farmi_commercial_audit','SELECT') or has_table_privilege('authenticated','private.farmi_commercial_audit','INSERT') or has_table_privilege('authenticated','private.farmi_commercial_audit','UPDATE') or has_table_privilege('authenticated','private.farmi_commercial_audit','DELETE') or has_function_privilege('anon','public.farmi_company_operations(text,uuid,text,integer)','EXECUTE') then raise exception 'Unsafe audit grants';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();old_expenses:=coalesce(r->'state'->'expenses','[]');
 e:=jsonb_build_object('id',marker,'description','Audit fixture','category','Otros','amount',12,'paymentMethod','Efectivo','date',stamp,'actorId',b);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('expenses',old_expenses||jsonb_build_array(e)));
 report:=public.farmi_company_operations(month_key,a,'expenses',0);
 if not (report->'rows' @> jsonb_build_array(jsonb_build_object('ownerId',a,'recordKey',marker::text,'actorId',a,'operation','created','amount',12))) then raise exception 'Incorrect actor or expense projection: %',report->'rows';end if;
 report:=public.farmi_company_operations(month_key,b,'expenses',0);
 if report->'rows' @> jsonb_build_array(jsonb_build_object('recordKey',marker::text)) then raise exception 'Workspace filter leaked record';end if;
 report:=public.farmi_company_operations(month_key,a,'audit',0);
 if not(report->'rows' @> jsonb_build_array(jsonb_build_object('ownerId',a,'recordKey',marker::text,'actorId',a,'field','expenses','operation','created'))) then raise exception 'Audit projection missing event';end if;
 report:=public.farmi_company_operations(month_key,a,'expenses',1000000);
 if jsonb_array_length(report->'rows')<>0 then raise exception 'Offset not respected';end if;
 begin perform public.farmi_company_operations(month_key,null,'hrEmployees',0);raise exception 'Unauthorized field accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_operations(month_key,null,'sales',-1);raise exception 'Invalid offset accepted';exception when invalid_parameter_value then null;end;
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('expenses',old_expenses));raise exception 'Expense history removed';exception when insufficient_privilege then null;end;
 execute 'reset role';
 select count(*) into event_count from private.farmi_commercial_audit where workspace_id=a and field='expenses' and record_key=marker::text;
 if event_count<>1 then raise exception 'Audit duplicated or recorded rejected write';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["finanzas","reportes","ventas"]}'::jsonb where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata','{"farmi_active":true,"farmi_role":"Administrador"}'::jsonb)::text,true);
 begin perform public.farmi_company_operations(month_key,null,'audit',0);raise exception 'Sales accessed company audit';exception when insufficient_privilege then null;end;
 execute 'reset role';
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Finanzas","farmi_permissions":["finanzas","reportes"]}'::jsonb where id=b;
 execute 'set local role authenticated';
 report:=public.farmi_company_operations(month_key,a,'audit',0);
 if not (report->'rows' @> jsonb_build_array(jsonb_build_object('actorId',a,'recordKey',marker::text))) then raise exception 'Finance could not read authorized audit';end if;
 execute 'reset role';
 update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Finanzas","farmi_permissions":["finanzas","reportes"]}'::jsonb where id=b;
 execute 'set local role authenticated';
 begin perform public.farmi_company_operations(month_key,null,'audit',0);raise exception 'Disabled account read audit';exception when insufficient_privilege then null;end;
 execute 'reset role';raise exception using errcode='P7795',message='Rollback audit fixtures';
 exception when sqlstate 'P7795' then null;end;
end $test$;
select '12 commercial audit scenarios passed; all fixtures rolled back' as result;
