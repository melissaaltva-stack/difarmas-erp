\set ON_ERROR_STOP on
do $test$
declare chart jsonb; a_entry jsonb;b_entry jsonb;opening jsonb; w jsonb; r jsonb; a uuid;b uuid;
begin
 chart:='[{"id":"1101","code":"1101","name":"Caja","type":"Activo","nature":"Deudora","active":true},{"id":"4101","code":"4101","name":"Ventas","type":"Ingreso","nature":"Acreedora","active":true}]';
 opening:='{"id":"opening","date":"2026-11-30","description":"Apertura histórica","reference":"OPEN","status":"Contabilizado","lines":[{"accountId":"1101","debit":100,"credit":0},{"accountId":"4101","debit":0,"credit":100}]}';
 a_entry:='{"id":"a","date":"2026-12-01","description":"Venta A","reference":"A-1","status":"Contabilizado","lines":[{"accountId":"1101","debit":50,"credit":0},{"accountId":"4101","debit":0,"credit":50}]}';
 b_entry:='{"id":"b","date":"2026-12-01","description":"Venta B","reference":"B-1","status":"Contabilizado","lines":[{"accountId":"1101","debit":20.25,"credit":0},{"accountId":"4101","debit":0,"credit":20.25}]}';
 w:=jsonb_build_array(jsonb_build_object('ownerId','a','ownerLabel','A','state',jsonb_build_object('accountingAccounts',chart,'accountingEntries',jsonb_build_array(opening,a_entry))),jsonb_build_object('ownerId','b','ownerLabel','B','state',jsonb_build_object('accountingAccounts',jsonb_set(chart,'{0,active}','false'),'accountingEntries',jsonb_build_array(b_entry))));
 r:=private.farmi_company_accounting_rows(w,'2026-12-01','2026-12-31',null,0);
 if r->'issues'<>'[]'::jsonb or r->'totals'->'debit'<>'70.25'::jsonb or r->'totals'->'credit'<>'70.25'::jsonb or r->'totals'->'opening_debit'<>'100'::jsonb or r->'totals'->'closing_debit'<>'170.25'::jsonb or r->'totals'->'closing_credit'<>'170.25'::jsonb or r->'totals'->'result'<>'70.25'::jsonb or r->'lineCount'<>'4'::jsonb or jsonb_array_length(r->'accounts')<>2 then raise exception 'Accounting consolidation mismatch: %',r;end if;
 r:=private.farmi_company_accounting_rows(w,'2026-12-01','2026-12-31','1101',1);
 if r->'lineCount'<>'2'::jsonb or jsonb_array_length(r->'rows')<>1 or r->'rows'->0->'runningDebit'<>'170.25'::jsonb or r->'rows'->0->>'ownerId'<>'b' then raise exception 'Ledger pagination or running balance mismatch';end if;
 r:=private.farmi_company_accounting_rows(jsonb_set(w,'{1,state,accountingAccounts,0,name}','"Banco"'),'2026-12-01','2026-12-31',null,0);
 if r->'totals'<>'null'::jsonb or not(r->'issues' @> '[{"kind":"account_code_conflict","detail":"1101"}]') then raise exception 'Code conflict merged';end if;
 r:=private.farmi_company_accounting_rows(jsonb_set(w,'{1,state,accountingEntries,0,id}','"a"'),'2026-12-01','2026-12-31',null,0);
 if r->'totals'<>'null'::jsonb or not(r->'issues' @> '[{"kind":"duplicate_entry_id"}]') then raise exception 'Duplicate entry merged';end if;
 r:=private.farmi_company_accounting_rows(jsonb_set(w,'{1,state,accountingEntries,0,reference}','" a-1 "'),'2026-12-01','2026-12-31',null,0);
 if r->'totals'<>'null'::jsonb or not(r->'issues' @> '[{"kind":"possible_duplicate_reference"}]') then raise exception 'Potential duplicate reference not flagged';end if;
 r:=private.farmi_company_accounting_rows(jsonb_set(w,'{0,state,accountingEntries,0,lines,0,debit}','99'),'2026-12-01','2026-12-31',null,0);
 if r->'totals'<>'null'::jsonb or not(r->'issues' @> '[{"kind":"invalid_workspace_ledger"}]') then raise exception 'Invalid historical opening accepted';end if;
 r:=private.farmi_company_accounting_rows(jsonb_set(w,'{1,state,accountingEntries,0,lines,0,accountId}','"9999"'),'2026-12-01','2026-12-31',null,0);
 if r->'totals'<>'null'::jsonb then raise exception 'Orphan entry line accepted';end if;
 r:=private.farmi_company_accounting_rows(w,'2026-11-01','2026-11-30',null,0);
 if r->'totals'->'debit'<>'100'::jsonb or r->'lineCount'<>'2'::jsonb then raise exception 'Period boundary mismatch';end if;
 r:=private.farmi_company_accounting_rows('[]','2026-12-01','2026-12-31',null,0);
 if r->'totals'->'entries'<>'0'::jsonb or r->'accounts'<>'[]'::jsonb then raise exception 'Empty ledger mismatch';end if;
 if has_function_privilege('anon','public.farmi_company_accounting(text,text,text,integer)','EXECUTE') or has_function_privilege('authenticated','private.farmi_company_accounting_rows(jsonb,date,date,text,integer)','EXECUTE') or has_function_privilege('service_role','public.farmi_company_accounting(text,text,text,integer)','EXECUTE') then raise exception 'Unexpected accounting grants';end if;
 select id into a from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id into b from auth.users where raw_app_meta_data->>'farmi_role'='Ventas' order by id limit 1;
 if a is null or b is null then raise exception 'Two CI accounts required';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_company_accounting('2026-11-01','2026-11-30',null,0);
 if r->>'scope'<>'company-accounting' then raise exception 'Admin report unavailable';end if;
 begin perform public.farmi_company_accounting('2026-02-31','2026-11-30',null,0);raise exception 'Invalid date accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_accounting('2026-11-01','2026-11-30','bad',0);raise exception 'Invalid code accepted';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_company_accounting('2026-11-01','2026-11-30',null,0);raise exception 'Sales report accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';raise exception using errcode='P7782',message='Rollback CI session fixtures';
 exception when sqlstate 'P7782' then null;end;
end $test$;
select 'Company accounting consolidation, opening balances, running ledger, conflicts and authorization scenarios passed' as result;
