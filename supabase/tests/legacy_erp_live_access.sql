-- Run only in a new disposable database after bootstrap and baseline ERP migrations.
-- Synthetic users and data. No real JWTs, users or credentials.
begin;
insert into auth.users(id,email,raw_app_meta_data) values
 ('33333333-3333-4333-8333-333333333333','insert@example.invalid','{"farmi_active":true,"farmi_role":"Ventas"}');
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas"}' where id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');
insert into public.erp_state(user_id,state) values
 ('11111111-1111-4111-8111-111111111111','{"synthetic":1}'),
 ('22222222-2222-4222-8222-222222222222','{"synthetic":2}');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Ventas"}}',true);
do $$ declare affected integer; begin
 if (select count(*) from public.erp_state)<>1 then raise exception 'active owner isolation failed';end if;
 update public.erp_state set state='{"synthetic":10}';
 get diagnostics affected=row_count;if affected<>1 then raise exception 'active owned write failed';end if;
 begin update public.erp_state set user_id='33333333-3333-4333-8333-333333333333';raise exception 'owner reassignment accepted';exception when insufficient_privilege then null;end;
 if has_table_privilege('authenticated','public.erp_state','delete') then raise exception 'authenticated has delete grant';end if;
end $$;
reset role;
-- The caller still holds the original JWT; no session refresh here.
update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Ventas"}' where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
do $$ declare affected integer; begin
 if (select count(*) from public.erp_state)<>0 then raise exception 'revoked account with stale JWT can read';end if;
 update public.erp_state set state='{"synthetic":11}';
 get diagnostics affected=row_count;if affected<>0 then raise exception 'revoked account with stale JWT can update';end if;
end $$;
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas"}',banned_until=now()+interval '1 hour' where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
do $$ declare affected integer; begin
 if (select count(*) from public.erp_state)<>0 then raise exception 'banned account with stale JWT can read';end if;
 update public.erp_state set state='{"synthetic":12}';
 get diagnostics affected=row_count;if affected<>0 then raise exception 'banned account with stale JWT can update';end if;
end $$;
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Solo lectura"}',banned_until=null where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
do $$ declare affected integer; begin
 if (select count(*) from public.erp_state)<>0 then raise exception 'role change did not revoke stale JWT read';end if;
 update public.erp_state set state='{"synthetic":13}';
 get diagnostics affected=row_count;if affected<>0 then raise exception 'demoted reader with stale write JWT can update';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Solo lectura"}}',true);
do $$ declare affected integer; begin
 if (select count(*) from public.erp_state)<>1 then raise exception 'fresh read-only JWT cannot read owner state';end if;
 update public.erp_state set state='{"synthetic":14}';
 get diagnostics affected=row_count;if affected<>0 then raise exception 'fresh read-only JWT can update';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Ventas"}}',true);
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Compras"}' where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
do $$ declare affected integer; begin
 if exists(select 1 from public.erp_state) then raise exception 'lateral role change left stale token active';end if;
 update public.erp_state set state='{"synthetic":15}';
 get diagnostics affected=row_count;if affected<>0 then raise exception 'lateral role change left stale token writable';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Compras"}}',true);
do $$ begin
 if (select count(*) from public.erp_state)<>1 then raise exception 'fresh role JWT not admitted';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Ventas"}}',true);
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Unknown"}' where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
do $$ begin if exists(select 1 from public.erp_state) then raise exception 'unknown current role can read';end if;end $$;
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":"true","farmi_role":"Ventas"}' where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
do $$ begin if exists(select 1 from public.erp_state) then raise exception 'malformed activation accepted';end if;end $$;
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas"}' where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":false,"farmi_role":"Ventas"}}',true);
do $$ begin if exists(select 1 from public.erp_state) then raise exception 'inactive original JWT accepted';end if;end $$;
reset role;
-- Same role with narrowed module grants cannot continue with prior claims.
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["clientes"]}' where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas","clientes"]}}',true);
do $$ declare affected integer; begin
 if exists(select 1 from public.erp_state) then raise exception 'narrowed permissions left previous JWT authorized';end if;
 update public.erp_state set state='{"synthetic":16}';
 get diagnostics affected=row_count;if affected<>0 then raise exception 'narrowed permissions left previous JWT writable';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["clientes"]}}',true);
do $$ begin
 if (select count(*) from public.erp_state)<>1 then raise exception 'matching current permissions should permit existing legacy owner read';end if;
end $$;
reset role;
-- Revoked user without state may not INSERT on a previously valid token.
update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Ventas"}' where id='33333333-3333-4333-8333-333333333333';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","app_metadata":{"farmi_active":true,"farmi_role":"Ventas"}}',true);
do $$ begin
 begin insert into public.erp_state(user_id,state) values('33333333-3333-4333-8333-333333333333','{"synthetic":3}');raise exception 'revoked account with stale JWT can insert';exception when insufficient_privilege then null;end;
end $$;
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas"}' where id='33333333-3333-4333-8333-333333333333';
set local role authenticated;
do $$ begin
 insert into public.erp_state(user_id,state) values('33333333-3333-4333-8333-333333333333','{"synthetic":3}');
 if (select count(*) from public.erp_state)<>1 then raise exception 'allowed insert failed';end if;
end $$;
reset role;
set local role anon;
do $$ begin
 if has_table_privilege('anon','public.erp_state','select') then raise exception 'anon table grant';end if;
end $$;
reset role;
select 'Legacy ERP live-role RLS regressions passed'::text as result;
rollback;
