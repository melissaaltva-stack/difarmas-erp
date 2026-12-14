-- Read-only planning; gross invoiced quantities, not purchase counts or fabricated sales.
create function private.farmi_native_replenishment(p_product jsonb,p_lots jsonb,p_sales numeric,p_pending numeric,p_days integer,p_cover integer,p_today date,p_fefo boolean)
returns jsonb language sql immutable set search_path='' as $$
 with metrics as (
  select greatest(coalesce((p_product->>'stock')::numeric,0),0) stock,
   greatest(coalesce((p_product->>'minStock')::numeric,0),0) minimum,
   coalesce((select sum((l->>'quantityRemaining')::numeric) from jsonb_array_elements(p_lots) l where l->'productId'=p_product->'id' and (l->>'expiry')::date>=p_today and (l->>'quantityRemaining')::numeric>0 and coalesce(l->>'status','') not in ('Bloqueado','Vencido','Agotado')),0) available
 ), calc as (select *,p_sales/p_days rate,case when p_fefo then least(stock,available) else null end sellable from metrics)
 select jsonb_build_object('id',p_product->'id','code',p_product->>'code','name',p_product->>'name','stock',stock,'sellable',sellable,'minStock',minimum,'sold',p_sales,'pending',p_pending,'dailyRate',round(rate,4),'coverageDays',case when p_sales>0 and p_fefo then round(sellable/rate,1) end,'suggested',case when p_sales>0 and p_fefo then greatest(0,ceil(greatest(minimum,rate*p_cover)-sellable-p_pending)) end,'status',case when not p_fefo then 'Sin FEFO conciliado' when p_sales<=0 then 'Sin ventas en el período' else 'Con historial' end) from calc;
$$;
revoke all on function private.farmi_native_replenishment(jsonb,jsonb,numeric,numeric,integer,integer,date,boolean) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.purchase_suggestions(p_digest text,p_days integer,p_cover integer,p_query text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; inv jsonb; rev uuid; result jsonb; today date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_days is null or p_days not in (30,60,90) or p_cover is null or p_cover not between 7 and 90 or p_query is null or char_length(p_query)>100 or p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 then return '{"invalid":true}';end if;
 select state,revision into inv,rev from private.farmi_shared_inventory where singleton;
 if not found then raise exception 'Inventory unavailable';end if;
 with sales as (
  select i->'productId' pid,sum((i->>'qty')::numeric*coalesce((i->>'baseUnitsPerSale')::numeric,1)) qty
  from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'sales','[]')) s cross join lateral jsonb_array_elements(coalesce(s->'items','[]')) i
  where (s->>'date')::timestamptz >= (today-p_days+1)::timestamp at time zone 'UTC' and (s->>'date')::timestamptz < (today+1)::timestamp at time zone 'UTC'
   and coalesce(s->>'status','') not in ('Cancelada','Anulada','Cancelado','Anulado') and coalesce(s->>'cancelled','false')<>'true'
   and jsonb_typeof(i->'productId')='number' and (i->>'qty')::numeric>0 group by 1
 ), pending as (
  select i->'id' pid,sum(greatest(0,(i->>'qty')::numeric-coalesce((select sum((r->>'qty')::numeric) from jsonb_array_elements(coalesce(o->'receivedItems','[]')) r where r->'id'=i->'id'),0))) qty
  from public.erp_state w cross join lateral jsonb_array_elements(coalesce(w.state->'purchaseLogistics','[]')) o cross join lateral jsonb_array_elements(coalesce(o->'items','[]')) i
  where o#>>'{procurement,kind}'='orden' and o->>'status' in ('Confirmada','Recepción parcial') and i->'baseUnitsPerPurchase'='1'::jsonb group by 1
 ), candidates as (
  select private.farmi_native_replenishment(p,coalesce(inv->'inventoryLots','[]'),coalesce(s.qty,0),coalesce(n.qty,0),p_days,p_cover,today,coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(p->'id')) item
  from jsonb_array_elements(coalesce(inv->'products','[]')) p left join sales s on s.pid=p->'id' left join pending n on n.pid=p->'id'
  where nullif(btrim(p->>'archivedAt'),'') is null and coalesce(p->>'itemType','Producto')='Producto' and not(p?'fractionParentId') and coalesce(p->'unitInventoryEnabled','false')<>'true'::jsonb
   and (strpos(lower(coalesce(p->>'name','')),lower(p_query))>0 or strpos(lower(coalesce(p->>'code','')),lower(p_query))>0 or strpos(lower(coalesce(p->>'laboratory','')),lower(p_query))>0)
 ), page as (select item from candidates order by (item->>'suggested')::numeric desc nulls last,lower(item->>'name'),(item->>'id')::numeric offset p_offset limit 50)
 select jsonb_build_object('revision',rev,'days',p_days,'coverDays',p_cover,'asOf',today,'basis','gross-invoiced-company','total',(select count(*) from candidates),'offset',p_offset,'records',coalesce((select jsonb_agg(item) from page),'[]')) into result;
 return result;
end $$;
revoke all on function farmi_native_auth.purchase_suggestions(text,integer,integer,text,integer) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_suggestions(text,integer,integer,text,integer) to farmi_native_auth_gateway;
