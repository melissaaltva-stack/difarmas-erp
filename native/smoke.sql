-- Explicit rollback of synthetic changes via a nested exception.
do $test$
declare actor uuid:='a6500000-0000-4000-8000-000000000001'; r jsonb;
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(actor,'native-smoke@example.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
  r:=public.farmi_shared_inventory_read();
  perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('customers',coalesce(r->'state'->'customers','[]')||'[{"id":765000001,"name":"Native synthetic CI"}]'::jsonb));
  if not (public.farmi_shared_inventory_read()->'state'->'customers' @> '[{"id":765000001}]'::jsonb) then raise exception 'Synthetic write missing';end if;
  if has_table_privilege('authenticated','public.erp_state','UPDATE') then raise exception 'Direct access leaked';end if;
  execute 'reset role';
  begin
   update public.erp_state set state=jsonb_set(state,'{settings}','{"billingInfo":{"cai":"SYNTHETIC"}}') where user_id=actor;
   raise exception 'CAI accepted';
  exception when insufficient_privilege then null;end;
  raise exception using errcode='P7777',message='Rollback synthetic data';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=actor) then raise exception 'Synthetic account persisted';end if;
end $test$;
