create table private.farmi_web_requests(id uuid primary key default gen_random_uuid(),request_key uuid unique not null,created_at timestamptz not null default now(),customer_name text not null,phone text not null,delivery text not null,items jsonb not null,subtotal numeric(16,2) not null,status text not null default 'Pendiente' check(status in ('Pendiente','En revisión','Atendida','Rechazada')),updated_at timestamptz not null default now(),updated_by uuid,note text not null default '');
alter table private.farmi_web_requests enable row level security;
revoke all on private.farmi_web_requests from public,anon,authenticated,service_role;
create index farmi_web_requests_created_idx on private.farmi_web_requests(created_at desc);
create index farmi_web_requests_phone_idx on private.farmi_web_requests(phone,created_at desc);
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
CREATE OR REPLACE FUNCTION public.farmi_web_requests_list(p_status text, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.farmi_require_store_admin();
 if p_status is null or p_status not in ('Todos','Pendiente','En revisión','Atendida','Rechazada') or p_offset is null or p_offset not between 0 and 100000 then raise exception 'Filtro inválido' using errcode='22023';end if;
 return jsonb_build_object('total',(select count(*) from private.farmi_web_requests where p_status='Todos' or status=p_status),'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id) from (select id,created_at,customer_name,phone,delivery,items,subtotal,status,updated_at,note from private.farmi_web_requests where p_status='Todos' or status=p_status order by created_at desc,id limit 20 offset p_offset) r),'[]'::jsonb));
end $function$
;
CREATE OR REPLACE FUNCTION public.farmi_web_request_update(p_id uuid, p_expected text, p_status text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.farmi_require_store_admin();
 if p_expected is null or p_expected not in ('Pendiente','En revisión') or p_status is null or p_status not in ('En revisión','Atendida','Rechazada') or length(coalesce(p_note,''))>400 then raise exception 'Estado inválido' using errcode='22023';end if;
 update private.farmi_web_requests set status=p_status,note=btrim(coalesce(p_note,'')),updated_at=now(),updated_by=auth.uid() where id=p_id and status=p_expected;
 if not found then raise exception 'La solicitud cambió; actualiza la bandeja' using errcode='40001';end if;
end $function$
;
revoke all on function public.farmi_web_request_submit(uuid,text,text,text,jsonb,boolean),public.farmi_web_requests_list(text,integer),public.farmi_web_request_update(uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_request_submit(uuid,text,text,text,jsonb,boolean) to anon,authenticated;
grant execute on function public.farmi_web_requests_list(text,integer),public.farmi_web_request_update(uuid,text,text,text) to authenticated;
