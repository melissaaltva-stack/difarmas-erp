create or replace function public.farmi_save_catalog_delta(p_inventory_revision uuid,p_personal_revision timestamptz,p_changed_products jsonb,p_patch jsonb)
returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='25s' as $$
declare observed jsonb; merged jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 if jsonb_typeof(p_patch) is distinct from 'object' or p_patch?'products' then raise exception 'Invalid catalog patch' using errcode='22023';end if;
 observed:=public.farmi_shared_inventory_read();
 if (observed->>'inventory_revision')::uuid is distinct from p_inventory_revision or (observed->>'personal_revision')::timestamptz is distinct from p_personal_revision then raise exception 'Snapshot revision conflict' using errcode='40001';end if;
 merged:=public.farmi_merge_purchase_products(observed->'state'->'products',p_changed_products);
 return public.farmi_shared_inventory_commit(p_inventory_revision,p_personal_revision,p_patch||jsonb_build_object('products',merged));
end;$$;
revoke all on function public.farmi_save_catalog_delta(uuid,timestamptz,jsonb,jsonb) from public,anon;
grant execute on function public.farmi_save_catalog_delta(uuid,timestamptz,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
