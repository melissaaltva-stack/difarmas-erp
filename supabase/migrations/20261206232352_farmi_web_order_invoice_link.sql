alter table private.farmi_web_requests add column erp_order_id text,add column erp_order_number text,add column erp_order_state text,add column erp_invoice_id text,add column erp_invoice_number text;
CREATE OR REPLACE FUNCTION private.farmi_link_web_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o jsonb;prior jsonb;r private.farmi_web_requests%rowtype;v_id uuid;v_invoice jsonb;
begin
 if tg_op='UPDATE' and new.state->'orders' is not distinct from old.state->'orders' and new.state->'sales' is not distinct from old.state->'sales' then return new;end if;
 -- Preserve the origin of previously linked orders, including when a draft is edited.
 if tg_op='UPDATE' then
 for prior in select x from jsonb_array_elements(coalesce(old.state->'orders','[]'::jsonb)) x where x ? 'webRequestId' loop
  select x into o from jsonb_array_elements(coalesce(new.state->'orders','[]'::jsonb)) x where x->>'id'=prior->>'id';
  if found and o->>'webRequestId' is distinct from prior->>'webRequestId' then raise exception 'No se puede cambiar el origen web de un pedido' using errcode='22023';end if;
  if not found then update private.farmi_web_requests set erp_order_state='Eliminado' where id=(prior->>'webRequestId')::uuid and draft_prepared_by=new.user_id and erp_order_id=prior->>'id';end if;
 end loop;
 end if;
 for o in select x from jsonb_array_elements(coalesce(new.state->'orders','[]'::jsonb)) x where x ? 'webRequestId' loop
  if coalesce(o->>'webRequestId','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' or coalesce(o->>'id','') !~ '^[0-9]{1,16}$' or coalesce(o->>'number','') !~ '^PED-[0-9]{6}$' or coalesce(o->>'status','') not in ('Pendiente','Facturado') then raise exception 'Origen de pedido web inválido' using errcode='22023';end if;
  v_id:=(o->>'webRequestId')::uuid;
  select * into r from private.farmi_web_requests where id=v_id for update;
  if not found or r.draft_prepared_by is distinct from new.user_id or r.draft_prepared_at is null or r.status<>'Atendida' then raise exception 'Solicitud web no preparada por esta cuenta' using errcode='22023';end if;
  if r.erp_order_id is null then
   perform private.farmi_require_store_admin();
   if r.logistics_status='Cancelado' or o->>'status'<>'Pendiente' then raise exception 'Solicitud web no disponible para pedido' using errcode='22023';end if;
  elsif r.erp_order_id is distinct from o->>'id' or r.erp_order_number is distinct from o->>'number' or r.erp_order_state='Eliminado' then raise exception 'La solicitud web ya tiene un pedido registrado' using errcode='23505';end if;
  if (select count(*) from jsonb_array_elements(new.state->'orders') x where x->>'webRequestId'=v_id::text)>1 then raise exception 'Pedido web duplicado' using errcode='23505';end if;
  if o->>'status'='Facturado' then
   select x into v_invoice from jsonb_array_elements(coalesce(new.state->'sales','[]'::jsonb)) x where x->>'id'=o->>'invoiceId';
   if not found or nullif(v_invoice->>'invoiceNumber','') is null then raise exception 'Factura del pedido web no registrada' using errcode='22023';end if;
   if r.erp_invoice_id is not null and r.erp_invoice_id is distinct from o->>'invoiceId' then raise exception 'No se puede reemplazar la factura vinculada' using errcode='22023';end if;
  else
   if r.erp_invoice_id is not null then raise exception 'No se puede revertir el vínculo de facturación' using errcode='22023';end if;
   v_invoice:=null;
  end if;
  update private.farmi_web_requests set erp_order_id=o->>'id',erp_order_number=o->>'number',erp_order_state=o->>'status',erp_invoice_id=o->>'invoiceId',erp_invoice_number=v_invoice->>'invoiceNumber' where id=v_id and (erp_order_id,erp_order_number,erp_order_state,erp_invoice_id,erp_invoice_number) is distinct from (o->>'id',o->>'number',o->>'status',o->>'invoiceId',v_invoice->>'invoiceNumber');
 end loop;
 return new;
end $function$
;
revoke all on function private.farmi_link_web_order() from public,anon,authenticated,service_role;
create trigger farmi_link_web_order after insert or update of state on public.erp_state for each row execute function private.farmi_link_web_order();
CREATE OR REPLACE FUNCTION public.farmi_web_order_link(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin perform private.farmi_require_store_admin();
 return (select jsonb_build_object('number',erp_order_number,'status',erp_order_state,'invoiceNumber',erp_invoice_number) from private.farmi_web_requests where id=p_id);
end $function$
;
revoke all on function public.farmi_web_order_link(uuid) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_order_link(uuid) to authenticated;