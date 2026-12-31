create or replace function public.farmi_expand_product_fields(p_state jsonb,p_fields jsonb,p_removed text[],p_is_new boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare previous jsonb; matches int;
begin
 if jsonb_typeof(p_fields) is distinct from 'object' or jsonb_typeof(p_fields->'id') is distinct from 'number' or p_is_new is null or coalesce('id'=any(p_removed),false) then raise exception 'Invalid product fields' using errcode='22023';end if;
 if p_is_new then
  if coalesce(cardinality(p_removed),0)>0 then raise exception 'Invalid new product fields' using errcode='22023';end if;
  return p_fields;
 end if;
 select count(*) into matches from jsonb_array_elements(coalesce(p_state->'products','[]'::jsonb)) p where p->'id'=p_fields->'id';
 if matches<>1 then raise exception 'Product identifier conflict' using errcode='40001';end if;
 select p into previous from jsonb_array_elements(coalesce(p_state->'products','[]'::jsonb)) p where p->'id'=p_fields->'id';
 return (previous-coalesce(p_removed,array[]::text[]))||p_fields;
end;$$;
revoke all on function public.farmi_expand_product_fields(jsonb,jsonb,text[],boolean) from public,anon;
grant execute on function public.farmi_expand_product_fields(jsonb,jsonb,text[],boolean) to authenticated;
create or replace function public.farmi_save_product_fields(p_expected_revision timestamptz,p_fields jsonb,p_removed text[],p_is_new boolean,p_movement jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare current_state jsonb; current_revision timestamptz; next_revision timestamptz; patch jsonb; product jsonb;
begin
 if auth.uid() is null or p_expected_revision is null then raise exception 'Authentication and revision required' using errcode='42501';end if;
 select state,updated_at into current_state,current_revision from public.erp_state where user_id=auth.uid() for update;
 if not found or current_revision is distinct from p_expected_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 product:=public.farmi_expand_product_fields(current_state,p_fields,p_removed,p_is_new);
 patch:=public.farmi_build_product_patch(current_state,product,p_is_new,p_movement);
 next_revision:=greatest(clock_timestamp(),current_revision+interval '1 millisecond');
 update public.erp_state set state=current_state||patch,updated_at=next_revision where user_id=auth.uid() and updated_at=current_revision returning updated_at into next_revision;
 if not found then raise exception 'Product update not permitted' using errcode='42501';end if;
 return jsonb_build_object('updated_at',next_revision);
end;$$;
revoke all on function public.farmi_save_product_fields(timestamptz,jsonb,text[],boolean,jsonb) from public,anon;
grant execute on function public.farmi_save_product_fields(timestamptz,jsonb,text[],boolean,jsonb) to authenticated;
create or replace function public.farmi_save_shared_product_fields(p_inventory_revision uuid,p_personal_revision timestamptz,p_fields jsonb,p_removed text[],p_is_new boolean,p_movement jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare observed jsonb; patch jsonb; product jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 observed:=public.farmi_shared_inventory_read();
 if (observed->>'inventory_revision')::uuid is distinct from p_inventory_revision or (observed->>'personal_revision')::timestamptz is distinct from p_personal_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 product:=public.farmi_expand_product_fields(observed->'state',p_fields,p_removed,p_is_new);
 patch:=public.farmi_build_product_patch(observed->'state',product,p_is_new,p_movement);
 return public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,patch);
end;$$;
revoke all on function public.farmi_save_shared_product_fields(uuid,timestamptz,jsonb,text[],boolean,jsonb) from public,anon;
grant execute on function public.farmi_save_shared_product_fields(uuid,timestamptz,jsonb,text[],boolean,jsonb) to authenticated;
