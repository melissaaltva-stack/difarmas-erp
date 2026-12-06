CREATE OR REPLACE FUNCTION private.farmi_store_raster_photo(p_image text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
 select case when length(p_image) between 32 and 2800000 and (
 p_image like 'data:image/jpeg;base64,/9j/%' or
 p_image like 'data:image/png;base64,iVBORw0KGgo%' or
 p_image like 'data:image/webp;base64,UklGR%')
 and split_part(p_image,',',2) ~ '^[A-Za-z0-9+/]+={0,2}$'
 then p_image else null end
$function$
;
revoke all on function private.farmi_store_raster_photo(text) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.farmi_public_store_catalog()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '5s'
AS $function$
 select jsonb_build_object('enabled',s.enabled,'products',case when not s.enabled then '[]'::jsonb else coalesce((
 select jsonb_agg(jsonb_build_object('id',p->>'id','name',left(p->>'name',180),'category',left(coalesce(p->>'category','Otros'),100),'description',left(coalesce(p->>'presentation',''),180),'price',case when jsonb_typeof(p->'retail')='number' and (p->>'retail')::numeric>0 then round((p->>'retail')::numeric,2) else null end,'imageVersion',md5(private.farmi_store_raster_photo(p->>'imageUrl')),'available',case when jsonb_typeof(p->'stock')='number' then (p->>'stock')::numeric>0 else false end) order by p->>'name',p->>'id')
 from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p join private.farmi_store_publication a on a.product_id=p->>'id'
 where i.singleton and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'
 ),'[]'::jsonb) end)
 from private.farmi_store_settings s where s.singleton
$function$
;
CREATE OR REPLACE FUNCTION public.farmi_public_store_image(p_product_id text, p_version text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '5s'
AS $function$
 select photo from (
 select private.farmi_store_raster_photo(p->>'imageUrl') photo
 from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p
 join private.farmi_store_publication a on a.product_id=p->>'id'
 cross join private.farmi_store_settings s
 where i.singleton and s.singleton and s.enabled and p->>'id'=p_product_id
 and p_product_id ~ '^[0-9]{1,16}$' and p_version ~ '^[a-f0-9]{32}$'
 and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'
 ) approved where md5(photo)=p_version limit 1
$function$
;
revoke all on function public.farmi_public_store_image(text,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_public_store_image(text,text) to anon,authenticated;
