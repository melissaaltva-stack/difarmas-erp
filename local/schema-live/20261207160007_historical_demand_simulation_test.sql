create or replace function public.farmi_historical_demand(p_days integer default 60)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare last_day date; first_day date; answer jsonb;
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Solo administradores activos' using errcode='42501';end if;
 if p_days is null or p_days not in (30,60,90) then raise exception 'Período inválido' using errcode='22023';end if;
 select max(sale_date),min(sale_date) into last_day,first_day from private.farmi_historical_sales;
 if last_day is null or last_day-first_day+1<p_days then raise exception 'Historial insuficiente';end if;
 with demand as (
 select l.inventory_product_id id,l.product_name,l.unit,l.source_code,
 coalesce(sum(s.quantity) filter(where s.sale_date between last_day-(p_days-1) and last_day),0) quantity,
 count(distinct s.invoice) filter(where s.sale_date between last_day-(p_days-1) and last_day) invoices,
 max(s.sale_date) last_sale,
 coalesce(sum(s.subtotal) filter(where s.sale_date between last_day-(p_days-1) and last_day),0) revenue
 from private.farmi_historical_product_links l left join private.farmi_historical_sale_lines s using(source_code)
 where l.match_status='Coincidencia exacta' group by 1,2,3,4
 )
 select jsonb_build_object('from',last_day-(p_days-1),'to',last_day,'days',p_days,'rows',coalesce(jsonb_agg(to_jsonb(demand) order by id),'[]'::jsonb)) into answer from demand;
 return answer;
end; $$;
revoke all on function public.farmi_historical_demand(integer) from public,anon,authenticated;
grant execute on function public.farmi_historical_demand(integer) to authenticated;
