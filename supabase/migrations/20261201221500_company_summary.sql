-- Consolidated READ ONLY projection. Never merge these aggregates into editable snapshots.
-- All existing workspaces are included, even those of disabled accounts.
create or replace function private.farmi_summarize_workspaces(workspaces jsonb, period_start date)
returns jsonb language sql stable set search_path='' as $$
 with w as (select ord as workspace, value as state from jsonb_array_elements(workspaces) with ordinality x(value,ord)),
 sales as (select workspace,s from w cross join lateral jsonb_array_elements(coalesce(state->'sales','[]')) s),
 adjustments as (select workspace,a from w cross join lateral jsonb_array_elements(coalesce(state->'saleAdjustments','[]')) a),
 expenses as (select workspace,e from w cross join lateral jsonb_array_elements(coalesce(state->'expenses','[]')) e),
 purchases as (select workspace,p from w cross join lateral jsonb_array_elements(coalesce(state->'purchases','[]')) p),
 ar as (select workspace,r from w cross join lateral jsonb_array_elements(coalesce(state->'receivables','[]')) r),
 ap as (select workspace,r from w cross join lateral jsonb_array_elements(coalesce(state->'payables','[]')) r),
 cash as (select workspace,m from w cross join lateral jsonb_array_elements(coalesce(state->'cashMovements','[]')) m),
 bounds as (select period_start as lo,(period_start+interval '1 month')::date as hi),
 s_period as (select s.* from sales s,bounds b where private.farmi_cash_day(s.s->>'date')>=b.lo and private.farmi_cash_day(s.s->>'date')<b.hi),
 a_period as (select a.* from adjustments a,bounds b where private.farmi_cash_day(a.a->>'date')>=b.lo and private.farmi_cash_day(a.a->>'date')<b.hi),
 e_period as (select e.* from expenses e,bounds b where private.farmi_cash_day(e.e->>'date')>=b.lo and private.farmi_cash_day(e.e->>'date')<b.hi),
 p_period as (select p.* from purchases p,bounds b where private.farmi_cash_day(p.p->>'date')>=b.lo and private.farmi_cash_day(p.p->>'date')<b.hi),
 sales_totals as (select coalesce(sum((s->>'total')::numeric),0) gross,coalesce(sum((s->>'total')::numeric-coalesce((s->>'taxTotal')::numeric,0)),0) net,coalesce(sum((s->>'profit')::numeric),0) profit from s_period),
 adjustment_totals as (select coalesce(sum((a->>'amount')::numeric),0) gross,coalesce(sum(coalesce((a->>'netAmount')::numeric,(a->>'amount')::numeric)),0) net,coalesce(sum((select coalesce(sum((i->>'quantity')::numeric*(i->>'unitCost')::numeric),0) from jsonb_array_elements(coalesce(a->'items','[]')) i where i->'returnToStock'='true'::jsonb)),0) recovered from a_period),
 issues as (select
   (select count(*) from (select lower(btrim(s->>'invoiceNumber')) from sales where nullif(btrim(s->>'invoiceNumber'),'') is not null group by 1 having count(*)>1) d) duplicate_invoices,
   (select count(*) from (select workspace,s->>'id' from sales group by 1,2 having count(*)>1) d) duplicate_sale_ids,
   (select count(*) from sales where nullif(btrim(s->>'invoiceNumber'),'') is null or s->>'id' is null or jsonb_typeof(s->'total') is distinct from 'number' or jsonb_typeof(s->'profit') is distinct from 'number') incomplete_invoices,
   ((select count(*) from sales where private.farmi_cash_day(s->>'date') is null)+(select count(*) from adjustments where private.farmi_cash_day(a->>'date') is null)+(select count(*) from expenses where private.farmi_cash_day(e->>'date') is null)+(select count(*) from purchases where private.farmi_cash_day(p->>'date') is null)) undated_records,
   (select count(*) from adjustments a where (select count(*) from sales s where s.workspace=a.workspace and s.s->'id'=a.a->'saleId')<>1) orphan_adjustments,
   (select count(*) from (select workspace,a->>'id' from adjustments group by 1,2 having count(*)>1) d) duplicate_adjustments,
   (select count(*) from adjustments a join sales s on s.workspace=a.workspace and s.s->'id'=a.a->'saleId' where not(a.a?'taxAmount') and (coalesce((s.s->>'taxTotal')::numeric,0)>0 or exists(select 1 from jsonb_array_elements(coalesce(s.s->'items','[]')) i where coalesce((i->>'taxAmount')::numeric,0)>0))) legacy_tax_adjustments,
   ((select count(*) from (select workspace,r->>'saleId' from ar group by 1,2 having count(*)>1) d)+(select count(*) from (select workspace,r->>'purchaseId' from ap group by 1,2 having count(*)>1) d)) duplicate_debts,
   ((select count(*) from ar a where not exists(select 1 from sales s where s.workspace=a.workspace and s.s->'id'=a.r->'saleId'))+(select count(*) from ap a where not exists(select 1 from purchases p where p.workspace=a.workspace and p.p->'id'=a.r->'purchaseId'))) orphan_debts
 ),
 balances as (select
  coalesce((select sum(greatest(0,coalesce((r->>'total')::numeric,0)+coalesce((r->>'debitNotes')::numeric,0)-coalesce((r->>'paid')::numeric,0)-coalesce((r->>'creditNotes')::numeric,0))) from ar),0) receivables,
  coalesce((select sum(greatest(0,coalesce((r->>'total')::numeric,0)-coalesce((r->>'paid')::numeric,0))) from ap),0) payables,
  coalesce((select sum(greatest(0,coalesce((a->>'refundPending')::numeric,0)-coalesce((select sum((m->>'amount')::numeric) from cash c where c.workspace=x.workspace and c.m->'refundAdjustmentId'=x.a->'id'),0))) from adjustments x),0) refunds
 ),
 amounts as (select round(s.gross-a.gross,2) gross,round(s.net-a.net,2) net,round(s.profit-a.net+a.recovered,2) profit,
   round(coalesce((select sum((e->>'amount')::numeric) from e_period),0),2) expenses,
   round(coalesce((select sum((p->>'total')::numeric) from p_period),0),2) purchases from sales_totals s cross join adjustment_totals a)
 select jsonb_build_object('scope','company','month',to_char(period_start,'YYYY-MM'),'workspaces',(select count(*) from w),'issues',to_jsonb(i),
  'periodTotals',case when i.duplicate_invoices+i.duplicate_sale_ids+i.incomplete_invoices+i.undated_records+i.orphan_adjustments+i.duplicate_adjustments+i.legacy_tax_adjustments>0 then null else jsonb_build_object('gross',a.gross,'net',a.net,'profit',a.profit,'expenses',a.expenses,'purchases',a.purchases,'operatingResult',a.profit-a.expenses) end,
  'currentBalances',case when i.duplicate_invoices+i.duplicate_sale_ids+i.orphan_adjustments+i.duplicate_adjustments+i.duplicate_debts+i.orphan_debts>0 then null else jsonb_build_object('receivables',round(b.receivables,2),'payables',round(b.payables,2),'refunds',round(b.refunds,2)) end)
 from issues i cross join amounts a cross join balances b;
$$;
revoke all on function private.farmi_summarize_workspaces(jsonb,date) from public,anon,authenticated;

create or replace function public.farmi_company_summary(p_month text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare meta jsonb; period_start date; workspaces jsonb;
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Administrador' and (meta->>'farmi_role' not in ('Supervisor','Finanzas') or not private.farmi_has_module(meta,array['finanzas']) or not private.farmi_has_module(meta,array['reportes'])) then raise exception 'Company financial reporting permission required' using errcode='42501';end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'Invalid report month' using errcode='22023';end if;
 period_start:=(p_month||'-01')::date;
 select coalesce(jsonb_agg(state order by user_id),'[]'::jsonb) into workspaces from public.erp_state;
 return private.farmi_summarize_workspaces(workspaces,period_start);
end $$;
revoke all on function public.farmi_company_summary(text) from public,anon,authenticated;
grant execute on function public.farmi_company_summary(text) to authenticated;
