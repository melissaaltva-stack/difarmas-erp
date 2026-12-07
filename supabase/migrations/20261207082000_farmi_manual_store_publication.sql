-- Preserve existing visible approvals, but never silently expose products that were hidden.
-- After this one-time transition, only explicit administrator publication authorization is required.
select pg_advisory_xact_lock(823041,2);
alter table private.farmi_store_publication add column manually_confirmed boolean not null default false;
update private.farmi_store_publication a set manually_confirmed=true
where exists (
 select 1 from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p
 join private.farmi_store_sanitary_reviews r on r.product_id=p->>'id'
 where i.singleton and p->>'id'=a.product_id and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'
 and r.decision in ('Venta libre revisada','Producto no medicinal revisado')
 and r.version=private.farmi_store_sanitary_version(p)
 and r.valid_until >= (now() at time zone 'America/Tegucigalpa')::date
);
alter table private.farmi_store_publication alter column manually_confirmed set default true;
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
 where i.singleton and a.manually_confirmed and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'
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
 and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio' and a.manually_confirmed
 ) approved where md5(photo)=p_version limit 1
$function$;
CREATE OR REPLACE FUNCTION public.farmi_store_settings()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.farmi_require_store_admin();
 return jsonb_build_object('publicationMode','manual','pendingConfirmationIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]') from private.farmi_store_publication where not manually_confirmed),'enabled',(select enabled from private.farmi_store_settings where singleton),'wholesaleEnabled',(select wholesale_enabled from private.farmi_store_settings where singleton),'wholesaleRules',(select coalesce(jsonb_object_agg(product_id,wholesale_min_qty),'{}'::jsonb) from private.farmi_store_publication where manually_confirmed and wholesale_min_qty is not null),'promotionsEnabled',(select promotions_enabled from private.farmi_store_settings where singleton),'promotionIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]'::jsonb) from private.farmi_store_publication where manually_confirmed and promotion_version is not null),'approvedIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]') from private.farmi_store_publication where manually_confirmed));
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
grant execute on function public.farmi_store_promotions_enable(boolean),public.farmi_store_promotion_authorize(text,boolean) to authenticatedcreate or replace function public.farmi_store_set_product(p_product_id text,p_approved boolean) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.farmi_require_store_admin();
 if p_product_id is null or p_product_id !~ '^[0-9]{1,16}$' or p_approved is null then raise exception 'Producto inválido' using errcode='22023';end if;
 perform pg_advisory_xact_lock(823041,2);
 if p_approved then
  if not exists(select 1 from private.farmi_shared_inventory s cross join lateral jsonb_array_elements(s.state->'products') p where s.singleton and p->>'id'=p_product_id and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio') then raise exception 'Producto no disponible' using errcode='22023';end if;
  if (select count(*) from private.farmi_store_publication)>=500 and not exists(select 1 from private.farmi_store_publication where product_id=p_product_id) then raise exception 'Máximo 500 productos publicados' using errcode='22023';end if;
  insert into private.farmi_store_publication(product_id,approved_by) values(p_product_id,auth.uid()) on conflict(product_id) do update set manually_confirmed=true,approved_at=clock_timestamp(),approved_by=auth.uid() where not farmi_store_publication.manually_confirmed;
 else delete from private.farmi_store_publication where product_id=p_product_id;end if;
 return public.farmi_store_settings();
end $$;
