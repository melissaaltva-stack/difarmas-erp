alter table private.farmi_store_settings add column customer_portal_enabled boolean not null default false;
create table private.farmi_store_customers(
 user_id uuid primary key references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 display_name text not null check(length(display_name) between 2 and 100),
 requested_type text not null check(requested_type in ('Minorista','Mayorista')),
 account_type text not null default 'Minorista' check(account_type in ('Minorista','Mayorista')),
 status text not null default 'Pendiente' check(status in ('Pendiente','Activo','Suspendido')),
 directory_owner uuid references auth.users(id) on delete set null,
 directory_customer_id text check(directory_customer_id ~ '^[0-9]{1,16}$'),
 reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 unique(directory_owner,directory_customer_id)
);
alter table private.farmi_store_customers enable row level security;
revoke all on private.farmi_store_customers from public,anon,authenticated,service_role;
alter table private.farmi_web_requests add column portal_customer_id uuid references private.farmi_store_customers(user_id) on delete set null;
create index farmi_web_portal_customer_idx on private.farmi_web_requests(portal_customer_id,created_at desc) where portal_customer_id is not null;
create function private.farmi_require_portal_identity() returns uuid language plpgsql stable security definer set search_path='' as $$
declare v uuid:=auth.uid();
begin
 if v is null or not exists(select 1 from auth.users u where u.id=v and u.email_confirmed_at is not null and length(coalesce(u.email,''))>0 and u.deleted_at is null and not u.is_anonymous and (u.banned_until is null or u.banned_until<=now()) and not (coalesce(u.raw_app_meta_data,'{}'::jsonb) ?| array['farmi_role','farmi_active'])) then raise exception 'Se requiere una cuenta de cliente con correo verificado, independiente del personal' using errcode='42501';end if;
 if not coalesce((select customer_portal_enabled from private.farmi_store_settings where singleton),false) then raise exception 'Portal de clientes desactivado' using errcode='42501';end if;
 return v;
end $$;
create function public.farmi_portal_register(p_name text,p_type text,p_consent boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare v uuid:=private.farmi_require_portal_identity();n text:=btrim(coalesce(p_name,''));
begin
 if p_consent is distinct from true or length(n) not between 2 and 100 or p_type is null or p_type not in ('Minorista','Mayorista') then raise exception 'Datos inválidos' using errcode='22023';end if;
 insert into private.farmi_store_customers(user_id,display_name,requested_type) values(v,n,p_type) on conflict(user_id) do nothing;
 return (select jsonb_build_object('name',display_name,'requestedType',requested_type,'accountType',account_type,'status',status) from private.farmi_store_customers where user_id=v);
end $$;
create function public.farmi_portal_profile() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v uuid:=private.farmi_require_portal_identity();
begin return (select jsonb_build_object('name',display_name,'requestedType',requested_type,'accountType',account_type,'status',status) from private.farmi_store_customers where user_id=v);end $$;
create function private.farmi_require_active_portal_customer() returns uuid language plpgsql stable security definer set search_path='' as $$
declare v uuid:=private.farmi_require_portal_identity();
begin if not exists(select 1 from private.farmi_store_customers where user_id=v and status='Activo') then raise exception 'Perfil no activo' using errcode='42501';end if;return v;end $$;
create function public.farmi_portal_claim_request(p_key uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare v uuid:=private.farmi_require_active_portal_customer();r private.farmi_web_requests%rowtype;
begin
 if p_key is null then return false;end if;
 select * into r from private.farmi_web_requests where request_key=p_key and created_at>=now()-interval '90 days' for update;
 if not found or (r.portal_customer_id is not null and r.portal_customer_id<>v) then return false;end if;
 update private.farmi_web_requests set portal_customer_id=v where id=r.id;return true;
end $$;
create function public.farmi_portal_history(p_offset integer) returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='5s' as $$
declare v uuid:=private.farmi_require_active_portal_customer();
begin
 if p_offset is null or p_offset not between 0 and 100000 then raise exception 'Página inválida' using errcode='22023';end if;
 return jsonb_build_object('total',(select count(*) from private.farmi_web_requests where portal_customer_id=v),'rows',coalesce((select jsonb_agg(jsonb_build_object('reference',left(r.id::text,8),'createdAt',r.created_at,'status',r.status,'logisticsStatus',r.logistics_status,'fulfillmentMode',r.fulfillment_mode,'updatedAt',r.updated_at) order by r.created_at desc,r.id) from (select id,created_at,status,logistics_status,fulfillment_mode,updated_at from private.farmi_web_requests where portal_customer_id=v order by created_at desc,id limit 20 offset p_offset) r),'[]'::jsonb));
end $$;
create function public.farmi_portal_admin_list(p_offset integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();
 if p_offset is null or p_offset not between 0 and 100000 then raise exception 'Página inválida' using errcode='22023';end if;
 return jsonb_build_object('enabled',(select customer_portal_enabled from private.farmi_store_settings where singleton),'total',(select count(*) from private.farmi_store_customers),'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc,r.user_id) from (select c.user_id,c.display_name,c.requested_type,c.account_type,c.status,c.created_at,c.directory_customer_id,c.directory_owner,u.email from private.farmi_store_customers c join auth.users u on u.id=c.user_id order by c.created_at desc,c.user_id limit 20 offset p_offset) r),'[]'::jsonb));
end $$;
create function public.farmi_portal_admin_review(p_user_id uuid,p_expected text,p_status text,p_type text,p_customer_id text) returns void language plpgsql security definer set search_path='' as $$
declare v uuid:=auth.uid();r private.farmi_store_customers%rowtype;
begin perform private.farmi_require_store_admin();
 if p_status is null or p_status not in ('Activo','Suspendido') or p_type is null or p_type not in ('Minorista','Mayorista') or (p_customer_id is not null and p_customer_id !~ '^[0-9]{1,16}$') then raise exception 'Datos inválidos' using errcode='22023';end if;
 select * into r from private.farmi_store_customers where user_id=p_user_id for update;
 if not found or r.status is distinct from p_expected then raise exception 'El perfil cambió; actualiza la lista' using errcode='40001';end if;
 if r.directory_owner is not null and r.directory_owner<>v then raise exception 'Perfil vinculado al directorio de otra cuenta' using errcode='42501';end if;
 if p_customer_id is not null and not exists(select 1 from public.erp_state e cross join lateral jsonb_array_elements(coalesce(e.state->'customers','[]'::jsonb)) c where e.user_id=v and c->>'id'=p_customer_id and c->>'active'='true') then raise exception 'Cliente activo no encontrado en tu directorio' using errcode='22023';end if;
 update private.farmi_store_customers set status=p_status,account_type=p_type,directory_owner=case when p_customer_id is null then null else v end,directory_customer_id=p_customer_id,updated_at=clock_timestamp(),reviewed_by=v,reviewed_at=clock_timestamp() where user_id=p_user_id;
end $$;
revoke all on function private.farmi_require_portal_identity(),private.farmi_require_active_portal_customer() from public,anon,authenticated,service_role;
revoke all on function public.farmi_portal_register(text,text,boolean),public.farmi_portal_profile(),public.farmi_portal_claim_request(uuid),public.farmi_portal_history(integer),public.farmi_portal_admin_list(integer),public.farmi_portal_admin_review(uuid,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_portal_register(text,text,boolean),public.farmi_portal_profile(),public.farmi_portal_claim_request(uuid),public.farmi_portal_history(integer),public.farmi_portal_admin_list(integer),public.farmi_portal_admin_review(uuid,text,text,text,text) to authenticated;
