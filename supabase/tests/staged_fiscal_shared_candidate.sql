\set ON_ERROR_STOP on
savepoint fiscal_shared_candidate_fixture;
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='22222222-2222-4222-8222-222222222222'; r jsonb; c jsonb; s jsonb; m jsonb; p jsonb; cfg jsonb; next_products jsonb; patch jsonb; day date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date; stamp timestamptz:=clock_timestamp(); v uuid; n text; old_standard jsonb; adj jsonb; cash jsonb; credit_auth uuid; debit_auth uuid; draft jsonb; before_draft jsonb; debit_draft jsonb; before_debit jsonb; monitor jsonb; monitor_row jsonb; gap_auth uuid; backup_id uuid; backup_data jsonb; backup_hash text; export_data jsonb; direct_payload jsonb; export_count bigint; stored_count bigint;
begin
 if private.farmi_fiscal_runtime_enabled() then raise exception 'Runtime must remain disabled outside fixtures';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["facturacion_estandar"]}' where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_shared_inventory_read();
 cfg:=coalesce(r->'state'->'settings','{}')||jsonb_build_object('rtn','00000000000000','billingInfo',jsonb_build_object('cai','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','invoiceSeries','777-890-01','authorizedRangeStart','00000001','authorizedRangeEnd','00000002','authorizationExpiry',to_char(day+30,'YYYY-MM-DD')));
 cfg:=cfg||jsonb_build_object('documentNumbering',coalesce(cfg->'documentNumbering','{}')||jsonb_build_object('factura',jsonb_build_object('prefix','FAC-','nextNumber',1)));
 p:='{"id":99709801,"code":"AUDIT-FISCAL-SHARED","name":"Synthetic fiscal shared","stock":4,"cost":10,"retail":20,"wholesale":20,"taxEnabled":false}';
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',cfg,'products',coalesce(r->'state'->'products','[]')||jsonb_build_array(p)));
 v:=public.farmi_fiscal_register_unverified('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-12','777-890-01','00000001','00000002',to_char(day+30,'YYYY-MM-DD'));
 execute 'reset role';
 update public.erp_state set state=jsonb_set(state,'{settings}',cfg) where user_id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 c:=public.farmi_next_invoice_number('standard');
 execute 'reset role';
 if c is distinct from private.farmi_pre_fiscal_invoice_candidate('standard') or c->>'number' like '777-890-%' then raise exception 'Disabled standard candidate changed';end if;
 update private.farmi_fiscal_runtime set enabled=true where singleton;
 execute 'set local role authenticated';
 c:=public.farmi_next_invoice_number('standard');n:=c->>'number';
 if n is distinct from '777-890-0100000001' then raise exception 'Standard shared candidate wrong';end if;
 begin perform public.farmi_next_invoice_number('pos');raise exception 'Standard-only role obtained POS candidate';exception when insufficient_privilege then null;end;
 r:=public.farmi_shared_inventory_read();
 s:=jsonb_build_object('id',99709810,'type','factura_estandar','invoiceNumber',n,'payment','Efectivo','date',stamp,'customer','Audit fiscal','priceList','Precio de venta 1','total',20,'cost',10,'profit',10,'taxTotal',0,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('productId',99709801,'qty',1,'baseUnitsPerSale',1,'unitPrice',20,'baseUnitPrice',20,'unitCost',10,'revenue',20,'cost',10,'profit',10,'discountPercent',0,'discountAmount',0,'taxAmount',0,'taxPercent',0,'lineTotal',20)));
 m:=jsonb_build_object('id',99709811,'productId',99709801,'productName','Synthetic fiscal shared','type','Venta','quantity',1,'stockBefore',4,'stockAfter',3,'unitCost',10,'referenceId',99709810,'date',stamp);
 select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}','3') else x end order by ord) into next_products from jsonb_array_elements(r->'state'->'products') with ordinality z(x,ord);
 patch:=jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(s),'products',next_products,'inventoryMovements',coalesce(r->'state'->'inventoryMovements','[]')||jsonb_build_array(m));
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'sales' @> jsonb_build_array(s)) then raise exception 'Standard sale missing';end if;
 if (public.farmi_read_internal_fiscal_snapshot(n,'99709810')->'authorization'->>'id') is distinct from v::text then raise exception 'Owner historical read failed';end if;
 begin perform public.farmi_read_internal_fiscal_snapshot(n,'99709811');raise exception 'Wrong sale ID accepted';exception when insufficient_privilege then null;end;
 select jsonb_agg(case when x->'id'=s->'id' then x||'{"notes":"changed"}'::jsonb else x end order by ord) into old_standard from jsonb_array_elements(r->'state'->'sales') with ordinality z(x,ord);
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',old_standard));raise exception 'Linked standard invoice editable';exception when insufficient_privilege then null;end;
 execute 'reset role';
 if not exists(select 1 from private.farmi_internal_fiscal_snapshots f where f.invoice_number=n and f.authorization_id=v) then raise exception 'Standard snapshot missing';end if;
 -- Exercise the table boundary, not just the fiscal commit wrapper.
 begin
  update public.erp_state set state=jsonb_set(state,'{sales}',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(state->'sales') x where x->'id'<>s->'id')) where user_id=b;
  raise exception 'Direct linked-sale deletion accepted';
 exception when insufficient_privilege then if SQLERRM is distinct from 'Linked fiscal document is immutable; use authorized adjustment' then raise;end if;end;
 begin
  update public.erp_state set state=jsonb_set(state,'{sales}',old_standard) where user_id=b;
  raise exception 'Direct linked-sale edit accepted';
 exception when insufficient_privilege then if SQLERRM is distinct from 'Linked fiscal document is immutable; use authorized adjustment' then raise;end if;end;
 begin delete from public.erp_state where user_id=b;raise exception 'Linked owner deleted';exception when insufficient_privilege then if SQLERRM is distinct from 'Linked fiscal documents cannot be deleted' then raise;end if;end;
 begin truncate public.erp_state;raise exception 'Linked sales truncated';exception when insufficient_privilege then if SQLERRM is distinct from 'Linked fiscal documents cannot be truncated' then raise;end if;end;
 -- Reordering the history or updating only unrelated fields does not change
 -- the issued document. Existing financial/adjustment fixtures remain active.
 update public.erp_state set state=jsonb_set(state,'{sales}',(select jsonb_agg(x order by ord desc) from jsonb_array_elements(state->'sales') with ordinality z(x,ord))) where user_id=b;
 update public.erp_state set updated_at=updated_at where user_id=b;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) role_name where has_function_privilege(role_name,'private.farmi_guard_linked_fiscal_sale()','EXECUTE') or has_function_privilege(role_name,'private.farmi_guard_linked_fiscal_truncate()','EXECUTE')) then raise exception 'Fiscal guard executable by client';end if;

 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 begin perform public.farmi_read_internal_fiscal_snapshot('777-890-0100000001','99709810');raise exception 'Cross-account read accepted';exception when insufficient_privilege then null;end;
 c:=public.farmi_next_invoice_number('pos');n:=c->>'number';
 if n is distinct from '777-890-0100000002' or (public.farmi_next_invoice_number('standard')->>'number') is distinct from n then raise exception 'Modules did not share counter';end if;
 r:=public.farmi_shared_inventory_read();
 s:=s||jsonb_build_object('id',99709812,'type','minorista','invoiceNumber',n)-'priceList';
 m:=m||jsonb_build_object('id',99709813,'stockBefore',3,'stockAfter',2,'referenceId',99709812);
 perform public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
 if (public.farmi_read_internal_fiscal_snapshot(n,'99709812')->>'status') is distinct from 'internal-unverified' then raise exception 'POS historical read failed';end if;
 begin perform public.farmi_next_invoice_number('standard');raise exception 'Exhausted range accepted';exception when invalid_parameter_value then null;end;
 execute 'reset role';
 if not exists(select 1 from private.farmi_internal_fiscal_snapshots f where f.invoice_number=n and f.authorization_id=v) then raise exception 'POS snapshot missing';end if;
 -- Register synthetic note ranges privately; actual adjustment uses existing commercial RPC.
 credit_auth:=private.farmi_register_note_authorization('credit','00000000000000','111111-222222-333333-444444-555555-66','777-890-06','00000001','00000001',to_char(day+30,'YYYY-MM-DD'));
 debit_auth:=private.farmi_register_note_authorization('debit','00000000000000','222222-333333-444444-555555-666666-77','777-890-07','00000001','00000001',to_char(day+30,'YYYY-MM-DD'));
 begin perform private.farmi_prepare_internal_credit_note('99709814',credit_auth);raise exception 'Unconfirmed adjustment accepted';exception when invalid_parameter_value then null;end;
 execute 'set local role authenticated';
 before_debit:=public.farmi_shared_inventory_read();
 execute 'reset role';
 begin perform private.farmi_prepare_internal_debit_note('99709812',credit_auth,'Synthetic charge','sim-1','Review',10,15);raise exception 'Credit authorization accepted for debit';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_prepare_internal_debit_note('99709810',debit_auth,'Synthetic charge','sim-1','Review',10,15);raise exception 'Cross-account debit accepted';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_prepare_internal_debit_note('99709812',debit_auth,'Synthetic charge','sim-1','',10,15);raise exception 'Missing review accepted';exception when invalid_parameter_value then null;end;
 debit_draft:=private.farmi_prepare_internal_debit_note('99709812',debit_auth,'Synthetic charge','SIM-1','Review',10.03,18);
 if debit_draft->>'simulation_number' is distinct from 'SIM-777-890-07-00000001' or (debit_draft->>'tax_amount')::numeric is distinct from 1.81::numeric or (debit_draft->>'total')::numeric is distinct from 11.84::numeric then raise exception 'Debit draft mismatch';end if;
 if private.farmi_prepare_internal_debit_note('99709812',debit_auth,'Synthetic charge','sim-1','Review',10.03,18) is distinct from debit_draft then raise exception 'Debit retry duplicated';end if;
 begin perform private.farmi_prepare_internal_debit_note('99709812',debit_auth,'Synthetic charge','sim-1','Review',20,18);raise exception 'Changed retry accepted';exception when insufficient_privilege then null;end;
 begin perform private.farmi_prepare_internal_debit_note('99709812',debit_auth,'Synthetic charge','sim-2','Review',10,15);raise exception 'Exhausted simulated debit range accepted';exception when invalid_parameter_value then null;end;
 begin truncate private.farmi_internal_debit_note_drafts;raise exception 'Debit draft truncatable';exception when insufficient_privilege then if SQLERRM is distinct from 'Fiscal records are append-only' then raise;end if;end;
 begin truncate private.farmi_internal_fiscal_snapshots,private.farmi_internal_credit_note_drafts,private.farmi_internal_debit_note_drafts;raise exception 'Combined truncate accepted';exception when insufficient_privilege then if SQLERRM is distinct from 'Fiscal records are append-only' then raise;end if;end;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) as roles(role_name) where has_table_privilege(roles.role_name,'private.farmi_internal_debit_note_drafts','SELECT') or has_function_privilege(roles.role_name,'private.farmi_prepare_internal_debit_note(text,uuid,text,text,text,numeric,integer)','EXECUTE')) then raise exception 'Private debit draft exposed';end if;
 execute 'set local role authenticated';
 if public.farmi_shared_inventory_read() is distinct from before_debit then raise exception 'Preparing a debit changed commercial state';end if;
 execute 'reset role';

 execute 'set local role authenticated';
 r:=public.farmi_shared_inventory_read();
 adj:=jsonb_build_object('id',99709814,'saleId',99709812,'invoiceNumber',n,'paymentMethod','Efectivo','type','Anulación','reason','Synthetic refund','date',stamp,'amount',20,'netAmount',20,'taxAmount',0,'items',jsonb_build_array(jsonb_build_object('productId',99709801,'quantity',1,'unitPrice',20,'unitCost',10,'baseUnitsPerSale',1,'returnToStock',false,'netAmount',20,'taxAmount',0)));
 cash:=jsonb_build_object('id',99709814,'type','Salida','category','Devoluciones de ventas','description','Synthetic refund','amount',20,'date',stamp);
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('saleAdjustments',coalesce(r->'state'->'saleAdjustments','[]')||jsonb_build_array(adj),'cashMovements',coalesce(r->'state'->'cashMovements','[]')||jsonb_build_array(cash)));
 before_draft:=public.farmi_shared_inventory_read();
 execute 'reset role';
 begin perform private.farmi_prepare_internal_credit_note('99709814',debit_auth);raise exception 'Debit authorization accepted for credit';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_prepare_internal_credit_note('99709814',v);raise exception 'Invoice authorization accepted for credit';exception when invalid_parameter_value then null;end;
 begin perform private.farmi_prepare_internal_debit_note('99709812',debit_auth,'Synthetic charge','sim-3','Review',10,15);raise exception 'Cancelled invoice accepted';exception when invalid_parameter_value then if SQLERRM is distinct from 'Cancelled or unreconciled source invoice' then raise;end if;end;
 draft:=private.farmi_prepare_internal_credit_note('99709814',credit_auth);
 if draft->>'simulation_number' is distinct from 'SIM-777-890-06-00000001' or draft->>'source_invoice' is distinct from n or (draft->>'total')::numeric is distinct from 20::numeric or draft->>'status' is distinct from 'internal-unverified' then raise exception 'Credit draft mismatch';end if;
 if private.farmi_prepare_internal_credit_note('99709814',credit_auth) is distinct from draft then raise exception 'Credit draft retry duplicated';end if;
 if (select count(*) from private.farmi_internal_credit_note_drafts where owner_id=a and source_adjustment_id='99709814')<>1 then raise exception 'Credit draft not unique';end if;
 begin update private.farmi_internal_credit_note_drafts set total=25 where source_adjustment_id='99709814';raise exception 'Draft modified';exception when insufficient_privilege then null;end;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) as roles(role_name) where has_table_privilege(roles.role_name,'private.farmi_internal_credit_note_drafts','SELECT') or has_table_privilege(roles.role_name,'private.farmi_internal_credit_note_drafts','INSERT') or has_function_privilege(roles.role_name,'private.farmi_prepare_internal_credit_note(text,uuid)','EXECUTE')) then raise exception 'Private credit draft exposed';end if;
 execute 'set local role authenticated';
 if public.farmi_shared_inventory_read() is distinct from before_draft then raise exception 'Preparing a credit note changed commercial state';end if;
 execute 'reset role';
 -- All three document counters use separate sources; invoices use the global series high-water mark.
 gap_auth:=private.farmi_register_fiscal_version('00000000000000','ABCDEF-123456-ABCDEF-123456-ABCDEF-34','777-890-01','00000003','00000006',to_char(day+30,'YYYY-MM-DD'));
 insert into private.farmi_invoice_registry(invoice_number,owner_id,sale_id) values('777-890-0100000005',a,'monitor-gap-ci-only');
 execute 'set local role authenticated';
 monitor:=public.farmi_fiscal_monitor_unverified(100,0);
 select x into monitor_row from jsonb_array_elements(monitor->'rows') x where x->>'id'=v::text;
 if monitor_row->'registered' is distinct from '2'::jsonb or monitor_row->'linked' is distinct from '2'::jsonb or monitor_row->'remainingAfterHighWater' is distinct from '0'::jsonb or monitor_row->'requiresReconciliation' is distinct from 'false'::jsonb then raise exception 'Invoice monitor mismatch';end if;
 select x into monitor_row from jsonb_array_elements(monitor->'rows') x where x->>'id'=gap_auth::text;
 if monitor_row->'registered' is distinct from '1'::jsonb or monitor_row->'unlinked' is distinct from '1'::jsonb or monitor_row->'gaps' is distinct from '2'::jsonb or monitor_row->'remainingAfterHighWater' is distinct from '1'::jsonb or monitor_row->'requiresReconciliation' is distinct from 'true'::jsonb then raise exception 'Gap monitor mismatch';end if;
 select x into monitor_row from jsonb_array_elements(monitor->'rows') x where x->>'id'=credit_auth::text;
 if monitor_row->>'counterKind' is distinct from 'simulation' or monitor_row->'registered' is distinct from '1'::jsonb or monitor_row->'remainingAfterHighWater' is distinct from '0'::jsonb then raise exception 'Credit monitor mismatch';end if;
 select x into monitor_row from jsonb_array_elements(monitor->'rows') x where x->>'id'=debit_auth::text;
 if monitor_row->>'counterKind' is distinct from 'simulation' or monitor_row->'registered' is distinct from '1'::jsonb then raise exception 'Debit monitor mismatch';end if;
 if jsonb_array_length(public.farmi_fiscal_monitor_unverified(1,0)->'rows')<>1 then raise exception 'Monitor pagination mismatch';end if;
 begin perform public.farmi_fiscal_monitor_unverified(101,0);raise exception 'Monitor limit accepted';exception when invalid_parameter_value then null;end;
 execute 'reset role';
 if has_function_privilege('anon','public.farmi_fiscal_monitor_unverified(integer,integer)','EXECUTE') or has_function_privilege('service_role','public.farmi_fiscal_monitor_unverified(integer,integer)','EXECUTE') or has_function_privilege('authenticated','private.farmi_fiscal_monitor(integer,integer)','EXECUTE') then raise exception 'Monitor privilege leak';end if;
 -- Verify the real backup-generation path with populated fiscal records.
 backup_id:=private.farmi_make_backup('automatic',null);
 select payload,checksum into backup_data,backup_hash from private.farmi_backups where id=backup_id;
 if backup_data->>'format' is distinct from 'farmi-logical-backup-v2' or backup_hash is distinct from encode(extensions.digest(convert_to(backup_data::text,'UTF8'),'sha256'),'hex') then raise exception 'Fiscal backup format or checksum mismatch';end if;
 if backup_data->'fiscal_runtime' is distinct from (select jsonb_agg(to_jsonb(x) order by singleton) from private.farmi_fiscal_runtime x) or backup_data->'fiscal_versions' is distinct from (select jsonb_agg(to_jsonb(x) order by id) from private.farmi_fiscal_authorization_versions x) or backup_data->'fiscal_snapshots' is distinct from (select jsonb_agg(to_jsonb(x) order by invoice_number) from private.farmi_internal_fiscal_snapshots x) or backup_data->'fiscal_credit_drafts' is distinct from (select jsonb_agg(to_jsonb(x) order by id) from private.farmi_internal_credit_note_drafts x) or backup_data->'fiscal_debit_drafts' is distinct from (select jsonb_agg(to_jsonb(x) order by id) from private.farmi_internal_debit_note_drafts x) then raise exception 'Fiscal backup omitted populated records';end if;
 if not (backup_data ?& array['erp_state','shared_inventory','account_workspaces','invoice_registry','inventory_audit','commercial_audit','collection_receipts','hr_employees','hr_attendance','hr_leave_requests','account_roles']) then raise exception 'Legacy backup fields missing';end if;
 if has_function_privilege('authenticated','private.farmi_make_backup(text,uuid)','EXECUTE') or has_function_privilege('anon','private.farmi_make_backup(text,uuid)','EXECUTE') or has_function_privilege('service_role','private.farmi_make_backup(text,uuid)','EXECUTE') then raise exception 'Backup private function exposed';end if;
 -- The fiscal entrypoints intentionally have a narrower role boundary than live Testing.
 if exists(select 1 from unnest(array[
  'public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb)',
  'public.farmi_save_pos_sale_delta(uuid,timestamptz,jsonb,jsonb)',
  'public.farmi_download_backup_verified(uuid)',
  'public.farmi_export_current_backup_verified()'
 ]) as funcs(function_name) where not has_function_privilege('authenticated',funcs.function_name,'EXECUTE')
  or has_function_privilege('anon',funcs.function_name,'EXECUTE')
  or has_function_privilege('service_role',funcs.function_name,'EXECUTE')) then raise exception 'Fiscal public entrypoint role boundary differs' using errcode='42501';end if;
 -- Verify a fresh independent V2 export, even with fiscal records populated.
 -- Do not persist a second copy or modify existing stored backups.
 select count(*) into stored_count from private.farmi_backups;
 select count(*) into export_count from private.farmi_current_backup_exports;
 execute 'set local role authenticated';
 export_data:=public.farmi_export_current_backup_verified();
 execute 'reset role';
 direct_payload:=(export_data->>'payloadText')::jsonb;
 if export_data->>'payloadFormat' is distinct from 'farmi-logical-backup-v2' or direct_payload->>'format' is distinct from 'farmi-logical-backup-v2' or export_data->>'checksum' is distinct from encode(extensions.digest(convert_to(export_data->>'payloadText','UTF8'),'sha256'),'hex') then raise exception 'Direct V2 export format or hash mismatch';end if;
 if exists(select 1 from unnest(array['invoice_registry','fiscal_runtime','fiscal_versions','fiscal_snapshots','fiscal_credit_drafts','fiscal_debit_drafts']) k(key) where direct_payload->k.key is distinct from backup_data->k.key) then raise exception 'Direct V2 fiscal sections do not match stored backup';end if;
 if not (direct_payload ?& array['erp_state','shared_inventory','account_workspaces','invoice_registry','inventory_audit','commercial_audit','collection_receipts','hr_employees','hr_attendance','hr_leave_requests','account_roles']) then raise exception 'Direct V2 legacy section missing';end if;
 if (select count(*) from private.farmi_backups)<>stored_count or (select count(*) from private.farmi_current_backup_exports)<>export_count+1 or not exists(select 1 from private.farmi_current_backup_exports where id=(export_data->>'id')::uuid and format='farmi-logical-backup-v2' and checksum=export_data->>'checksum' and invoice_count=jsonb_array_length(direct_payload->'invoice_registry') and bytes=octet_length(convert_to(export_data->>'payloadText','UTF8'))) then raise exception 'Direct V2 export audit mismatch';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_export_current_backup_verified();raise exception 'Nonadmin direct V2 export accepted';exception when insufficient_privilege then null;end;
 begin perform public.farmi_fiscal_monitor_unverified(100,0);raise exception 'Nonadmin monitor accepted';exception when insufficient_privilege then null;end;
 begin perform private.farmi_prepare_internal_credit_note('99709814',credit_auth);raise exception 'Nonadmin credit draft accepted';exception when insufficient_privilege then null;end;

end $test$;
rollback to savepoint fiscal_shared_candidate_fixture;
release savepoint fiscal_shared_candidate_fixture;
select 'Staged standard and POS shared candidate checks passed' as result;
