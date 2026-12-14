do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000045';d text:=repeat('ab',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);f jsonb;r jsonb;today date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;count_before bigint;state_before jsonb;
begin
 begin
 f:=jsonb_build_object('rtn','00000000000000','cai','XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX-XX','series','998-998-01','rangeStart','00000001','rangeEnd','00000100','nextNumber','00000001','expiry',(today+30)::text);
 if private.farmi_native_fiscal_draft(f,today)->>'mode' is distinct from 'draft-only' then raise exception 'Draft format rejected';end if;
 if private.farmi_native_fiscal_draft(f||'{"expiry":"2026-02-30"}',today)->>'field' is distinct from 'expiry' or private.farmi_native_fiscal_draft(f||jsonb_build_object('expiry',(today-1)::text),today)->'expired' is distinct from 'true'::jsonb then raise exception 'Date validation mismatch';end if;
 if private.farmi_native_fiscal_draft(f||'{"nextNumber":"00000101"}',today)->>'field' is distinct from 'nextNumber' or private.farmi_native_fiscal_draft(f||'{"cai":"invalid"}',today)->>'field' is distinct from 'cai' or private.farmi_native_fiscal_draft(f||'{"rtn":"123"}',today)->>'field' is distinct from 'rtn' then raise exception 'Fiscal field validation mismatch';end if;
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-fiscal-draft@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h);
 insert into public.erp_state(user_id,state) values(a,'{"sales":[],"settings":{}}') on conflict(user_id) do nothing;
 select state into state_before from public.erp_state where user_id=a;
 insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id) values('998-998-01-00000002',a,'draft-fixture-1'),('998-998-0100000003',a,'draft-fixture-2');
 select count(*) into count_before from private.farmi_invoice_registry;
 execute 'set local role farmi_native_auth_gateway';
 perform farmi_native_auth.issue_session(a,h,d);
 if farmi_native_auth.fiscal_draft_check(repeat('00',32),f) is not null then raise exception 'Anonymous fiscal draft accepted';end if;
 r:=farmi_native_auth.fiscal_draft_check(d,f);
 if r->'sequenceConflict' is distinct from 'true'::jsonb or r->>'minimumNext' is distinct from '00000004' then raise exception 'Registry conflict missed';end if;
 r:=farmi_native_auth.fiscal_draft_check(d,f||'{"nextNumber":"00000004"}');
 if r->>'nextPreview' is distinct from '998-998-01-00000004' or r->'remaining' is distinct from '97'::jsonb or r->'authorized' is distinct from 'false'::jsonb or r->'issuanceEnabled' is distinct from 'false'::jsonb or r?'cai' or r?'rtn' then raise exception 'Fiscal draft projection mismatch';end if;
 if farmi_native_auth.fiscal_draft_check(d,f||'{"rangeEnd":"00000003"}')->'exhausted' is distinct from 'true'::jsonb then raise exception 'Exhaustion missed';end if;
 execute 'reset role';
 if (select count(*) from private.farmi_invoice_registry)<>count_before or (select state from public.erp_state where user_id=a) is distinct from state_before then raise exception 'Draft mutated state';end if;
 raise exception using errcode='P7777',message='Rollback fiscal draft';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=a) then raise exception 'Fiscal draft persisted';end if;
end $test$;
