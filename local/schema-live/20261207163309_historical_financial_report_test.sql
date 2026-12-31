create or replace function public.farmi_historical_financial_report(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Solo administradores activos' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>3660 then raise exception 'Período inválido' using errcode='22023';end if;
 with lines as (
 select to_char(sale_date,'YYYY-MM') as period,sum(subtotal) revenue,sum(cost) cost,sum(tax) tax,sum(total) total,sum(profit) profit,count(*) filter(where cost=0) zero_cost from private.farmi_historical_sale_lines where sale_date between p_from and p_to group by 1
 ), invoices as (
 select to_char(sale_date,'YYYY-MM') as period,count(*) invoices,sum(paid) paid,sum(balance) balance from private.farmi_historical_sales where sale_date between p_from and p_to group by 1
 ), report as (
 select l.*,i.invoices,i.paid,i.balance from lines l join invoices i using(period)
 ), totals as (select coalesce(sum(revenue),0) revenue,coalesce(sum(cost),0) cost,coalesce(sum(tax),0) tax,coalesce(sum(total),0) total,coalesce(sum(profit),0) profit,coalesce(sum(zero_cost),0) zero_cost,coalesce(sum(invoices),0) invoices,coalesce(sum(paid),0) paid,coalesce(sum(balance),0) balance from report)
 select jsonb_build_object('from',p_from,'to',p_to,'totals',(select to_jsonb(totals) from totals),'rows',(select coalesce(jsonb_agg(to_jsonb(report) order by period),'[]'::jsonb) from report),'first_sale',(select min(sale_date) from private.farmi_historical_sales),'last_sale',(select max(sale_date) from private.farmi_historical_sales)) into answer;
 return answer;
end; $$;
revoke all on function public.farmi_historical_financial_report(date,date) from public,anon,authenticated;
grant execute on function public.farmi_historical_financial_report(date,date) to authenticated;
