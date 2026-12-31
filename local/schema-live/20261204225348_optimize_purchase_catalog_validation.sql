DO $migration$
DECLARE d text; revised text;
BEGIN
 d:=pg_get_functiondef('private.farmi_validate_purchase(jsonb,jsonb,jsonb)'::regprocedure);
 revised:=replace(d,
 'if exists(select 1 from jsonb_array_elements(old_products) o where not exists(select 1 from jsonb_array_elements(new_products) n where n->''id''=o->''id'')) or exists(select 1 from jsonb_array_elements(new_products) n where not exists(select 1 from jsonb_array_elements(old_products) o where n->''id''=o->''id'')) then raise exception ''Purchase cannot add or remove catalog products'' using errcode=''22023'';end if;',
 'if exists(with before_ids as materialized (select p->''id'' as id from jsonb_array_elements(old_products) p), after_ids as materialized (select p->''id'' as id from jsonb_array_elements(new_products) p) select 1 from before_ids b full join after_ids a on a.id=b.id where b.id is null or a.id is null) then raise exception ''Purchase cannot add or remove catalog products'' using errcode=''22023'';end if;');
 if revised=d then raise exception 'Unexpected purchase membership check';end if;
 d:=revised;
 revised:=replace(d,
 'if exists(select 1 from jsonb_array_elements(old_products) o join jsonb_array_elements(new_products) n on n->''id''=o->''id'' where not exists(select 1 from jsonb_array_elements(moves_added) m where m->''productId''=o->''id'') and n is distinct from o) then raise exception ''Purchase cannot modify unrelated products'' using errcode=''22023'';end if;',
 'if exists(with before_rows as materialized (select p->''id'' as id,p as product from jsonb_array_elements(old_products) p), after_rows as materialized (select p->''id'' as id,p as product from jsonb_array_elements(new_products) p), affected as materialized (select m->''productId'' as id from jsonb_array_elements(moves_added) m) select 1 from before_rows b join after_rows a on a.id=b.id where not exists(select 1 from affected m where m.id=b.id) and a.product is distinct from b.product) then raise exception ''Purchase cannot modify unrelated products'' using errcode=''22023'';end if;');
 if revised=d then raise exception 'Unexpected purchase unrelated-products check';end if;
 execute revised;
END $migration$;
