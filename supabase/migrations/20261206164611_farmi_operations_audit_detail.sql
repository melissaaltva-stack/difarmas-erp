alter table private.farmi_commercial_audit add column detail jsonb;
alter table private.farmi_inventory_audit add column detail jsonb;
create function private.farmi_commercial_audit_projection(p jsonb,k text) returns jsonb language sql immutable set search_path='' as $$
 select case when p is null then null when k='sales' then jsonb_strip_nulls(jsonb_build_object('document',p->'invoiceNumber','total',p->'total','discount',p->'discountTotal')) else jsonb_strip_nulls(jsonb_build_object('document',p->'invoiceNumber','type',p->'type','amount',p->'amount')) end
$$;
revoke all on function private.farmi_commercial_audit_projection(jsonb,text) from public,anon,authenticated,service_role;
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
  insert into private.farmi_commercial_audit(workspace_id,actor_id,field,record_key,operation,detail)
  select owner_id,actor,k,coalesce(o.rkey,n.rkey),case when o.val is null then 'created' when n.val is null then 'deleted' else 'updated' end,
   case when k in ('sales','saleAdjustments') then jsonb_build_object('before',private.farmi_commercial_audit_projection(o.val->0,k),'after',private.farmi_commercial_audit_projection(n.val->0,k)) else null end
  from (select coalesce(x->>key_name,'[sin identificador]') rkey,jsonb_agg(x order by x) val from jsonb_array_elements(old_rows) x group by 1) o
  full join (select coalesce(x->>key_name,'[sin identificador]') rkey,jsonb_agg(x order by x) val from jsonb_array_elements(new_rows) x group by 1) n using(rkey)
  where o.val is distinct from n.val;
 end loop;
 if TG_OP='DELETE' then return OLD;end if;
 return NEW;
end $$;

create function private.farmi_product_audit_projection(p jsonb) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('name',p->'name','code',p->'code','cost',p->'cost','retail',p->'retail','wholesale',p->'wholesale','stock',p->'stock','archivedAt',p->'archivedAt'))
$$;
revoke all on function private.farmi_product_audit_projection(jsonb) from public,anon,authenticated,service_role;
create function private.farmi_record_product_audit() returns trigger language plpgsql security definer set search_path='' set work_mem='16MB' as $$
begin
 if old.state->'products' is not distinct from new.state->'products' then return new; end if;
 if jsonb_typeof(old.state->'products') is distinct from 'array' or jsonb_typeof(new.state->'products') is distinct from 'array' then return new; end if;
 insert into private.farmi_inventory_audit(actor_id,old_revision,new_revision,changed_fields,detail)
 with before_rows as materialized (select p->>'id' id,private.farmi_product_audit_projection(p) val from jsonb_array_elements(old.state->'products') p where p->>'id' is not null),
 after_rows as materialized (select p->>'id' id,private.farmi_product_audit_projection(p) val from jsonb_array_elements(new.state->'products') p where p->>'id' is not null)
 select auth.uid(),old.revision,new.revision,array['product_detail'],jsonb_build_object('productId',coalesce(b.id,a.id),'operation',case when b.val is null then 'created' when a.val is null then 'deleted' else 'updated' end,'before',b.val,'after',a.val)
 from before_rows b full join after_rows a using(id) where b.val is distinct from a.val;
 return new;
end $$;
revoke all on function private.farmi_record_product_audit() from public,anon,authenticated,service_role;
create trigger farmi_record_product_audit after update of state on private.farmi_shared_inventory for each row execute function private.farmi_record_product_audit();
create index if not exists farmi_inventory_audit_time_idx on private.farmi_inventory_audit(created_at desc,id desc);
create function public.farmi_operations_audit(p_month text,p_category text,p_actor uuid,p_operation text,p_offset integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare lo timestamptz; hi timestamptz; total_rows bigint; result jsonb; accounts jsonb;
begin
 if (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Se requiere administrador activo' using errcode='42501';end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or p_category is null or p_category not in ('all','inventory','sales','saleAdjustments','purchases','finance','orders','other','prices','discounts','annulments') or p_operation is null or p_operation not in ('all','created','updated','deleted') or p_offset is null or p_offset<0 or p_offset>1000000 then raise exception 'Filtros inválidos' using errcode='22023';end if;
 lo:=(p_month||'-01')::timestamp at time zone 'America/Tegucigalpa';hi:=((p_month||'-01')::date+interval '1 month') at time zone 'America/Tegucigalpa';
 with events as (
 select 'c-'||a.id key,a.recorded_at happened,a.actor_id,a.workspace_id,a.field,a.record_key,a.operation,a.detail,
 case when a.field in ('sales','saleAdjustments','purchases','orders') then a.field when a.field in ('expenses','receivables','payables','paymentTransactions','cashMovements','cashClosures','cashOpenings','accountingEntries','accountingAccounts') then 'finance' else 'other' end category
 from private.farmi_commercial_audit a where a.recorded_at>=lo and a.recorded_at<hi
 union all
 select 'i-'||i.id,i.created_at,i.actor_id,null::uuid,case when i.detail is not null then 'product_detail' else array_to_string(i.changed_fields,', ') end,coalesce(i.detail->>'productId',i.new_revision::text),coalesce(i.detail->>'operation','updated'),i.detail,'inventory'
 from private.farmi_inventory_audit i where i.created_at>=lo and i.created_at<hi
 ), filtered as (
 select * from events e where (p_actor is null or e.actor_id=p_actor) and (p_operation='all' or e.operation=p_operation) and
 (p_category='all' or e.category=p_category or
 (p_category='prices' and e.field='product_detail' and e.operation='updated' and (e.detail->'before'->'cost' is distinct from e.detail->'after'->'cost' or e.detail->'before'->'retail' is distinct from e.detail->'after'->'retail' or e.detail->'before'->'wholesale' is distinct from e.detail->'after'->'wholesale')) or
 (p_category='discounts' and e.field='sales' and e.detail->'after'->'discount' is not null and e.detail->'after'->'discount'<>'0'::jsonb) or
 (p_category='annulments' and e.field='saleAdjustments' and e.detail->'after'->>'type'='Anulación'))
 ), page as (select * from filtered order by happened desc,key desc offset p_offset limit 25)
 select (select count(*) from filtered),coalesce(jsonb_agg(jsonb_build_object('key',p.key,'date',p.happened,'actorId',p.actor_id,'actor',case when p.actor_id is null then null else coalesce(u.email,p.actor_id::text) end,'workspaceId',p.workspace_id,'field',p.field,'recordKey',p.record_key,'operation',p.operation,'detail',p.detail,'category',p.category) order by p.happened desc,p.key desc),'[]') into total_rows,result from page p left join auth.users u on u.id=p.actor_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'label',coalesce(u.email,s.id::text)) order by coalesce(u.email,s.id::text)),'[]') into accounts from (select distinct actor_id id from private.farmi_commercial_audit where actor_id is not null union select distinct actor_id from private.farmi_inventory_audit where actor_id is not null) s left join auth.users u on u.id=s.id;
 return jsonb_build_object('rows',result,'total',total_rows,'accounts',accounts,'offset',p_offset);
end $$;
revoke all on function public.farmi_operations_audit(text,text,uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.farmi_operations_audit(text,text,uuid,text,integer) to authenticated;

