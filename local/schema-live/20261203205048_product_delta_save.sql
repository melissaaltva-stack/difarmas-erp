create or replace function public.farmi_build_product_patch(p_state jsonb,p_product jsonb,p_is_new boolean,p_movement jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare products jsonb:=coalesce(p_state->'products','[]'::jsonb); movements jsonb:=coalesce(p_state->'inventoryMovements','[]'::jsonb); matches int; patch jsonb;
begin
 if jsonb_typeof(p_product) is distinct from 'object' or jsonb_typeof(p_product->'id') is distinct from 'number' or (p_product->>'id')::numeric<=0 or (p_product->>'id')::numeric<>trunc((p_product->>'id')::numeric) or nullif(btrim(p_product->>'name'),'') is null or p_is_new is null then raise exception 'Invalid product' using errcode='22023';end if;
 select count(*) into matches from jsonb_array_elements(products) p where p->'id'=p_product->'id';
 if (p_is_new and matches<>0) or (not p_is_new and matches<>1) then raise exception 'Product identifier conflict' using errcode='40001';end if;
 if p_is_new then products:=products||jsonb_build_array(p_product);
 else select coalesce(jsonb_agg(case when p->'id'=p_product->'id' then p_product else p end order by ord),'[]'::jsonb) into products from jsonb_array_elements(products) with ordinality as x(p,ord);end if;
 patch:=jsonb_build_object('products',products);
 if p_movement is not null and p_movement<>'null'::jsonb then
  if jsonb_typeof(p_movement) is distinct from 'object' or p_movement->'productId' is distinct from p_product->'id' or p_movement->>'type' is distinct from 'Ajuste' or p_movement->'id' is null or exists(select 1 from jsonb_array_elements(movements) m where m->'id'=p_movement->'id') then raise exception 'Invalid product movement' using errcode='22023';end if;
  patch:=patch||jsonb_build_object('inventoryMovements',movements||jsonb_build_array(p_movement));
 end if;
 return patch;
end;$$;
revoke all on function public.farmi_build_product_patch(jsonb,jsonb,boolean,jsonb) from public,anon;
grant execute on function public.farmi_build_product_patch(jsonb,jsonb,boolean,jsonb) to authenticated;
create or replace function public.farmi_save_product_delta(p_expected_revision timestamptz,p_product jsonb,p_is_new boolean,p_movement jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare current_state jsonb; current_revision timestamptz; next_revision timestamptz; patch jsonb;
begin
 if auth.uid() is null or p_expected_revision is null then raise exception 'Authentication and revision required' using errcode='42501';end if;
 select state,updated_at into current_state,current_revision from public.erp_state where user_id=auth.uid() for update;
 if not found or current_revision is distinct from p_expected_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 patch:=public.farmi_build_product_patch(current_state,p_product,p_is_new,p_movement);
 next_revision:=greatest(clock_timestamp(),current_revision+interval '1 millisecond');
 update public.erp_state set state=current_state||patch,updated_at=next_revision where user_id=auth.uid() and updated_at=current_revision returning updated_at into next_revision;
 if not found then raise exception 'Product update not permitted' using errcode='42501';end if;
 return jsonb_build_object('updated_at',next_revision);
end;$$;
revoke all on function public.farmi_save_product_delta(timestamptz,jsonb,boolean,jsonb) from public,anon;
grant execute on function public.farmi_save_product_delta(timestamptz,jsonb,boolean,jsonb) to authenticated;
create or replace function public.farmi_save_shared_product_delta(p_inventory_revision uuid,p_personal_revision timestamptz,p_product jsonb,p_is_new boolean,p_movement jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare observed jsonb; patch jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 observed:=public.farmi_shared_inventory_read();
 if (observed->>'inventory_revision')::uuid is distinct from p_inventory_revision or (observed->>'personal_revision')::timestamptz is distinct from p_personal_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 patch:=public.farmi_build_product_patch(observed->'state',p_product,p_is_new,p_movement);
 return public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,patch);
end;$$;
revoke all on function public.farmi_save_shared_product_delta(uuid,timestamptz,jsonb,boolean,jsonb) from public,anon;
grant execute on function public.farmi_save_shared_product_delta(uuid,timestamptz,jsonb,boolean,jsonb) to authenticated;
