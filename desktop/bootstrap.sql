-- Only in a new, private Farmi Desktop cluster. No seed accounts or sample data.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create role farmi_gateway login noinherit;
grant authenticated to farmi_gateway;
create schema auth;
create table auth.users (
 id uuid primary key default gen_random_uuid(),
 email text unique not null,
 display_name text not null,
 password_hash text not null,
 raw_app_meta_data jsonb not null,
 banned_until timestamptz,
 created_at timestamptz not null default now(),
 last_sign_in_at timestamptz,
 generation integer not null default 1
);
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
 select (auth.jwt()->>'sub')::uuid
$$;
revoke all on schema auth from public;
grant usage on schema auth to authenticated, anon, service_role;
grant execute on function auth.jwt(),auth.uid() to anon,authenticated,service_role;
revoke create on schema public from public;
create table auth.desktop_schema(version integer primary key, fingerprint text not null);
