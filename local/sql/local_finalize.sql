-- Local clone only, never applied to a hosted project.
-- Testing's operational cash gate is active; enable the identical control in
-- this isolated, initially empty database. No actual account or transactions.
update private.farmi_cash_shift_control set enabled=true where singleton;
-- No fiscal authorizations are copied from Testing. Do not enable CAI using
-- this candidate until documented authorization and physical verification.
create function private.farmi_local_no_cai() returns trigger
language plpgsql set search_path='' as $$
begin
 if nullif(btrim(coalesce(new.state #>> '{settings,billingInfo,cai}','')),'') is not null then
  raise exception 'Farmi Local: no se permite configurar CAI sin revisión' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function private.farmi_local_no_cai() from public,anon,authenticated,service_role;
create trigger farmi_local_no_cai before insert or update on public.erp_state
for each row execute function private.farmi_local_no_cai();
