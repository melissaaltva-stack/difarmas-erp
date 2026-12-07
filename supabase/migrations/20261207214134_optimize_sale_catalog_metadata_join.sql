-- Compare the catalog by product identifier once, rather than a correlated full-catalog scan per item.
-- The exact JSONB metadata check excludes only stock; existing permissions, stock, revision,
-- duplicate-ID and movement checks remain unchanged. No writes to inventory or sales data.
DO $migration$
DECLARE source text; old_fragment text := $old$if not can_purchase and (exists(select 1 from jsonb_array_elements(old_products) p where not exists(select 1 from jsonb_array_elements(new_products) n where n->'id'=p->'id' and n-'stock'=p-'stock'))
    or exists(select 1 from jsonb_array_elements(new_products) p where not exists(select 1 from jsonb_array_elements(old_products) n where n->'id'=p->'id' and n-'stock'=p-'stock'))) then$old$; new_fragment text := $new$if not can_purchase and exists(
    with before_rows as materialized (select p->'id' id,p-'stock' metadata from jsonb_array_elements(old_products) p),
    after_rows as materialized (select n->'id' id,n-'stock' metadata from jsonb_array_elements(new_products) n)
    select 1 from before_rows b full join after_rows a using(id)
    where b.id is null or a.id is null or b.metadata is distinct from a.metadata
   ) then$new$;
BEGIN
 source := pg_get_functiondef('private.farmi_shared_inventory_commit_core(uuid,timestamptz,jsonb)'::regprocedure);
 IF position(old_fragment in source)=0 THEN
  IF position(new_fragment in source)>0 THEN RETURN; END IF;
  RAISE EXCEPTION 'Unexpected inventory commit definition; migration stopped';
 END IF;
 EXECUTE replace(source,old_fragment,new_fragment);
END
$migration$;

