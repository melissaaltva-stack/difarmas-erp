-- Allow ordinary pending-order edits to update their printable metadata.
-- Preserve document identity, customer/stock/lot/ledger validation, permissions,
-- revision checks, single-operation rules and all invoiced-order immutability.
-- Replace only the specific guard; do not overwrite later consolidations.
do $migration$
declare definition text; old_fragment text; new_fragment text; occurrences integer;
begin
 definition:=pg_get_functiondef('private.farmi_validate_order_transfer(jsonb,jsonb,jsonb)'::regprocedure);
 old_fragment:=$old$   if old_doc is not null and (old_doc-array['items','lotAllocations','total','customer','customerRtn','updatedAt']) is distinct from (new_doc-array['items','lotAllocations','total','customer','customerRtn','updatedAt']) then raise exception 'Order identity is immutable' using errcode='42501';end if;$old$;
 new_fragment:=$new$   if old_doc is not null and (old_doc-array['items','lotAllocations','total','customer','customerRtn','updatedAt','printDetails']) is distinct from (new_doc-array['items','lotAllocations','total','customer','customerRtn','updatedAt','printDetails']) then raise exception 'Order identity is immutable' using errcode='42501';end if;
   -- The existing editor sends printable details again when saving an order,
   -- including optional customer contact fields absent from older records.
   -- Only the known display fields may change; the original print date stays.
   if old_doc is not null and old_doc->'printDetails' is distinct from new_doc->'printDetails' then
    if jsonb_typeof(new_doc->'printDetails') is distinct from 'object'
       or octet_length((new_doc->'printDetails')::text)>8192 then
     raise exception 'Invalid order print details' using errcode='22023';
    end if;
    if exists(select 1 from jsonb_each(new_doc->'printDetails') f
      where f.key not in ('priceList','date','due','seller','payment','notes','includeNotes','customerPhone','customerAddress')
         or (f.key='includeNotes' and jsonb_typeof(f.value)<>'boolean')
         or (f.key<>'includeNotes' and jsonb_typeof(f.value)<>'string'))
       or length(coalesce(new_doc->'printDetails'->>'notes',''))>500
       or length(coalesce(new_doc->'printDetails'->>'customerPhone',''))>128
       or length(coalesce(new_doc->'printDetails'->>'customerAddress',''))>2000
       or length(coalesce(new_doc->'printDetails'->>'seller',''))>240
       or length(coalesce(new_doc->'printDetails'->>'payment',''))>240
       or length(coalesce(new_doc->'printDetails'->>'priceList',''))>240
       or coalesce(new_doc->'printDetails'->>'date','')!~'^\d{4}-\d{2}-\d{2}$'
       or (coalesce(new_doc->'printDetails'->>'due','')<>'' and new_doc->'printDetails'->>'due'!~'^\d{4}-\d{2}-\d{2}$') then
     raise exception 'Invalid order print fields' using errcode='22023';
    end if;
    if nullif(old_doc->'printDetails'->>'date','') is not null and old_doc->'printDetails'->>'date' is distinct from new_doc->'printDetails'->>'date' then
     raise exception 'Original order print date is immutable' using errcode='42501';
    end if;
    perform (new_doc->'printDetails'->>'date')::date;
    if nullif(new_doc->'printDetails'->>'due','') is not null then perform (new_doc->'printDetails'->>'due')::date;end if;
   end if;$new$;
 occurrences:=(length(definition)-length(replace(definition,old_fragment,'')))/length(old_fragment);
 if occurrences<>1 then raise exception 'Unexpected order validator version; no changes applied';end if;
 execute replace(definition,old_fragment,new_fragment);
end $migration$;
-- Keep this helper private; authenticated clients use the existing atomic RPC.
revoke all on function private.farmi_validate_order_transfer(jsonb,jsonb,jsonb) from public,anon,authenticated;
