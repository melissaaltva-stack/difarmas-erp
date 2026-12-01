\set ON_ERROR_STOP on
-- Pure aggregation fixture: numeric IDs may repeat across separate accounts.
do $test$
declare w jsonb; r jsonb; a uuid; b uuid; original_meta jsonb; scenario text;
begin
 w:='[{"sales":[{"id":1,"invoiceNumber":"A","date":"2026-12-01","total":115,"taxTotal":15,"profit":40}],"expenses":[{"date":"2026-12-01","amount":10}],"receivables":[{"saleId":1,"total":115,"paid":20,"creditNotes":5,"debitNotes":3}],"saleAdjustments":[{"id":1,"saleId":1,"date":"2026-12-01","amount":23,"netAmount":20,"taxAmount":3,"refundPending":23,"items":[{"quantity":1,"unitCost":12,"returnToStock":true}]}],"cashMovements":[{"refundAdjustmentId":1,"amount":10}]},{"sales":[{"id":1,"invoiceNumber":"B","date":"2026-12-02T03:00:00Z","total":200,"profit":80}],"expenses":[{"date":"2026-12-01","amount":5}],"purchases":[{"id":1,"date":"2026-12-01","total":60}],"payables":[{"purchaseId":1,"total":60,"paid":10}],"saleAdjustments":[{"id":1,"saleId":1,"date":"2026-12-01","amount":10,"netAmount":10,"taxAmount":0,"refundPending":10,"items":[]}]}]'::jsonb;
 r:=private.farmi_summarize_workspaces(w,'2026-12-01');
 if r->'periodTotals' is distinct from '{"gross":282,"net":270,"profit":102,"expenses":15,"purchases":60,"operatingResult":87}'::jsonb or r->'currentBalances' is distinct from '{"receivables":93,"payables":50,"refunds":23}'::jsonb or r->>'workspaces'<>'2' then raise exception 'Consolidated totals mismatch: %',r;end if;
 r:=private.farmi_summarize_workspaces(jsonb_set(w,'{1,sales,0,invoiceNumber}','"a"'),'2026-12-01');
 if r->'periodTotals' is distinct from 'null'::jsonb or r->'currentBalances' is distinct from 'null'::jsonb then raise exception 'Duplicate invoice not detected';end if;
 r:=private.farmi_summarize_workspaces(jsonb_set(w,'{1,saleAdjustments,0,saleId}','999'),'2026-12-01');
 if r->'periodTotals' is distinct from 'null'::jsonb then raise exception 'Unlinked adjustment not detected';end if;
 r:=private.farmi_summarize_workspaces(w,'2027-01-01');
 if r->'periodTotals'->>'net' not in ('0','0.00') then raise exception 'Month filter failed';end if;
 if has_function_privilege('anon','public.farmi_company_summary(text)','EXECUTE') or has_function_privilege('authenticated','private.farmi_summarize_workspaces(jsonb,date)','EXECUTE') then raise exception 'Unexpected reporting grants';end if;
 select id into a from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id,raw_app_meta_data into b,original_meta from auth.users where id<>a order by id limit 1;
 if a is null or b is null then raise exception 'Test accounts required';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_company_summary('2026-12');
 if r->>'scope'<>'company' then raise exception 'Admin report denied';end if;
 begin perform public.farmi_company_summary('2026-13');raise exception 'Invalid month accepted';exception when invalid_parameter_value then null;end;
 execute 'reset role';
 foreach scenario in array array['allowed_finance','allowed_supervisor','sales','read_only','missing_reports','disabled'] loop
 update auth.users set raw_app_meta_data=(case scenario
 when 'allowed_finance' then '{"farmi_active":true,"farmi_role":"Finanzas","farmi_permissions":["finanzas","reportes"]}'
 when 'allowed_supervisor' then '{"farmi_active":true,"farmi_role":"Supervisor","farmi_permissions":["finanzas","reportes"]}'
 when 'sales' then '{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["finanzas","reportes"]}'
 when 'read_only' then '{"farmi_active":true,"farmi_role":"Solo lectura","farmi_permissions":["finanzas","reportes"]}'
 when 'missing_reports' then '{"farmi_active":true,"farmi_role":"Finanzas","farmi_permissions":["finanzas"]}'
 else '{"farmi_active":false,"farmi_role":"Finanzas","farmi_permissions":["finanzas","reportes"]}' end)::jsonb where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata', '{"farmi_active":true,"farmi_role":"Administrador"}'::jsonb)::text,true);
 if scenario in ('allowed_finance','allowed_supervisor') then
 r:=public.farmi_company_summary('2026-12');if r->>'scope'<>'company' then raise exception 'Authorized role denied';end if;
 else begin perform public.farmi_company_summary('2026-12');raise exception 'Unauthorized report accepted: %',scenario;exception when insufficient_privilege then null;end;end if;
 execute 'reset role';
 end loop;
 raise exception using errcode='P7794',message='Rollback permission fixtures';
 exception when sqlstate 'P7794' then null;end;
end $test$;
select '13 company summary scenarios passed; role fixtures rolled back' as result;
