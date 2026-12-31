-- Stage 1: central directory only. Apply exclusively to Farmi Testing after
-- isolated authorization tests. The existing singleton remains the principal
-- branch's authoritative inventory. No stock or transaction rows are copied.
create table if not exists private.farmi_branch_directory (
 id uuid primary key default gen_random_uuid(),
 name text not null check (char_length(btrim(name)) between 1 and 100 and name=btrim(name)),
 code text not null unique check (code ~ '^[A-Z0-9-]{1,10}$'),
 location text not null default '' check (char_length(location)<=240),
 principal boolean not null default false,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid references auth.users(id) on delete set null
);
create unique index if not exists farmi_branch_directory_name_idx on private.farmi_branch_directory(lower(name));
create unique index if not exists farmi_branch_directory_single_principal_idx on private.farmi_branch_directory(principal) where principal;
alter table private.farmi_branch_directory enable row level security;
revoke all on private.farmi_branch_directory from public, anon, authenticated;
insert into private.farmi_branch_directory(name,code,principal)
select 'DIFARMÁS','PRINCIPAL',true where not exists(select 1 from private.farmi_branch_directory where principal);

create or replace function private.farmi_branch_directory_row(b private.farmi_branch_directory, include_units boolean)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',b.id,'name',b.name,'code',b.code,'location',b.location,
  'status',case when b.principal then 'operational' else 'pending' end)
 || case when include_units then jsonb_build_object('units',
   case when b.principal then (select coalesce(sum((x->>'stock')::numeric),0)
    from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') x where i.singleton)
   else 0 end) else '{}'::jsonb end
$$;
revoke all on function private.farmi_branch_directory_row(private.farmi_branch_directory,boolean) from public,anon,authenticated;

create or replace function public.farmi_branch_directory_read()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare meta jsonb; admin boolean;
begin
 meta:=private.farmi_current_erp_access();
 admin:=meta->>'farmi_role'='Administrador';
 return jsonb_build_object('canManage',admin,'branches',
  (select coalesce(jsonb_agg(private.farmi_branch_directory_row(b,admin) order by b.principal desc,b.name,b.id),'[]'::jsonb)
   from private.farmi_branch_directory b where admin or b.principal));
end $$;
revoke all on function public.farmi_branch_directory_read() from public,anon,authenticated;
grant execute on function public.farmi_branch_directory_read() to authenticated;

create or replace function public.farmi_branch_directory_save(p_id uuid,p_name text,p_code text,p_location text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare meta jsonb; b private.farmi_branch_directory%rowtype; branch_name text:=btrim(p_name); branch_code text:=upper(btrim(p_code)); branch_location text:=btrim(coalesce(p_location,''));
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Administrador' then raise exception 'Branch administration forbidden' using errcode='42501';end if;
 if branch_name is null or char_length(branch_name) not between 1 and 100 or branch_name ~ '[[:cntrl:]]'
 or branch_code is null or branch_code !~ '^[A-Z0-9-]{1,10}$'
 or char_length(branch_location)>240 or branch_location ~ '[[:cntrl:]]' then raise exception 'Invalid branch name, code or location' using errcode='22023';end if;
 if p_id is null then
  insert into private.farmi_branch_directory(name,code,location,updated_by)
  values(branch_name,branch_code,branch_location,auth.uid()) returning * into b;
 else
  select * into b from private.farmi_branch_directory where id=p_id for update;
  if not found then raise exception 'Branch not found' using errcode='22023';end if;
  if b.principal and branch_code<>b.code then raise exception 'Cannot modify principal code' using errcode='22023';end if;
  update private.farmi_branch_directory set name=branch_name,code=branch_code,location=branch_location,
   updated_at=clock_timestamp(),updated_by=auth.uid() where id=p_id returning * into b;
 end if;
 return private.farmi_branch_directory_row(b,true);
end $$;
revoke all on function public.farmi_branch_directory_save(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.farmi_branch_directory_save(uuid,text,text,text) to authenticated;
