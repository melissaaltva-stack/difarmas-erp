create table private.farmi_delivery_zones(
 id uuid primary key default gen_random_uuid(),name text not null check(length(btrim(name)) between 2 and 100),fee numeric(12,2) not null check(fee between 0 and 100000),free_from numeric(12,2) check(free_from>0 and free_from<=1000000),active boolean not null default false,updated_at timestamptz not null default now(),updated_by uuid references auth.users(id) on delete set null
);
create unique index farmi_delivery_zone_name_unique on private.farmi_delivery_zones(lower(btrim(name)));
alter table private.farmi_delivery_zones enable row level security;
revoke all on private.farmi_delivery_zones from public,anon,authenticated,service_role;
alter table private.farmi_web_requests add column delivery_zone_id uuid references private.farmi_delivery_zones(id) on delete restrict,add column delivery_zone_name text,add column delivery_fee numeric(12,2) check(delivery_fee>=0),add column delivery_quote_set boolean not null default false;
create function public.farmi_delivery_zones_admin() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();return coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'fee',fee,'freeFrom',free_from,'active',active,'version',updated_at) order by name,id) from private.farmi_delivery_zones),'[]'::jsonb);end $$;
create function public.farmi_delivery_zone_save(p_id uuid,p_name text,p_fee numeric,p_free_from numeric,p_active boolean,p_expected timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare n text:=btrim(coalesce(p_name,''));
begin perform private.farmi_require_store_admin();if length(n) not between 2 and 100 or p_fee is null or p_fee not between 0 and 100000 or p_fee<>round(p_fee,2) or (p_free_from is not null and (p_free_from<=0 or p_free_from>1000000 or p_free_from<>round(p_free_from,2))) or p_active is null then raise exception 'Tarifa o zona inválida' using errcode='22023';end if;
perform pg_advisory_xact_lock(823041,3);
if p_id is null then if (select count(*) from private.farmi_delivery_zones)>=100 then raise exception 'Máximo 100 zonas' using errcode='22023';end if;insert into private.farmi_delivery_zones(name,fee,free_from,active,updated_by) values(n,p_fee,p_free_from,p_active,auth.uid());
else update private.farmi_delivery_zones set name=n,fee=p_fee,free_from=p_free_from,active=p_active,updated_at=clock_timestamp(),updated_by=auth.uid() where id=p_id and updated_at=p_expected;if not found then raise exception 'La zona cambió; actualiza la lista' using errcode='40001';end if;end if;
return public.farmi_delivery_zones_admin();end $$;
create function public.farmi_public_delivery_zones() returns jsonb language sql stable security definer set search_path='' as $$
select coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'fee',fee,'freeFrom',free_from) order by name,id) from private.farmi_delivery_zones where active and (select enabled from private.farmi_store_settings where singleton)),'[]'::jsonb)
$$;
create function public.farmi_web_request_submit_delivery(p_key uuid,p_name text,p_phone text,p_delivery text,p_items jsonb,p_consent boolean,p_zone_id uuid) returns jsonb language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
declare r private.farmi_web_requests%rowtype;z private.farmi_delivery_zones%rowtype;v jsonb;f numeric;rid uuid;
begin
 if p_zone_id is not null and p_delivery is distinct from 'Consultar entrega a domicilio' then raise exception 'La zona solo corresponde a domicilio' using errcode='22023';end if;
 perform pg_advisory_xact_lock(823041,3);
 select * into r from private.farmi_web_requests where request_key=p_key;
 if found then
  if not r.delivery_quote_set or r.delivery_zone_id is distinct from p_zone_id then raise exception 'Solicitud ya utilizada con otras condiciones de entrega' using errcode='22023';end if;
  v:=public.farmi_web_request_submit(p_key,p_name,p_phone,p_delivery,p_items,p_consent);
  return v||jsonb_build_object('deliveryFee',r.delivery_fee);
 end if;
 if p_zone_id is not null then select * into z from private.farmi_delivery_zones where id=p_zone_id and active;if not found then raise exception 'Zona de entrega no disponible' using errcode='22023';end if;end if;
 v:=public.farmi_web_request_submit(p_key,p_name,p_phone,p_delivery,p_items,p_consent);rid:=(v->>'reference')::uuid;
 select * into r from private.farmi_web_requests where id=rid;
 if p_delivery='Consultar retiro en farmacia' then f:=0;
 elsif p_zone_id is not null then
  f:=case when z.free_from is not null and r.subtotal>=z.free_from and not exists(select 1 from jsonb_array_elements(r.items) x where x->'price' is null or x->'price'='null'::jsonb) then 0 else z.fee end;
 end if;
 update private.farmi_web_requests set delivery_zone_id=p_zone_id,delivery_zone_name=z.name,delivery_fee=f,delivery_quote_set=true where id=rid;
 return v||jsonb_build_object('deliveryFee',f);
end $$;
CREATE OR REPLACE FUNCTION public.farmi_web_requests_list(p_status text, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin perform private.farmi_require_store_admin();
 if p_status is null or p_status not in ('Todos','Pendiente','En revisión','Atendida','Rechazada','Confirmado','En preparación','Listo para despacho','En camino','Listo para retiro','Entregado','Cancelado') or p_offset is null or p_offset not between 0 and 100000 then raise exception 'Filtro inválido' using errcode='22023';end if;
 return jsonb_build_object('total',(select count(*) from private.farmi_web_requests where p_status='Todos' or status=p_status or logistics_status=p_status),'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id) from (select id,created_at,customer_name,phone,delivery,items,subtotal,status,updated_at,note,logistics_status,fulfillment_mode,courier,draft_prepared_at,draft_prepared_by,draft_customer_id,delivery_zone_name,delivery_fee,delivery_quote_set from private.farmi_web_requests where p_status='Todos' or status=p_status or logistics_status=p_status order by created_at desc,id limit 20 offset p_offset) r),'[]'::jsonb));
end $function$
;
revoke all on function public.farmi_delivery_zones_admin(),public.farmi_delivery_zone_save(uuid,text,numeric,numeric,boolean,timestamptz),public.farmi_public_delivery_zones(),public.farmi_web_request_submit_delivery(uuid,text,text,text,jsonb,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.farmi_delivery_zones_admin(),public.farmi_delivery_zone_save(uuid,text,numeric,numeric,boolean,timestamptz) to authenticated;
grant execute on function public.farmi_public_delivery_zones(),public.farmi_web_request_submit_delivery(uuid,text,text,text,jsonb,boolean,uuid) to anon,authenticated;