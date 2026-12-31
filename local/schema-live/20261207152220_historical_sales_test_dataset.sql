create table if not exists private.farmi_historical_sales (
 invoice text primary key check(length(invoice) between 1 and 80),
 sale_date date not null,
 customer_alias text not null check(length(customer_alias) between 1 and 80),
 payment_terms text not null check(payment_terms in ('CONTADO','TARJETA','TRANSFERENCIA')),
 total numeric(14,2) not null check(total>=0),
 paid numeric(14,2) not null check(paid>=0),
 balance numeric(14,2) not null check(balance>=0),
 status text not null check(status='PAGADA'),
 source_page integer not null check(source_page between 1 and 187),
 check(total=paid+balance)
);
alter table private.farmi_historical_sales enable row level security;
revoke all on private.farmi_historical_sales from public,anon,authenticated;
create index if not exists farmi_historical_sales_date_idx on private.farmi_historical_sales(sale_date,invoice);
create or replace function public.farmi_historical_sales_report(p_from date,p_to date,p_terms text default '',p_search text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Solo administradores activos' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>3660 or p_terms is null or p_terms not in ('','CONTADO','TARJETA','TRANSFERENCIA') or p_offset is null or p_offset<0 or p_offset>100000 or p_search is null or length(p_search)>80 then raise exception 'Filtros inválidos' using errcode='22023';end if;
 with filtered as materialized (
 select * from private.farmi_historical_sales where sale_date between p_from and p_to and (p_terms='' or payment_terms=p_terms) and (p_search='' or strpos(lower(invoice),lower(p_search))>0 or strpos(lower(customer_alias),lower(p_search))>0)
 ), monthly as (
 select to_char(sale_date,'YYYY-MM') as month,count(*) as invoices,sum(total) as total from filtered group by 1
 ), page_rows as (
 select * from filtered order by sale_date desc,invoice desc limit 25 offset p_offset
 )
 select jsonb_build_object('count',(select count(*) from filtered),'total',(select coalesce(sum(total),0) from filtered),'paid',(select coalesce(sum(paid),0) from filtered),'balance',(select coalesce(sum(balance),0) from filtered),'monthly',(select coalesce(jsonb_agg(to_jsonb(monthly) order by month),'[]'::jsonb) from monthly),'rows',(select coalesce(jsonb_agg(to_jsonb(page_rows) order by sale_date desc,invoice desc),'[]'::jsonb) from page_rows)) into answer;
 return answer;
end; $$;
revoke all on function public.farmi_historical_sales_report(date,date,text,text,integer) from public,anon,authenticated;
grant execute on function public.farmi_historical_sales_report(date,date,text,text,integer) to authenticated;
