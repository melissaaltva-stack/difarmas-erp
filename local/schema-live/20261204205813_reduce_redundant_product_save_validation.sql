DO $migration$
DECLARE d text; revised text;
BEGIN
 d:=pg_get_functiondef('private.farmi_validate_fraction(jsonb,jsonb)'::regprocedure);
 revised:=replace(d,
 'select coalesce(jsonb_agg(n),''[]'') into added from jsonb_array_elements(new_moves) n where not old_moves @> jsonb_build_array(n);',
 'if new_moves is not distinct from old_moves then added:=''[]''::jsonb; else select coalesce(jsonb_agg(n),''[]'') into added from jsonb_array_elements(new_moves) n where not old_moves @> jsonb_build_array(n); end if;');
 if revised=d then raise exception 'Unexpected fraction function version'; end if;
 d:=revised;
 revised:=replace(d,
 'if exists(select 1 from jsonb_array_elements(old_products) o join jsonb_array_elements(new_products) n on n->''id''=o->''id''',
 'if exists(with old_fields as materialized (select jsonb_build_object(''id'',p->''id'',''fractionParentId'',p->''fractionParentId'',''fractionUnitsPerPresentation'',p->''fractionUnitsPerPresentation'',''fractionBaseUnitName'',p->''fractionBaseUnitName'',''fractionPresentationName'',p->''fractionPresentationName'') || case when p?''fractionPackageUnits'' then jsonb_build_object(''fractionPackageUnits'',p->''fractionPackageUnits'') else ''{}''::jsonb end as o from jsonb_array_elements(old_products) p), new_fields as materialized (select jsonb_build_object(''id'',p->''id'',''fractionParentId'',p->''fractionParentId'',''fractionUnitsPerPresentation'',p->''fractionUnitsPerPresentation'',''fractionBaseUnitName'',p->''fractionBaseUnitName'',''fractionPresentationName'',p->''fractionPresentationName'',''fractionPackageUnits'',p->''fractionPackageUnits'') as n from jsonb_array_elements(new_products) p) select 1 from old_fields join new_fields on n->''id''=o->''id''');
 -- Preserve missing versus JSON null distinctions: use original function for field comparison.
 -- Only skip the provably identical movement comparison in this migration.
 execute d;
 d:=pg_get_functiondef('private.farmi_shared_inventory_commit_core(uuid,timestamptz,jsonb)'::regprocedure);
 revised:=replace(d,
 'if exists(select 1 from jsonb_array_elements(old_movements) m where not new_movements @> jsonb_build_array(m)) or
     exists(select 1 from jsonb_array_elements(coalesce(inv.state->''lotKardex'',''[]'')) m where not coalesce(next_inv->''lotKardex'',''[]'') @> jsonb_build_array(m))
  then raise exception ''Inventory history is immutable'' using errcode=''42501''; end if;',
 'if old_movements is distinct from new_movements then
    if exists(select 1 from jsonb_array_elements(old_movements) m where not new_movements @> jsonb_build_array(m)) then raise exception ''Inventory history is immutable'' using errcode=''42501''; end if;
   end if;
   if coalesce(inv.state->''lotKardex'',''[]'') is distinct from coalesce(next_inv->''lotKardex'',''[]'') then
    if exists(select 1 from jsonb_array_elements(coalesce(inv.state->''lotKardex'',''[]'')) m where not coalesce(next_inv->''lotKardex'',''[]'') @> jsonb_build_array(m)) then raise exception ''Inventory history is immutable'' using errcode=''42501''; end if;
   end if;');
 if revised=d then raise exception 'Unexpected inventory core version';end if;
 execute revised;
END $migration$;
