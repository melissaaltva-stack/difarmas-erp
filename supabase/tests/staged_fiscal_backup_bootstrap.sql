-- Disposable CI only: reproduce existing logical-backup storage and function.
-- Real image expansion belongs to the later catalog migration; identity here
-- tests the fiscal payload extension, not catalog asset restoration.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create function private.farmi_expand_inventory_images(p_state jsonb) returns jsonb language sql stable set search_path='' as $fixture$ select p_state $fixture$;
create table private.farmi_backups (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 kind text not null check (kind in ('automatic','manual')),
 created_by uuid,
 expires_at timestamptz not null,
 bytes bigint not null check (bytes>0),
 checksum text not null,
 payload jsonb not null
);
alter table private.farmi_backups enable row level security;
revoke all on private.farmi_backups from public, anon, authenticated;
create index farmi_backups_created_idx on private.farmi_backups(created_at desc);
create table private.farmi_backup_access_log (
 id bigint generated always as identity primary key,
 backup_id uuid not null,
 actor_id uuid not null,
 action text not null check (action in ('create','download')),
 created_at timestamptz not null default now()
);
alter table private.farmi_backup_access_log enable row level security;
revoke all on private.farmi_backup_access_log from public,anon,authenticated;

create function private.farmi_make_backup(p_kind text,p_actor uuid) returns uuid
language plpgsql security definer set search_path='' set statement_timeout='120s' as $$
declare v_payload jsonb; v_bytes bigint; v_total bigint; v_id uuid;
begin
 if p_kind not in ('automatic','manual') or (p_kind='manual' and p_actor is null) then raise exception 'Invalid backup type';end if;
 if not pg_try_advisory_xact_lock(823041,1) then raise exception 'Ya se está creando un respaldo. Intenta más tarde.' using errcode='55P03';end if;
 if p_kind='manual' and exists(select 1 from private.farmi_backups where kind='manual' and created_at>now()-interval '5 minutes') then
 raise exception 'Espera cinco minutos entre respaldos manuales' using errcode='55000';end if;
 -- All data reads share one statement snapshot. Authentication secrets and tokens are intentionally excluded.
 select jsonb_build_object(
 'format','farmi-logical-backup-v1','createdAt',now(),
 'erp_state',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.erp_state t),
 'shared_inventory',(select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('state',private.farmi_expand_inventory_images(t.state))),'[]') from private.farmi_shared_inventory t),
 'account_workspaces',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.farmi_account_workspaces t),
 'invoice_registry',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_invoice_registry t),
 'inventory_audit',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_inventory_audit t),
 'commercial_audit',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_commercial_audit t),
 'collection_receipts',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from private.farmi_company_collection_receipts t),
 'hr_employees',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_employees t),
 'hr_attendance',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_attendance t),
 'hr_leave_requests',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from public.hr_leave_requests t),
 'account_roles',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'role',u.raw_app_meta_data->'farmi_role','active',u.raw_app_meta_data->'farmi_active','permissions',u.raw_app_meta_data->'farmi_permissions')),'[]') from auth.users u where u.raw_app_meta_data?'farmi_role')
 ) into v_payload;
 v_bytes:=pg_column_size(v_payload);
 delete from private.farmi_backups where expires_at<=now();
 select coalesce(sum(bytes),0) into v_total from private.farmi_backups;
 if v_total+v_bytes>314572800 or pg_database_size(current_database())+v_bytes>419430400 then
 raise exception 'Límite preventivo de almacenamiento alcanzado. Descarga los respaldos y configura almacenamiento independiente.' using errcode='54000';end if;
 insert into private.farmi_backups(kind,created_by,expires_at,bytes,checksum,payload)
 values(p_kind,p_actor,now()+case when p_kind='automatic' then interval '7 days' else interval '30 days' end,v_bytes,encode(extensions.digest(convert_to(v_payload::text,'UTF8'),'sha256'),'hex'),v_payload) returning id into v_id;
 if p_actor is not null then insert into private.farmi_backup_access_log(backup_id,actor_id,action) values(v_id,p_actor,'create');end if;
 return v_id;
end $$;
revoke all on function private.farmi_make_backup(text,uuid) from public,anon,authenticated;


create function private.farmi_require_backup_admin() returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then
 raise exception 'Solo un administrador activo puede gestionar respaldos' using errcode='42501';
 end if;
end $$;
revoke all on function private.farmi_require_backup_admin() from public,anon,authenticated;
