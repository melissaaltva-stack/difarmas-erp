-- Testing: authorized manual lot additions, preserving the existing FEFO validator.
-- Replace only the receipt branch boundary; fail closed if the installed version differs.
do $migration$
declare body text; anchor text:=$anchor$   else
    if not old_active @> jsonb_build_array(lot_row->'productId')$anchor$;
begin
 select pg_get_functiondef('private.farmi_validate_fefo(jsonb,jsonb,jsonb)'::regprocedure) into body;
 if position('Manual lot requires inventory authorization and audited entry' in body)>0 then return;end if;
 if (length(body)-length(replace(body,anchor,'')))<>length(anchor) then raise exception 'Unexpected FEFO validator version';end if;
 execute replace(body,anchor,$replacement$   elsif lot_row->>'sourceReference'='ALTA MANUAL DE LOTE' then
    -- Keep manual entries independent of purchasing and require an audited stock adjustment.
    if not private.farmi_has_module(p_meta,array['inventario']) or not old_active @> jsonb_build_array(lot_row->'productId') or lot_row->'quantityReceived' is distinct from lot_row->'quantityRemaining' or
      (select count(*) from jsonb_array_elements(next_kardex) with ordinality z(m,i) where i>jsonb_array_length(old_kardex) and m->'lotId'=lot_row->'id')<>1 or
      not exists(select 1 from jsonb_array_elements(next_kardex) with ordinality z(m,i) where i>jsonb_array_length(old_kardex) and m->'lotId'=lot_row->'id' and m->>'type'='Ajuste' and m->>'reference'='AJUSTE MANUAL' and m->'stockBefore'='0'::jsonb and m->'stockAfter'=lot_row->'quantityReceived' and m->'quantity'=lot_row->'quantityReceived' and nullif(btrim(m->>'note'),'') is not null)
    then raise exception 'Manual lot requires inventory authorization and audited entry' using errcode='42501';end if;
    if not exists(
      select 1 from jsonb_array_elements(coalesce(inv->'products','[]')) p join jsonb_array_elements(next_products) n on n->'id'=p->'id'
      cross join lateral (select sum((l->>'quantityReceived')::numeric) qty from jsonb_array_elements(next_lots) l where l->'productId'=p->'id' and l->>'sourceReference'='ALTA MANUAL DE LOTE' and not exists(select 1 from jsonb_array_elements(old_lots) o where o->'id'=l->'id')) added
      cross join lateral jsonb_array_elements(coalesce(p_patch->'inventoryMovements','[]')) with ordinality z(m,i)
      where p->'id'=lot_row->'productId' and i>jsonb_array_length(coalesce(inv->'inventoryMovements','[]')) and m->'productId'=p->'id' and m->>'type'='Ajuste' and m->'stockBefore'=p->'stock' and m->'stockAfter'=n->'stock' and (m->>'quantity')::numeric=added.qty and (n->>'stock')::numeric=(p->>'stock')::numeric+added.qty and nullif(btrim(m->>'note'),'') is not null
    ) then raise exception 'Manual lot entry must reconcile with inventory adjustment' using errcode='22023';end if;
   else
    if not old_active @> jsonb_build_array(lot_row->'productId')$replacement$);
end
$migration$;
