-- Native PostgreSQL development pilot only. NOT a complete authentication service.
-- No default users, passwords or credentials are provisioned here.
-- These compatibility roles are NOLOGIN. A future trusted API must authenticate
-- a user before setting transaction-local request.jwt.claims and SET LOCAL ROLE.
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit;
revoke create on schema public from public;
create schema auth;
revoke all on schema auth from public;
create table auth.users(
 id uuid primary key,
 email text unique not null,
 raw_app_meta_data jsonb not null default '{}'::jsonb,
 banned_until timestamptz
);
alter table auth.users enable row level security;
revoke all on auth.users from public,anon,authenticated,service_role;
create function auth.jwt() returns jsonb language sql stable set search_path='' as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable set search_path='' as $$
 select (auth.jwt()->>'sub')::uuid
$$;
revoke all on function auth.jwt(),auth.uid() from public;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.jwt(),auth.uid() to anon,authenticated,service_role;
