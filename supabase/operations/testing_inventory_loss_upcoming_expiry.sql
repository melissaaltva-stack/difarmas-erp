-- Testing only: authorize a manual early withdrawal within the inventory
-- 120-day window. Retain all exact date, stock, cost, role and ledger checks.
-- This changes only the validator, never existing dates or inventory.
set local lock_timeout='5s';
do $migration$
declare body text;
 reason_anchor text:=$old$not in ('Vencimiento','Deterioro','Rotura','Robo','Faltante','Contaminación','Otros')$old$;
 expiry_anchor text:=$old$ if reason='Vencimiento' then
  if expire !~ '^\d{4}-\d{2}-\d{2}$' or not pg_input_is_valid(expire,'date') then raise exception 'Valid expiration required' using errcode='22023';end if;
  if expire::date>=(clock_timestamp() at time zone 'America/Tegucigalpa')::date then raise exception 'Product is not expired' using errcode='22023';end if;
 end if;$old$;
begin
 select pg_get_functiondef('private.farmi_inventory_loss_patch(jsonb,jsonb,jsonb)'::regprocedure) into body;
 if cardinality(string_to_array(body,reason_anchor))<>2 or cardinality(string_to_array(body,expiry_anchor))<>2 or position('Observed expiry can only be supplied for an untracked product' in body)=0 then raise exception 'Unexpected inventory loss validator baseline';end if;
 body:=replace(body,reason_anchor,$new$not in ('Vencimiento','Próximo a vencer','Deterioro','Rotura','Robo','Faltante','Contaminación','Otros')$new$);
 body:=replace(body,expiry_anchor,$new$ if reason in ('Vencimiento','Próximo a vencer') then
  if expire !~ '^\d{4}-\d{2}-\d{2}$' or not pg_input_is_valid(expire,'date') then raise exception 'Valid expiration required' using errcode='22023';end if;
  if reason='Vencimiento' and expire::date>=(clock_timestamp() at time zone 'America/Tegucigalpa')::date then raise exception 'Product is not expired' using errcode='22023';end if;
  if reason='Próximo a vencer' and (expire::date-(clock_timestamp() at time zone 'America/Tegucigalpa')::date not between 0 and 120) then raise exception 'Product is not within upcoming expiry window' using errcode='22023';end if;
 end if;$new$);
 execute body;
end $migration$;
notify pgrst, 'reload schema';
