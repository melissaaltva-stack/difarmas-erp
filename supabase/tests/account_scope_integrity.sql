\set ON_ERROR_STOP on
-- Probes of account isolation using synthetic markers; no durable writes.
do $test$
declare a uuid; b uuid; r1 jsonb; r2 jsonb; original_meta jsonb; sale_a jsonb:='{"id":99490001,"invoiceNumber":"AUDIT-ISOLATION-A","total":100,"cost":60,"profit":40,"date":"2026-12-01","type":"minorista","payment":"Efectivo"}'; sale_b jsonb:='{"id":99490002,"invoiceNumber":"AUDIT-ISOLATION-B","total":200,"cost":120,"profit":80,"date":"2026-12-01","type":"minorista","payment":"Efectivo"}';
begin
 select id into a from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id,raw_app_meta_data into b,original_meta from auth.users where raw_app_meta_data->>'farmi_role'='Ventas' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 if a is null or b is null then raise exception 'Two active test accounts required';end if;
 begin
 -- Seed markers as postgres, solely to test visibility, not invoice issuance.
 update public.erp_state set state=jsonb_set(state,'{sales}',coalesce(state->'sales','[]')||jsonb_build_array(sale_a)) where user_id=a;
 if not found then raise exception 'Missing administrator workspace';end if;
 update public.erp_state set state=jsonb_set(state,'{sales}',coalesce(state->'sales','[]')||jsonb_build_array(sale_b)) where user_id=b;
 if not found then raise exception 'Missing sales workspace';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r1:=public.farmi_shared_inventory_read();
 if not(coalesce(r1->'state'->'sales','[]') @> jsonb_build_array(sale_a)) or coalesce(r1->'state'->'sales','[]') @> jsonb_build_array(sale_b) then raise exception 'Administrator workspace not isolated';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 r2:=public.farmi_shared_inventory_read();
 if not(coalesce(r2->'state'->'sales','[]') @> jsonb_build_array(sale_b)) or coalesce(r2->'state'->'sales','[]') @> jsonb_build_array(sale_a) then raise exception 'Sales workspace not isolated';end if;
 if r1->'state'->'products' is distinct from r2->'state'->'products' or r1->'inventory_revision' is distinct from r2->'inventory_revision' then raise exception 'Shared inventory mismatch';end if;
 begin perform public.farmi_shared_inventory_commit((r2->>'inventory_revision')::uuid,(r2->>'personal_revision')::timestamptz,jsonb_build_object('expenses',coalesce(r2->'state'->'expenses','[]')||'[{"id":99490003,"date":"2026-12-01","description":"Audit","category":"Otros","amount":1,"paymentMethod":"Efectivo"}]'));raise exception 'Sales role finance write accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["finanzas"]}' where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata',original_meta)::text,true);
 begin perform public.farmi_shared_inventory_read();raise exception 'Out-of-role metadata grant accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';update auth.users set raw_app_meta_data=original_meta||'{"farmi_active":false}' where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata',original_meta)::text,true);
 begin perform public.farmi_shared_inventory_read();raise exception 'Disabled account accepted stale claims';exception when insufficient_privilege then null;end;
 execute 'reset role';raise exception using errcode='P7793',message='Rollback isolation markers';
 exception when sqlstate 'P7793' then null;end;
end $test$;
select '6 account isolation scenarios passed; fixtures rolled back' as result;
