-- Isolated CI only. Preserve PostgreSQL JSONB text exactly as hashed.
-- Download is audited; no backup deletion, retention change or external transfer.
create function public.farmi_download_backup_verified(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='120s' as $export$
declare b private.farmi_backups%rowtype; canonical text; actor uuid;
begin
 -- Use the existing backup authorization guard; no fiscal schema required.
 perform private.farmi_require_backup_admin();
 actor:=auth.uid();
 if actor is null then raise exception 'Administrator required' using errcode='42501';end if;
 select * into b from private.farmi_backups where id=p_id;
 if not found then raise exception 'Backup not found' using errcode='22023';end if;
 if b.payload->>'format' is null or b.payload->>'format' not in ('farmi-logical-backup-v1','farmi-logical-backup-v2') then raise exception 'Unknown backup format' using errcode='22023';end if;
 canonical:=b.payload::text;
 if encode(extensions.digest(convert_to(canonical,'UTF8'),'sha256'),'hex') is distinct from b.checksum then raise exception 'Backup integrity check failed' using errcode='22023';end if;
 insert into private.farmi_backup_access_log(backup_id,actor_id,action) values(b.id,actor,'download');
 return jsonb_build_object('format','farmi-verified-export-v1','id',b.id,'checksum',b.checksum,'payloadText',canonical,'payloadFormat',b.payload->>'format');
end $export$;
revoke all on function public.farmi_download_backup_verified(uuid) from public,anon,authenticated,service_role;
grant execute on function public.farmi_download_backup_verified(uuid) to authenticated;
