create function public.farmi_web_opportunities(p_days integer) returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='5s' as $$
declare v_start timestamptz;
begin
 perform private.farmi_require_store_admin();
 if p_days is null or p_days not in (7,30,90) then raise exception 'Período inválido' using errcode='22023';end if;
 v_start:=(((now() at time zone 'America/Tegucigalpa')::date-(p_days-1))::timestamp at time zone 'America/Tegucigalpa');
 return (with pending as materialized (
 select id,created_at,status,subtotal from private.farmi_web_requests where status in ('Pendiente','En revisión')
 ), recent as materialized (
 select id,items,status,logistics_status from private.farmi_web_requests where created_at>=v_start and status<>'Rechazada' and logistics_status<>'Cancelado'
 ), demand as (
 select x->>'id' id,max(left(x->>'name',180)) name,sum((x->>'qty')::integer) units,count(distinct r.id) requests,count(distinct r.id) filter(where r.status in ('Pendiente','En revisión')) pending_requests,sum((x->>'qty')::integer) filter(where x->'price'='null'::jsonb or x->'price' is null) unpriced_units
 from recent r cross join lateral jsonb_array_elements(r.items) x where x->>'id' ~ '^[0-9]{1,16}$' and coalesce(x->>'qty','') ~ '^[0-9]{1,3}$' group by x->>'id'
 ), queue as (
 select left(id::text,8) reference,created_at,status,greatest(0,floor(extract(epoch from (now()-created_at))/3600))::integer hours_waiting,subtotal from pending order by created_at,id limit 50
 )
 select jsonb_build_object('days',p_days,'pending',(select count(*) from pending),'over24',(select count(*) from pending where created_at<=now()-interval '24 hours'),'over48',(select count(*) from pending where created_at<=now()-interval '48 hours'),'pendingEstimate',(select coalesce(sum(subtotal),0) from pending),'queue',coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at,q.reference) from queue q),'[]'::jsonb),'products',coalesce((select jsonb_agg(to_jsonb(d) order by d.requests desc,d.units desc,d.id) from (select id,name,units,requests,pending_requests,coalesce(unpriced_units,0) unpriced_units from demand order by requests desc,units desc,id limit 50) d),'[]'::jsonb)));
end $$;
revoke all on function public.farmi_web_opportunities(integer) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_opportunities(integer) to authenticated;