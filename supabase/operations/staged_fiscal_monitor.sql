-- Diagnostic only; staged in isolated CI. Counts internal registry entries,
-- not actual SAR consumption. Gaps below the central high-water mark cannot
-- be reused by the current candidate algorithm.
create function private.farmi_fiscal_monitor(p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $monitor$
declare day date:=(now() at time zone 'America/Tegucigalpa')::date; result jsonb;
begin
 perform private.farmi_require_fiscal_admin();
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 100000 then raise exception 'Invalid fiscal monitor page' using errcode='22023';end if;
 with versions as (
  select a.* from private.farmi_fiscal_authorization_versions a order by a.expiry,a.id limit p_limit offset p_offset
 ), entries as (
  select v.id,v.issuer_rtn,v.series,v.range_start,v.range_end,v.recorded_day,v.expiry,
   case right(v.series,2) when '01' then 'internal-invoice' else 'simulation' end counter_kind,
   coalesce(c.last_sequence,0) last_sequence,coalesce(c.in_range,0) in_range,coalesce(c.linked,0) linked
  from versions v
  cross join lateral (
   select max(e.seq) last_sequence,count(*) filter(where e.seq between v.range_start and v.range_end) in_range,
    count(*) filter(where e.seq between v.range_start and v.range_end and e.authorization_id=v.id) linked
   from (
    select right(g.invoice_number,8)::bigint seq,s.authorization_id
    from private.farmi_invoice_registry g left join private.farmi_internal_fiscal_snapshots s on s.invoice_number=g.invoice_number
    where right(v.series,2)='01' and length(g.invoice_number)=18 and left(g.invoice_number,10)=v.series and right(g.invoice_number,8)~'^[0-9]{8}$'
    union all
    select d.sequence,d.authorization_id from private.farmi_internal_credit_note_drafts d where right(v.series,2)='06' and d.issuer_rtn=v.issuer_rtn and d.series=v.series
    union all
    select d.sequence,d.authorization_id from private.farmi_internal_debit_note_drafts d where right(v.series,2)='07' and d.issuer_rtn=v.issuer_rtn and d.series=v.series
   ) e
  ) c
 ), numbers as (
  select *,range_end-range_start+1 capacity,greatest(0,range_end-greatest(range_start-1,last_sequence)) remaining
  from entries
 ), calculated as (
  select *,capacity-remaining-in_range gaps,in_range-linked unlinked,expiry-day days_until_expiry
  from numbers
 )
 select jsonb_build_object('scope','internal-fiscal-monitor','businessDay',day,'offset',p_offset,'limit',p_limit,
 'total',(select count(*) from private.farmi_fiscal_authorization_versions),
 'rows',coalesce(jsonb_agg(jsonb_build_object('id',id,'issuerRtn',issuer_rtn,'series',series,'rangeStart',lpad(range_start::text,8,'0'),'rangeEnd',lpad(range_end::text,8,'0'),'expiry',expiry,'recordedDay',recorded_day,'counterKind',counter_kind,'capacity',capacity,'registered',in_range,'linked',linked,'unlinked',unlinked,'gaps',gaps,'remainingAfterHighWater',remaining,'daysUntilExpiry',days_until_expiry,'expired',days_until_expiry<0,'expiring',days_until_expiry between 0 and 30,'lowRange',remaining<=50,'requiresReconciliation',gaps>0 or unlinked>0,'status','unverified') order by expiry,id),'[]'::jsonb)) into result from calculated;
 return result;
end $monitor$;
revoke all on function private.farmi_fiscal_monitor(integer,integer) from public,anon,authenticated,service_role;

create function public.farmi_fiscal_monitor_unverified(p_limit integer,p_offset integer)
returns jsonb language sql stable security definer set search_path='' as $monitor_api$
 select private.farmi_fiscal_monitor(p_limit,p_offset)
$monitor_api$;
revoke all on function public.farmi_fiscal_monitor_unverified(integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.farmi_fiscal_monitor_unverified(integer,integer) to authenticated;
