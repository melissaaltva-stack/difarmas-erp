-- Testing only. Notes become optional; reason, actor, dated immutable reference
-- and exact stock/Kardex reconciliation are still mandatory. No data migration.
set local lock_timeout='5s';
do $migration$
declare body text;
 note_anchor text:=$old$or nullif(btrim(note),'') is null or length(note)>500 or note is distinct from btrim(note)$old$;
 movement_anchor text:=$old$'Baja de inventario · '||reason||' · BAJA-'||ident||' · '||note$old$;
 lot_anchor text:=$old$'Baja · '||reason||' · '||note$old$;
begin
 select pg_get_functiondef('private.farmi_inventory_loss_patch(jsonb,jsonb,jsonb)'::regprocedure) into body;
 if cardinality(string_to_array(body,note_anchor))<>2 or cardinality(string_to_array(body,movement_anchor))<>2 or cardinality(string_to_array(body,lot_anchor))<>2 then raise exception 'Unexpected loss note validator version';end if;
 body:=replace(body,note_anchor,$new$or jsonb_typeof(d->'note') is distinct from 'string' or length(note)>500 or note is distinct from btrim(note)$new$);
 body:=replace(body,movement_anchor,$new$'Baja de inventario · '||reason||' · BAJA-'||ident||(case when note<>'' then ' · '||note else '' end)$new$);
 body:=replace(body,lot_anchor,$new$'Baja · '||reason||(case when note<>'' then ' · '||note else '' end)$new$);
 execute body;
end $migration$;
notify pgrst, 'reload schema';
