-- N03.1 additive read-only pilot. No generic RPC, no write privileges.
create function farmi_native_auth.inventory_page(p_digest text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; products jsonb; rows jsonb; total integer;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if not private.farmi_has_module(u->'app_metadata',array['inventario']) and u#>>'{app_metadata,farmi_role}' is distinct from 'Solo lectura' then
  return jsonb_build_object('denied',true);
 end if;
 if p_offset is null or p_offset<0 or p_offset>1000000 then raise exception 'Invalid page' using errcode='22023';end if;
 select coalesce(state->'products','[]'::jsonb) into products from private.farmi_shared_inventory where singleton;
 if not found or jsonb_typeof(products) is distinct from 'array' then raise exception 'Inventory unavailable';end if;
 total:=jsonb_array_length(products);
 select coalesce(jsonb_agg(jsonb_build_object('id',p->'id','code',p->>'code','name',p->>'name','stock',p->'stock') order by ord),'[]'::jsonb) into rows
 from (select p,ord from jsonb_array_elements(products) with ordinality x(p,ord) order by ord offset p_offset limit 50) page;
 return jsonb_build_object('total',total,'offset',p_offset,'limit',50,'products',rows);
end $$;
revoke all on function farmi_native_auth.inventory_page(text,integer) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.inventory_page(text,integer) to farmi_native_auth_gateway;
