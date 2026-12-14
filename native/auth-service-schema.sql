-- Additive service module. The existing gateway remains NOLOGIN.
-- Credential supplied by the verified local owner launcher, never by HTTP.
create role farmi_native_auth_service nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 4;
grant farmi_native_auth_gateway to farmi_native_auth_service;
grant connect on database farmi_native_pilot to farmi_native_auth_service;
alter role farmi_native_auth_service set statement_timeout='5s';
alter role farmi_native_auth_service set lock_timeout='3s';
alter role farmi_native_auth_service set idle_in_transaction_session_timeout='5s';
-- Private service identity, available only to the gateway.
create function farmi_native_auth.service_identity()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('database',current_database(),'user',session_user,
 'host',host(inet_server_addr()),'port',inet_server_port(),
 'data',current_setting('data_directory'),'version',current_setting('server_version_num')::integer,
 'plan',(select plan_sha256 from farmi_native.installation where singleton))
$$;
revoke all on function farmi_native_auth.service_identity() from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.service_identity() to farmi_native_auth_gateway;
