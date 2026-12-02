\set ON_ERROR_STOP on
-- Pure reconciliation fixtures, plus actual reporting permission checks in disposable CI.
do $test$
declare d date:='2026-12-01'; s jsonb; r jsonb; c jsonb; a uuid; b uuid; scenario text;
begin
 s:='{"cashOpenings":[{"date":"2026-12-01","amount":100}],"sales":[{"id":1,"date":"2026-12-02T03:00:00Z","payment":"Efectivo","total":50},{"id":2,"date":"2026-12-01","payment":"Transferencia","total":900}],"expenses":[{"id":1,"date":"2026-12-01","paymentMethod":"Efectivo","amount":10}],"purchases":[{"id":1,"date":"2026-12-01","paymentMethod":"Efectivo","total":20}],"receivables":[{"id":1,"paid":70}],"payables":[{"id":1,"paid":5}],"paymentTransactions":[{"id":1,"type":"Cobro","accountId":1,"date":"2026-12-01","paymentMethod":"Efectivo","amount":30},{"id":2,"type":"Cobro","accountId":1,"date":"2026-12-01","paymentMethod":"Efectivo","amount":40,"cashCollectorId":"other","companyCashRequestId":"external"},{"id":3,"type":"Pago proveedor","accountId":1,"date":"2026-12-01","paymentMethod":"Efectivo","amount":5}],"cashMovements":[{"id":1,"type":"Entrada","category":"Cobros de otras cuentas","date":"2026-12-01","amount":40,"companyCashRequestId":"received"},{"id":2,"type":"Salida","category":"Otros","date":"2026-12-01","amount":15},{"id":3,"type":"Salida","category":"Banco","date":"2026-12-01","amount":1000}]}'::jsonb;
 -- 100+50+30+40-10-20-5-15=170; transferred cash and external origin excluded.
 r:=private.farmi_cash_report_row(s,d);
 if r->>'status'<>'open' or r->'expected'<>'170'::jsonb or r->'components'->'collections'<>'30'::jsonb or r->'components'->'externalCash'<>'40'::jsonb then raise exception 'Cash formula mismatch: %',r;end if;
 c:='{"id":1,"date":"2026-12-02T04:00:00Z","opening":100,"cashSales":50,"collections":30,"expenses":10,"supplierPayments":5,"purchasesCash":20,"expected":170,"counted":168,"difference":-2}';
 r:=private.farmi_cash_report_row(s||jsonb_build_object('cashClosures',jsonb_build_array(c)),d);
 if r->>'status'<>'closed' or r->'difference'<>'-2'::jsonb then raise exception 'Closed shortage mismatch: %',r;end if;
 r:=private.farmi_cash_report_row(s||jsonb_build_object('cashClosures',jsonb_build_array(c||'{"counted":173,"difference":3}')),d);
 if r->>'status'<>'closed' or r->'difference'<>'3'::jsonb then raise exception 'Closed surplus mismatch';end if;
 r:=private.farmi_cash_report_row(s||jsonb_build_object('cashClosures',jsonb_build_array(c||'{"expected":169,"difference":-1}')),d);
 if r->>'status'<>'review' or not(r->'issues' @> '["closure_ledger_mismatch"]') or r->'difference'<>'null'::jsonb then raise exception 'Stale close accepted';end if;
 r:=private.farmi_cash_report_row(s||jsonb_build_object('cashClosures',jsonb_build_array(c||'{"difference":0}')),d);
 if r->>'status'<>'review' or not(r->'issues' @> '["invalid_saved_difference"]') then raise exception 'Bad saved difference accepted';end if;
 r:=private.farmi_cash_report_row(s-'cashOpenings',d);
 if r->>'status'<>'review' or not(r->'issues' @> '["missing_opening"]') or r->'expected'<>'null'::jsonb then raise exception 'Missing opening accepted';end if;
 r:=private.farmi_cash_report_row(jsonb_set(s,'{receivables,0,paid}','71'),d);
 if r->>'status'<>'review' or not(r->'issues' @> '["unreconciled_payment_history"]') then raise exception 'Legacy balance guessed';end if;
 r:=private.farmi_cash_report_row(s||'{"expenses":[{"id":1,"date":"2026-12-01","amount":10}]}',d);
 if r->>'status'<>'review' or not(r->'issues' @> '["legacy_payment_method"]') then raise exception 'Unknown method treated as cash';end if;
 r:=private.farmi_cash_report_row(jsonb_set(s,'{sales,0,date}','"bad"'),d);
 if r->>'status'<>'review' or not(r->'issues' @> '["invalid_ledger"]') then raise exception 'Undated ledger accepted';end if;
 r:=private.farmi_cash_report_row(s||jsonb_build_object('cashOpenings',(s->'cashOpenings')||(s->'cashOpenings')),d);
 if r->>'status'<>'review' then raise exception 'Duplicate opening accepted';end if;
 r:=private.farmi_cash_report_row(s||jsonb_build_object('cashClosures',jsonb_build_array(c,c||'{"id":2}')),d);
 if r->>'status'<>'review' then raise exception 'Duplicate close accepted';end if;
 r:=private.farmi_cash_report_row(s,d+1);
 if r->>'status'<>'no_activity' or r->'expected'<>'null'::jsonb then raise exception 'No activity confused with zero balance';end if;
 if has_function_privilege('anon','public.farmi_company_cash_report(text)','EXECUTE') or has_function_privilege('authenticated','private.farmi_cash_report_row(jsonb,date)','EXECUTE') or has_function_privilege('service_role','public.farmi_company_cash_report(text)','EXECUTE') then raise exception 'Unexpected cash report grants';end if;
 select id into a from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id into b from auth.users where id<>a order by id limit 1;
 if a is null or b is null then raise exception 'Two CI accounts required';end if;
 begin
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_company_cash_report('2026-12-01');
 if r->>'scope'<>'company-cash' or jsonb_typeof(r->'rows')<>'array' or jsonb_typeof(r->'totals')<>'object' then raise exception 'Admin cash report unavailable';end if;
 begin perform public.farmi_company_cash_report('2026-02-31');raise exception 'Invalid date accepted';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_company_cash_report('9999-12-31');raise exception 'Future date accepted';exception when invalid_parameter_value then null;end;
 execute 'reset role';
 foreach scenario in array array['finance','supervisor','sales','missing_report','disabled'] loop
  update auth.users set raw_app_meta_data=(case scenario when 'finance' then '{"farmi_active":true,"farmi_role":"Finanzas","farmi_permissions":["finanzas","reportes"]}' when 'supervisor' then '{"farmi_active":true,"farmi_role":"Supervisor","farmi_permissions":["finanzas","reportes"]}' when 'sales' then '{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["finanzas","reportes"]}' when 'missing_report' then '{"farmi_active":true,"farmi_role":"Finanzas","farmi_permissions":["finanzas"]}' else '{"farmi_active":false,"farmi_role":"Finanzas","farmi_permissions":["finanzas","reportes"]}' end)::jsonb where id=b;
  execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'app_metadata','{"farmi_active":true,"farmi_role":"Administrador"}'::jsonb)::text,true);
  if scenario in ('finance','supervisor') then r:=public.farmi_company_cash_report('2026-12-01');if r->>'scope'<>'company-cash' then raise exception 'Authorized role denied';end if;
  else begin perform public.farmi_company_cash_report('2026-12-01');raise exception 'Unauthorized report accepted: %',scenario;exception when insufficient_privilege then null;end;end if;
  execute 'reset role';
 end loop;
 raise exception using errcode='P7781',message='Rollback CI permission fixtures';
 exception when sqlstate 'P7781' then null;end;
end $test$;
select 'Company cash reconciliation, historical mismatch, duplicate and role scenarios passed' as result;
