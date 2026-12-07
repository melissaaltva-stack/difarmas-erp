-- Preserve all existing validation and authorization; materialize narrow join keys before comparisons.
DO $migration$
DECLARE source text; old_fragment text; new_fragment text;
BEGIN
 source:=pg_get_functiondef('private.farmi_guard_product_removal()'::regprocedure);
 old_fragment:=$old$for p in select value from jsonb_array_elements(coalesce(OLD.state->'products','[]')) o
  where not exists(select 1 from jsonb_array_elements(NEW.state->'products') n where n->'id'=o.value->'id')$old$;
 new_fragment:=$new$for p in
  with old_rows as materialized (select o.value as product,o.value->'id' as id from jsonb_array_elements(coalesce(OLD.state->'products','[]')) o),
       new_ids as materialized (select n->'id' as id from jsonb_array_elements(NEW.state->'products') n)
  select o.product from old_rows o where not exists(select 1 from new_ids n where n.id=o.id)$new$;
 IF position(old_fragment in source)=0 THEN
  IF position(new_fragment in source)=0 THEN RAISE EXCEPTION 'Unexpected definition: farmi_guard_product_removal'; END IF;
 ELSE EXECUTE replace(source,old_fragment,new_fragment); END IF;
 source:=pg_get_functiondef('private.farmi_validate_fraction(jsonb,jsonb)'::regprocedure);
 old_fragment:=$old$if exists(select 1 from jsonb_array_elements(old_products) o join jsonb_array_elements(new_products) n on n->'id'=o->'id'
 where o->'fractionParentId' is distinct from n->'fractionParentId' or o->'fractionUnitsPerPresentation' is distinct from n->'fractionUnitsPerPresentation'
 or o->'fractionBaseUnitName' is distinct from n->'fractionBaseUnitName' or o->'fractionPresentationName' is distinct from n->'fractionPresentationName'
 or (o?'fractionPackageUnits' and o->'fractionPackageUnits' is distinct from n->'fractionPackageUnits'))$old$;
 new_fragment:=$new$if exists(
 with before_rows as materialized (select o->'id' id,o->'fractionParentId' parent,o->'fractionUnitsPerPresentation' units,o->'fractionBaseUnitName' base_name,o->'fractionPresentationName' presentation,o?'fractionPackageUnits' has_package,o->'fractionPackageUnits' package from jsonb_array_elements(old_products) o),
 after_rows as materialized (select n->'id' id,n->'fractionParentId' parent,n->'fractionUnitsPerPresentation' units,n->'fractionBaseUnitName' base_name,n->'fractionPresentationName' presentation,n->'fractionPackageUnits' package from jsonb_array_elements(new_products) n)
 select 1 from before_rows o join after_rows n using(id)
 where o.parent is distinct from n.parent or o.units is distinct from n.units
 or o.base_name is distinct from n.base_name or o.presentation is distinct from n.presentation
 or (o.has_package and o.package is distinct from n.package))$new$;
 IF position(old_fragment in source)=0 THEN
  IF position(new_fragment in source)=0 THEN RAISE EXCEPTION 'Unexpected definition: farmi_validate_fraction'; END IF;
 ELSE EXECUTE replace(source,old_fragment,new_fragment); END IF;
 source:=pg_get_functiondef('private.farmi_validate_fraction(jsonb,jsonb)'::regprocedure);
 old_fragment:=$old$if exists(select 1 from jsonb_array_elements(new_products) n where (n?'fractionParentId' and not exists(select 1 from jsonb_array_elements(old_products) o where o->'id'=n->'id')) or (n?'fractionPackageUnits' and not exists(select 1 from jsonb_array_elements(old_products) o where o->'id'=n->'id' and o?'fractionPackageUnits')))$old$;
 new_fragment:=$new$if exists(
 with before_rows as materialized (select o->'id' id,o?'fractionPackageUnits' has_package from jsonb_array_elements(old_products) o),
 after_rows as materialized (select n->'id' id,n?'fractionParentId' has_parent,n?'fractionPackageUnits' has_package from jsonb_array_elements(new_products) n)
 select 1 from after_rows n where (n.has_parent and not exists(select 1 from before_rows o where o.id=n.id)) or (n.has_package and not exists(select 1 from before_rows o where o.id=n.id and o.has_package)))$new$;
 IF position(old_fragment in source)=0 THEN
  IF position(new_fragment in source)=0 THEN RAISE EXCEPTION 'Unexpected definition: farmi_validate_fraction'; END IF;
 ELSE EXECUTE replace(source,old_fragment,new_fragment); END IF;
 source:=pg_get_functiondef('public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb)'::regprocedure);
 old_fragment:=$old$select 1 from before_rows b where not exists(select 1 from after_rows a where a.id=b.id and a.metadata=b.metadata)$old$;
 new_fragment:=$new$select 1 from before_rows b left join after_rows a on a.id=b.id where a.id is null or a.metadata is distinct from b.metadata$new$;
 IF position(old_fragment in source)=0 THEN
  IF position(new_fragment in source)=0 THEN RAISE EXCEPTION 'Unexpected definition: farmi_shared_inventory_commit'; END IF;
 ELSE EXECUTE replace(source,old_fragment,new_fragment); END IF;
END
$migration$;

