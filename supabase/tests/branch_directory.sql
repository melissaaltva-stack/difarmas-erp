-- Synthetic security test; never execute against active Testing or production.
begin;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id='11111111-1111-4111-8111-111111111111';
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id='22222222-2222-4222-8222-222222222222';
insert into private.farmi_shared_inventory(state) values ('{"products":[{"id":1,"name":"Ficticio","stock":12},{"id":2,"name":"Ficticio 2","stock":3}],"inventoryLots":[],"inventoryTransfers":[]}') on conflict(singleton) do update set state=excluded.state;
create temp table branch_test_before as select revision,state from private.farmi_shared_inventory where singleton;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
do $$ declare r jsonb; b jsonb; p jsonb; begin
 r:=public.farmi_branch_directory_read();
 if jsonb_array_length(r->'branches')<>1 or r->'branches'->0->>'name'<>'DIFARMÁS' or r->'branches'->0->>'status'<>'operational' or (r->'branches'->0->>'units')::int<>15 then raise exception 'Principal stock not mapped correctly';end if;
 p:=r->'branches'->0;
 b:=public.farmi_branch_directory_save(null,'Norte','n-01','Tegucigalpa');
 if b->>'status'<>'pending' or (b->>'units')::int<>0 or b->>'code'<>'N-01' then raise exception 'New branch should be pending with zero stock';end if;
 begin perform public.farmi_branch_directory_save(null,'Otra','N-01','');raise exception 'Duplicate code accepted';exception when unique_violation then null;end;
 begin perform public.farmi_branch_directory_save(null,'norte','OTRA','');raise exception 'Duplicate name accepted';exception when unique_violation then null;end;
 begin perform public.farmi_branch_directory_save(null,'','??','');raise exception 'Malformed branch accepted';exception when invalid_parameter_value then null;end;
 b:=public.farmi_branch_directory_save((b->>'id')::uuid,'Norte 2','N-01','Comayagüela');
 if b->>'name'<>'Norte 2' or b->>'status'<>'pending' then raise exception 'Unable to edit prepared branch';end if;
 begin perform public.farmi_branch_directory_save((p->>'id')::uuid,'DIFARMÁS','NUEVO','');raise exception 'Principal code changed';exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","app_metadata":{"farmi_role":"Administrador"}}',true);
do $$ declare r jsonb; begin
 r:=public.farmi_branch_directory_read();
 if r->>'canManage'<>'false' or jsonb_array_length(r->'branches')<>1 or r->'branches'->0 ? 'units' then raise exception 'Seller can see unassigned branch or metrics';end if;
 begin perform public.farmi_branch_directory_save(null,'Indebida','BAD','');raise exception 'Seller can manage branches';exception when insufficient_privilege then null;end;
 begin perform * from private.farmi_branch_directory;raise exception 'Direct reads allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Administrador"}' where id='22222222-2222-4222-8222-222222222222';
set local role authenticated;
do $$ begin
 begin perform public.farmi_branch_directory_read();raise exception 'Inactive stale-token account accessed directory';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if exists(select 1 from private.farmi_shared_inventory i cross join branch_test_before b where i.revision is distinct from b.revision or i.state is distinct from b.state) then raise exception 'Branch directory changed existing inventory';end if;
 if has_function_privilege('anon','public.farmi_branch_directory_read()','EXECUTE') or has_function_privilege('anon','public.farmi_branch_directory_save(uuid,text,text,text)','EXECUTE') then raise exception 'Anonymous branch RPC granted';end if;
end $$;
rollback;
