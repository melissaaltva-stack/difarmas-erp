-- Run only after bootstrap and the migration files against disposable Postgres.
\set ON_ERROR_STOP on
insert into public.erp_state(user_id,state) values
 ('11111111-1111-4111-8111-111111111111','{"products":[]}'),
 ('22222222-2222-4222-8222-222222222222','{"products":[]}');
insert into public.farmi_account_workspaces(user_id,scope,payload,revision) values
 ('11111111-1111-4111-8111-111111111111','order_drafts','{"drafts":[]}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('11111111-1111-4111-8111-111111111111','social_sales','{"leads":[]}','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
 ('22222222-2222-4222-8222-222222222222','order_drafts','{"drafts":[]}','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_role":"Ventas"}}',false);
do $$ begin
 if (select count(*) from public.erp_state)<>0 then raise exception 'Pending account can read ERP'; end if;
 if (select count(*) from public.farmi_account_workspaces)<>0 then raise exception 'Pending account can read workspace'; end if;
 if has_function_privilege('authenticated','public.acquire_admin_management_lock(uuid,integer)','EXECUTE') then raise exception 'Authenticated can acquire admin lock'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}}',false);
do $$ declare affected integer; begin
 if (select count(*) from public.erp_state)<>1 then raise exception 'ERP ownership isolation failed'; end if;
 if (select count(*) from public.farmi_account_workspaces)<>1 then raise exception 'Workspace scope isolation failed'; end if;
 if exists(select 1 from public.farmi_account_workspaces where scope='social_sales') then raise exception 'Unassigned social scope visible'; end if;
 update public.farmi_account_workspaces set payload='{"drafts":[1]}',revision='dddddddd-dddd-4ddd-8ddd-dddddddddddd' where scope='order_drafts' and revision='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 get diagnostics affected=row_count;
 if affected<>1 then raise exception 'Allowed workspace write failed'; end if;
 update public.farmi_account_workspaces set payload='{"drafts":[2]}',revision='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' where scope='order_drafts' and revision='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 get diagnostics affected=row_count;
 if affected<>0 then raise exception 'Stale revision write succeeded'; end if;
 begin
  update public.farmi_account_workspaces set payload='{"drafts":[3]}' where scope='order_drafts';
  raise exception 'Unchanged revision accepted';
 exception when invalid_parameter_value then null; end;
 begin
  insert into public.farmi_account_workspaces(user_id,scope,payload) values ('11111111-1111-4111-8111-111111111111','social_sales','{}');
  raise exception 'Unassigned scope accepted';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Solo lectura","farmi_permissions":["ventas","redes_sociales"]}}',false);
do $$ declare affected integer; begin
 if (select count(*) from public.erp_state)<>1 then raise exception 'Read-only owner cannot view ERP'; end if;
 update public.erp_state set state='{"products":[1]}';
 get diagnostics affected=row_count;
 if affected<>0 then raise exception 'Read-only role wrote ERP'; end if;
 if (select count(*) from public.farmi_account_workspaces)<>0 then raise exception 'Read-only role can read editable workspace'; end if;
end $$;
reset role;
set role service_role;
do $$ begin
 if not public.acquire_admin_management_lock('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',900) then raise exception 'Initial lock failed'; end if;
 if public.acquire_admin_management_lock('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',900) then raise exception 'Second lock was acquired'; end if;
 if public.release_admin_management_lock('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then raise exception 'Wrong token released lock'; end if;
 if not public.release_admin_management_lock('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then raise exception 'Owner could not release lock'; end if;
 if not public.acquire_admin_management_lock('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',900) then raise exception 'Lock could not be reacquired'; end if;
 if not public.release_admin_management_lock('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then raise exception 'Final release failed'; end if;
end $$;
reset role;
select 'SQL security and conflict tests passed' as result;
