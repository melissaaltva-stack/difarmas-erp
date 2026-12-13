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
 -- PostgreSQL rejects a standalone TRUNCATE before firing the append-only
 -- trigger when a referencing table exists. Test that boundary separately.
 begin truncate private.farmi_internal_fiscal_snapshots;raise exception 'Snapshot truncatable';exception when feature_not_supported then if SQLERRM not like '%foreign key constraint%' then raise;end if;end;
 -- Including the referencing table removes the FK precondition, so this
 -- independently verifies that the append-only trigger still blocks TRUNCATE.
 begin truncate private.farmi_internal_fiscal_snapshots,private.farmi_internal_credit_note_drafts;raise exception 'Coordinated fiscal truncate accepted';exception when insufficient_privilege then if SQLERRM is distinct from 'Fiscal records are append-only' then raise;end if;end;
 begin truncate private.farmi_internal_credit_note_drafts;raise exception 'Credit note draft truncatable';exception when insufficient_privilege then if SQLERRM is distinct from 'Fiscal records are append-only' then raise;end if;end;
 if not exists(select 1 from private.farmi_internal_fiscal_snapshots s join private.farmi_fiscal_authorization_versions a on a.id=s.authorization_id where s.invoice_number=n and a.id=v and a.expiry='2026-12-31' and s.status='internal-unverified') then raise exception 'Original snapshot not retained';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['private.farmi_fiscal_authorization_versions','private.farmi_internal_fiscal_snapshots']) t where has_table_privilege(r,t,'SELECT') or has_table_privilege(r,t,'INSERT') or has_table_privilege(r,t,'UPDATE') or has_table_privilege(r,t,'DELETE') or has_table_privilege(r,t,'TRUNCATE')) then raise exception 'Fiscal tables exposed';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in ('farmi_fiscal_authorization_versions','farmi_internal_fiscal_snapshots') and not c.relrowsecurity) then raise exception 'Fiscal RLS disabled';end if;
end $test$;
rollback to savepoint fiscal_registry_fixtures;
release savepoint fiscal_registry_fixtures;
select 'Staged fiscal registry checks passed' as result;

savepoint fiscal_admin_fixtures;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; seller uuid:='22222222-2222-4222-8222-222222222222'; v uuid; v2 uuid; deadline text:=to_char((clock_timestamp() at time zone 'America/Tegucigalpa')::date+30,'YYYY-MM-DD'); result jsonb;
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=seller;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller)::text,true);
 begin perform private.farmi_register_fiscal_version('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-888-01','00000001','00000100',deadline);raise exception 'Seller registered CAI';exception when insufficient_privilege then null;end;
 begin perform private.farmi_list_fiscal_versions();raise exception 'Seller read CAI';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 v:=private.farmi_register_fiscal_version('00000000000000','abcdef-123456-abcdef-123456-abcdef-12','777-888-01','00000001','00000100',deadline);
 v2:=private.farmi_register_fiscal_version('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-888-01','00000001','00000100',deadline);
 if v is distinct from v2 then raise exception 'Registration retry duplicated';end if;
 result:=private.farmi_list_fiscal_versions(1,0);
 if jsonb_array_length(result)<>1 or result->0->>'id' is distinct from v::text or result->0->>'recorded_by' is distinct from a::text or result->0->>'range_start' is distinct from '00000001' or result->0->>'status' is distinct from 'unverified' then raise exception 'Invalid list or audit attribution';end if;
 begin perform private.farmi_register_fiscal_version('00000000000000','111111-222222-333333-444444-555555-66','777-888-01','00000100','00000200',deadline);raise exception 'Overlap accepted';exception when exclusion_violation then null;end;
 begin perform private.farmi_register_fiscal_version('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-888-01','1','00000100',deadline);raise exception 'Malformed range accepted';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_list_fiscal_versions(101,0);raise exception 'Invalid page accepted';exception when invalid_parameter_value then null;end;
 update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Administrador"}' where id=a;
 begin perform private.farmi_list_fiscal_versions();raise exception 'Inactive admin read CAI';exception when insufficient_privilege then null;end;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['private.farmi_register_fiscal_version(text,text,text,text,text,text)','private.farmi_list_fiscal_versions(integer,integer)','private.farmi_require_fiscal_admin()']) f where has_function_privilege(r,f,'EXECUTE')) then raise exception 'Private fiscal contract exposed';end if;
end $test$;
rollback to savepoint fiscal_admin_fixtures;
release savepoint fiscal_admin_fixtures;
select 'Private fiscal administration tests passed' as result;

savepoint fiscal_rpc_fixtures;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id='11111111-1111-4111-8111-111111111111';
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id='22222222-2222-4222-8222-222222222222';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
do $$ begin
 begin perform public.farmi_fiscal_list_unverified(50,0);raise exception 'Seller list exposed';exception when insufficient_privilege then null;end;
 begin perform public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-888-01','00000001','00000100',to_char(current_date+30,'YYYY-MM-DD'));raise exception 'Seller write exposed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
do $$ declare v uuid; rows jsonb;begin
 v:=public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-888-01','00000001','00000100',to_char(current_date+30,'YYYY-MM-DD'));
 rows:=public.farmi_fiscal_list_unverified(50,0);
 if jsonb_array_length(rows)<>1 or rows->0->>'id' is distinct from v::text or rows->0->>'status' is distinct from 'unverified' then raise exception 'Unexpected RPC list';end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.farmi_fiscal_list_unverified(integer,integer)','EXECUTE') or has_function_privilege('service_role','public.farmi_fiscal_list_unverified(integer,integer)','EXECUTE') or has_function_privilege('anon','public.farmi_fiscal_register_unverified(text,text,text,text,text,text)','EXECUTE') or has_function_privilege('service_role','public.farmi_fiscal_register_unverified(text,text,text,text,text,text)','EXECUTE') then raise exception 'RPC privilege leak';end if;
end $$;
rollback to savepoint fiscal_rpc_fixtures;
release savepoint fiscal_rpc_fixtures;
select 'Staged fiscal RPC access tests passed' as result;

savepoint fiscal_attachment_fixtures;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; seller uuid:='22222222-2222-4222-8222-222222222222'; v uuid; day date:=(transaction_timestamp() at time zone 'America/Tegucigalpa')::date;
 n text:='777-888-0100000001'; n2 text:='777-888-0100000002'; n3 text:='777-888-0100000003'; cfg jsonb;
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=seller;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 v:=private.farmi_register_fiscal_version('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-888-01','00000001','00000100',to_char(day+30,'YYYY-MM-DD'));
 cfg:=jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','invoiceSeries','777-888-01','authorizedRangeStart','00000001','authorizedRangeEnd','00000100','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller)::text,true);
 insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id) values(n,seller,'staged-fiscal-attach');
 if private.farmi_attach_internal_pos_fiscal('staged-fiscal-attach',n,cfg) is distinct from v then raise exception 'Snapshot not attached';end if;
 if private.farmi_attach_internal_pos_fiscal('staged-fiscal-attach',n,cfg) is distinct from v then raise exception 'Attachment retry not idempotent';end if;
 begin perform private.farmi_attach_internal_pos_fiscal('wrong-sale',n,cfg);raise exception 'Wrong sale accepted';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 begin perform private.farmi_attach_internal_pos_fiscal('staged-fiscal-attach',n,cfg);raise exception 'Cross-account attachment accepted';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller)::text,true);
 begin
  insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id) values(n2,seller,'staged-fiscal-rollback');
  perform private.farmi_attach_internal_pos_fiscal('staged-fiscal-rollback',n2,jsonb_set(cfg,'{billingInfo,cai}','"111111-222222-333333-444444-555555-66"'));
  raise exception 'Unregistered CAI accepted';
 exception when invalid_parameter_value then null;end;
 if exists(select 1 from private.farmi_invoice_registry where invoice_number=n2) or exists(select 1 from private.farmi_internal_fiscal_snapshots where invoice_number=n2) then raise exception 'Failed attachment left partial rows';end if;
 insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id,registered_at) values(n3,seller,'staged-fiscal-history',transaction_timestamp()-interval '1 second');
 begin perform private.farmi_attach_internal_pos_fiscal('staged-fiscal-history',n3,cfg);raise exception 'Retroactive attachment accepted';exception when invalid_parameter_value then null;end;
 if private.farmi_attach_internal_pos_fiscal('staged-fiscal-history',n3,'{}') is not null then raise exception 'Internal sale acquired fiscal authorization';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'private.farmi_attach_internal_pos_fiscal(text,text,jsonb)','EXECUTE')) then raise exception 'Private attachment exposed';end if;
end $test$;
rollback to savepoint fiscal_attachment_fixtures;
release savepoint fiscal_attachment_fixtures;
select 'Staged fiscal attachment and rollback checks passed' as result;

savepoint note_authorization_fixtures;
do $note_test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; seller uuid:='22222222-2222-4222-8222-222222222222'; inv uuid; credit uuid; debit uuid; d date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; deadline text:=to_char(d+30,'YYYY-MM-DD'); result jsonb; n text:='777-886-0600000001';
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=seller;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 inv:=private.farmi_register_fiscal_version('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-886-01','00000001','00000100',deadline);
 credit:=private.farmi_register_note_authorization('credit','00000000000000','111111-222222-333333-444444-555555-66','777-886-06','00000001','00000100',deadline);
 debit:=private.farmi_register_note_authorization('debit','00000000000000','222222-333333-444444-555555-666666-77','777-886-07','00000001','00000100',deadline);
 if inv=credit or inv=debit or credit=debit then raise exception 'Document authorization types conflated';end if;
 if private.farmi_register_note_authorization('credit','00000000000000','111111-222222-333333-444444-555555-66','777-886-06','00000001','00000100',deadline) is distinct from credit then raise exception 'Note registration retry duplicated';end if;
 result:=public.farmi_fiscal_list_unverified(50,0);
 if jsonb_array_length(result)<>1 or result->0->>'id' is distinct from inv::text then raise exception 'Invoice list mixed with notes';end if;
 result:=private.farmi_list_note_authorizations('credit',50,0);
 if jsonb_array_length(result)<>1 or result->0->>'id' is distinct from credit::text then raise exception 'Credit list mixed';end if;
 result:=private.farmi_list_note_authorizations('debit',50,0);
 if jsonb_array_length(result)<>1 or result->0->>'id' is distinct from debit::text then raise exception 'Debit list mixed';end if;
 begin perform public.farmi_fiscal_register_unverified('00000000000000','111111-222222-333333-444444-555555-66','777-886-06','00000001','00000100',deadline);raise exception 'Invoice RPC accepted note type';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_register_note_authorization('credit','00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-886-01','00000001','00000100',deadline);raise exception 'Credit accepted invoice series';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_register_note_authorization('debit','00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-886-06','00000001','00000100',deadline);raise exception 'Debit accepted credit series';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_register_note_authorization('credit','00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-886-06','00000100','00000200',deadline);raise exception 'Overlapping note range accepted';exception when exclusion_violation then null;end;
 begin
  insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id) values(n,a,'staged-note-not-invoice');
  insert into private.farmi_internal_fiscal_snapshots(invoice_number,authorization_id,sequence,business_day) values(n,credit,1,(transaction_timestamp() at time zone 'America/Tegucigalpa')::date);
  raise exception 'Note authorization attached to invoice';
 exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller)::text,true);
 begin perform private.farmi_register_note_authorization('credit','00000000000000','111111-222222-333333-444444-555555-66','777-886-06','00000001','00000100',deadline);raise exception 'Seller registered note';exception when insufficient_privilege then null;end;
 begin perform private.farmi_list_note_authorizations('credit',50,0);raise exception 'Seller read note';exception when insufficient_privilege then null;end;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) as roles(role_name) cross join unnest(array['private.farmi_register_document_authorization(text,text,text,text,text,text,text)','private.farmi_register_note_authorization(text,text,text,text,text,text,text)','private.farmi_list_note_authorizations(text,integer,integer)']) as funcs(function_name) where has_function_privilege(roles.role_name,funcs.function_name,'EXECUTE')) then raise exception 'Private note API exposed';end if;
end $note_test$;
rollback to savepoint note_authorization_fixtures;
release savepoint note_authorization_fixtures;
select 'Staged note authorization type isolation checks passed' as result;
