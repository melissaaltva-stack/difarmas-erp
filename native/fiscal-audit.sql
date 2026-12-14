-- Append-only audit of synthetic drafts. No CAI, RTN, auth tokens or invoice allocations.
create table private.farmi_native_fiscal_draft_audit(
 id bigint generated always as identity primary key,
 owner_id uuid not null references auth.users(id),
 action text not null check(action in ('created','updated')),
 previous_revision uuid,
 revision uuid not null,
 changes text[] not null,
 summary jsonb not null check(jsonb_typeof(summary)='object'),
 occurred_at timestamptz not null default clock_timestamp(),
 unique(owner_id,revision)
);
alter table private.farmi_native_fiscal_draft_audit enable row level security;
revoke all on private.farmi_native_fiscal_draft_audit from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function private.farmi_native_audit_fiscal_draft()
returns trigger language plpgsql security definer set search_path='' as $$
declare prev jsonb; changed text[]; prior uuid; operation text;
begin
 if tg_op='INSERT' then prev:='{}';prior:=null;operation:='created';
 else
  if old.owner_id is distinct from new.owner_id or old.revision=new.revision or old.fields is not distinct from new.fields then raise exception 'Invalid draft revision';end if;
  prev:=old.fields;prior:=old.revision;operation:='updated';
 end if;
 select array_agg(k order by k) into changed from unnest(array['series','rangeStart','rangeEnd','nextNumber','expiry']) as t(k) where prev->k is distinct from new.fields->k;
 if coalesce(cardinality(changed),0)=0 then raise exception 'Draft has no auditable change';end if;
 insert into private.farmi_native_fiscal_draft_audit(owner_id,action,previous_revision,revision,changes,summary,occurred_at)
 values(new.owner_id,operation,prior,new.revision,changed,
 jsonb_build_object('before',case when tg_op='INSERT' then null else jsonb_build_object('series',prev->'series','rangeStart',prev->'rangeStart','rangeEnd',prev->'rangeEnd','nextNumber',prev->'nextNumber','expiry',prev->'expiry') end,
 'after',jsonb_build_object('series',new.fields->'series','rangeStart',new.fields->'rangeStart','rangeEnd',new.fields->'rangeEnd','nextNumber',new.fields->'nextNumber','expiry',new.fields->'expiry')),new.updated_at);
 return new;
end $$;
revoke all on function private.farmi_native_audit_fiscal_draft() from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create trigger farmi_native_fiscal_draft_audit after insert or update on private.farmi_native_fiscal_drafts for each row execute function private.farmi_native_audit_fiscal_draft();
create function farmi_native_auth.fiscal_draft_audit(p_digest text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; actor uuid; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 then return '{"invalid":true}';end if;
 actor:=(u->>'id')::uuid;
 with own_events as (select * from private.farmi_native_fiscal_draft_audit where owner_id=actor),
 page as (select * from own_events order by id desc offset p_offset limit 50)
 select jsonb_build_object('mode','draft-audit-only','issuanceEnabled',false,'offset',p_offset,'total',(select count(*) from own_events),'records',coalesce((select jsonb_agg(jsonb_build_object('id',id,'action',action,'previousRevision',previous_revision,'revision',revision,'changes',changes,'summary',summary,'occurredAt',occurred_at) order by id desc) from page),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function farmi_native_auth.fiscal_draft_audit(text,integer) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.fiscal_draft_audit(text,integer) to farmi_native_auth_gateway;
