-- Isolated CI: capacity forecast from metadata only. Never deletes backups.
-- The most recent backup size is a proxy, not a guarantee of the next size.
create function private.farmi_backup_capacity_model(p_stored bigint,p_expired bigint,p_database bigint,p_estimate bigint,p_latest timestamptz,p_now timestamptz)
returns jsonb language plpgsql immutable set search_path='' as $capacity$
declare backup_limit constant bigint:=314572800; database_limit constant bigint:=419430400;
 retained bigint; backup_headroom bigint; database_headroom bigint; status_value text;
begin
 if p_stored is null or p_expired is null or p_database is null or p_now is null or p_stored<0 or p_expired<0 or p_expired>p_stored or p_database<0 or p_stored>1000000000000000 or p_database>1000000000000000 or (p_estimate is not null and (p_estimate<=0 or p_estimate>1000000000000000)) or (p_latest is not null and p_latest>p_now) then raise exception 'Invalid backup capacity metadata' using errcode='22023';end if;
 retained:=p_stored-p_expired;
 if p_estimate is null then status_value:='unknown';
 else
  backup_headroom:=backup_limit-retained-p_estimate;
  database_headroom:=database_limit-p_database-p_estimate;
  status_value:=case when least(backup_headroom,database_headroom)<0 then 'blocked'
   when least(backup_headroom,database_headroom)<p_estimate then 'low'
   else 'estimated-fit' end;
 end if;
 return jsonb_build_object('scope','backup-capacity-estimate','asOf',p_now,'storedBytes',p_stored,'expiredBytes',p_expired,'retainedAfterExpiryBytes',retained,'databaseBytes',p_database,'backupLimitBytes',backup_limit,'databaseLimitBytes',database_limit,'estimatedNextBytes',p_estimate,'estimateBasis','last-stored-backup','backupHeadroomAfterExpiryBytes',backup_headroom,'databaseHeadroomBytes',database_headroom,'status',status_value,'latestBackupAt',p_latest,'stale',p_latest is null or p_now-p_latest>interval '8 hours','independentCopyVerified',false);
end $capacity$;
revoke all on function private.farmi_backup_capacity_model(bigint,bigint,bigint,bigint,timestamptz,timestamptz) from public,anon,authenticated,service_role;

create function public.farmi_backup_capacity()
returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='5s' as $capacity_api$
declare stored bigint; expired bigint; estimate bigint; latest timestamptz; at_time timestamptz:=now();
 next_slot timestamptz; expired_at_slot bigint; database_bytes bigint; result jsonb;
begin
 perform private.farmi_require_backup_admin();
 select coalesce(sum(bytes),0),coalesce(sum(bytes) filter(where expires_at<=at_time),0) into stored,expired from private.farmi_backups;
 select bytes,created_at into estimate,latest from private.farmi_backups order by created_at desc,id limit 1;
 database_bytes:=pg_database_size(current_database());
 -- Actual Testing cron runs at UTC midnight, 06, 12 and 18; this is a
 -- forecast for that cadence, not a query of or change to the scheduler.
 next_slot:=date_trunc('day',at_time at time zone 'UTC') at time zone 'UTC';
 next_slot:=next_slot+interval '6 hours'*(floor(extract(hour from at_time at time zone 'UTC')/6)+1);
 select coalesce(sum(bytes),0) into expired_at_slot from private.farmi_backups where expires_at<=next_slot;
 result:=private.farmi_backup_capacity_model(stored,expired,database_bytes,estimate,latest,at_time);
 return result||jsonb_build_object('nextScheduledSlotEstimate',next_slot,'expiredAtNextSlotBytes',expired_at_slot,
  'nextSlotProjection',private.farmi_backup_capacity_model(stored,expired_at_slot,database_bytes,estimate,latest,next_slot),
  'nextSlotEstimateBasis','six-hour UTC cadence; existing expirations only; database size held constant');
end $capacity_api$;
revoke all on function public.farmi_backup_capacity() from public,anon,authenticated,service_role;
grant execute on function public.farmi_backup_capacity() to authenticated;
