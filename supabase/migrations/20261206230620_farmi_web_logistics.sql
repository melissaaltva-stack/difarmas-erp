alter table private.farmi_web_requests add column logistics_status text not null default 'Sin iniciar' check(logistics_status in ('Sin iniciar','Confirmado','En preparación','Listo para despacho','En camino','Listo para retiro','Entregado','Cancelado')), add column fulfillment_mode text check(fulfillment_mode in ('Domicilio','Retiro')), add column courier text not null default '' check(length(courier)<=100);
create table private.farmi_web_request_history(id bigint generated always as identity primary key, request_id uuid not null references private.farmi_web_requests(id), recorded_at timestamptz not null default clock_timestamp(), kind text not null check(kind in ('Solicitud','Logística')), previous_status text, next_status text not null, actor uuid, courier text, mode text);
alter table private.farmi_web_request_history enable row level security;
revoke all on private.farmi_web_request_history from public,anon,authenticated,service_role;
create index farmi_web_request_history_idx on private.farmi_web_request_history(request_id,id desc);
CREATE OR REPLACE FUNCTION private.farmi_web_log_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if tg_op='INSERT' then
 insert into private.farmi_web_request_history(request_id,kind,next_status) values(new.id,'Solicitud',new.status);
 else
 if old.status is distinct from new.status then insert into private.farmi_web_request_history(request_id,kind,previous_status,next_status,actor) values(new.id,'Solicitud',old.status,new.status,auth.uid());end if;
 if old.logistics_status is distinct from new.logistics_status then insert into private.farmi_web_request_history(request_id,kind,previous_status,next_status,actor,courier,mode) values(new.id,'Logística',old.logistics_status,new.logistics_status,auth.uid(),new.courier,new.fulfillment_mode);end if;
 end if;
 return new;
end $function$
;
revoke all on function private.farmi_web_log_history() from public,anon,authenticated,service_role;
create trigger farmi_web_history after insert or update on private.farmi_web_requests for each row execute function private.farmi_web_log_history();
CREATE OR REPLACE FUNCTION public.farmi_web_logistics_update(p_id uuid, p_expected text, p_next text, p_mode text, p_courier text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.farmi_web_requests%rowtype; v_mode text;v_courier text;
begin
 perform private.farmi_require_store_admin();
 select * into r from private.farmi_web_requests where id=p_id for update;
 if not found or p_expected is distinct from r.logistics_status then raise exception 'La solicitud cambió; actualiza la bandeja' using errcode='40001';end if;
 if r.status<>'Atendida' then raise exception 'Primero revisa y atiende la solicitud' using errcode='22023';end if;
 if p_next is null or not (
 (r.logistics_status='Sin iniciar' and p_next='Confirmado') or
 (r.logistics_status='Confirmado' and p_next='En preparación') or
 (r.logistics_status='En preparación' and ((r.fulfillment_mode='Domicilio' and p_next='Listo para despacho') or (r.fulfillment_mode='Retiro' and p_next='Listo para retiro'))) or
 (r.logistics_status='Listo para despacho' and p_next='En camino') or
 (r.logistics_status in ('En camino','Listo para retiro') and p_next='Entregado') or
 (r.logistics_status in ('Confirmado','En preparación','Listo para despacho','Listo para retiro','En camino') and p_next='Cancelado')
 ) then raise exception 'Transición logística inválida' using errcode='22023';end if;
 v_mode:=case when r.logistics_status='Sin iniciar' then p_mode else r.fulfillment_mode end;
 if v_mode is null or v_mode not in ('Domicilio','Retiro') then raise exception 'Selecciona modalidad de entrega' using errcode='22023';end if;
 v_courier:=case when p_next='En camino' then btrim(coalesce(p_courier,'')) else r.courier end;
 if length(v_courier)>100 or (p_next='En camino' and length(v_courier)<2) then raise exception 'Asigna un repartidor antes de despachar' using errcode='22023';end if;
 update private.farmi_web_requests set logistics_status=p_next,fulfillment_mode=v_mode,courier=v_courier,updated_at=clock_timestamp(),updated_by=auth.uid() where id=p_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.farmi_web_logistics_history(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin perform private.farmi_require_store_admin();
 return coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from (select id,recorded_at,kind,previous_status,next_status,actor,courier,mode from private.farmi_web_request_history where request_id=p_id order by id desc limit 100) h),'[]'::jsonb);
end $function$
;
CREATE OR REPLACE FUNCTION public.farmi_web_requests_list(p_status text, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin perform private.farmi_require_store_admin();
 if p_status is null or p_status not in ('Todos','Pendiente','En revisión','Atendida','Rechazada','Confirmado','En preparación','Listo para despacho','En camino','Listo para retiro','Entregado','Cancelado') or p_offset is null or p_offset not between 0 and 100000 then raise exception 'Filtro inválido' using errcode='22023';end if;
 return jsonb_build_object('total',(select count(*) from private.farmi_web_requests where p_status='Todos' or status=p_status or logistics_status=p_status),'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id) from (select id,created_at,customer_name,phone,delivery,items,subtotal,status,updated_at,note,logistics_status,fulfillment_mode,courier from private.farmi_web_requests where p_status='Todos' or status=p_status or logistics_status=p_status order by created_at desc,id limit 20 offset p_offset) r),'[]'::jsonb));
end $function$
;
CREATE OR REPLACE FUNCTION public.farmi_web_request_track(p_key uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '3s'
AS $function$
 select jsonb_build_object('reference',left(id::text,8),'status',status,'updatedAt',updated_at,'logisticsStatus',logistics_status,'fulfillmentMode',fulfillment_mode)
 from private.farmi_web_requests where request_key=p_key and created_at>=now()-interval '90 days'
$function$
;
revoke all on function public.farmi_web_logistics_update(uuid,text,text,text,text),public.farmi_web_logistics_history(uuid) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_logistics_update(uuid,text,text,text,text),public.farmi_web_logistics_history(uuid) to authenticated;
