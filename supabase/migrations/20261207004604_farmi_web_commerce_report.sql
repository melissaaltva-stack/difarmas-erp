create function public.farmi_web_commerce_report(p_from date,p_to date,p_status text,p_logistics text,p_customer text,p_product text) returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='5s' as $$
declare v_rows jsonb;v_count integer;v_customer text:=btrim(coalesce(p_customer,''));v_product text:=btrim(coalesce(p_product,''));
begin
 perform private.farmi_require_store_admin();
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>92 or length(v_customer)>100 or length(v_product)>180 or p_status is null or p_status not in ('Todos','Pendiente','En revisión','Atendida','Rechazada') or p_logistics is null or p_logistics not in ('Todos','Sin iniciar','Confirmado','En preparación','Listo para despacho','En camino','Listo para retiro','Entregado','Cancelado') then raise exception 'Filtros inválidos; máximo 93 días por consulta' using errcode='22023';end if;
 select count(*),coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc,r.reference),'[]'::jsonb) into v_count,v_rows from (
 select left(w.id::text,8) reference,w.created_at,w.customer_name,w.status,w.logistics_status,w.delivery,w.delivery_zone_name,w.subtotal,w.delivery_fee,w.delivery_quote_set,w.erp_order_number,w.erp_invoice_number,
 coalesce((select sum((x->>'qty')::integer) from jsonb_array_elements(w.items) x where x->'price' is null or x->'price'='null'::jsonb),0) unpriced_units,
 (select coalesce(string_agg(left(x->>'name',180)||' × '||(x->>'qty'),'; ' order by x->>'name'),'') from jsonb_array_elements(w.items) x) products
 from private.farmi_web_requests w
 where w.created_at >= (p_from::timestamp at time zone 'America/Tegucigalpa') and w.created_at < ((p_to+1)::timestamp at time zone 'America/Tegucigalpa')
 and (p_status='Todos' or w.status=p_status) and (p_logistics='Todos' or w.logistics_status=p_logistics)
 and (v_customer='' or strpos(lower(w.customer_name),lower(v_customer))>0)
 and (v_product='' or exists(select 1 from jsonb_array_elements(w.items) x where strpos(lower(coalesce(x->>'name','')),lower(v_product))>0))
 order by w.created_at desc,w.id limit 1001
 ) r;
 if v_count>1000 then raise exception 'Más de 1000 solicitudes: reduce el período o los filtros para exportar sin omisiones' using errcode='54000';end if;
 return jsonb_build_object('from',p_from,'to',p_to,'rows',v_rows,'count',v_count);
end $$;
revoke all on function public.farmi_web_commerce_report(date,date,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_commerce_report(date,date,text,text,text,text) to authenticated;