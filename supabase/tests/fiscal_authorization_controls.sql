\set ON_ERROR_STOP on
-- Pure format and date validation with synthetic inputs only.
do $test$
declare cfg jsonb:='{"rtn":"00000000000000","billingInfo":{"cai":"ABCDEF-123456-ABCDEF-123456-ABCDEF-12","authorizationExpiry":"2026-12-31","invoiceSeries":"001-001-01","authorizedRangeStart":"00000001","authorizedRangeEnd":"00000100"}}'; scenario jsonb;
begin
 perform private.farmi_validate_fiscal_config(cfg,'2026-12-31');
 perform private.farmi_validate_fiscal_config('{}','2026-12-31');
 foreach scenario in array array[
 jsonb_set(cfg,'{billingInfo,cai}','"TEST"'),
 jsonb_set(cfg,'{rtn}','"123"'),
 cfg#-'{billingInfo,authorizationExpiry}',
 jsonb_set(cfg,'{billingInfo,authorizationExpiry}','"2026-02-31"'),
 jsonb_set(cfg,'{billingInfo,authorizationExpiry}','"2026-12-30"')
 ] loop
  begin perform private.farmi_validate_fiscal_config(scenario,'2026-12-31');raise exception 'Invalid fiscal configuration accepted';exception when invalid_parameter_value then null;end;
 end loop;
 if has_function_privilege('authenticated','private.farmi_validate_fiscal_config(jsonb,date)','EXECUTE') or has_function_privilege('anon','private.farmi_validate_fiscal_config(jsonb,date)','EXECUTE') then raise exception 'Private fiscal helper exposed';end if;
 if position('farmi_validate_fiscal_config' in pg_get_functiondef('private.farmi_invoice_candidate(text)'::regprocedure))=0 then raise exception 'Missing central deadline guard';end if;
end $test$;
select 'Fiscal CAI format, RTN, emission deadline and private boundary scenarios passed' as result;
