create table private.farmi_web_payment_methods (
 code text primary key check(code in ('transferencia','efectivo_retiro','efectivo_domicilio')),
 enabled boolean not null default false,
 updated_at timestamptz not null default now(),updated_by uuid references auth.users(id) on delete set null
);
insert into private.farmi_web_payment_methods(code) values ('transferencia'),('efectivo_retiro'),('efectivo_domicilio');
alter table private.farmi_web_payment_methods enable row level security;
revoke all on private.farmi_web_payment_methods from public,anon,authenticated,service_role;
create table private.farmi_web_payment_events (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references private.farmi_web_requests(id) on delete restrict,
 created_at timestamptz not null default clock_timestamp(),
 actor uuid references auth.users(id) on delete set null,
 action text not null check(action in ('Confirmado','Revertido')),
 method text not null references private.farmi_web_payment_methods(code),
 amount numeric(12,2) not null check(amount>0 and amount<=1000000),
 external_reference text check(length(external_reference)<=80),
 reason text not null check(length(btrim(reason)) between 5 and 240),
 previous_event uuid references private.farmi_web_payment_events(id) on delete restrict
);
create index farmi_web_payment_events_request_idx on private.farmi_web_payment_events(request_id,created_at desc,id);
create unique index farmi_web_payment_events_previous_unique on private.farmi_web_payment_events(previous_event) where previous_event is not null;
create unique index farmi_web_payment_events_first_unique on private.farmi_web_payment_events(request_id) where previous_event is null;
create unique index farmi_web_payment_transfer_ref_unique on private.farmi_web_payment_events(lower(btrim(external_reference))) where action='Confirmado' and method='transferencia';
alter table private.farmi_web_payment_events enable row level security;
revoke all on private.farmi_web_payment_events from public,anon,authenticated,service_role;
create function public.farmi_web_payment_methods_admin() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();return (select coalesce(jsonb_agg(jsonb_build_object('code',code,'enabled',enabled) order by code),'[]'::jsonb) from private.farmi_web_payment_methods);end $$;
create function public.farmi_web_payment_method_set(p_code text,p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();if p_enabled is null then raise exception 'Estado inválido' using errcode='22023';end if;update private.farmi_web_payment_methods set enabled=p_enabled,updated_at=clock_timestamp(),updated_by=auth.uid() where code=p_code;if not found then raise exception 'Método inválido' using errcode='22023';end if;return public.farmi_web_payment_methods_admin();end $$;
create function public.farmi_web_payment_methods_public() returns jsonb language sql stable security definer set search_path='' as $$
select coalesce(jsonb_agg(code order by code),'[]'::jsonb) from private.farmi_web_payment_methods where enabled and (select enabled from private.farmi_store_settings where singleton)
$$;
create function public.farmi_web_payments_list(p_offset integer) returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='5s' as $$
begin perform private.farmi_require_store_admin();if p_offset is null or p_offset not between 0 and 100000 then raise exception 'Paginación inválida' using errcode='22023';end if;
return jsonb_build_object('total',(select count(*) from private.farmi_web_requests w where w.status='Atendida' or exists(select 1 from private.farmi_web_payment_events e where e.request_id=w.id)),
'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id) from (select w.id,w.created_at,w.status,w.logistics_status,w.fulfillment_mode,w.delivery,w.subtotal,w.delivery_fee,w.erp_invoice_number,e.id event_id,e.action payment_status,e.method,e.amount,e.external_reference,e.created_at event_at from private.farmi_web_requests w left join lateral(select * from private.farmi_web_payment_events e where e.request_id=w.id order by e.created_at desc,e.id desc limit 1) e on true where w.status='Atendida' or e.id is not null order by w.created_at desc,w.id limit 25 offset p_offset) r),'[]'::jsonb));end $$;
create function public.farmi_web_payment_history(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();return coalesce((select jsonb_agg(jsonb_build_object('id',id,'action',action,'method',method,'amount',amount,'reference',external_reference,'reason',reason,'createdAt',created_at) order by created_at desc,id desc) from (select * from private.farmi_web_payment_events where request_id=p_id order by created_at desc,id desc limit 100) e),'[]'::jsonb);end $$;
create function public.farmi_web_payment_record(p_id uuid,p_expected uuid,p_action text,p_method text,p_amount numeric,p_reference text,p_reason text) returns uuid language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
declare w private.farmi_web_requests%rowtype;e private.farmi_web_payment_events%rowtype;m private.farmi_web_payment_methods%rowtype;v_id uuid;v_ref text:=nullif(btrim(coalesce(p_reference,'')),'');v_reason text:=btrim(coalesce(p_reason,''));
begin
perform private.farmi_require_store_admin();
if p_action is null or p_action not in ('Confirmado','Revertido') or length(v_reason) not between 5 and 240 or length(coalesce(v_ref,''))>80 then raise exception 'Datos de registro inválidos' using errcode='22023';end if;
select * into w from private.farmi_web_requests where id=p_id for update;if not found then raise exception 'Solicitud no encontrada' using errcode='22023';end if;
select * into e from private.farmi_web_payment_events where request_id=p_id order by created_at desc,id desc limit 1;
if e.id is distinct from p_expected then raise exception 'Registro cambió; actualiza la lista' using errcode='40001';end if;
if p_action='Confirmado' then
 if e.action='Confirmado' or w.status<>'Atendida' or w.logistics_status='Cancelado' then raise exception 'Solicitud no disponible para confirmación' using errcode='22023';end if;
 select * into m from private.farmi_web_payment_methods where code=p_method and enabled for share;if not found then raise exception 'Método no habilitado' using errcode='22023';end if;
 if p_amount is null or p_amount<=0 or p_amount>1000000 or p_amount<>round(p_amount,2) then raise exception 'Importe inválido' using errcode='22023';end if;
 if p_method='transferencia' and (v_ref is null or length(v_ref)<3) then raise exception 'Referencia de transferencia obligatoria' using errcode='22023';end if;
 if p_method='efectivo_retiro' and w.fulfillment_mode is distinct from 'Retiro' or p_method='efectivo_domicilio' and w.fulfillment_mode is distinct from 'Domicilio' then raise exception 'Modalidad logística no coincide' using errcode='22023';end if;
 insert into private.farmi_web_payment_events(request_id,actor,action,method,amount,external_reference,reason,previous_event) values(p_id,auth.uid(),p_action,p_method,p_amount,v_ref,v_reason,e.id) returning id into v_id;
else
 if e.action is distinct from 'Confirmado' then raise exception 'No hay confirmación vigente' using errcode='22023';end if;
 insert into private.farmi_web_payment_events(request_id,actor,action,method,amount,external_reference,reason,previous_event) values(p_id,auth.uid(),p_action,e.method,e.amount,e.external_reference,v_reason,e.id) returning id into v_id;
end if;
return v_id;end $$;
revoke all on function public.farmi_web_payment_methods_admin(),public.farmi_web_payment_method_set(text,boolean),public.farmi_web_payment_methods_public(),public.farmi_web_payments_list(integer),public.farmi_web_payment_history(uuid),public.farmi_web_payment_record(uuid,uuid,text,text,numeric,text,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_payment_methods_admin(),public.farmi_web_payment_method_set(text,boolean),public.farmi_web_payments_list(integer),public.farmi_web_payment_history(uuid),public.farmi_web_payment_record(uuid,uuid,text,text,numeric,text,text) to authenticated;
grant execute on function public.farmi_web_payment_methods_public() to anon,authenticated;