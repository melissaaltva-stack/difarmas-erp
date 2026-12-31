create table if not exists private.farmi_historical_sale_lines(
 source_page integer not null check(source_page between 1 and 483),
 source_row integer not null check(source_row>0),
 invoice text not null references private.farmi_historical_sales(invoice),
 sale_date date not null,
 source_invoice text not null,
 source_code text not null,
 product_name text not null,
 unit text not null,
 quantity numeric(16,2) not null,
 cost numeric(16,2) not null,
 subtotal numeric(16,2) not null,
 tax numeric(16,2) not null,
 total numeric(16,2) not null,
 profit numeric(16,2) not null,
 primary key(source_page,source_row)
);
alter table private.farmi_historical_sale_lines enable row level security;
revoke all on private.farmi_historical_sale_lines from public,anon,authenticated;
create index if not exists farmi_historical_lines_invoice_idx on private.farmi_historical_sale_lines(invoice);
create index if not exists farmi_historical_lines_product_idx on private.farmi_historical_sale_lines(source_code,sale_date);
create or replace function public.farmi_historical_product_report(p_from date,p_to date,p_search text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Solo administradores activos' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>3660 or p_search is null or length(p_search)>100 or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Filtros inválidos' using errcode='22023';end if;
 with filtered as materialized (
 select * from private.farmi_historical_sale_lines where sale_date between p_from and p_to and (p_search='' or strpos(lower(product_name),lower(p_search))>0 or strpos(lower(source_code),lower(p_search))>0)
 ), products as (
 select source_code,product_name,unit,sum(quantity) quantity,sum(cost) cost,sum(subtotal) subtotal,sum(tax) tax,sum(total) total,sum(profit) profit,count(*) lines,count(*) filter(where cost=0) zero_cost_lines,count(*) filter(where profit<0) negative_profit_lines from filtered group by 1,2,3
 ), page_rows as (select * from products order by subtotal desc,source_code,product_name,unit limit 25 offset p_offset)
 select jsonb_build_object('count',(select count(*) from products),'lines',(select count(*) from filtered),'invoices',(select count(distinct invoice) from filtered),'quantity',(select coalesce(sum(quantity),0) from filtered),'cost',(select coalesce(sum(cost),0) from filtered),'subtotal',(select coalesce(sum(subtotal),0) from filtered),'tax',(select coalesce(sum(tax),0) from filtered),'total',(select coalesce(sum(total),0) from filtered),'profit',(select coalesce(sum(profit),0) from filtered),'zero_cost_lines',(select count(*) from filtered where cost=0),'negative_profit_lines',(select count(*) from filtered where profit<0),'rows',(select coalesce(jsonb_agg(to_jsonb(page_rows) order by subtotal desc,source_code,product_name,unit),'[]'::jsonb) from page_rows)) into answer;
 return answer;
end; $$;
revoke all on function public.farmi_historical_product_report(date,date,text,integer) from public,anon,authenticated;
grant execute on function public.farmi_historical_product_report(date,date,text,integer) to authenticated;
