-- Explicit link of a manual quotation line; original description and offers remain intact.
create function farmi_native_auth.purchase_request_link(p_digest text,p_id uuid,p_line_id uuid,p_product_id bigint,p_revision uuid,p_personal_revision timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; doc jsonb; l jsonb; p jsonb; expected_name text; unit_name text; next_line jsonb; next_lines jsonb; next_rows jsonb; prev_claims text; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_id is null or p_line_id is null or p_product_id is null or p_product_id not between 1 and 9007199254740991 or p_revision is null or p_personal_revision is null then return '{"invalid":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 if inv.revision is distinct from p_revision then return '{"conflict":true}';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid for update;
 if not found or own.updated_at is distinct from p_personal_revision then return '{"conflict":true}';end if;
 select x into doc from jsonb_array_elements(coalesce(own.state->'purchaseLogistics','[]')) x where x->>'id'=p_id::text;
 if doc is null then return '{"missing":true}';end if;
 if doc->'nativeRequestVersion' is distinct from '1'::jsonb or doc#>>'{procurement,kind}' is distinct from 'solicitud' or doc->>'status' is distinct from 'Solicitada' or doc->'items' is distinct from '[]'::jsonb or doc->'total' is distinct from '0'::jsonb or doc->>'supplier' is distinct from '' or doc->'purchaseId' is not null or coalesce((doc->>'purchaseRegistered')::boolean,false) or jsonb_array_length(coalesce(doc->'receivedItems','[]'))<>0 or nullif(doc->>'receivedAt','') is not null or nullif(doc#>>'{procurement,orderNumber}','') is not null or doc#>'{procurement,selectedOfferId}' is not null then return '{"notEligible":true}';end if;
 if jsonb_array_length(doc#>'{procurement,lines}') not between 1 and 20 or (select count(*) from jsonb_array_elements(doc#>'{procurement,lines}') x where x->>'id'=p_line_id::text)<>1 then return '{"notEligible":true}';end if;
 select x into l from jsonb_array_elements(doc#>'{procurement,lines}') x where x->>'id'=p_line_id::text;
 if l->'nativeManual' is distinct from 'true'::jsonb or l?'productId' or l?'nativeManualOriginal' then return '{"notEligible":true}';end if;
 if exists(select 1 from jsonb_array_elements(doc#>'{procurement,lines}') x where x->'productId'=to_jsonb(p_product_id)) then return '{"duplicateProduct":true}';end if;
 select x into p from jsonb_array_elements(inv.state->'products') x where x->'id'=to_jsonb(p_product_id);
 if p is null then return '{"missing":true}';end if;
 if nullif(p->>'archivedAt','') is not null or coalesce(p->>'itemType','Producto')<>'Producto' or p?'fractionParentId' or p->'unitInventoryEnabled'='true'::jsonb or p->'priceIncludesTax'='true'::jsonb or jsonb_typeof(p->'cost') is distinct from 'number' then return '{"notEligible":true}';end if;
 if (p->>'cost')::numeric not between 0 and 100000000 or (p->>'cost')::numeric<>round((p->>'cost')::numeric,2) then return '{"notEligible":true}';end if;
 -- Native catalog stores concentration in its name; do not infer equivalence or unit conversion.
 expected_name:=btrim(concat_ws(' ',nullif(btrim(l->>'name'),''),nullif(btrim(l->>'strength'),'')));
 unit_name:=coalesce(nullif(btrim(p->>'baseUnitName'),''),'Unidad');
 if lower(btrim(p->>'name')) is distinct from lower(expected_name) or lower(btrim(coalesce(p->>'presentation',''))) is distinct from lower(btrim(coalesce(l->>'presentation',''))) or lower(btrim(coalesce(p->>'laboratory',''))) is distinct from lower(btrim(coalesce(l->>'laboratory',''))) or lower(unit_name) is distinct from lower(btrim(l->>'unit')) then return '{"productChanged":true}';end if;
 if exists(select 1 from jsonb_array_elements(inv.state->'products') x where x->'id'<>to_jsonb(p_product_id) and nullif(x->>'archivedAt','') is null and lower(btrim(x->>'name'))=lower(expected_name) and lower(btrim(coalesce(x->>'presentation','')))=lower(btrim(coalesce(l->>'presentation',''))) and lower(btrim(coalesce(x->>'laboratory','')))=lower(btrim(coalesce(l->>'laboratory',''))) and lower(coalesce(nullif(btrim(x->>'baseUnitName'),''),'Unidad'))=lower(btrim(l->>'unit'))) then return '{"duplicateProduct":true}';end if;
 next_line:=l||jsonb_build_object('productId',p_product_id,'name',p->>'name','presentation',coalesce(p->>'presentation',''),'laboratory',coalesce(p->>'laboratory',''),'unit',unit_name,'nativeManualOriginal',l,'nativeLinkedAt',clock_timestamp()::text);
 select jsonb_agg(case when x->>'id'=p_line_id::text then next_line else x end order by ord) into next_lines from jsonb_array_elements(doc#>'{procurement,lines}') with ordinality t(x,ord);
 select jsonb_agg(case when x->>'id'=p_id::text then jsonb_set(x,'{procurement,lines}',next_lines) else x end order by ord) into next_rows from jsonb_array_elements(own.state->'purchaseLogistics') with ordinality t(x,ord);
 prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('purchaseLogistics',next_rows));
 exception when serialization_failure then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',p_id,'lineId',p_line_id,'productId',p_product_id,'personalRevision',result->'personal_revision','revision',result->'inventory_revision');
end $$;
revoke all on function farmi_native_auth.purchase_request_link(text,uuid,uuid,bigint,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_request_link(text,uuid,uuid,bigint,uuid,timestamptz) to farmi_native_auth_gateway;
