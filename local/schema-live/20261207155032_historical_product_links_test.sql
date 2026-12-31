create table if not exists private.farmi_historical_product_links(
 source_code text primary key,
 product_name text not null,
 unit text not null,
 inventory_product_id text,
 match_status text not null check(match_status in ('Coincidencia exacta','Presentación por revisar','Nombre ambiguo','Sin coincidencia')),
 check((match_status='Coincidencia exacta')=(inventory_product_id is not null))
);
alter table private.farmi_historical_product_links enable row level security;
revoke all on private.farmi_historical_product_links from public,anon,authenticated;
create or replace function public.farmi_historical_product_report(p_from date,p_to date,p_search text default '',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Solo administradores activos' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>3660 or p_search is null or length(p_search)>100 or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Filtros inválidos' using errcode='22023';end if;
 with filtered as materialized (
 select * from private.farmi_historical_sale_lines where sale_date between p_from and p_to and (p_search='' or strpos(lower(product_name),lower(p_search))>0 or strpos(lower(source_code),lower(p_search))>0)
 ), products as (
 select f.source_code,f.product_name,f.unit,l.inventory_product_id,coalesce(l.match_status,'Sin coincidencia') match_status,sum(f.quantity) quantity,sum(f.cost) cost,sum(f.subtotal) subtotal,sum(f.tax) tax,sum(f.total) total,sum(f.profit) profit,count(*) lines,count(*) filter(where f.cost=0) zero_cost_lines,count(*) filter(where f.profit<0) negative_profit_lines from filtered f left join private.farmi_historical_product_links l on l.source_code=f.source_code group by 1,2,3,4,5
 ), page_rows as (select * from products order by subtotal desc,source_code,product_name,unit limit 25 offset p_offset)
 select jsonb_build_object('count',(select count(*) from products),'linked',(select count(*) from products where match_status='Coincidencia exacta'),'lines',(select count(*) from filtered),'invoices',(select count(distinct invoice) from filtered),'quantity',(select coalesce(sum(quantity),0) from filtered),'cost',(select coalesce(sum(cost),0) from filtered),'subtotal',(select coalesce(sum(subtotal),0) from filtered),'tax',(select coalesce(sum(tax),0) from filtered),'total',(select coalesce(sum(total),0) from filtered),'profit',(select coalesce(sum(profit),0) from filtered),'zero_cost_lines',(select count(*) from filtered where cost=0),'negative_profit_lines',(select count(*) from filtered where profit<0),'rows',(select coalesce(jsonb_agg(to_jsonb(page_rows) order by subtotal desc,source_code,product_name,unit),'[]'::jsonb) from page_rows)) into answer;
 return answer;
end; $$;
revoke all on function public.farmi_historical_product_report(date,date,text,integer) from public,anon,authenticated;
grant execute on function public.farmi_historical_product_report(date,date,text,integer) to authenticated;
