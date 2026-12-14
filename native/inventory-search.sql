-- N03.2a, additive: bounded, read-only catalog projection. No direct table grants.
create function farmi_native_auth.inventory_search(p_digest text,p_offset integer,p_query text,p_stock text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; products jsonb; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if not private.farmi_has_module(u->'app_metadata',array['inventario']) and u#>>'{app_metadata,farmi_role}' is distinct from 'Solo lectura' then return '{"denied":true}'::jsonb;end if;
 if p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 or p_query is null or char_length(p_query)>100 or p_stock is null or p_stock not in ('all','available','low','zero','archived') then raise exception 'Invalid inventory filter' using errcode='22023';end if;
 select coalesce(state->'products','[]'::jsonb) into products from private.farmi_shared_inventory where singleton;
 if not found or jsonb_typeof(products) is distinct from 'array' then raise exception 'Inventory unavailable';end if;
 with catalog as (
  select p,ord,case when jsonb_typeof(p->'stock')='number' then (p->>'stock')::numeric end as stock,
   case when jsonb_typeof(p->'minStock')='number' then (p->>'minStock')::numeric end as minimum,
   nullif(btrim(coalesce(p->>'archivedAt','')),'') is not null as archived
  from jsonb_array_elements(products) with ordinality x(p,ord)
 ), filtered as (
  select * from catalog where
   (p_query='' or strpos(lower(coalesce(p->>'name','')),lower(p_query))>0 or strpos(lower(coalesce(p->>'code','')),lower(p_query))>0 or strpos(lower(coalesce(p->>'laboratory','')),lower(p_query))>0)
   and case p_stock when 'archived' then archived when 'all' then not archived when 'available' then not archived and stock>0 when 'low' then not archived and stock>0 and stock<=minimum when 'zero' then not archived and stock=0 else false end
 ), paged as (
  select * from filtered order by lower(coalesce(p->>'name','')),lower(coalesce(p->>'code','')),ord offset p_offset limit 50
 )
 select jsonb_build_object('total',(select count(*) from filtered),'offset',p_offset,'limit',50,
  'products',coalesce((select jsonb_agg(jsonb_build_object('id',p->'id','code',p->>'code','name',p->>'name','laboratory',p->>'laboratory','category',p->>'category','presentation',p->>'presentation','stock',stock,'minStock',minimum,'archived',archived) order by lower(coalesce(p->>'name','')),lower(coalesce(p->>'code','')),ord) from paged),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function farmi_native_auth.inventory_search(text,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.inventory_search(text,integer,text,text) to farmi_native_auth_gateway;
