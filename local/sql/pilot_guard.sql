-- Do not allow this test installation to configure a real CAI.
create function private.farmi_local_no_cai() returns trigger
language plpgsql set search_path='' as $$
begin
 if nullif(btrim(coalesce(new.state #>> '{settings,billingInfo,cai}','')),'') is not null then
  raise exception 'Farmi Local piloto: no se permite configurar CAI' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.farmi_local_no_cai() from public,anon,authenticated,service_role;
create trigger farmi_local_no_cai before insert or update on public.erp_state
for each row execute function private.farmi_local_no_cai();
