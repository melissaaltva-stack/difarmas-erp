\set ON_ERROR_STOP on
-- CI ONLY: read-only report fingerprint for the disposable source and target.
-- A matching fingerprint preserves report outputs, including review flags;
-- it does not certify historical figures that were already unreconciled.
select set_config('farmi.restore_report_day', :'report_day', true) as day_setting \gset
do $check$
declare d text:=current_setting('farmi.restore_report_day'); a constant uuid:='11111111-1111-4111-8111-111111111111'; b constant uuid:='22222222-2222-4222-8222-222222222222'; r jsonb; ledger jsonb;
begin
 if current_database() not in ('farmi_v1_encrypted_source','farmi_v1_encrypted_target') or to_regclass('private.farmi_fiscal_runtime') is not null then raise exception 'Disposable V1 financial comparison required';end if;
 if not exists(select 1 from public.erp_state w cross join lateral jsonb_array_elements(w.state->'accountingEntries') x where w.user_id=a and x->>'id'='ASI-AUDIT-ACCOUNTING') then raise exception 'Expected populated accounting fixture';end if;
 if (select count(*) from private.farmi_company_collection_receipts where account_id=99470001)<>2 or (select sum(amount) from private.farmi_company_collection_receipts where account_id=99470001)<>100 then raise exception 'Synthetic collections mismatch';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 execute 'set local role authenticated';
 r:=public.farmi_company_receivable('AUDIT-CROSS-CREDIT');
 if r->'total' is distinct from '100'::jsonb or r->'paid' is distinct from '100'::jsonb or r->'balance' is distinct from '0'::jsonb then raise exception 'Recovered debt balance mismatch';end if;
 ledger:=public.farmi_company_accounting('2026-12-01','2026-12-01','99880001',0);
 if ledger->>'scope' is distinct from 'company-accounting' or ledger->'issues' is distinct from '[]'::jsonb or not exists(select 1 from jsonb_array_elements(ledger->'rows') x where x->>'entryId'='ASI-AUDIT-ACCOUNTING' and x->'debit'='12.35'::jsonb) then raise exception 'Recovered ledger entry not readable';end if;
 r:=public.farmi_company_summary(left(d,7));
 if r->>'scope' is distinct from 'company' then raise exception 'Financial summary unavailable';end if;
 r:=public.farmi_company_cash_report(d);
 if r->>'scope' is distinct from 'company-cash' then raise exception 'Cash report unavailable';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_company_summary(left(d,7));raise exception 'Seller accessed financial summary';exception when insufficient_privilege then null;end;
 begin perform public.farmi_company_cash_report(d);raise exception 'Seller accessed company cash';exception when insufficient_privilege then null;end;
 begin perform public.farmi_company_accounting('2026-12-01','2026-12-01',null,0);raise exception 'Seller accessed accounting';exception when insufficient_privilege then null;end;
 execute 'reset role';
end $check$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true) as admin_claim \gset
set local role authenticated;
select encode(sha256(convert_to(jsonb_build_object(
 'summary',public.farmi_company_summary(left(:'report_day',7)),
 'cash',public.farmi_company_cash_report(:'report_day'),
 'accounting',public.farmi_company_accounting('2026-12-01','2026-12-01',null,0),
 'ledger',public.farmi_company_accounting('2026-12-01','2026-12-01','99880001',0),
 'receivable',public.farmi_company_receivable('AUDIT-CROSS-CREDIT')
)::text,'UTF8')),'hex');
reset role;
