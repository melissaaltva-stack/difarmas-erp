alter table private.farmi_store_settings add column promotions_enabled boolean not null default false;
alter table private.farmi_store_publication add column promotion_version text check(promotion_version ~ '^[a-f0-9]{32}$');
create function private.farmi_store_promotion_version(p jsonb) returns text language sql immutable set search_path='' as $$select md5(jsonb_build_array(p->'retail',p->'promotion',p->'presentation',p->'baseUnitName',p->'priceIncludesTax',p->'taxRate',p->'taxEnabled')::text)$$;
create function private.farmi_store_promotion_offer(p jsonb,p_day date,p_live boolean) returns jsonb language plpgsql immutable set search_path='' as $$
declare q jsonb:=p->'promotion';t text;start_day date;end_day date;base numeric;special numeric;discount numeric;
begin
 if q is null or q->'active' is distinct from 'true'::jsonb or jsonb_typeof(p->'retail') is distinct from 'number' or nullif(btrim(q->>'name'),'') is null then return null;end if;
 if coalesce(q->>'startsAt','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(q->>'endsAt','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null;end if;
 start_day:=(q->>'startsAt')::date;end_day:=(q->>'endsAt')::date;
 if start_day>end_day or end_day<p_day or (p_live and start_day>p_day) then return null;end if;
 base:=round((p->>'retail')::numeric,2);if base<=0 then return null;end if;
 t:=coalesce(q->>'type','price');
 if t='price' and jsonb_typeof(q->'price')='number' then special:=round((q->>'price')::numeric,2);
 elsif t='percentage' and jsonb_typeof(q->'discountPercent')='number' then discount:=(q->>'discountPercent')::numeric;if discount<=0 or discount>=100 then return null;end if;special:=round(base*(1-discount/100),2);
 elsif t='2x1' then special:=null;
 else return null;end if;
 if t<>'2x1' and (special is null or special<=0 or special>=base) then return null;end if;
 return jsonb_build_object('type',t,'price',special,'endsAt',end_day::text,'discountPercent',case when t='percentage' then discount else null end);
exception when invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then return null;
end $$;
revoke all on function private.farmi_store_promotion_offer(jsonb,date,boolean),private.farmi_store_promotion_version(jsonb) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.farmi_public_store_catalog()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '5s'
AS $function$
 select jsonb_build_object('enabled',s.enabled,'products',case when not s.enabled then '[]'::jsonb else coalesce((
 select jsonb_agg(jsonb_build_object('id',p->>'id','name',left(p->>'name',180),'category',left(coalesce(p->>'category','Otros'),100),'description',left(coalesce(p->>'presentation',''),180),'price',case when jsonb_typeof(p->'retail')='number' and (p->>'retail')::numeric>0 then round((p->>'retail')::numeric,2) else null end,'wholesaleOffer',case when s.wholesale_enabled and a.wholesale_min_qty is not null and jsonb_typeof(p->'wholesale')='number' and jsonb_typeof(p->'retail')='number' and (p->>'wholesale')::numeric>0 and round((p->>'wholesale')::numeric,2)>0 and (p->>'wholesale')::numeric<(p->>'retail')::numeric then jsonb_build_object('price',round((p->>'wholesale')::numeric,2),'minQty',a.wholesale_min_qty) else null end,'promotionOffer',case when s.promotions_enabled and a.promotion_version=private.farmi_store_promotion_version(p) then private.farmi_store_promotion_offer(p,(now() at time zone 'America/Tegucigalpa')::date,true) else null end,'imageVersion',md5(private.farmi_store_raster_photo(p->>'imageUrl')),'available',case when jsonb_typeof(p->'stock')='number' then (p->>'stock')::numeric>0 else false end) order by p->>'name',p->>'id')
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
 return jsonb_build_object('enabled',(select enabled from private.farmi_store_settings where singleton),'wholesaleEnabled',(select wholesale_enabled from private.farmi_store_settings where singleton),'wholesaleRules',(select coalesce(jsonb_object_agg(product_id,wholesale_min_qty),'{}'::jsonb) from private.farmi_store_publication where wholesale_min_qty is not null),'promotionsEnabled',(select promotions_enabled from private.farmi_store_settings where singleton),'promotionIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]'::jsonb) from private.farmi_store_publication where promotion_version is not null),'approvedIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]') from private.farmi_store_publication));
end $function$
;
create function public.farmi_store_promotions_enable(p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();if p_enabled is null then raise exception 'Configuración inválida' using errcode='22023';end if;perform pg_advisory_xact_lock(823041,2);update private.farmi_store_settings set promotions_enabled=p_enabled where singleton;return public.farmi_store_settings();end $$;
create function public.farmi_store_promotion_authorize(p_product_id text,p_approved boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare v jsonb;v_version text;
begin perform private.farmi_require_store_admin();if p_product_id is null or p_product_id !~ '^[0-9]{1,16}$' or p_approved is null then raise exception 'Producto inválido' using errcode='22023';end if;perform pg_advisory_xact_lock(823041,2);
if p_approved then select p into v from private.farmi_shared_inventory s cross join lateral jsonb_array_elements(s.state->'products') p where s.singleton and p->>'id'=p_product_id and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio';
if v is null or private.farmi_store_promotion_offer(v,(now() at time zone 'America/Tegucigalpa')::date,false) is null then raise exception 'Configura una promoción válida y no vencida en Inventario' using errcode='22023';end if;v_version:=private.farmi_store_promotion_version(v);end if;
update private.farmi_store_publication set promotion_version=v_version where product_id=p_product_id;if not found then raise exception 'Autoriza primero la publicación del producto' using errcode='22023';end if;return public.farmi_store_settings();end $$;
revoke all on function public.farmi_store_promotions_enable(boolean),public.farmi_store_promotion_authorize(text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.farmi_store_promotions_enable(boolean),public.farmi_store_promotion_authorize(text,boolean) to authenticated;