\set ON_ERROR_STOP on
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","app_metadata":{"farmi_active":true,"farmi_role":"Administrador"}}',false);
update public.erp_state set state=jsonb_set(state,'{sales}','[{"id":1,"invoiceNumber":"FAC-00000001"}]');
update public.erp_state set state=jsonb_set(state,'{sales}','[{"id":1,"invoiceNumber":"FAC-00000001","total":20}]');
do $$ begin
 begin
  update public.erp_state set state=jsonb_set(state,'{sales}','[{"id":1,"invoiceNumber":"FAC-00000002"}]');
  raise exception 'Issued number was changed';
 exception when unique_violation then null; end;
 begin
  update public.erp_state set state=jsonb_set(state,'{sales}','[{"id":1,"invoiceNumber":"FAC-00000001"},{"id":2,"invoiceNumber":"fac-00000001"}]');
  raise exception 'Duplicate number in same snapshot';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","app_metadata":{"farmi_active":true,"farmi_role":"Administrador"}}',false);
do $$ begin
 begin
  update public.erp_state set state=jsonb_set(state,'{sales}','[{"id":1,"invoiceNumber":" fac-00000001 "}]');
  raise exception 'Duplicate across accounts accepted';
 exception when unique_violation then null; end;
end $$;
update public.erp_state set state=jsonb_set(state,'{sales}','[{"id":1,"invoiceNumber":"FAC-00000003"}]');
reset role;
select 'Global invoice uniqueness tests passed' as result;
