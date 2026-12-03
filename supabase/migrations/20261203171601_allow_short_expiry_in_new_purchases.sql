-- Nueva compra can receive dated FEFO lots with less than six months remaining.
-- Keep the previous cutoff for receipts tied to a logistics order.
do $migration$
declare
  definition text := pg_get_functiondef('private.farmi_validate_fefo(jsonb,jsonb,jsonb)'::regprocedure);
  old_rule constant text := $rule$expiry_date<(today+interval '6 months')::date$rule$;
  logistics_rule constant text := $rule$(coalesce(p_patch->'purchaseLogistics',p_old->'purchaseLogistics','[]') is distinct from coalesce(p_old->'purchaseLogistics','[]') and expiry_date<(today+interval '6 months')::date)$rule$;
begin
  if strpos(definition, logistics_rule) > 0 then
    return;
  end if;
  if (length(definition) - length(replace(definition, old_rule, ''))) <> length(old_rule) then
    raise exception 'Expected exactly one FEFO purchase expiry cutoff';
  end if;
  execute replace(definition, old_rule, logistics_rule);
end
$migration$;
