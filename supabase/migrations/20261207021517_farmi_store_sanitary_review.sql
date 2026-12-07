create table private.farmi_store_sanitary_reviews(
 product_id text primary key check(product_id ~ '^[0-9]{1,16}$'),
 decision text not null check(decision in ('Venta libre revisada','Producto no medicinal revisado','Restringido / no publicar','Pendiente de revisión')),
 evidence text not null check(length(btrim(evidence)) between 10 and 300),
 valid_until date,
 version text not null,
 reviewed_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id) on delete set null
);
alter table private.farmi_store_sanitary_reviews enable row level security;
revoke all on private.farmi_store_sanitary_reviews from public,anon,authenticated,service_role;
create table private.farmi_store_sanitary_history(
 id uuid primary key default gen_random_uuid(), product_id text not null, decision text not null, evidence text not null, valid_until date, version text not null, reviewed_at timestamptz not null, reviewed_by uuid references auth.users(id) on delete set null
);
alter table private.farmi_store_sanitary_history enable row level security;
revoke all on private.farmi_store_sanitary_history from public,anon,authenticated,service_role;
create index farmi_store_sanitary_history_product_idx on private.farmi_store_sanitary_history(product_id,reviewed_at desc);
create function private.farmi_store_sanitary_version(p jsonb) returns text language sql immutable set search_path='' as $$
 select md5(jsonb_build_array(p->'id',p->'name',p->'code',p->'category',p->'presentation',p->'laboratory',p->'itemType',p->'activeIngredients',p->'activeIngredientDetails',p->'unitPresentations',md5(coalesce(p->>'imageUrl','')))::text)
$$;
revoke all on function private.farmi_store_sanitary_version(jsonb) from public,anon,authenticated,service_role;
create function public.farmi_store_sanitary_review(p_product_id text,p_decision text,p_evidence text,p_valid_until date,p_expected timestamptz) returns jsonb language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
declare p jsonb;r private.farmi_store_sanitary_reviews%rowtype;v_today date:=(now() at time zone 'America/Tegucigalpa')::date;
begin perform private.farmi_require_store_admin();
 if p_product_id is null or p_product_id !~ '^[0-9]{1,16}$' or p_decision is null or p_decision not in ('Venta libre revisada','Producto no medicinal revisado','Restringido / no publicar','Pendiente de revisión') or length(btrim(coalesce(p_evidence,''))) not between 10 and 300 then raise exception 'Revisión inválida: indica una referencia verificable' using errcode='22023';end if;
 if p_decision in ('Venta libre revisada','Producto no medicinal revisado') and (p_valid_until is null or p_valid_until<v_today or p_valid_until>v_today+365) then raise exception 'Indica fecha de revisión vigente, máximo 365 días' using errcode='22023';end if;
 if p_decision in ('Restringido / no publicar','Pendiente de revisión') then p_valid_until:=null;end if;
 perform pg_advisory_xact_lock(823041,2);
 select x into p from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') x where i.singleton and x->>'id'=p_product_id and coalesce(x->>'archivedAt','')='' and coalesce(x->>'itemType','Producto')<>'Servicio';
 if p is null then raise exception 'Producto no disponible' using errcode='22023';end if;
 select * into r from private.farmi_store_sanitary_reviews where product_id=p_product_id;
 if r.reviewed_at is distinct from p_expected then raise exception 'La revisión cambió; actualiza antes de guardar' using errcode='40001';end if;
 insert into private.farmi_store_sanitary_reviews(product_id,decision,evidence,valid_until,version,reviewed_at,reviewed_by) values(p_product_id,p_decision,btrim(p_evidence),p_valid_until,private.farmi_store_sanitary_version(p),clock_timestamp(),auth.uid()) on conflict(product_id) do update set decision=excluded.decision,evidence=excluded.evidence,valid_until=excluded.valid_until,version=excluded.version,reviewed_at=excluded.reviewed_at,reviewed_by=excluded.reviewed_by returning * into r;
 insert into private.farmi_store_sanitary_history(product_id,decision,evidence,valid_until,version,reviewed_at,reviewed_by) values(r.product_id,r.decision,r.evidence,r.valid_until,r.version,r.reviewed_at,r.reviewed_by);
 return public.farmi_store_settings();
end $$;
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
 where i.singleton and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio' and exists(select 1 from private.farmi_store_sanitary_reviews r where r.product_id=p->>'id' and r.decision in ('Venta libre revisada','Producto no medicinal revisado') and r.version=private.farmi_store_sanitary_version(p) and r.valid_until >= (now() at time zone 'America/Tegucigalpa')::date)
 ),'[]'::jsonb) end)
 from private.farmi_store_settings s where s.singleton
$function$;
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
 and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio' and exists(select 1 from private.farmi_store_sanitary_reviews r where r.product_id=p->>'id' and r.decision in ('Venta libre revisada','Producto no medicinal revisado') and r.version=private.farmi_store_sanitary_version(p) and r.valid_until >= (now() at time zone 'America/Tegucigalpa')::date)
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
 return jsonb_build_object('enabled',(select enabled from private.farmi_store_settings where singleton),'wholesaleEnabled',(select wholesale_enabled from private.farmi_store_settings where singleton),'wholesaleRules',(select coalesce(jsonb_object_agg(product_id,wholesale_min_qty),'{}'::jsonb) from private.farmi_store_publication where wholesale_min_qty is not null),'promotionsEnabled',(select promotions_enabled from private.farmi_store_settings where singleton),'promotionIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]'::jsonb) from private.farmi_store_publication where promotion_version is not null),'sanitaryReviews',(select coalesce(jsonb_object_agg(r.product_id,jsonb_build_object('decision',r.decision,'evidence',r.evidence,'validUntil',r.valid_until,'reviewedAt',r.reviewed_at,'eligible',coalesce(r.decision in ('Venta libre revisada','Producto no medicinal revisado') and r.valid_until >= (now() at time zone 'America/Tegucigalpa')::date and r.version=private.farmi_store_sanitary_version(p),false))),'{}'::jsonb) from private.farmi_store_sanitary_reviews r join private.farmi_shared_inventory i on i.singleton cross join lateral jsonb_array_elements(i.state->'products') p where p->>'id'=r.product_id and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'),'approvedIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]') from private.farmi_store_publication));
end $function$;
revoke all on function public.farmi_store_sanitary_review(text,text,text,date,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.farmi_store_sanitary_review(text,text,text,date,timestamptz) to authenticated;