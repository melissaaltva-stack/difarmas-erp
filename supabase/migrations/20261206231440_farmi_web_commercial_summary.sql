CREATE OR REPLACE FUNCTION public.farmi_web_commercial_summary(p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '5s'
AS $function$
declare v_start date;v_end date;v_result jsonb;
begin
 perform private.farmi_require_store_admin();
 if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then raise exception 'Mes inválido' using errcode='22023';end if;
 v_start:=(p_month||'-01')::date;v_end:=(v_start+interval '1 month')::date;
 with cohort as materialized (select * from private.farmi_web_requests where created_at >= (v_start::timestamp at time zone 'America/Tegucigalpa') and created_at < (v_end::timestamp at time zone 'America/Tegucigalpa')),
 stats as (select count(*) received,count(*) filter(where status in ('Pendiente','En revisión')) review_pending,count(*) filter(where status='Atendida') attended,count(*) filter(where status='Rechazada') rejected,count(*) filter(where logistics_status<>'Sin iniciar') confirmed_ever,count(*) filter(where logistics_status in ('Confirmado','En preparación','Listo para despacho','En camino','Listo para retiro')) fulfillment_pending,count(*) filter(where logistics_status='Entregado') delivered,count(*) filter(where logistics_status='Cancelado') cancelled,coalesce(sum(subtotal),0) requested_estimate,coalesce(sum(subtotal) filter(where logistics_status not in ('Sin iniciar','Cancelado')),0) confirmed_estimate from cohort),
 lines as (select c.id request_id,c.created_at,x->>'id' product_id,x->>'name' name,(x->>'qty')::integer qty,x->'price' price from cohort c cross join lateral jsonb_array_elements(c.items) x),
 ranked as (select product_id,(array_agg(name order by created_at desc,request_id desc))[1] name,sum(qty) units,count(distinct request_id) requests from lines group by product_id order by sum(qty) desc,product_id limit 10),
 days as (select (created_at at time zone 'America/Tegucigalpa')::date as date_key,count(*) requests from cohort group by 1)
 select jsonb_build_object('month',p_month,'received',s.received,'reviewPending',s.review_pending,'attended',s.attended,'rejected',s.rejected,'confirmedEver',s.confirmed_ever,'fulfillmentPending',s.fulfillment_pending,'delivered',s.delivered,'cancelled',s.cancelled,'requestedEstimate',s.requested_estimate,'confirmedEstimate',s.confirmed_estimate,'confirmationRate',case when s.received=0 then null else round(100.0*s.confirmed_ever/s.received,1) end,'unpricedUnits',(select coalesce(sum(qty),0) from lines where price is null or price='null'::jsonb),'topProducts',(select coalesce(jsonb_agg(jsonb_build_object('id',product_id,'name',name,'units',units,'requests',requests) order by units desc,product_id),'[]'::jsonb) from ranked),'daily',(select coalesce(jsonb_agg(jsonb_build_object('date',g.date_key::date,'requests',coalesce(d.requests,0)) order by g.date_key),'[]'::jsonb) from generate_series(v_start::timestamp,(v_end-1)::timestamp,interval '1 day') g(date_key) left join days d on d.date_key=g.date_key::date)) into v_result from stats s;
 return v_result;
end $function$
;
revoke all on function public.farmi_web_commercial_summary(text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_commercial_summary(text) to authenticated;