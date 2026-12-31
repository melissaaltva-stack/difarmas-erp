DO $migration$
DECLARE d text; revised text;
BEGIN
 d:=pg_get_functiondef('public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb)'::regprocedure);
 revised:=replace(d,
 'exists(select 1 from jsonb_array_elements(current_products) p where not exists(select 1 from jsonb_array_elements(next_products) n where n->''id''=p->''id'' and n-''stock''=p-''stock''))',
 'exists(with before_rows as materialized (select p->''id'' id,p-''stock'' metadata from jsonb_array_elements(current_products) p), after_rows as materialized (select n->''id'' id,n-''stock'' metadata from jsonb_array_elements(next_products) n) select 1 from before_rows b where not exists(select 1 from after_rows a where a.id=b.id and a.metadata=b.metadata))');
 if revised=d then raise exception 'Unexpected invoice catalog validator version';end if;
 execute revised;
 d:=pg_get_functiondef('private.farmi_validate_order_transfer(jsonb,jsonb,jsonb)'::regprocedure);
 revised:=replace(d,
 'exists(select 1 from jsonb_array_elements(old_products) o where not exists(select 1 from jsonb_array_elements(new_products) n where n->''id''=o->''id'' and n-''stock''=o-''stock'')) or exists(select 1 from jsonb_array_elements(new_products) n where not exists(select 1 from jsonb_array_elements(old_products) o where o->''id''=n->''id''))',
 'exists(with before_rows as materialized (select o->''id'' id,o-''stock'' metadata from jsonb_array_elements(old_products) o), after_rows as materialized (select n->''id'' id,n-''stock'' metadata from jsonb_array_elements(new_products) n) select 1 from before_rows b where not exists(select 1 from after_rows a where a.id=b.id and a.metadata=b.metadata)) or exists(with before_ids as materialized (select o->''id'' id from jsonb_array_elements(old_products) o), after_ids as materialized (select n->''id'' id from jsonb_array_elements(new_products) n) select 1 from after_ids a where not exists(select 1 from before_ids b where b.id=a.id))');
 if revised=d then raise exception 'Unexpected logistics catalog validator version';end if;
 execute revised;
END $migration$;
