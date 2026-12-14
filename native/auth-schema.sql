-- Explicit N02 add-on, after a verified N01 installation. Owner executes once.
-- The gateway is NOLOGIN until the trusted service and its secret custody exist.
create role farmi_native_auth_gateway nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create schema farmi_native_auth;
revoke all on schema farmi_native_auth from public,anon,authenticated,service_role;
grant usage on schema farmi_native_auth to farmi_native_auth_gateway;
create table farmi_native_auth.credentials(
 user_id uuid primary key references auth.users(id) on delete cascade,
 password_hash text not null check(password_hash ~ '^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$'),
 changed_at timestamptz not null default clock_timestamp()
);
create table farmi_native_auth.sessions(
 digest text primary key check(digest ~ '^[a-f0-9]{64}$'),
 user_id uuid not null references farmi_native_auth.credentials(user_id) on delete cascade,
 credential_hash text not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default (clock_timestamp()+interval '8 hours'),
 revoked_at timestamptz,
 check(expires_at>created_at)
);
create index farmi_native_sessions_user on farmi_native_auth.sessions(user_id);
alter table farmi_native_auth.credentials enable row level security;
alter table farmi_native_auth.sessions enable row level security;
revoke all on all tables in schema farmi_native_auth from public,anon,authenticated,service_role,farmi_native_auth_gateway;
-- Restrict metadata to the account authenticated by the future trusted gateway.
create function farmi_native_auth.credential_for(p_email text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',u.id,'password_hash',c.password_hash)
 from auth.users u join farmi_native_auth.credentials c on c.user_id=u.id
 where u.email=p_email and u.raw_app_meta_data->'farmi_active'='true'::jsonb
 and u.raw_app_meta_data->>'farmi_role' in ('Administrador','Supervisor','Ventas','Compras','Finanzas','Solo lectura')
 and (u.banned_until is null or u.banned_until<=now())
$$;
-- p_expected_hash is compared to the credential used by the trusted service
-- for KDF verification, closing the race with a password change.
create function farmi_native_auth.issue_session(p_user uuid,p_expected_hash text,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c text; result jsonb;
begin
 select cr.password_hash into c from farmi_native_auth.credentials cr
 join auth.users u on u.id=cr.user_id
 where u.id=p_user and u.raw_app_meta_data->'farmi_active'='true'::jsonb
 and u.raw_app_meta_data->>'farmi_role' in ('Administrador','Supervisor','Ventas','Compras','Finanzas','Solo lectura')
 and (u.banned_until is null or u.banned_until<=now())
 for update of cr;
 if not found or c is distinct from p_expected_hash then raise exception 'Credencial no vigente' using errcode='42501';end if;
 -- Store a credential fingerprint, not another copy of the password hash.
 insert into farmi_native_auth.sessions(digest,user_id,credential_hash) values(p_digest,p_user,encode(sha256(convert_to(c,'UTF8')),'hex'))
 returning jsonb_build_object('expires_at',expires_at) into result;
 return result;
end $$;
create function farmi_native_auth.session_user(p_digest text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',u.id,'email',u.email,'app_metadata',u.raw_app_meta_data,'expires_at',s.expires_at)
 from farmi_native_auth.sessions s
 join farmi_native_auth.credentials c on c.user_id=s.user_id
 join auth.users u on u.id=s.user_id
 where s.digest=p_digest and s.revoked_at is null and s.expires_at>now()
 and s.credential_hash=encode(sha256(convert_to(c.password_hash,'UTF8')),'hex')
 and u.raw_app_meta_data->'farmi_active'='true'::jsonb
 and u.raw_app_meta_data->>'farmi_role' in ('Administrador','Supervisor','Ventas','Compras','Finanzas','Solo lectura')
 and (u.banned_until is null or u.banned_until<=now())
$$;
create function farmi_native_auth.revoke_session(p_digest text)
returns void language sql security definer set search_path='' as $$
 update farmi_native_auth.sessions set revoked_at=clock_timestamp()
 where digest=p_digest and revoked_at is null
$$;
revoke all on all functions in schema farmi_native_auth from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.credential_for(text),farmi_native_auth.issue_session(uuid,text,text),farmi_native_auth.session_user(text),farmi_native_auth.revoke_session(text) to farmi_native_auth_gateway;
