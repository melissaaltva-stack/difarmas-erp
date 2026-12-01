\set ON_ERROR_STOP on
-- Disposable accounting fixtures. All writes roll back even after success.
do $test$
declare admin_id uuid; seller uuid; r jsonb; chart jsonb; entries jsonb; entry jsonb; good jsonb; patch jsonb; scenario text; accepted boolean; expected text; actual text;
begin
 select id into admin_id from auth.users where raw_app_meta_data->>'farmi_role'='Administrador' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 select id into seller from auth.users where raw_app_meta_data->>'farmi_role'='Ventas' and raw_app_meta_data->'farmi_active'='true'::jsonb order by id limit 1;
 if admin_id is null or seller is null then raise exception 'Missing test accounts';end if;
 begin
 execute 'set local role authenticated';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id)::text,true);
 r:=public.farmi_shared_inventory_read();
 chart:=coalesce(r->'state'->'accountingAccounts','[]')||'[{"id":"99880001","code":"99880001","name":"Audit debit","type":"Activo","nature":"Deudora","active":true},{"id":"99880002","code":"99880002","name":"Audit credit","type":"Ingreso","nature":"Acreedora","active":true}]'::jsonb;
 entries:=coalesce(r->'state'->'accountingEntries','[]');
 entry:='{"id":"ASI-AUDIT-ACCOUNTING","date":"2026-12-01","description":"Audit only","reference":"AUDIT","status":"Contabilizado","createdAt":"2026-12-01T00:00:00Z","lines":[{"accountId":"99880001","description":"","debit":12.35,"credit":0},{"accountId":"99880002","description":"","debit":0,"credit":12.35}]}'::jsonb;
 good:=jsonb_build_object('accountingAccounts',chart,'accountingEntries',entries||jsonb_build_array(entry));
 foreach scenario in array array['balanced','unbalanced','negative','extra_decimals','both_sides','zero_line','unknown_account','inactive_account','invalid_date','empty_description','single_line','duplicate_entry','duplicate_account','invalid_array'] loop
 patch:=case scenario
 when 'unbalanced' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(jsonb_set(entry,'{lines,1,credit}','12.34')))
 when 'negative' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(jsonb_set(entry,'{lines,0,debit}','-12.35')))
 when 'extra_decimals' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(jsonb_set(entry,'{lines,0,debit}','12.351')))
 when 'both_sides' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(jsonb_set(entry,'{lines,0,credit}','1')))
 when 'zero_line' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(jsonb_set(entry,'{lines,0,debit}','0')))
 when 'unknown_account' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(jsonb_set(entry,'{lines,0,accountId}','"99999999"')))
 when 'inactive_account' then jsonb_set(good,'{accountingAccounts}',(select jsonb_agg(case when x->>'id'='99880001' then x||'{"active":false}' else x end order by i) from jsonb_array_elements(chart) with ordinality z(x,i)))
 when 'invalid_date' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(entry||'{"date":"2026-02-30"}'))
 when 'empty_description' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(entry||'{"description":" "}'::jsonb))
 when 'single_line' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(jsonb_set(entry,'{lines}',jsonb_build_array(entry->'lines'->0))))
 when 'duplicate_entry' then jsonb_set(good,'{accountingEntries}',entries||jsonb_build_array(entry,entry))
 when 'duplicate_account' then jsonb_set(good,'{accountingAccounts}',chart||jsonb_build_array(chart->(jsonb_array_length(chart)-1)))
 when 'invalid_array' then jsonb_set(good,'{accountingEntries}','{}')
 else good end;
 expected:=case when scenario='balanced' then 'P7778' when scenario in ('duplicate_entry','duplicate_account') then '23505' else '22023' end;
 actual:=null;
 begin
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);
 raise exception using errcode='P7778',message='Rollback scenario';
 exception when others then actual:=SQLSTATE;if actual is distinct from expected then raise exception 'Scenario %: expected %, got %: %',scenario,expected,actual,SQLERRM;end if;end;
 end loop;
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);
 r:=public.farmi_shared_inventory_read();
 if not (r->'state'->'accountingEntries' @> jsonb_build_array(entry)) then raise exception 'Entry did not persist';end if;
 foreach scenario in array array['delete_history','edit_history','change_account'] loop
 patch:=case scenario when 'delete_history' then jsonb_build_object('accountingEntries',entries) when 'edit_history' then jsonb_build_object('accountingEntries',entries||jsonb_build_array(entry||'{"description":"Altered"}')) else jsonb_build_object('accountingAccounts',(select jsonb_agg(case when x->>'id'='99880001' then x||'{"name":"Altered"}' else x end order by i) from jsonb_array_elements(chart) with ordinality z(x,i))) end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,patch);raise exception 'Accepted immutable change: %',scenario;exception when insufficient_privilege then null;end;
 end loop;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',seller)::text,true);
 r:=public.farmi_shared_inventory_read();
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,good);raise exception 'Sales accounting write accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback accounting fixtures';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select '18 accounting scenarios passed; all fixtures rolled back' as result;
