create or replace function public.farmi_merge_purchase_products(p_products jsonb,p_changed jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare merged jsonb;
begin
 if jsonb_typeof(p_products) is distinct from 'array' or jsonb_typeof(p_changed) is distinct from 'array' or jsonb_array_length(p_changed)=0 then raise exception 'Invalid purchase product delta' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_changed) p where jsonb_typeof(p->'id') is distinct from 'number') or exists(select 1 from jsonb_array_elements(p_changed) p group by p->'id' having count(*)>1) then raise exception 'Invalid or duplicate product identifier' using errcode='22023';end if;
 if exists(with existing as materialized (select p->'id' id from jsonb_array_elements(p_products) p) select 1 from jsonb_array_elements(p_changed) c left join existing e on e.id=c->'id' where e.id is null) then raise exception 'Purchase cannot add catalog products' using errcode='22023';end if;
 select jsonb_agg(coalesce(c.product,p.product) order by p.ord) into merged from jsonb_array_elements(p_products) with ordinality p(product,ord) left join (select x as product,x->'id' as id from jsonb_array_elements(p_changed) x) c on c.id=p.product->'id';
 return merged;
end;$$;
revoke all on function public.farmi_merge_purchase_products(jsonb,jsonb) from public,anon;
grant execute on function public.farmi_merge_purchase_products(jsonb,jsonb) to authenticated;
create or replace function public.farmi_save_purchase_delta(p_inventory_revision uuid,p_personal_revision timestamptz,p_changed_products jsonb,p_patch jsonb)
returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='25s' as $$
declare observed jsonb; merged jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 if jsonb_typeof(p_patch) is distinct from 'object' or p_patch?'products' or not (p_patch?'purchases') or exists(select 1 from jsonb_object_keys(p_patch) k where k not in ('purchases','purchaseCostHistory','inventoryMovements','inventoryLots','lotKardex','payables')) then raise exception 'Invalid purchase patch' using errcode='22023';end if;
 observed:=public.farmi_shared_inventory_read();
 if (observed->>'inventory_revision')::uuid is distinct from p_inventory_revision or (observed->>'personal_revision')::timestamptz is distinct from p_personal_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 merged:=public.farmi_merge_purchase_products(observed->'state'->'products',p_changed_products);
 return public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,p_patch||jsonb_build_object('products',merged));
end;$$;
revoke all on function public.farmi_save_purchase_delta(uuid,timestamptz,jsonb,jsonb) from public,anon;
grant execute on function public.farmi_save_purchase_delta(uuid,timestamptz,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
