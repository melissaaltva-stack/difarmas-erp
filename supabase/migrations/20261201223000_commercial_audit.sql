-- Commercial change audit: capture session identity on the server, not supplied JSON.
-- Existing historical records are not attributed retroactively. Preserve audit even if an account is deleted.
create table private.farmi_commercial_audit (
 id bigint generated always as identity primary key,
 workspace_id uuid not null,
 actor_id uuid,
 recorded_at timestamptz not null default clock_timestamp(),
 field text not null check(field in ('sales','saleAdjustments','purchases','expenses','receivables','payables','paymentTransactions','cashMovements','cashClosures','cashOpenings','accountingEntries','accountingAccounts','orders','supplierReturns')),
 record_key text not null,
 operation text not null check(operation in ('created','updated','deleted'))
);
alter table private.farmi_commercial_audit enable row level security;
revoke all on table private.farmi_commercial_audit from public,anon,authenticated,service_role;
revoke all on sequence private.farmi_commercial_audit_id_seq from public,anon,authenticated,service_role;
create index farmi_commercial_audit_date_idx on private.farmi_commercial_audit(recorded_at desc,id desc);
create index farmi_commercial_audit_record_idx on private.farmi_commercial_audit(workspace_id,field,record_key,id desc);

create or replace function private.farmi_record_commercial_audit()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior jsonb:='{}'; nxt jsonb:='{}'; owner_id uuid; actor uuid:=auth.uid(); k text; old_rows jsonb; new_rows jsonb; key_name text;
begin
 if TG_OP<>'INSERT' then prior:=coalesce(OLD.state,'{}');owner_id:=OLD.user_id;end if;
 if TG_OP<>'DELETE' then nxt:=coalesce(NEW.state,'{}');owner_id:=NEW.user_id;end if;
 foreach k in array array['sales','saleAdjustments','purchases','expenses','receivables','payables','paymentTransactions','cashMovements','cashClosures','cashOpenings','accountingEntries','accountingAccounts','orders','supplierReturns'] loop
  old_rows:=coalesce(prior->k,'[]');new_rows:=coalesce(nxt->k,'[]');
  if old_rows is not distinct from new_rows then continue;end if;
  if jsonb_typeof(old_rows) is distinct from 'array' or jsonb_typeof(new_rows) is distinct from 'array' then
   insert into private.farmi_commercial_audit(workspace_id,actor_id,field,record_key,operation) values(owner_id,actor,k,'[campo no estructurado]','updated');
   continue;
  end if;
  key_name:=case when k='cashOpenings' then 'date' else 'id' end;
  -- Group duplicate legacy keys without multiplying rows. Ignore ordering changes alone.
  insert into private.farmi_commercial_audit(workspace_id,actor_id,field,record_key,operation)
  select owner_id,actor,k,coalesce(o.rkey,n.rkey),case when o.val is null then 'created' when n.val is null then 'deleted' else 'updated' end
  from (select coalesce(x->>key_name,'[sin identificador]') rkey,jsonb_agg(x order by x) val from jsonb_array_elements(old_rows) x group by 1) o
  full join (select coalesce(x->>key_name,'[sin identificador]') rkey,jsonb_agg(x order by x) val from jsonb_array_elements(new_rows) x group by 1) n using(rkey)
  where o.val is distinct from n.val;
 end loop;
 if TG_OP='DELETE' then return OLD;end if;
 return NEW;
end $$;
revoke all on function private.farmi_record_commercial_audit() from public,anon,authenticated,service_role;
create trigger farmi_record_commercial_audit after insert or update of state or delete on public.erp_state for each row execute function private.farmi_record_commercial_audit();

-- Date parsing for historical reports only: malformed dates are counted, not silently treated as today.
create or replace function private.farmi_audit_day(v text)
returns date language plpgsql stable set search_path='' as $$
declare d date;
begin
 d:=private.farmi_cash_day(v);
 if d is not null and isfinite(d) then return d;end if;
 return null;
exception when invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then return null;
end $$;
revoke all on function private.farmi_audit_day(text) from public,anon,authenticated,service_role;

-- Restricted read-only report. Return only the selected records and minimal account labels.
create or replace function public.farmi_company_operations(p_month text,p_owner uuid,p_kind text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare meta jsonb; lo date; hi date; result jsonb; accounts jsonb; missing_dates bigint; total_rows bigint;
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Administrador' and (meta->>'farmi_role' not in ('Supervisor','Finanzas') or not private.farmi_has_module(meta,array['finanzas']) or not private.farmi_has_module(meta,array['reportes'])) then raise exception 'Company operations reporting permission required' using errcode='42501';end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or p_kind is null or p_kind not in ('sales','saleAdjustments','purchases','expenses','paymentTransactions','cashMovements','cashClosures','accountingEntries','audit') or p_offset is null or p_offset<0 or p_offset>1000000 then raise exception 'Invalid operations report filter' using errcode='22023';end if;
 lo:=(p_month||'-01')::date;hi:=(lo+interval '1 month')::date;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'label',coalesce(u.email,a.id::text),'role',coalesce(u.raw_app_meta_data->>'farmi_role','Cuenta eliminada')) order by a.id),'[]') into accounts
 from (select user_id id from public.erp_state union select workspace_id from private.farmi_commercial_audit) a left join auth.users u on u.id=a.id;
 if p_kind='audit' then
  with selected as (
   select a.* from private.farmi_commercial_audit a where (p_owner is null or a.workspace_id=p_owner) and a.recorded_at>=(lo::timestamp at time zone 'America/Tegucigalpa') and a.recorded_at<(hi::timestamp at time zone 'America/Tegucigalpa')
  ), page as (select * from selected order by recorded_at desc,id desc offset p_offset limit 100)
  select (select count(*) from selected),coalesce(jsonb_agg(jsonb_build_object('key',p.id::text,'ownerId',p.workspace_id,'ownerLabel',coalesce(u.email,p.workspace_id::text),'recordKey',p.record_key,'field',p.field,'operation',p.operation,'date',p.recorded_at,'actorId',p.actor_id,'actorLabel',case when p.actor_id is null then null else coalesce(v.email,p.actor_id::text) end,'recordedAt',p.recorded_at) order by p.recorded_at desc,p.id desc),'[]') into total_rows,result
  from page p left join auth.users u on u.id=p.workspace_id left join auth.users v on v.id=p.actor_id;
  missing_dates:=0;
 else
  with records as (
   select w.user_id owner_id,x.value item,x.ord,private.farmi_audit_day(x.value->>'date') operation_day
   from public.erp_state w cross join lateral jsonb_array_elements(case when jsonb_typeof(w.state->p_kind)='array' then w.state->p_kind else '[]'::jsonb end) with ordinality x(value,ord)
   where p_owner is null or w.user_id=p_owner
  ), selected as (select * from records where operation_day>=lo and operation_day<hi),
  page as (select * from selected order by operation_day desc,owner_id,ord offset p_offset limit 100)
  select (select count(*) from selected),(select count(*) from records where operation_day is null),
    coalesce(jsonb_agg(jsonb_build_object('key',p.owner_id::text||':'||p.ord::text,'ownerId',p.owner_id,'ownerLabel',coalesce(u.email,p.owner_id::text),'recordKey',p.item->>'id','field',p_kind,'date',p.operation_day,
      'document',coalesce(p.item->>'invoiceNumber',p.item->>'reference',p.item->>'refundReference',p.item->>'id'),
      'amount',case when p_kind in ('sales','purchases') then p.item->'total' when p_kind='cashClosures' then p.item->'counted' when p_kind='accountingEntries' then null else p.item->'amount' end,
      'operation',audit.operation,'actorId',audit.actor_id,'actorLabel',case when audit.actor_id is null then null else coalesce(v.email,audit.actor_id::text) end,'recordedAt',audit.recorded_at) order by p.operation_day desc,p.owner_id,p.ord),'[]') into total_rows,missing_dates,result
  from page p left join auth.users u on u.id=p.owner_id
  left join lateral (select a.* from private.farmi_commercial_audit a where a.workspace_id=p.owner_id and a.field=p_kind and a.record_key=p.item->>'id' order by a.id desc limit 1) audit on true
  left join auth.users v on v.id=audit.actor_id;
 end if;
 return jsonb_build_object('scope','company-operations','month',p_month,'kind',p_kind,'owner',p_owner,'offset',p_offset,'total',total_rows,'undated',missing_dates,'accounts',accounts,'rows',result);
end $$;
revoke all on function public.farmi_company_operations(text,uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_operations(text,uuid,text,integer) to authenticated;
