\set ON_ERROR_STOP on
-- CI ONLY. Pre-fiscal V1 subset, with synthetic owners already in the target.
do $restore$
begin
 if current_database() <> 'farmi_v1_encrypted_target' then raise exception 'Disposable V1 target required';end if;
 if to_regclass('private.farmi_fiscal_runtime') is not null then raise exception 'Expected pre-fiscal target';end if;
 if exists(select 1 from private.farmi_invoice_registry where sale_id='99701002') then raise exception 'V1 target already contains test sale';end if;
end $restore$;
create temp table fiscal_restore_input(payload jsonb not null,checksum text not null);
\copy fiscal_restore_input(payload,checksum) from '/tmp/farmi-v1-encrypted-fixture.csv' with (format csv)
do $restore$
declare p jsonb; digest_value text; owner_count bigint; workspace record; prior_returns jsonb; target_returns jsonb; return_row jsonb; return_index integer; historical_audit_max bigint; recovery_audit_floor bigint; recovery_actor constant uuid:='11111111-1111-4111-8111-111111111111';
begin
 if (select count(*) from pg_temp.fiscal_restore_input)<>1 then raise exception 'Exactly one V1 backup expected';end if;
 select payload,checksum into p,digest_value from pg_temp.fiscal_restore_input;
 if p->>'format' is distinct from 'farmi-logical-backup-v1' or digest_value is distinct from encode(extensions.digest(convert_to(p::text,'UTF8'),'sha256'),'hex') then raise exception 'Invalid V1 backup format or checksum';end if;
 if exists(select 1 from unnest(array['erp_state','shared_inventory','account_workspaces','invoice_registry','inventory_audit','commercial_audit','collection_receipts','hr_employees','hr_attendance','hr_leave_requests','account_roles']) k(key) where jsonb_typeof(p->k.key) is distinct from 'array') then raise exception 'V1 manifest incomplete';end if;
 if not exists(select 1 from jsonb_array_elements(p->'invoice_registry') x where x->>'sale_id'='99701002') then raise exception 'Expected synthetic sale';end if;
 -- Restore original audit identities first. The ordinary ERP triggers will
 -- then append separate recovery events beyond the historical high water.
 -- Recovery events carry the existing synthetic administrator identity;
 -- original actor identities remain exact. No disabling triggers or deletion.
 -- The accounting trigger requires an active administrator for changes.
 -- These claims are only for the existing disposable fixture identity;
 -- never fabricate an administrator or change permissions on a live DB.
 if not exists(select 1 from auth.users u where u.id=recovery_actor and u.raw_app_meta_data->>'farmi_role'='Administrador' and u.raw_app_meta_data->'farmi_active'='true'::jsonb and (u.banned_until is null or u.banned_until<=now())) then raise exception 'Synthetic recovery administrator required';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',recovery_actor)::text,true);
 if not private.farmi_has_module(private.farmi_current_erp_access(),array['contabilidad']) then raise exception 'Synthetic accounting recovery permission missing';end if;
 insert into private.farmi_inventory_audit overriding system value
 select * from jsonb_populate_recordset(null::private.farmi_inventory_audit,p->'inventory_audit') on conflict do nothing;
 insert into private.farmi_commercial_audit overriding system value
 select * from jsonb_populate_recordset(null::private.farmi_commercial_audit,p->'commercial_audit') on conflict do nothing;
 if (select count(*) from private.farmi_inventory_audit)<>jsonb_array_length(p->'inventory_audit') or exists(select to_jsonb(t) from private.farmi_inventory_audit t except all select x from jsonb_array_elements(p->'inventory_audit') x) or exists(select x from jsonb_array_elements(p->'inventory_audit') x except all select to_jsonb(t) from private.farmi_inventory_audit t) then raise exception 'Inventory audit history conflict';end if;
 if (select count(*) from private.farmi_commercial_audit)<>jsonb_array_length(p->'commercial_audit') or exists(select to_jsonb(t) from private.farmi_commercial_audit t except all select x from jsonb_array_elements(p->'commercial_audit') x) or exists(select x from jsonb_array_elements(p->'commercial_audit') x except all select to_jsonb(t) from private.farmi_commercial_audit t) then raise exception 'Commercial audit history conflict';end if;
 select coalesce(max(id),0) into historical_audit_max from private.farmi_commercial_audit;
 recovery_audit_floor:=greatest(historical_audit_max,(select last_value from private.farmi_commercial_audit_id_seq));
 perform setval('private.farmi_commercial_audit_id_seq',recovery_audit_floor,true);
 perform setval('private.farmi_inventory_audit_id_seq',greatest((select coalesce(max(id),0) from private.farmi_inventory_audit),(select last_value from private.farmi_inventory_audit_id_seq)),true);
 -- Preserve baseline registry rows. Do not ignore a conflicting row:
 -- compare complete row sets after insert, and fail the whole transaction.
 insert into private.farmi_invoice_registry
 select * from jsonb_populate_recordset(null::private.farmi_invoice_registry,p->'invoice_registry')
 on conflict do nothing;
 if (select count(*) from private.farmi_invoice_registry)<>jsonb_array_length(p->'invoice_registry') or exists(
  select to_jsonb(t) from private.farmi_invoice_registry t except select x from jsonb_array_elements(p->'invoice_registry') x
 ) then raise exception 'Registry conflict or incomplete recovery';end if;
 -- Restore the commercial state BEFORE the fiscal guard becomes active.
 -- Only the already-existing disposable test identities are allowed here.
 -- Do not import passwords, sessions, real accounts, or external objects.
 if jsonb_typeof(p->'erp_state') is distinct from 'array' or jsonb_typeof(p->'shared_inventory') is distinct from 'array' or jsonb_typeof(p->'account_roles') is distinct from 'array' then raise exception 'Commercial backup sections missing';end if;
 if jsonb_array_length(p->'shared_inventory')<>1 then raise exception 'Expected one shared inventory';end if;
 select count(*) into owner_count from jsonb_populate_recordset(null::public.erp_state,p->'erp_state') e join auth.users u on u.id=e.user_id;
 if owner_count<>jsonb_array_length(p->'erp_state') or owner_count<>(select count(*) from public.erp_state) then raise exception 'Synthetic owner mapping mismatch';end if;
 -- The return-line trigger deliberately checks OLD.sales and the previous
 -- adjustment history. Restore original sales first, then append each
 -- synthetic return in its recorded array order. Never disable a trigger.
 for workspace in select * from jsonb_populate_recordset(null::public.erp_state,p->'erp_state') loop
  select coalesce(e.state->'saleAdjustments','[]') into prior_returns from public.erp_state e where e.user_id=workspace.user_id;
  target_returns:=coalesce(workspace.state->'saleAdjustments','[]');
  if jsonb_typeof(prior_returns) is distinct from 'array' or jsonb_typeof(target_returns) is distinct from 'array' or jsonb_array_length(prior_returns)>jsonb_array_length(target_returns) then raise exception 'Unexpected synthetic return history';end if;
  for return_index in 0..jsonb_array_length(prior_returns)-1 loop
   if prior_returns->return_index is distinct from target_returns->return_index then raise exception 'Synthetic baseline return history differs';end if;
  end loop;
  update public.erp_state e set state=jsonb_set(workspace.state,'{saleAdjustments}',prior_returns),updated_at=workspace.updated_at where e.user_id=workspace.user_id;
  for return_index in jsonb_array_length(prior_returns)..jsonb_array_length(target_returns)-1 loop
   return_row:=target_returns->return_index;
   prior_returns:=prior_returns||jsonb_build_array(return_row);
   update public.erp_state e set state=jsonb_set(e.state,'{saleAdjustments}',prior_returns),updated_at=workspace.updated_at where e.user_id=workspace.user_id;
  end loop;
  -- Preserve the exact source representation even for a missing empty key.
  update public.erp_state e set state=workspace.state,updated_at=workspace.updated_at where e.user_id=workspace.user_id;
 end loop;
 update private.farmi_shared_inventory i set state=b.state,revision=b.revision,updated_at=b.updated_at
 from jsonb_populate_recordset(null::private.farmi_shared_inventory,p->'shared_inventory') b where i.singleton=b.singleton;
 if (select count(*) from public.erp_state)<>jsonb_array_length(p->'erp_state') or exists(select to_jsonb(e) from public.erp_state e except select x from jsonb_array_elements(p->'erp_state') x) or exists(select x from jsonb_array_elements(p->'erp_state') x except select to_jsonb(e) from public.erp_state e) then raise exception 'Commercial snapshot recovery mismatch';end if;
 if (select count(*) from private.farmi_shared_inventory)<>1 or exists(select to_jsonb(i) from private.farmi_shared_inventory i except select x from jsonb_array_elements(p->'shared_inventory') x) then raise exception 'Shared inventory recovery mismatch';end if;
 -- Preserve exact registry rows despite the normal registry trigger on ERP writes.
 if (select count(*) from private.farmi_invoice_registry)<>jsonb_array_length(p->'invoice_registry') or exists(select to_jsonb(t) from private.farmi_invoice_registry t except select x from jsonb_array_elements(p->'invoice_registry') x) then raise exception 'Commercial recovery changed registered numbers';end if;
 -- Rebuild ERP roles for the existing synthetic accounts, not Supabase Auth.
 update auth.users u set raw_app_meta_data=coalesce(u.raw_app_meta_data,'{}'::jsonb)||jsonb_build_object('farmi_role',x->'role','farmi_active',x->'active','farmi_permissions',coalesce(x->'permissions','[]'::jsonb))
 from jsonb_array_elements(p->'account_roles') x where u.id::text=x->>'id';

 -- Check the restored metadata without recovering secrets or sessions.
 if exists(select 1 from jsonb_array_elements(p->'account_roles') x left join auth.users u on u.id::text=x->>'id'
  where u.id is null or u.raw_app_meta_data->'farmi_role' is distinct from x->'role' or u.raw_app_meta_data->'farmi_active' is distinct from x->'active'
   or coalesce(u.raw_app_meta_data->'farmi_permissions','null'::jsonb) is distinct from coalesce(x->'permissions','null'::jsonb)) then raise exception 'V1 role recovery mismatch';end if;
 if not exists(select 1 from private.farmi_invoice_registry where sale_id='99701002') then raise exception 'Synthetic sale registry missing';end if;

 -- Restore the complementary sections, preserving primary keys and timestamps.
 -- No UPDATE of pre-existing rows: conflicts must match exactly or abort.
 insert into public.farmi_account_workspaces select * from jsonb_populate_recordset(null::public.farmi_account_workspaces,p->'account_workspaces') on conflict do nothing;
 insert into public.hr_employees select * from jsonb_populate_recordset(null::public.hr_employees,p->'hr_employees') on conflict do nothing;
 insert into public.hr_attendance select * from jsonb_populate_recordset(null::public.hr_attendance,p->'hr_attendance') on conflict do nothing;
 insert into public.hr_leave_requests select * from jsonb_populate_recordset(null::public.hr_leave_requests,p->'hr_leave_requests') on conflict do nothing;
 if not exists(select 1 from public.hr_employees where id='restore-v1-employee') or not exists(select 1 from public.hr_attendance where id='restore-v1-attendance') or not exists(select 1 from public.hr_leave_requests where id='restore-v1-leave') or not exists(select 1 from public.farmi_account_workspaces where payload->>'fixture'='v1-sales-social') then raise exception 'Complementary fixture missing';end if;
 if (select count(*) from public.farmi_account_workspaces)<>jsonb_array_length(p->'account_workspaces') or exists(select to_jsonb(t) from public.farmi_account_workspaces t except all select x from jsonb_array_elements(p->'account_workspaces') x) or exists(select x from jsonb_array_elements(p->'account_workspaces') x except all select to_jsonb(t) from public.farmi_account_workspaces t) then raise exception 'V1 account_workspaces recovery mismatch';end if;
 if (select count(*) from public.hr_employees)<>jsonb_array_length(p->'hr_employees') or exists(select to_jsonb(t) from public.hr_employees t except all select x from jsonb_array_elements(p->'hr_employees') x) or exists(select x from jsonb_array_elements(p->'hr_employees') x except all select to_jsonb(t) from public.hr_employees t) then raise exception 'V1 hr_employees recovery mismatch';end if;
 if (select count(*) from public.hr_attendance)<>jsonb_array_length(p->'hr_attendance') or exists(select to_jsonb(t) from public.hr_attendance t except all select x from jsonb_array_elements(p->'hr_attendance') x) or exists(select x from jsonb_array_elements(p->'hr_attendance') x except all select to_jsonb(t) from public.hr_attendance t) then raise exception 'V1 hr_attendance recovery mismatch';end if;
 if (select count(*) from public.hr_leave_requests)<>jsonb_array_length(p->'hr_leave_requests') or exists(select to_jsonb(t) from public.hr_leave_requests t except all select x from jsonb_array_elements(p->'hr_leave_requests') x) or exists(select x from jsonb_array_elements(p->'hr_leave_requests') x except all select to_jsonb(t) from public.hr_leave_requests t) then raise exception 'V1 hr_leave_requests recovery mismatch';end if;

 -- Receipts must follow the restored payment transactions: the reference
 -- guard remains enabled and must not treat a restored transfer as a new one.
 insert into private.farmi_company_collection_receipts
 select * from jsonb_populate_recordset(null::private.farmi_company_collection_receipts,p->'collection_receipts') on conflict do nothing;
 if (select count(*) from private.farmi_company_collection_receipts)<>jsonb_array_length(p->'collection_receipts') or exists(select to_jsonb(t) from private.farmi_company_collection_receipts t except all select x from jsonb_array_elements(p->'collection_receipts') x) or exists(select x from jsonb_array_elements(p->'collection_receipts') x except all select to_jsonb(t) from private.farmi_company_collection_receipts t) then raise exception 'Receipt recovery mismatch';end if;
 if (select count(*) from private.farmi_company_collection_receipts where account_id=99470001)<>2 then raise exception 'Expected two synthetic collection receipts';end if;
 if exists(select 1 from private.farmi_company_collection_receipts r where not exists(
  select 1 from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'paymentTransactions','[]')) t
  where w.user_id=r.owner_id and t->>'id'=r.transaction_id::text and t->>'accountId'=r.account_id::text and (t->>'amount')::numeric=r.amount and lower(btrim(t->>'reference'))=r.reference_key and t->>'type'='Cobro' and t->>'paymentMethod'='Transferencia')) then raise exception 'Recovered receipt lacks matching payment';end if;
 if exists(select to_jsonb(t) from private.farmi_inventory_audit t except all select x from jsonb_array_elements(p->'inventory_audit') x) or exists(select x from jsonb_array_elements(p->'inventory_audit') x except all select to_jsonb(t) from private.farmi_inventory_audit t) then raise exception 'Inventory audit altered by recovery';end if;
 if exists(select x from jsonb_array_elements(p->'commercial_audit') x except all select to_jsonb(t) from private.farmi_commercial_audit t where t.id<=historical_audit_max)
 or exists(select to_jsonb(t) from private.farmi_commercial_audit t where t.id<=historical_audit_max except all select x from jsonb_array_elements(p->'commercial_audit') x) then raise exception 'Original commercial audit altered';end if;
 if not exists(select 1 from private.farmi_commercial_audit where id>recovery_audit_floor) or exists(select 1 from private.farmi_commercial_audit where id>historical_audit_max and (id<=recovery_audit_floor or actor_id is distinct from recovery_actor)) then raise exception 'Recovery audit not distinct from history';end if;
 if exists(select 1 from unnest(array['anon','authenticated']) r(role_name) cross join unnest(array['private.farmi_inventory_audit','private.farmi_commercial_audit','private.farmi_company_collection_receipts']) t(table_name) where has_table_privilege(r.role_name,t.table_name,'SELECT,INSERT,UPDATE,DELETE')) then raise exception 'Private history grants leaked';end if;
end $restore$;
do $access$
declare r jsonb; receipt jsonb; replay jsonb; before_state jsonb; before_count bigint; before_audit bigint;
begin
 select result into receipt from private.farmi_company_collection_receipts where request_id='99470000-0000-4000-8000-000000000001';
 select state into before_state from public.erp_state where user_id='22222222-2222-4222-8222-222222222222';
 select count(*) into before_count from private.farmi_company_collection_receipts;
 select count(*) into before_audit from private.farmi_commercial_audit;
 perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
 execute 'set local role authenticated';
 replay:=public.farmi_company_collect('99470000-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222',99470001,'AUDIT-CROSS-CREDIT','2000-01-01'::timestamptz,40,'AUDIT-CROSS-TRANSFER-1');
 if replay is distinct from receipt then raise exception 'Restored collection idempotency mismatch';end if;
 r:=public.farmi_shared_inventory_read();
 if not exists(select 1 from jsonb_array_elements(r->'state'->'sales') x where x->>'id'='99701002') then raise exception 'Recovered sale not readable by owner';end if;
 if not exists(select 1 from jsonb_array_elements(r->'state'->'products') x where x->>'id'='99701001' and x->>'stock'='3') then raise exception 'Recovered stock not readable';end if;
 if not exists(select 1 from public.hr_employees where id='restore-v1-employee') or not exists(select 1 from public.hr_attendance where id='restore-v1-attendance') or not exists(select 1 from public.hr_leave_requests where id='restore-v1-leave') then raise exception 'Administrator HR recovery access missing';end if;
 if exists(select 1 from public.farmi_account_workspaces where user_id='22222222-2222-4222-8222-222222222222') then raise exception 'Administrator read another account workspace';end if;
 execute 'reset role';
 perform set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
 execute 'set local role authenticated';
 r:=public.farmi_shared_inventory_read();
 if exists(select 1 from jsonb_array_elements(r->'state'->'sales') x where x->>'id'='99701002') then raise exception 'Recovered sale leaked across accounts';end if;
 if not exists(select 1 from public.farmi_account_workspaces where scope='social_sales' and payload->>'fixture'='v1-sales-social') then raise exception 'Seller recovered social workspace inaccessible';end if;
 if exists(select 1 from public.farmi_account_workspaces where user_id='11111111-1111-4111-8111-111111111111') then raise exception 'Seller read another account workspace';end if;
 if exists(select 1 from public.hr_employees where id='restore-v1-employee') or exists(select 1 from public.hr_attendance where id='restore-v1-attendance') or exists(select 1 from public.hr_leave_requests where id='restore-v1-leave') then raise exception 'Recovered HR leaked to seller';end if;

 execute 'reset role';
 if before_state is distinct from (select state from public.erp_state where user_id='22222222-2222-4222-8222-222222222222') or before_count<>(select count(*) from private.farmi_company_collection_receipts) or before_audit<>(select count(*) from private.farmi_commercial_audit) then raise exception 'Receipt replay modified state';end if;
end $access$;
select 'V1 eleven backup sections recovered in synthetic target; original and recovery audit distinguished' as result;
