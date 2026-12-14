-- Synthetic, rollback-only native DB test. No permanent credentials.
do $test$
declare actor uuid:='a6500000-0000-4000-8000-000000000002';
 h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);
 h2 text:='scrypt-v1$'||repeat('c',32)||'$'||repeat('d',128);
 d1 text:=repeat('1',64); d2 text:=repeat('2',64); d3 text:=repeat('3',64); d4 text:=repeat('4',64);
begin
 begin
  insert into auth.users(id,email,raw_app_meta_data) values(actor,'native-auth-smoke@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
  insert into farmi_native_auth.credentials(user_id,password_hash) values(actor,h);
  if exists(select 1 from pg_roles where rolname='farmi_native_auth_gateway' and (rolcanlogin or rolsuper or rolbypassrls)) or pg_has_role('farmi_native_auth_gateway','authenticated','MEMBER') then raise exception 'Gateway privileged';end if;
  if exists(select 1 from unnest(array['anon','authenticated','service_role','farmi_native_auth_gateway']) as x(role_name) where has_table_privilege(x.role_name,'farmi_native_auth.credentials','SELECT') or has_table_privilege(x.role_name,'farmi_native_auth.sessions','INSERT') or has_table_privilege(x.role_name,'auth.users','UPDATE')) then raise exception 'Private authentication table exposed';end if;
  if exists(select 1 from unnest(array['anon','authenticated','service_role']) x(role_name) where has_function_privilege(x.role_name,'farmi_native_auth.issue_session(uuid,text,text)','EXECUTE') or has_function_privilege(x.role_name,'farmi_native_auth.credential_for(text)','EXECUTE')) then raise exception 'Untrusted role can issue sessions or read credentials';end if;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.credential_for('native-auth-smoke@users.farmi.invalid')->>'password_hash' is distinct from h then raise exception 'Credential lookup failed';end if;
  if farmi_native_auth.credential_for('missing@users.farmi.invalid') is not null then raise exception 'Unknown account returned';end if;
  begin perform farmi_native_auth.issue_session(actor,h2,d1);raise exception 'Stale credential accepted';exception when insufficient_privilege then null;end;
  perform farmi_native_auth.issue_session(actor,h,d1);
  if farmi_native_auth.session_user(d1)->>'id' is distinct from actor::text then raise exception 'Valid session missing';end if;
  perform farmi_native_auth.revoke_session(d1);
  if farmi_native_auth.session_user(d1) is not null then raise exception 'Revoked session accepted';end if;
  perform farmi_native_auth.issue_session(actor,h,d2);
  perform farmi_native_auth.issue_session(actor,h,d3);
  execute 'reset role';
  update farmi_native_auth.sessions set created_at=now()-interval '10 hours',expires_at=now()-interval '1 hour' where digest=d2;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.session_user(d2) is not null then raise exception 'Expired session accepted';end if;
  execute 'reset role';
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Solo lectura"}' where id=actor;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.session_user(d3)#>>'{app_metadata,farmi_role}' is distinct from 'Solo lectura' then raise exception 'Stale privileges';end if;
  execute 'reset role';
  update farmi_native_auth.credentials set password_hash=h2 where user_id=actor;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.session_user(d3) is not null then raise exception 'Session survived password change';end if;
  perform farmi_native_auth.issue_session(actor,h2,d4);
  execute 'reset role';
  update auth.users set raw_app_meta_data='{"farmi_active":false,"farmi_role":"Solo lectura"}' where id=actor;
  execute 'set local role farmi_native_auth_gateway';
  if farmi_native_auth.session_user(d4) is not null or farmi_native_auth.credential_for('native-auth-smoke@users.farmi.invalid') is not null then raise exception 'Disabled account accepted';end if;
  begin perform farmi_native_auth.issue_session(actor,h2,repeat('5',64));raise exception 'Disabled login accepted';exception when insufficient_privilege then null;end;
  execute 'reset role';
  raise exception using errcode='P7777',message='Rollback synthetic data';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id=actor) then raise exception 'Synthetic auth account persisted';end if;
end $test$;
