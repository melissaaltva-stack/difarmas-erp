\set ON_ERROR_STOP on
set role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","app_metadata":{"farmi_active":true,"farmi_role":"Ventas"}}',false);
do $$ declare r jsonb; probe jsonb:=jsonb_build_object('id',floor(extract(epoch from clock_timestamp())*1000000)::bigint,'name','RPC access test'); begin
 if has_table_privilege(current_user,'public.erp_state','SELECT') or has_table_privilege(current_user,'public.erp_state','INSERT') or has_table_privilege(current_user,'public.erp_state','UPDATE') or has_table_privilege(current_user,'public.erp_state','DELETE') then raise exception 'Legacy table grants remain'; end if;
 begin perform 1 from public.erp_state; raise exception 'Direct read permitted'; exception when insufficient_privilege then null; end;
 begin update public.erp_state set state='{}'; raise exception 'Direct update permitted'; exception when insufficient_privilege then null; end;
 r:=public.farmi_shared_inventory_read();
 if jsonb_array_length(r->'state'->'products')<>1 or (r->'state'->'products'->0->>'stock')::int not in (3,4) then raise exception 'RPC shared read failed';end if;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('customers',coalesce(r->'state'->'customers','[]')||jsonb_build_array(probe)));
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'customers' @> jsonb_build_array(probe)) then raise exception 'Authorized RPC write failed';end if;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"expenses":[{"id":99001}]}');raise exception 'Unauthorized write allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'Legacy access blocked; authorized RPC works' as result;
