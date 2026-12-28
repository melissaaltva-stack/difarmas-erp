-- Additive Testing-only function revision. No catalog/date/stock migration.
-- A physically observed date may be recorded with a loss only when the
-- product is untracked and has no valid registered expiration. A lot's
-- authoritative date never changes and registered dates cannot be overridden.
set local lock_timeout='5s';
do $migration$
declare body text; anchor text:=$needle$ if reason='Vencimiento' then$needle$; detail_anchor text:=$needle$ if tracked then details:=details||jsonb_build_object('lotId',l->>'id');end if;$needle$;
begin
 select pg_get_functiondef('private.farmi_inventory_loss_patch(jsonb,jsonb,jsonb)'::regprocedure) into body;
 if position('Observed expiry can only be supplied for an untracked product' in body)>0 then raise exception 'Observed expiry migration already installed';end if;
 if cardinality(string_to_array(body,anchor))<>2 or cardinality(string_to_array(body,detail_anchor))<>2 then raise exception 'Unexpected inventory loss validator baseline';end if;
 body:=replace(body,anchor,$replacement$ if d?'expirySource' then
  if d->>'expirySource' is distinct from 'observed' or tracked or
   (expire ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(expire,'date'))
   or coalesce(d->>'expiry','') !~ '^\d{4}-\d{2}-\d{2}$' or not coalesce(pg_input_is_valid(d->>'expiry','date'),false)
  then raise exception 'Observed expiry can only be supplied for an untracked product without a valid registered date' using errcode='22023';end if;
  expire:=d->>'expiry';
 end if;
 if reason='Vencimiento' then$replacement$);
 body:=replace(body,detail_anchor,$replacement$ if d?'expirySource' then details:=details||jsonb_build_object('expirySource','observed');end if;
 if tracked then details:=details||jsonb_build_object('lotId',l->>'id');end if;$replacement$);
 execute body;
end $migration$;
notify pgrst, 'reload schema';
