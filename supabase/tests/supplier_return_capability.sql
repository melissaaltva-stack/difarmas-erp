-- Synthetic permission tests only, always roll back account metadata.
do $test$
declare allowed boolean;
begin
 begin
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id='11111111-1111-4111-8111-111111111111';
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id='22222222-2222-4222-8222-222222222222';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
  if public.farmi_supplier_lot_returns_capability()<>1 then raise exception 'Authorized capability missing';end if;
  perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
  allowed:=false;begin perform public.farmi_supplier_lot_returns_capability();allowed:=true;exception when insufficient_privilege then null;end;
  if allowed then raise exception 'Sales user can authorize supplier lot returns';end if;
  execute 'reset role';
  if has_function_privilege('anon','public.farmi_supplier_lot_returns_capability()','EXECUTE') then raise exception 'Anonymous capability granted';end if;
  raise exception using errcode='P7777',message='Rollback synthetic roles';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select 'Supplier capability: authorized and denied roles verified' as result;
