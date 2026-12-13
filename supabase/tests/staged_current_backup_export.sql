\set ON_ERROR_STOP on
savepoint current_export_test;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='22222222-2222-4222-8222-222222222222'; p jsonb; n bigint; before_count bigint; before_bytes bigint;
begin
 -- This test runs before installation of the staged fiscal runtime.
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas"}' where id=b;
 insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id) values('current-export-ci',a,'current-export-ci');
 select count(*) into n from private.farmi_invoice_registry;
 select count(*),coalesce(sum(bytes),0) into before_count,before_bytes from private.farmi_backups;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 p:=public.farmi_export_current_backup_verified();
 if p->>'payloadFormat' is distinct from 'farmi-logical-backup-v1' or (p->>'invoiceCount')::bigint is distinct from n or jsonb_array_length((p->>'payloadText')::jsonb->'invoice_registry')<>n then raise exception 'Current registry omitted';end if;
 if not ((p->>'payloadText')::jsonb ?& array['erp_state','shared_inventory','account_workspaces','invoice_registry','inventory_audit','commercial_audit','collection_receipts','hr_employees','hr_attendance','hr_leave_requests','account_roles']) then raise exception 'Missing backup section';end if;
 begin perform public.farmi_export_current_backup_verified();raise exception 'Rate limit bypass';exception when object_not_in_prerequisite_state then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_export_current_backup_verified();raise exception 'Seller export accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';
 if encode(extensions.digest(convert_to(p->>'payloadText','UTF8'),'sha256'),'hex') is distinct from p->>'checksum' then raise exception 'Current export digest mismatch';end if;
 if not exists(select 1 from private.farmi_current_backup_exports where id=(p->>'id')::uuid and invoice_count=n and actor_id=a and checksum=p->>'checksum') then raise exception 'Export event missing';end if;
 if (select count(*) from private.farmi_backups)<>before_count or (select coalesce(sum(bytes),0) from private.farmi_backups)<>before_bytes then raise exception 'Stored backups altered';end if;
 if has_function_privilege('anon','public.farmi_export_current_backup_verified()','EXECUTE') or has_function_privilege('service_role','public.farmi_export_current_backup_verified()','EXECUTE') or has_function_privilege('authenticated','private.farmi_export_current_backup_payload()','EXECUTE') or has_table_privilege('authenticated','private.farmi_current_backup_exports','SELECT') then raise exception 'Direct export privilege leak';end if;
end $test$;
rollback to savepoint current_export_test;
release savepoint current_export_test;
select 'Fresh independent backup export passed' as result;
