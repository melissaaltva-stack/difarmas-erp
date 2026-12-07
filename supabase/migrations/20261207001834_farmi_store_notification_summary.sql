create function public.farmi_store_notification_summary() returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='5s' as $$
declare v_day date:=(now() at time zone 'America/Tegucigalpa')::date;
begin
 perform private.farmi_require_store_admin();
 return (with requests as (
  select id,status,logistics_status,updated_at,created_at from private.farmi_web_requests
  where status in ('Pendiente','En revisión') or (status='Atendida' and logistics_status in ('Sin iniciar','Confirmado','En preparación','Listo para despacho','En camino','Listo para retiro'))
 ), approvals as (select user_id,created_at from private.farmi_store_customers where status='Pendiente'),
 promos as (
  select p->>'id' as id,p->'promotion'->>'endsAt' as ends_at,a.promotion_version
  from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p
  join private.farmi_store_publication a on a.product_id=p->>'id'
  cross join private.farmi_store_settings s
  where i.singleton and s.singleton and s.enabled and s.promotions_enabled and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'
  and a.promotion_version=private.farmi_store_promotion_version(p)
  and private.farmi_store_promotion_offer(p,v_day,true) is not null
  and p->'promotion'->>'endsAt' between v_day::text and (v_day+7)::text
 ), groups as (
  select 'new_requests' as code,count(*) as amount,md5(coalesce(string_agg(id::text,',' order by id),'')) as version from requests where status='Pendiente'
  union all select 'review_requests',count(*),md5(coalesce(string_agg(id::text,',' order by id),'')) from requests where status='En revisión'
  union all select 'customer_approvals',count(*),md5(coalesce(string_agg(user_id::text,',' order by user_id),'')) from approvals
  union all select 'dispatch_pending',count(*),md5(coalesce(string_agg(id::text||':'||logistics_status,',' order by id),'')) from requests where status='Atendida' and logistics_status in ('Sin iniciar','Confirmado','En preparación','Listo para despacho')
  union all select 'delivery_pending',count(*),md5(coalesce(string_agg(id::text||':'||logistics_status,',' order by id),'')) from requests where status='Atendida' and logistics_status in ('En camino','Listo para retiro')
  union all select 'promotions_expiring',count(*),md5(coalesce(string_agg(id||':'||promotion_version,',' order by id),'')) from promos
 )
 select coalesce(jsonb_agg(jsonb_build_object('code',code,'count',amount,'version',version) order by code),'[]'::jsonb) from groups);
end $$;
revoke all on function public.farmi_store_notification_summary() from public,anon,authenticated,service_role;
grant execute on function public.farmi_store_notification_summary() to authenticated;