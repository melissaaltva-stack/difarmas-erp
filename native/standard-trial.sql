-- Pilot payment allocation only. No cash drawer, bank confirmation, credit or fiscal operation.
create function private.farmi_native_trial_payment(p_total numeric,p_payment jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare method text; amount numeric; ref text;
begin
 if p_total is null or p_total not between 0.01 and 1000000000000 or p_total<>round(p_total,2) or jsonb_typeof(p_payment) is distinct from 'object' then return '{"invalidPayment":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_payment) k where k not in ('method','amount','reference')) or jsonb_typeof(p_payment->'method') is distinct from 'string' or jsonb_typeof(p_payment->'amount') is distinct from 'number' then return '{"invalidPayment":true}';end if;
 method:=p_payment->>'method';amount:=(p_payment->>'amount')::numeric;
 if amount not between 0.01 and 1000000000000 or amount<>round(amount,2) then return '{"invalidPayment":true}';end if;
 if method='Efectivo' then
  if amount<p_total or p_payment?'reference' then return '{"invalidPayment":true}';end if;
  return jsonb_build_object('method',method,'received',amount,'applied',p_total,'change',amount-p_total,'trial',true);
 elsif method='Transferencia' then
  if jsonb_typeof(p_payment->'reference') is distinct from 'string' then return '{"invalidPayment":true}';end if;
  ref:=btrim(p_payment->>'reference');
  if amount<>p_total or char_length(ref) not between 3 and 100 then return '{"invalidPayment":true}';end if;
  return jsonb_build_object('method',method,'received',amount,'applied',p_total,'change',0,'reference',ref,'trial',true,'bankConfirmed',false);
 end if;
 return '{"invalidPayment":true}';
end $$;
revoke all on function private.farmi_native_trial_payment(numeric,jsonb) from public,anon,authenticated,service_role,farmi_native_auth_gateway;

-- Standard invoice trial engine: synthetic accounts only, no gateway or fiscal authorization.
create function private.farmi_native_standard_trial_commit(p_digest text,p_revision uuid,p_operation uuid,p_items jsonb,p_expected_total numeric,p_payment jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; existing jsonb; preview jsonb; cfg jsonb; candidate jsonb; line jsonb; p jsonb; a jsonb; lot jsonb; products jsonb; lots jsonb; allocations jsonb:='[]'; new_ledger jsonb:='[]'; new_moves jsonb:='[]'; sale_lines jsonb:='[]'; sale jsonb; patch jsonb; result jsonb; mode text; sale_id bigint; next_id bigint; q numeric; bal numeric; unit_cost numeric; total_cost numeric:=0; revenue numeric; price numeric; total numeric; stamp text; prev_claims text; tax numeric; rate numeric; allocation jsonb;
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
 if cfg#>>'{documentNumbering,factura,prefix}' is distinct from 'PILOTO-' or cfg->'nativeStandardTrial' is distinct from 'true'::jsonb or nullif(btrim(cfg#>>'{billingInfo,cai}'),'') is not null or not exists(select 1 from auth.users x where x.id=(u->>'id')::uuid and x.email like '%@users.farmi.invalid') then return '{"pilotOnly":true}';end if;
 allocation:=private.farmi_native_trial_payment(p_expected_total,p_payment);
 if allocation?'invalidPayment' then return allocation;end if;
 select x into existing from jsonb_array_elements(coalesce(own.state->'sales','[]')) x where x->>'nativeOperationId'=p_operation::text;
 if found then
  if existing->'nativeRequestItems' is distinct from p_items or existing->'total' is distinct from to_jsonb(p_expected_total) or existing->'nativePaymentRequest' is distinct from p_payment or existing->'nativeStandardTrial' is distinct from 'true'::jsonb then return '{"duplicateConflict":true}';end if;
  return jsonb_build_object('id',existing->'id','number',existing->>'invoiceNumber','total',existing->'total','duplicate',true);
 end if;
 if inv.revision is distinct from p_revision then return '{"conflict":true}';end if;
 preview:=farmi_native_auth.pos_preview(p_digest,p_revision,p_items);
 if preview is null or preview->>'mode' is distinct from 'preview-only' then return preview;end if;
 if preview->'total' is distinct from to_jsonb(p_expected_total) then return '{"priceChanged":true}';end if;
 -- Existing central pricing validator requires exact (unrounded) tax. Fail closed on fractional cents until the native rounding contract is aligned.
 if exists(select 1 from jsonb_array_elements(preview->'lines') x where (x->>'subtotal')::numeric*(x->>'taxRate')::numeric/100 is distinct from (x->>'tax')::numeric) then return '{"roundingReview":true}';end if;
 mode:=preview#>>'{lines,0,priceMode}';
 if exists(select 1 from jsonb_array_elements(preview->'lines') x where x->>'priceMode' is distinct from mode) then return '{"mixedPriceList":true}';end if;
 total:=(preview->>'total')::numeric;stamp:=clock_timestamp()::text;
 select greatest(coalesce(max((x->>'id')::bigint),0),floor(extract(epoch from clock_timestamp())*1000)::bigint)+1 into sale_id from jsonb_array_elements(coalesce(own.state->'sales','[]')||coalesce(inv.state->'inventoryMovements','[]')) x;
 if sale_id>9007199254740890 then return '{"invalid":true}';end if;
 next_id:=sale_id+1;products:=inv.state->'products';lots:=coalesce(inv.state->'inventoryLots','[]');
 prev_claims:=current_setting('request.jwt.claims',true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u->>'id')::text,true);
 begin
  candidate:=private.farmi_invoice_candidate('standard');
  if candidate->>'kind' is distinct from 'standard' then raise exception 'Invalid standard trial sequence' using errcode='22023';end if;
  for line in select value from jsonb_array_elements(preview->'lines') loop
   select x into p from jsonb_array_elements(products) x where x->'id'=line->'productId';
   q:=(line->>'quantity')::numeric;bal:=(p->>'stock')::numeric;unit_cost:=(p->>'cost')::numeric;price:=(line->>'unitPrice')::numeric;revenue:=(line->>'subtotal')::numeric;tax:=(line->>'tax')::numeric;rate:=(line->>'taxRate')::numeric;
   if unit_cost is null or unit_cost<0 then raise exception 'Invalid cost' using errcode='22023';end if;
   total_cost:=total_cost+unit_cost*q;
   select jsonb_agg(case when x->'id'=p->'id' then jsonb_set(x,'{stock}',to_jsonb(bal-q)) else x end order by ord) into products from jsonb_array_elements(products) with ordinality t(x,ord);
   new_moves:=new_moves||jsonb_build_array(jsonb_build_object('id',next_id,'productId',p->'id','productName',p->>'name','type','Venta','quantity',q,'stockBefore',bal,'stockAfter',bal-q,'unitCost',unit_cost,'referenceId',sale_id,'date',stamp));next_id:=next_id+1;
   sale_lines:=sale_lines||jsonb_build_array(jsonb_build_object('productId',p->'id','name',p->>'name','code',p->>'code','qty',q,'baseUnitsPerSale',1,'unit','Unidad','baseUnitPrice',price,'unitPrice',price,'unitCost',unit_cost,'discountPercent',0,'discountAmount',0,'taxPercent',rate,'taxAmount',tax,'revenue',revenue,'lineTotal',revenue+tax,'cost',unit_cost*q,'profit',revenue-unit_cost*q));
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
  sale:=jsonb_build_object('id',sale_id,'type','factura_estandar','priceList',case when mode='wholesale' then 'Precio de venta mayoreo' else 'Precio de venta 1' end,'invoiceNumber',candidate->>'number','payment',allocation->>'method','total',total,'cost',total_cost,'profit',(preview->>'subtotal')::numeric-total_cost,'taxTotal',preview->'tax','discountTotal',0,'date',stamp,'items',sale_lines,'lotAllocations',allocations,'nativeOperationId',p_operation,'nativeRequestItems',p_items,'nativeTrial',true,'nativeStandardTrial',true,'nativePaymentRequest',p_payment,'nativePayment',allocation);
  -- Standard candidate uses the shared registry. Never touch the pilot POS sequence.
  patch:=jsonb_build_object('products',products,'inventoryLots',lots,'lotKardex',coalesce(inv.state->'lotKardex','[]')||new_ledger,'inventoryMovements',coalesce(inv.state->'inventoryMovements','[]')||new_moves,'sales',coalesce(own.state->'sales','[]')||jsonb_build_array(sale));
  result:=public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
 exception when serialization_failure then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);return '{"conflict":true}';when others then perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);raise;
 end;
 perform set_config('request.jwt.claims',coalesce(prev_claims,''),true);
 return jsonb_build_object('id',sale_id,'number',candidate->>'number','total',total,'revision',result->'inventory_revision','personalRevision',result->'personal_revision','duplicate',false);
end $$;
revoke all on function private.farmi_native_standard_trial_commit(text,uuid,uuid,jsonb,numeric,jsonb) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
