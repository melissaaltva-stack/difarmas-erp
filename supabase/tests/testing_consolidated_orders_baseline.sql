-- CI ONLY: schema-only definition from Testing migration 20261212172334.
-- Source MD5 34279dcdc2dda8d39c2ca4955a2b27c2. Do not apply to a live project.
-- Permit multiple pending reservations to convert atomically into ONE standard invoice.
-- Preserve the existing single-order checks, revision locks, permissions and pricing validation.
do $migration$
declare d text; original text; old_fragment text; new_fragment text;
begin
 d:=pg_get_functiondef('private.farmi_validate_order_transfer(jsonb,jsonb,jsonb)'::regprocedure);
 original:=d;
 old_fragment:=$old$  if changed_count<>1 then raise exception 'One order change per transaction' using errcode='22023';end if;$old$;
 new_fragment:=$new$  if changed_count>1 then
   -- Multi-order changes are allowed ONLY as immutable conversion to the same new invoice.
   if not p_patch?'sales' or jsonb_typeof(p_patch->'sales') is distinct from 'array'
    or not private.farmi_has_module(p_meta,array['facturacion_estandar'])
    or new_products is distinct from old_products or new_moves is distinct from old_moves
    or new_lots is distinct from old_lots or new_kardex is distinct from old_kardex
    or coalesce(p_patch->'fefoProductIds',active) is distinct from active then
    raise exception 'Consolidated orders require one invoice without stock movements' using errcode='22023';
   end if;
   if jsonb_array_length(p_patch->'sales')<>jsonb_array_length(coalesce(p_old->'sales','[]'))+1
    or exists(select 1 from jsonb_array_elements(coalesce(p_old->'sales','[]')) s where not (p_patch->'sales') @> jsonb_build_array(s)) then
    raise exception 'Consolidation requires exactly one new invoice' using errcode='22023';
   end if;
   select s into new_doc from jsonb_array_elements(p_patch->'sales') s where not coalesce(p_old->'sales','[]') @> jsonb_build_array(s);
   if new_doc->>'type' is distinct from 'factura_estandar' or jsonb_typeof(new_doc->'id') is distinct from 'number'
    or exists(select 1 from jsonb_array_elements(old_orders) o full join jsonb_array_elements(new_orders) n on o->'id'=n->'id'
      where o is distinct from n and (o is null or n is null or o->>'status' is distinct from 'Pendiente' or o?'invoiceId'
       or n->>'status' is distinct from 'Facturado' or n->'invoiceId' is distinct from new_doc->'id'
       or (o-array['status','invoiceId','updatedAt']) is distinct from (n-array['status','invoiceId','updatedAt']))) then
    raise exception 'Only pending orders can be linked unchanged to the same new invoice' using errcode='22023';
   end if;
   return;
  end if;
  if changed_count<>1 then raise exception 'One order change per transaction' using errcode='22023';end if;$new$;
 if strpos(d,old_fragment)=0 then raise exception 'Unexpected order validator version';end if;
 d:=replace(d,old_fragment,new_fragment);if d=original then raise exception 'No change to order validator';end if;execute d;

 d:=pg_get_functiondef('public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb)'::regprocedure);
 original:=d;
 old_fragment:=$old$    if matched_orders<>1 or new_sale->>'type'<>'factura_estandar' then raise exception 'Invalid reserved order conversion' using errcode='22023';end if;
    select o,n into reserved_order,converted_order from jsonb_array_elements(personal_state->'orders') o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id'
    where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=new_sale->'id';
    if (converted_order-array['status','invoiceId','updatedAt']) is distinct from (reserved_order-array['status','invoiceId','updatedAt']) then raise exception 'Reserved order details changed' using errcode='22023';end if;
    if exists(select 1 from jsonb_array_elements(personal_state->'orders') o where o->'id'<>reserved_order->'id' and not (p_patch->'orders') @> jsonb_build_array(o))
       or jsonb_array_length(p_patch->'orders')<>jsonb_array_length(personal_state->'orders') then raise exception 'Unrelated order change' using errcode='22023';end if;$old$;
 new_fragment:=$new$    if matched_orders<1 or new_sale->>'type'<>'factura_estandar' then raise exception 'Invalid reserved order conversion' using errcode='22023';end if;
    if matched_orders=1 then
     select o,n into reserved_order,converted_order from jsonb_array_elements(personal_state->'orders') o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id'
     where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=new_sale->'id';
     if (converted_order-array['status','invoiceId','updatedAt']) is distinct from (reserved_order-array['status','invoiceId','updatedAt']) then raise exception 'Reserved order details changed' using errcode='22023';end if;
     if exists(select 1 from jsonb_array_elements(personal_state->'orders') o where o->'id'<>reserved_order->'id' and not (p_patch->'orders') @> jsonb_build_array(o))
       or jsonb_array_length(p_patch->'orders')<>jsonb_array_length(personal_state->'orders') then raise exception 'Unrelated order change' using errcode='22023';end if;
    else
     -- Verify every selected reservation, the invoice customer and the original agreed amounts.
     if not private.farmi_has_module(meta,array['facturacion_estandar']) then raise exception 'Consolidation permission required' using errcode='42501';end if;
     if exists(select 1 from jsonb_array_elements(personal_state->'orders') o full join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id'
       where o is distinct from n and (o is null or n is null or o->>'status' is distinct from 'Pendiente' or o?'invoiceId'
        or n->>'status' is distinct from 'Facturado' or n->'invoiceId' is distinct from new_sale->'id'
        or (o-array['status','invoiceId','updatedAt']) is distinct from (n-array['status','invoiceId','updatedAt'])
        or (case when lower(btrim(coalesce(o->>'customer','')))='consumidor final' then '' else lower(btrim(coalesce(o->>'customer',''))) end)
          is distinct from (case when lower(btrim(coalesce(new_sale->>'customer','')))='consumidor final' then '' else lower(btrim(coalesce(new_sale->>'customer',''))) end)
        or lower(btrim(coalesce(o->>'customerRtn',''))) is distinct from lower(btrim(coalesce(new_sale->>'customerRtn',''))))) then
       raise exception 'Consolidated orders must share the invoice customer and remain unchanged' using errcode='22023';
     end if;
     if abs((new_sale->>'total')::numeric-(select sum((o->>'total')::numeric) from jsonb_array_elements(personal_state->'orders') o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id' where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=new_sale->'id'))>0.011 then
      raise exception 'Consolidated invoice total differs from reserved orders' using errcode='22023';
     end if;
     if exists(
      with reserved as (
       select i->>'id' pid,sum((i->>'qty')::numeric*(i->>'price')::numeric*
        (1+case when i->'taxEnabled'='true' and i->'priceIncludesTax' is distinct from 'true'::jsonb then coalesce((i->>'taxRate')::numeric,15)/100 else 0 end)) gross
       from jsonb_array_elements(personal_state->'orders') o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id'
       cross join lateral jsonb_array_elements(o->'items') i
       where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=new_sale->'id' group by 1
      ), billed as (select i->>'productId' pid,sum((i->>'lineTotal')::numeric) gross from jsonb_array_elements(new_sale->'items') i group by 1)
      select 1 from reserved r full join billed b using(pid) where r.pid is null or b.pid is null or abs(r.gross-b.gross)>0.011
     ) then raise exception 'Consolidated product amounts differ from reserved orders' using errcode='22023';end if;
     select jsonb_build_object('items',coalesce(jsonb_agg(i order by (o->>'id')::numeric,ord),'[]'::jsonb)) into reserved_order
     from jsonb_array_elements(personal_state->'orders') o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id'
     cross join lateral jsonb_array_elements(o->'items') with ordinality z(i,ord)
     where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=new_sale->'id';
    end if;$new$;
 if strpos(d,old_fragment)=0 then raise exception 'Unexpected invoice commit version';end if;
 d:=replace(d,old_fragment,new_fragment);if d=original then raise exception 'No change to invoice commit';end if;execute d;

 d:=pg_get_functiondef('private.farmi_validate_fefo(jsonb,jsonb,jsonb)'::regprocedure);
 original:=d;
 old_fragment:=$old$    select o into reserved_order from jsonb_array_elements(coalesce(p_old->'orders','[]')) o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id' where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=sale_row->'id';$old$;
 new_fragment:=$new$    select case when count(distinct o->>'id')>0 then jsonb_build_object('lotAllocations',coalesce(jsonb_agg(a order by (o->>'id')::numeric,ord) filter(where a is not null),'[]'::jsonb)) else null end into reserved_order
    from jsonb_array_elements(coalesce(p_old->'orders','[]')) o join jsonb_array_elements(p_patch->'orders') n on n->'id'=o->'id'
    left join lateral jsonb_array_elements(coalesce(o->'lotAllocations','[]')) with ordinality z(a,ord) on true
    where o->>'status'='Pendiente' and n->>'status'='Facturado' and n->'invoiceId'=sale_row->'id';$new$;
 if strpos(d,old_fragment)=0 then raise exception 'Unexpected FEFO validator version';end if;
 d:=replace(d,old_fragment,new_fragment);if d=original then raise exception 'No change to FEFO validator';end if;execute d;
end $migration$;
