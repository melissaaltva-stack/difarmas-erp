alter table private.farmi_web_requests add column draft_prepared_at timestamptz, add column draft_prepared_by uuid, add column draft_customer_id text;
CREATE OR REPLACE FUNCTION public.farmi_web_prepare_draft(p_id uuid, p_customer_id text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.farmi_web_requests%rowtype;
begin
 perform private.farmi_require_store_admin();
 if p_customer_id is null or p_customer_id !~ '^[0-9]{1,16}$' then raise exception 'Cliente inválido' using errcode='22023';end if;
 select * into r from private.farmi_web_requests where id=p_id for update;
 if not found or r.status<>'Atendida' or r.logistics_status not in ('Sin iniciar','Confirmado') then raise exception 'Primero atiende la solicitud y verifica su estado' using errcode='22023';end if;
 if r.draft_prepared_at is not null then raise exception 'Ya se inició la preparación de un pedido; revisa Pedidos e historial antes de repetir' using errcode='22023';end if;
 update private.farmi_web_requests set draft_prepared_at=clock_timestamp(),draft_prepared_by=auth.uid(),draft_customer_id=p_customer_id where id=p_id;
 return 'web-'||p_id::text;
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
 return jsonb_build_object('total',(select count(*) from private.farmi_web_requests where p_status='Todos' or status=p_status or logistics_status=p_status),'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id) from (select id,created_at,customer_name,phone,delivery,items,subtotal,status,updated_at,note,logistics_status,fulfillment_mode,courier,draft_prepared_at,draft_prepared_by,draft_customer_id from private.farmi_web_requests where p_status='Todos' or status=p_status or logistics_status=p_status order by created_at desc,id limit 20 offset p_offset) r),'[]'::jsonb));
end $function$
;
revoke all on function public.farmi_web_prepare_draft(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_prepare_draft(uuid,text) to authenticated;