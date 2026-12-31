alter table private.farmi_store_settings add column requests_enabled boolean not null default false;
create function public.farmi_web_intake_settings() returns boolean language plpgsql stable security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();return (select requests_enabled from private.farmi_store_settings where singleton);end $$;
create function public.farmi_web_intake_set(p_enabled boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();if p_enabled is null then raise exception 'Estado inválido' using errcode='22023';end if;perform pg_advisory_xact_lock(823041,3);update private.farmi_store_settings set requests_enabled=p_enabled where singleton;return p_enabled;end $$;
CREATE OR REPLACE FUNCTION public.farmi_web_request_submit(p_key uuid, p_name text, p_phone text, p_delivery text, p_items jsonb, p_consent boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '5s'
AS $function$
declare v_phone text; v_name text; v_existing private.farmi_web_requests%rowtype; v_catalog jsonb; v_item jsonb; v_product jsonb; v_lines jsonb:='[]'; v_seen text[]:='{}'; v_qty integer; v_id text; v_total numeric:=0; v_units integer:=0; v_new uuid;
begin
 v_name:=btrim(coalesce(p_name,''));v_phone:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
 if length(v_phone)=11 and left(v_phone,3)='504' then v_phone:=right(v_phone,8);end if;
 if p_consent is distinct from true or p_key is null or length(v_name) not between 2 and 100 or length(coalesce(p_phone,''))>25 or v_phone !~ '^[0-9]{8}$' or p_delivery is null or p_delivery not in ('Consultar entrega o retiro','Consultar entrega a domicilio','Consultar retiro en farmacia') or jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Datos de solicitud inválidos' using errcode='22023';end if;
 if jsonb_array_length(p_items) not between 1 and 20 or pg_column_size(p_items)>12000 then raise exception 'Máximo 20 productos por solicitud' using errcode='22023';end if;
 perform pg_advisory_xact_lock(823041,3);
 select * into v_existing from private.farmi_web_requests where request_key=p_key;
 if found then
  if v_existing.phone<>v_phone or v_existing.customer_name<>v_name or v_existing.delivery<>p_delivery or (select jsonb_agg(jsonb_build_object('id',x->>'id','qty',x->'qty') order by x->>'id') from jsonb_array_elements(v_existing.items) x) is distinct from (select jsonb_agg(jsonb_build_object('id',x->>'id','qty',x->'qty') order by x->>'id') from jsonb_array_elements(p_items) x) then raise exception 'Solicitud ya utilizada' using errcode='22023';end if;
  return jsonb_build_object('reference',v_existing.id);
 end if;
 if not (select requests_enabled from private.farmi_store_settings where singleton) then raise exception 'Recepción de solicitudes pausada; contacta por WhatsApp' using errcode='22023';end if;
 if (select count(*) from private.farmi_web_requests where created_at>now()-interval '1 hour')>=30 or (select count(*) from private.farmi_web_requests where phone=v_phone and created_at>now()-interval '1 hour')>=3 then raise exception 'Límite temporal de solicitudes; contacta por WhatsApp' using errcode='54000';end if;
 if (select count(*) from private.farmi_web_requests where status in ('Pendiente','En revisión'))>=300 then raise exception 'Bandeja llena; contacta por WhatsApp' using errcode='54000';end if;
 v_catalog:=public.farmi_public_store_catalog();
 if (v_catalog->>'enabled') is distinct from 'true' then raise exception 'Catálogo desactivado' using errcode='22023';end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_id:=v_item->>'id';
  if v_id is null or v_id !~ '^[0-9]{1,16}$' or v_id=any(v_seen) or jsonb_typeof(v_item->'qty') is distinct from 'number' or (v_item->>'qty') !~ '^[0-9]{1,3}$' then raise exception 'Producto o cantidad inválida' using errcode='22023';end if;
  v_qty:=(v_item->>'qty')::integer;v_units:=v_units+v_qty;
  if v_qty not between 1 and 99 or v_units>200 then raise exception 'Cantidad máxima excedida' using errcode='22023';end if;
  v_seen:=array_append(v_seen,v_id);
  select x into v_product from jsonb_array_elements(v_catalog->'products') x where x->>'id'=v_id and x->>'available'='true';
  if not found then raise exception 'Producto no disponible; actualiza el catálogo' using errcode='22023';end if;
  v_total:=v_total+coalesce((v_product->>'price')::numeric,0)*v_qty;
  v_lines:=v_lines||jsonb_build_array(jsonb_build_object('id',v_id,'name',v_product->>'name','presentation',v_product->>'description','qty',v_qty,'price',v_product->'price'));
 end loop;
 insert into private.farmi_web_requests(request_key,customer_name,phone,delivery,items,subtotal) values(p_key,v_name,v_phone,p_delivery,v_lines,v_total) returning id into v_new;
 return jsonb_build_object('reference',v_new);
end $function$
;
-- A random UUID capability, never a phone number or short order number. No customer data or administrative notes.
create function public.farmi_web_request_track(p_key uuid) returns jsonb language sql stable security definer set search_path='' set statement_timeout='3s' as $$
 select jsonb_build_object('reference',left(id::text,8),'status',status,'updatedAt',updated_at)
 from private.farmi_web_requests where request_key=p_key and created_at>=now()-interval '90 days'
$$;
revoke all on function public.farmi_web_intake_settings(),public.farmi_web_intake_set(boolean),public.farmi_web_request_track(uuid) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_intake_settings(),public.farmi_web_intake_set(boolean) to authenticated;
grant execute on function public.farmi_web_request_track(uuid) to anon,authenticated;
