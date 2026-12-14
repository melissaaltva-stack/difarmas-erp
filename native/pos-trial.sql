-- Internal native transaction prototype. NOT granted to the HTTP gateway.
-- Only synthetic commercial POS series PILOTO- and exempt single-price-list cash sales.
create function private.farmi_native_pos_trial_commit(p_digest text,p_revision uuid,p_operation uuid,p_items jsonb,p_expected_total numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; existing jsonb; preview jsonb; cfg jsonb; candidate jsonb; line jsonb; p jsonb; a jsonb; lot jsonb; products jsonb; lots jsonb; allocations jsonb:='[]'; new_ledger jsonb:='[]'; new_moves jsonb:='[]'; sale_lines jsonb:='[]'; sale jsonb; patch jsonb; result jsonb; mode text; sale_id bigint; next_id bigint; q numeric; bal numeric; unit_cost numeric; total_cost numeric:=0; revenue numeric; price numeric; total numeric; stamp text; prev_claims text;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_operation is null or p_revision is null or p_expected_total is null or p_expected_total not between 0.01 and 1000000000000 or p_expected_total<>round(p_expected_total,2) then return '{"invalid":true}';end if;
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Inventory unavailable';end if;
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid for update;
 if not found then return '{"notEligible":true}';end if;
 cfg:=own.state->'settings';
 -- No production or fiscal numbering may be used. The fixture explicitly configures PILOTO-.
 if cfg#>>'{documentNumbering,factura,prefix}' is distinct from 'PILOTO-' or nullif(btrim(cfg#>>'{billingInfo,cai}'),'') is not null then return '{"pilotOnly":true}';end if;
 select x into existing from jsonb_array_elements(coalesce(own.state->'sales','[]')) x where x->>'nativeOperationId'=p_operation::text;
 if found then
  if existing->'nativeRequestItems' is distinct from p_items or existing->'total' is distinct from to_jsonb(p_expected_total) then return '{"duplicateConflict":true}';end if;
  return jsonb_build_object('id',existing->'id','number',existing->>'invoiceNumber','total',existing->'total','duplicate',true);
 end if;
 if inv.revision is distinct from p_revision then return '{"conflict":true}';end if;
 preview:=farmi_native_auth.pos_preview(p_digest,p_revision,p_items);
 if preview is null or preview->>'mode' is distinct from 'preview-only' then return preview;end if;
 if preview->'total' is distinct from to_jsonb(p_expected_total) then return '{"priceChanged":true}';end if;
 if preview->'tax' is distinct from '0'::jsonb or exists(select 1 from jsonb_array_elements(preview->'lines') x where x->'taxRate' is distinct from '0'::jsonb) then return '{"standardRequired":true}';end if;
 mode:=preview#>>'{lines,0,priceMode}';
 if exists(select 1 from jsonb_array_elements(preview->'lines') x where x->>'priceMode' is distinct from mode) then return '{"mixedPriceList":true}';end if;
 total:=(preview->>'total')::numeric;stamp:=clock_timestamp()::text;
 select greatest(coalesce(max((x->>'id')::bigint),0),floor(extract(epoch from clock_timestamp())*1000)::bigint)+1 into sale_id from jsonb_array_elements(coalesce(own.state->'sales','[]')||coalesce(inv.state->'inventoryMovements','[]')) x;
 if sale_id>9007199254740890 then return '{"invalid":true}';end if;
 next_id:=sale_id+1;products:=inv.state->'products';lots:=coalesce(inv.state->'inventoryLots','[]');
 prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin
  candidate:=private.farmi_invoice_candidate('pos');
  if candidate->>'number' not like 'PILOTO-%' then raise exception 'Non-pilot series' using errcode='22023';end if;
  for line in select value from jsonb_array_elements(preview->'lines') loop
   select x into p from jsonb_array_elements(products) x where x->'id'=line->'productId';
   q:=(line->>'quantity')::numeric;bal:=(p->>'stock')::numeric;unit_cost:=(p->>'cost')::numeric;price:=(line->>'unitPrice')::numeric;revenue:=(line->>'subtotal')::numeric;
   if unit_cost is null or unit_cost<0 then raise exception 'Invalid cost' using errcode='22023';end if;
   total_cost:=total_cost+unit_cost*q;
   select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}',to_jsonb(bal-q)) else x end order by ord) into products from jsonb_array_elements(products) with ordinality t(x,ord);
   new_moves:=new_moves||jsonb_build_array(jsonb_build_object('id',next_id,'productId',p->'id','productName',p->>'name','type','Venta','quantity',q,'stockBefore',bal,'stockAfter',bal-q,'unitCost',unit_cost,'referenceId',sale_id,'date',stamp));next_id:=next_id+1;
   sale_lines:=sale_lines||jsonb_build_array(jsonb_build_object('productId',p->'id','name',p->>'name','code',p->>'code','qty',q,'baseUnitsPerSale',1,'unit','Unidad','baseUnitPrice',price,'unitPrice',price,'unitCost',unit_cost,'discountPercent',0,'discountAmount',0,'taxPercent',0,'taxAmount',0,'revenue',revenue,'lineTotal',revenue,'cost',unit_cost*q,'profit',revenue-unit_cost*q));
   for a in select value from jsonb_array_elements(line->'allocations') loop
    select x into lot from jsonb_array_elements(lots) x where x->'id'=a->'lotId' and x->'productId'=p->'id';
    if lot is null then raise exception 'Allocation unavailable' using errcode='22023';end if;
    bal:=(lot->>'quantityRemaining')::numeric;q:=(a->>'quantity')::numeric;
    if q<=0 or q>bal then raise exception 'Allocation exceeds lot' using errcode='22023';end if;
    allocations:=allocations||jsonb_build_array(a||jsonb_build_object('unitCost',lot->'unitCost'));
    select jsonb_agg(case when x->'id'=lot->'id' then jsonb_set(x,'{quantityRemaining}',to_jsonb(bal-q)) else x end order by ord) into lots from jsonb_array_elements(lots) with ordinality t(x,ord);
    new_ledger:=new_ledger||jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'lotId',lot->>'id','productId',p->'id','productName',p->>'name','lotCode',lot->>'lotCode','expiry',lot->>'expiry','type','Venta','quantity',q,'stockBefore',bal,'stockAfter',bal-q,'unitCost',lot->'unitCost','reference',candidate->>'number','date',stamp));
   end loop;
  end loop;
  sale:=jsonb_build_object('id',sale_id,'type',case when mode='wholesale' then 'mayorista' else 'minorista' end,'invoiceNumber',candidate->>'number','payment','Efectivo','total',total,'cost',total_cost,'profit',total-total_cost,'taxTotal',0,'discountTotal',0,'date',stamp,'items',sale_lines,'lotAllocations',allocations,'nativeOperationId',p_operation,'nativeRequestItems',p_items,'nativeTrial',true);
  cfg:=jsonb_set(cfg,'{documentNumbering,factura,nextNumber}',to_jsonb((candidate->>'sequence')::bigint+1));
  patch:=jsonb_build_object('products',products,'inventoryLots',lots,'lotKardex',coalesce(inv.state->'lotKardex','[]')||new_ledger,'inventoryMovements',coalesce(inv.state->'inventoryMovements','[]')||new_moves,'sales',coalesce(own.state->'sales','[]')||jsonb_build_array(sale),'settings',cfg);
  result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
 exception when serialization_failure then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';when others then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);raise;
 end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',sale_id,'number',candidate->>'number','total',total,'revision',result->'inventory_revision','personalRevision',result->'personal_revision','duplicate',false);
end $$;
revoke all on function private.farmi_native_pos_trial_commit(text,uuid,uuid,jsonb,numeric) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
