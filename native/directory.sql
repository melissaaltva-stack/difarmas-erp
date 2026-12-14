-- N03.3: account-owned ERP directories, no generic SQL/RPC or deletion.
create function farmi_native_auth.directory_page(p_digest text,p_kind text,p_query text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own public.erp_state%rowtype; rows jsonb; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_kind is null or p_kind not in ('customers','suppliers') or p_query is null or char_length(p_query)>100 or p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 then return '{"invalid":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid;
 rows:=coalesce(own.state->p_kind,'[]');
 if jsonb_typeof(rows) is distinct from 'array' then raise exception 'Directory unavailable';end if;
 with filtered as (
  select x,ord from jsonb_array_elements(rows) with ordinality t(x,ord)
  where p_query='' or strpos(lower(coalesce(x->>'name','')),lower(p_query))>0 or strpos(lower(coalesce(x->>'code','')),lower(p_query))>0 or strpos(lower(coalesce(x->>'rtn','')),lower(p_query))>0
 ), page as (
  select * from filtered order by lower(coalesce(x->>'name','')),ord offset p_offset limit 50
 )
 select jsonb_build_object('revision',own.updated_at,'total',(select count(*) from filtered),'offset',p_offset,'records',coalesce((select jsonb_agg(jsonb_build_object('id',x->'id','code',x->>'code','name',x->>'name','phone',x->>'phone','rtn',x->>'rtn','email',x->>'email','address',x->>'address','active',coalesce(x->'active','true'::jsonb)) order by lower(coalesce(x->>'name','')),ord) from page),'[]'::jsonb)) into result;
 return result;
end $$;
create function farmi_native_auth.directory_save(p_digest text,p_kind text,p_id bigint,p_revision timestamptz,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; rows jsonb; old_row jsonb; new_row jsonb; next_rows jsonb; k text; ident bigint; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_kind is null or p_kind not in ('customers','suppliers') or p_fields is null or jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>1800 then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) x where x not in ('code','name','phone','rtn','email','address','active')) or jsonb_typeof(p_fields->'active') is distinct from 'boolean' then return '{"invalid":true}';end if;
 foreach k in array array['code','name','phone','rtn','email','address'] loop
  if jsonb_typeof(p_fields->k) is distinct from 'string' or char_length(btrim(p_fields->>k))>120 or (k in ('code','name') and btrim(p_fields->>k)='') then return '{"invalid":true}';end if;
  p_fields:=jsonb_set(p_fields,array[k],to_jsonb(btrim(p_fields->>k)));
 end loop;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid for update;
 if own.updated_at is distinct from p_revision then return '{"conflict":true}';end if;
 rows:=coalesce(own.state->p_kind,'[]');
 if jsonb_typeof(rows) is distinct from 'array' then raise exception 'Directory unavailable';end if;
 if exists(select 1 from jsonb_array_elements(rows) x where lower(btrim(x->>'code'))=lower(p_fields->>'code') and (p_id is null or x->'id'<>to_jsonb(p_id))) then return '{"duplicate":true}';end if;
 if p_id is null then
  select greatest(coalesce(max((x->>'id')::bigint),0),floor(extract(epoch from clock_timestamp())*1000)::bigint)+1 into ident from jsonb_array_elements(rows) x;
  if ident>9007199254740991 then return '{"invalid":true}';end if;
  old_row:=case when p_kind='customers' then '{"creditLimit":0,"notes":"","paymentTerms":"Contado"}'::jsonb else '{"contact":"","paymentTerms":"Contado","notes":""}'::jsonb end;
 else
  ident:=p_id;
  select x into old_row from jsonb_array_elements(rows) x where x->'id'=to_jsonb(ident);
  if old_row is null then return '{"missing":true}';end if;
 end if;
 new_row:=old_row||p_fields||jsonb_build_object('id',ident);
 if p_id is null then next_rows:=rows||jsonb_build_array(new_row);
 else select jsonb_agg(case when x->'id'=to_jsonb(ident) then new_row else x end order by ord) into next_rows from jsonb_array_elements(rows) with ordinality t(x,ord);
 end if;
 prev_claims:=current_setting('request.jwt.claims',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin
  result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object(p_kind,next_rows));
 exception when serialization_failure then
  perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';
 end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',ident,'revision',result->'personal_revision');
end $$;
revoke all on function farmi_native_auth.directory_page(text,text,text,integer),farmi_native_auth.directory_save(text,text,bigint,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.directory_page(text,text,text,integer),farmi_native_auth.directory_save(text,text,bigint,timestamptz,jsonb) to farmi_native_auth_gateway;
