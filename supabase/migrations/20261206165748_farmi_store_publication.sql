create table private.farmi_store_publication (
 product_id text primary key,
 approved_at timestamptz not null default clock_timestamp(),
 approved_by uuid not null
);
alter table private.farmi_store_publication enable row level security;
revoke all on private.farmi_store_publication from public,anon,authenticated,service_role;
create table private.farmi_store_settings (singleton boolean primary key default true check(singleton), enabled boolean not null default false);
alter table private.farmi_store_settings enable row level security;
revoke all on private.farmi_store_settings from public,anon,authenticated,service_role;
insert into private.farmi_store_settings(singleton,enabled) values(true,false);
create function private.farmi_require_store_admin() returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Se requiere administrador activo' using errcode='42501';end if;
end $$;
revoke all on function private.farmi_require_store_admin() from public,anon,authenticated,service_role;
create function public.farmi_store_settings() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.farmi_require_store_admin();
 return jsonb_build_object('enabled',(select enabled from private.farmi_store_settings where singleton),'approvedIds',(select coalesce(jsonb_agg(product_id order by product_id),'[]') from private.farmi_store_publication));
end $$;
create function public.farmi_store_set_enabled(p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.farmi_require_store_admin();
 if p_enabled is null then raise exception 'Estado inválido' using errcode='22023';end if;
 update private.farmi_store_settings set enabled=p_enabled where singleton;
 return public.farmi_store_settings();
end $$;
create function public.farmi_store_set_product(p_product_id text,p_approved boolean) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.farmi_require_store_admin();
 if p_product_id is null or p_product_id !~ '^[0-9]{1,16}$' or p_approved is null then raise exception 'Producto inválido' using errcode='22023';end if;
 perform pg_advisory_xact_lock(823041,2);
 if p_approved then
  if not exists(select 1 from private.farmi_shared_inventory s cross join lateral jsonb_array_elements(s.state->'products') p where s.singleton and p->>'id'=p_product_id and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio') then raise exception 'Producto no disponible' using errcode='22023';end if;
  if (select count(*) from private.farmi_store_publication)>=500 and not exists(select 1 from private.farmi_store_publication where product_id=p_product_id) then raise exception 'Máximo 500 productos publicados' using errcode='22023';end if;
  insert into private.farmi_store_publication(product_id,approved_by) values(p_product_id,auth.uid()) on conflict(product_id) do nothing;
 else delete from private.farmi_store_publication where product_id=p_product_id;end if;
 return public.farmi_store_settings();
end $$;
-- Public feed: explicit product approval, no supplier, cost, wholesale prices,
-- exact stock, internal notes, customer data or authentication metadata.
create function public.farmi_public_store_catalog() returns jsonb language sql stable security definer set search_path='' set statement_timeout='5s' as $$
 select jsonb_build_object('enabled',s.enabled,'products',case when not s.enabled then '[]'::jsonb else coalesce((
 select jsonb_agg(jsonb_build_object('id',p->>'id','name',left(p->>'name',180),'category',left(coalesce(p->>'category','Otros'),100),'description',left(coalesce(p->>'presentation',''),180),'price',case when jsonb_typeof(p->'retail')='number' and (p->>'retail')::numeric>0 then round((p->>'retail')::numeric,2) else null end,'available',case when jsonb_typeof(p->'stock')='number' then (p->>'stock')::numeric>0 else false end) order by p->>'name',p->>'id')
 from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p join private.farmi_store_publication a on a.product_id=p->>'id'
 where i.singleton and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','Producto')<>'Servicio'
 ),'[]'::jsonb) end)
 from private.farmi_store_settings s where s.singleton
$$;
revoke all on function public.farmi_store_settings(),public.farmi_store_set_enabled(boolean),public.farmi_store_set_product(text,boolean),public.farmi_public_store_catalog() from public,anon,authenticated,service_role;
grant execute on function public.farmi_store_settings(),public.farmi_store_set_enabled(boolean),public.farmi_store_set_product(text,boolean) to authenticated;
grant execute on function public.farmi_public_store_catalog() to anon,authenticated;

