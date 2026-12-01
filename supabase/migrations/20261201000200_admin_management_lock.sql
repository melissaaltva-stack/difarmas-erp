-- Serialize privileged Auth mutations; service role only.
create schema if not exists private;
create table if not exists private.admin_management_lock (
 lock_key text primary key, lock_token uuid not null, expires_at timestamptz not null
);
alter table private.admin_management_lock enable row level security;
revoke all on private.admin_management_lock from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update, delete on private.admin_management_lock to service_role;
create or replace function public.acquire_admin_management_lock(p_token uuid,p_lease_seconds integer default 900)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare acquired boolean;
begin
 if p_token is null or p_lease_seconds is null or p_lease_seconds not between 30 and 900 then return false; end if;
 insert into private.admin_management_lock(lock_key,lock_token,expires_at)
 values ('global',p_token,clock_timestamp()+make_interval(secs=>p_lease_seconds))
 on conflict(lock_key) do update set lock_token=excluded.lock_token,expires_at=excluded.expires_at
 where private.admin_management_lock.expires_at<=clock_timestamp()
 returning true into acquired;
 return coalesce(acquired,false);
end;
$$;
create or replace function public.release_admin_management_lock(p_token uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare released boolean;
begin
 delete from private.admin_management_lock where lock_key='global' and lock_token=p_token returning true into released;
 return coalesce(released,false);
end;
$$;
revoke all on function public.acquire_admin_management_lock(uuid,integer) from public, anon, authenticated;
revoke all on function public.release_admin_management_lock(uuid) from public, anon, authenticated;
grant execute on function public.acquire_admin_management_lock(uuid,integer) to service_role;
grant execute on function public.release_admin_management_lock(uuid) to service_role;
