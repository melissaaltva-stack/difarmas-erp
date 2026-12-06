alter table private.farmi_store_settings add column wholesale_enabled boolean not null default false;
alter table private.farmi_store_publication add column wholesale_min_qty integer check(wholesale_min_qty between 2 and 99);
CREATE OR REPLACE FUNCTION public.farmi_public_store_catalog()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '5s'
AS $function$
 select jsonb_build_object('enabled',s.enabled,'products',case when not s.enabled then '[]'::jsonb else coalesce((
 select jsonb_agg(jsonb_build_object('id',p->>'id','name',left(p->>'name',180),'category',left(coalesce(p->>'category','Otros'),100),'description',left(coalesce(p->>'presentation',''),180),'price',case when jsonb_typeof(p->'retail')='number' and (p->>'retail')::numeric>0 then round((p->>'retail')::numeric,2) else null end,'wholesaleOffer',case when s.wholesale_enabled and a.wholesale_min_qty is not null and jsonb_typeof(p->'wholesale')='number' and jsonb_typeof(p->'retail')='number' and (p->>'wholesale')::numeric>0 and round((p->>'wholesale')::numeric,2)>0 and (p->>'wholesale')::numeric<(p->>'retail')::numeric then jsonb_build_object('price',round((p->>'wholesale')::numeric,2),'minQty',a.wholesale_min_qty) else null end,'imageVersion',md5(private.farmi_store_raster_photo(p->>'imageUrl')),'available',case when jsonb_typeof(p->'stock')='number' then (p->>'stock')::numeric>0 else false end) order by p->>'name',p->>'id')
 from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p join private.farmi_store_publication a on a.product_id=p->>'id'
 where i.singleton and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'
 ),'[]'::jsonb) end)
 from private.farmi_store_settings s where s.singleton
$function$
;
CREATE OR REPLACE FUNCTION public.farmi_store_settings()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.farmi_require_store_admin();
 return jsonb_build_object('enabled',(select enabled from private.farmi_store_settings where singleton),'wholesaleEnabled',(select wholesale_enabled from private.farmi_store_settings where singleton),'wholesaleRules',(select coalesce(jsonb_object_agg(product_id,wholesale_min_qty),'{}'::jsonb) from private.farmi_store_publication where wholesale_min_qty is not null),'approvedIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]') from private.farmi_store_publication));
end $function$
;
CREATE OR REPLACE FUNCTION public.farmi_store_wholesale_enable(p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin perform private.farmi_require_store_admin();if p_enabled is null then raise exception 'Configuración inválida' using errcode='22023';end if;perform pg_advisory_xact_lock(823041,2);update private.farmi_store_settings set wholesale_enabled=p_enabled where singleton;return public.farmi_store_settings();end $function$
;
CREATE OR REPLACE FUNCTION public.farmi_store_wholesale_rule(p_product_id text, p_min_qty integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin perform private.farmi_require_store_admin();if p_product_id is null or p_product_id !~ '^[0-9]{1,16}$' or (p_min_qty is not null and p_min_qty not between 2 and 99) then raise exception 'Regla inválida' using errcode='22023';end if;perform pg_advisory_xact_lock(823041,2);
if p_min_qty is not null and not exists(select 1 from private.farmi_shared_inventory s cross join lateral jsonb_array_elements(s.state->'products') p where s.singleton and p->>'id'=p_product_id and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio' and jsonb_typeof(p->'wholesale')='number' and jsonb_typeof(p->'retail')='number' and (p->>'wholesale')::numeric>0 and round((p->>'wholesale')::numeric,2)>0 and (p->>'wholesale')::numeric<(p->>'retail')::numeric) then raise exception 'El precio mayorista debe ser positivo y menor que el minorista' using errcode='22023';end if;
update private.farmi_store_publication set wholesale_min_qty=p_min_qty where product_id=p_product_id;if not found then raise exception 'Autoriza primero la publicación del producto' using errcode='22023';end if;return public.farmi_store_settings();end $function$
;
revoke all on function public.farmi_store_wholesale_enable(boolean),public.farmi_store_wholesale_rule(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.farmi_store_wholesale_enable(boolean),public.farmi_store_wholesale_rule(text,integer) to authenticated;