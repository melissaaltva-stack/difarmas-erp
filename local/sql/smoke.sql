-- Disposable CI only, not part of local migrations.
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id='11111111-1111-4111-8111-111111111111';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
do $$ declare r jsonb; begin
 r:=public.farmi_shared_inventory_read();
 if r->'state'->'products' is distinct from '[]'::jsonb then raise exception 'Local initial stock not empty';end if;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{"customers":[{"id":777001,"name":"Synthetic local CI"}]}'::jsonb);
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'customers' @> '[{"id":777001,"name":"Synthetic local CI"}]'::jsonb) then raise exception 'Local write failed';end if;
 if has_table_privilege('authenticated','public.erp_state','UPDATE') then raise exception 'Direct write bypass';end if;
end $$;
reset role;
do $$ begin
 begin
  update public.erp_state set state=jsonb_set(state,'{settings}','{"billingInfo":{"cai":"SYNTHETIC"}}') where user_id='11111111-1111-4111-8111-111111111111';
  raise exception 'Local pilot CAI allowed';
 exception when insufficient_privilege then null;end;
end $$;
