\set ON_ERROR_STOP on
-- Run only in isolated CI. Fixtures are rolled back; schema remains for backup checks.
savepoint fiscal_registry_fixtures;
do $test$
declare v uuid; v2 uuid; n text:='777-888-0100000001'; actor uuid:='11111111-1111-4111-8111-111111111111';
begin
 insert into private.farmi_fiscal_authorization_versions(issuer_rtn,cai,series,range_start,range_end,recorded_day,expiry)
 values('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-888-01',1,100,'2026-12-01','2026-12-31') returning id into v;
 begin
  insert into private.farmi_fiscal_authorization_versions(issuer_rtn,cai,series,range_start,range_end,recorded_day,expiry)
  values('00000000000000','111111-222222-333333-444444-555555-66','777-888-01',100,200,'2026-12-01','2027-01-31');
  raise exception 'Overlapping range accepted';
 exception when exclusion_violation then null;end;
 insert into private.farmi_fiscal_authorization_versions(issuer_rtn,cai,series,range_start,range_end,recorded_day,expiry)
 values('00000000000000','111111-222222-333333-444444-555555-66','777-888-01',101,200,'2026-12-01','2027-01-31') returning id into v2;
 insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id,registered_at) values(n,actor,'fiscal-ci-only','2026-12-02T18:00:00Z');
 begin
  insert into private.farmi_internal_fiscal_snapshots(invoice_number,authorization_id,sequence,business_day) values(n,v2,1,'2026-12-02');
  raise exception 'Wrong authorization accepted';
 exception when invalid_parameter_value then null;end;
 begin
  insert into private.farmi_internal_fiscal_snapshots(invoice_number,authorization_id,sequence,business_day) values(n,v,1,'2026-12-03');
  raise exception 'Wrong registry date accepted';
 exception when invalid_parameter_value then null;end;
 insert into private.farmi_internal_fiscal_snapshots(invoice_number,authorization_id,sequence,business_day) values(n,v,1,'2026-12-02');
 begin update private.farmi_fiscal_authorization_versions set expiry='2027-01-01' where id=v;raise exception 'Authorization mutable';exception when insufficient_privilege then null;end;
 begin delete from private.farmi_internal_fiscal_snapshots where invoice_number=n;raise exception 'Snapshot deletable';exception when insufficient_privilege then null;end;
 begin truncate private.farmi_internal_fiscal_snapshots;raise exception 'Snapshot truncatable';exception when insufficient_privilege then null;end;
 if not exists(select 1 from private.farmi_internal_fiscal_snapshots s join private.farmi_fiscal_authorization_versions a on a.id=s.authorization_id where s.invoice_number=n and a.id=v and a.expiry='2026-12-31' and s.status='internal-unverified') then raise exception 'Original snapshot not retained';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['private.farmi_fiscal_authorization_versions','private.farmi_internal_fiscal_snapshots']) t where has_table_privilege(r,t,'SELECT') or has_table_privilege(r,t,'INSERT') or has_table_privilege(r,t,'UPDATE') or has_table_privilege(r,t,'DELETE') or has_table_privilege(r,t,'TRUNCATE')) then raise exception 'Fiscal tables exposed';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in ('farmi_fiscal_authorization_versions','farmi_internal_fiscal_snapshots') and not c.relrowsecurity) then raise exception 'Fiscal RLS disabled';end if;
end $test$;
rollback to savepoint fiscal_registry_fixtures;
release savepoint fiscal_registry_fixtures;
select 'Staged fiscal registry checks passed' as result;
