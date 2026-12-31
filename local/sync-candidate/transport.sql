-- CANDIDATE ONLY. A closed internal test seam, not an authenticated network API.
-- Device key registration, actor delegation, local writer fencing and release
-- reconciliation remain prerequisites. No endpoint grants, no arbitrary SQL.
CREATE SCHEMA sync_transport_candidate;
REVOKE ALL ON SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE sync_transport_candidate.outbox(
 operation_id uuid PRIMARY KEY,device uuid NOT NULL,epoch bigint NOT NULL,sequence bigint NOT NULL,actor uuid NOT NULL, packet jsonb NOT NULL,
 acknowledged_at timestamptz, UNIQUE(device,epoch,sequence)
);
CREATE TABLE sync_transport_candidate.inbox(
 operation_id uuid PRIMARY KEY,device uuid NOT NULL,epoch bigint NOT NULL,sequence bigint NOT NULL,actor uuid NOT NULL,packet jsonb NOT NULL,receipt jsonb NOT NULL,
 UNIQUE(device,epoch,sequence)
);
CREATE FUNCTION sync_transport_candidate.hash_json(j jsonb) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$SELECT encode(sha256(convert_to(j::text,'UTF8')),'hex')$$;
CREATE FUNCTION sync_transport_candidate.state_digest(p_actor uuid) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT sync_transport_candidate.hash_json(jsonb_build_object('owner',p_actor,'workspaces',(SELECT coalesce(jsonb_object_agg(user_id::text,state),'{}'::jsonb) FROM public.erp_state),'companyReceipts',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.request_id),'[]'::jsonb) FROM private.farmi_company_collection_receipts c),'shared',(SELECT state FROM private.farmi_shared_inventory WHERE singleton),
 'invoiceRegistry',(SELECT coalesce(jsonb_agg(to_jsonb(r)-'registered_at' ORDER BY r.invoice_number),'[]'::jsonb) FROM private.farmi_invoice_registry r),
 'cashShifts',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id),'[]'::jsonb) FROM private.farmi_cash_shifts s),
 'cashEntries',(SELECT coalesce(jsonb_agg(to_jsonb(e)-array['id','posted_at'] ORDER BY e.shift_id,e.kind,e.source_id,e.reference,e.amount),'[]'::jsonb) FROM private.farmi_cash_shift_entries e)))
$$;
-- Only this candidate's private, transaction-bound loss replay can supply
-- the original clock. Normal RPC calls still use the live server clock.
CREATE FUNCTION sync_transport_candidate.loss_clock() RETURNS timestamptz
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT coalesce((SELECT event_time FROM sync_gate_candidate.replay_context x
 WHERE x.backend=pg_backend_pid() AND x.tx=txid_current() AND x.actor=auth.uid()
 AND x.command_kind='inventory.loss' AND x.event_time IS NOT NULL),clock_timestamp())
$$;
DO $candidate$
DECLARE original text:=pg_get_functiondef('private.farmi_inventory_loss_patch(jsonb,jsonb,jsonb)'::regprocedure);
BEGIN
 IF cardinality(string_to_array(original,'clock_timestamp()'))<>4
 OR position('Administrator required for inventory loss' in original)=0
 OR position('Invalid loss date; refresh' in original)=0
 OR position('Product is not within upcoming expiry window' in original)=0 THEN RAISE EXCEPTION 'Loss validation baseline changed';END IF;
 EXECUTE replace(original,'clock_timestamp()','sync_transport_candidate.loss_clock()');
END $candidate$;
CREATE FUNCTION sync_transport_candidate.dispatch(p_kind text,p_payload jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; customers jsonb; movs jsonb; item jsonb; debt_field text; party_field text; debts jsonb; debt jsonb; next_debts jsonb; payments jsonb; occurred timestamptz; target_shift_id uuid; shift_row private.farmi_cash_shifts%rowtype; adjustment jsonb; original_sale jsonb; returns_history jsonb; products jsonb; product jsonb; line jsonb; movement_id jsonb; movement_index int:=0; quantity numeric; cash_refund numeric; credit_reduction numeric; patch jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Actor required' USING ERRCODE='42501';END IF;
 PERFORM private.farmi_current_erp_access();
 SELECT * INTO STRICT inv FROM private.farmi_shared_inventory WHERE singleton FOR UPDATE;
 SELECT * INTO STRICT own FROM public.erp_state WHERE user_id=auth.uid() FOR UPDATE;
 IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>1000000 THEN RAISE EXCEPTION 'Invalid command payload';END IF;
 IF p_kind='pos.sale' THEN
  IF NOT(p_payload ?& array['sale','movements']) OR (p_payload-array['sale','movements'])<>'{}' OR p_payload->'sale' ? 'fiscalAuthorization' OR nullif(btrim(own.state #>> '{settings,billingInfo,cai}'),'') IS NOT NULL THEN RAISE EXCEPTION 'Unsupported fiscal or POS command';END IF;
  SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE id=(p_payload#>>'{sale,cashShiftId}')::uuid AND owner_id=auth.uid();
  IF NOT FOUND OR (p_payload#>>'{sale,date}')::timestamptz<shift_row.opened_at OR (p_payload#>>'{sale,date}')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid shift time for sale';END IF;
  PERFORM public.farmi_save_pos_sale_delta(inv.revision,own.updated_at,p_payload->'sale',p_payload->'movements');
 ELSIF p_kind='customer.create' THEN
  item:=p_payload->'customer';
  IF (p_payload-'customer')<>'{}' OR jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT(item ?& array['id','name','active','code','phone']) OR (item-array['id','name','active','code','phone'])<>'{}' OR jsonb_typeof(item->'id') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'active') IS DISTINCT FROM 'boolean' OR length(btrim(item->>'name')) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Invalid customer command';END IF;
  customers:=coalesce(own.state->'customers','[]'::jsonb);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(customers) x WHERE x->'id'=item->'id' OR x->>'code'=item->>'code') THEN RAISE EXCEPTION 'Duplicate customer';END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('customers',customers||jsonb_build_array(item)));
 ELSIF p_kind IN ('cash.open','cash.close') THEN
  IF jsonb_typeof(p_payload->'occurredAt') IS DISTINCT FROM 'string' OR (p_payload->>'occurredAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$' OR NOT pg_input_is_valid(p_payload->>'occurredAt','timestamptz') THEN RAISE EXCEPTION 'Invalid shift time';END IF;
  occurred:=(p_payload->>'occurredAt')::timestamptz;
  IF occurred>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid shift time';END IF;
  target_shift_id:=(p_payload->>'id')::uuid;
  PERFORM private.farmi_cash_shift_lock(auth.uid());
  IF p_kind='cash.open' THEN
   IF NOT(p_payload ?& array['id','opening','occurredAt']) OR (p_payload-array['id','opening','occurredAt'])<>'{}' OR jsonb_typeof(p_payload->'opening') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid cash open command';END IF;
   IF EXISTS(SELECT 1 FROM private.farmi_cash_shifts s WHERE id=target_shift_id) THEN RAISE EXCEPTION 'Duplicate shift command';END IF;
   IF EXISTS(SELECT 1 FROM private.farmi_cash_shifts s WHERE owner_id=auth.uid() AND (closed_at IS NULL OR closed_at>occurred)) THEN RAISE EXCEPTION 'Invalid shift time or already open';END IF;
   PERFORM public.farmi_open_cash_shift(target_shift_id,(p_payload->>'opening')::numeric);
   -- Existing RPC performs the authorization, money and one-open-shift checks.
   -- Override only the newly created row's business timestamp in this same
   -- internal command transaction; never modify an existing closed shift.
   UPDATE private.farmi_cash_shifts SET opened_at=occurred WHERE id=target_shift_id AND owner_id=auth.uid() AND closed_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'Shift opening not recorded';END IF;
  ELSE
   IF NOT(p_payload ?& array['id','counted','note','denominations','occurredAt']) OR (p_payload-array['id','counted','note','denominations','occurredAt'])<>'{}' OR jsonb_typeof(p_payload->'counted') IS DISTINCT FROM 'number' OR jsonb_typeof(p_payload->'note') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Invalid cash close command';END IF;
   SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE id=target_shift_id AND owner_id=auth.uid() FOR UPDATE;
   IF NOT FOUND OR shift_row.closed_at IS NOT NULL OR occurred<shift_row.opened_at OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(own.state->'sales','[]'::jsonb)) s WHERE s->>'cashShiftId'=target_shift_id::text AND (s->>'date')::timestamptz>occurred) OR EXISTS(SELECT 1 FROM private.farmi_cash_shift_entries e CROSS JOIN LATERAL jsonb_array_elements(coalesce(own.state->'cashMovements','[]'::jsonb)) m WHERE e.shift_id=target_shift_id AND e.kind='cash_movement' AND m->>'id'=e.source_id AND (m->>'date')::timestamptz>occurred) THEN RAISE EXCEPTION 'Invalid shift time or already closed';END IF;
   PERFORM public.farmi_close_cash_shift(target_shift_id,(p_payload->>'counted')::numeric,p_payload->>'note',nullif(p_payload->'denominations','null'::jsonb));
   UPDATE private.farmi_cash_shifts SET closed_at=occurred WHERE id=target_shift_id AND owner_id=auth.uid() AND closed_at IS NOT NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'Shift closure not recorded';END IF;
  END IF;
 ELSIF p_kind='cash.movement' THEN
  item:=p_payload->'movement';
  IF (p_payload-'movement')<>'{}' OR jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT(item ?& array['id','date','description','category','amount','type']) OR (item-array['id','date','description','category','amount','type'])<>'{}' OR item->>'category'='Banco' THEN RAISE EXCEPTION 'Invalid cash movement command';END IF;
  IF NOT pg_input_is_valid(item->>'date','timestamptz') OR (item->>'date')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid cash movement time';END IF;
  SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE owner_id=auth.uid() AND closed_at IS NULL;
  IF NOT FOUND OR (item->>'date')::timestamptz<shift_row.opened_at THEN RAISE EXCEPTION 'Cash movement requires current shift';END IF;
  movs:=coalesce(own.state->'cashMovements','[]'::jsonb);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(movs) x WHERE x->'id'=item->'id') THEN RAISE EXCEPTION 'Duplicate cash movement';END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object('cashMovements',movs||jsonb_build_array(item)));
 ELSIF p_kind='settlement.record' THEN
  item:=p_payload->'transaction';
  IF (p_payload-'transaction')<>'{}' OR jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT(item ?& array['id','type','accountId','party','amount','paymentMethod','date']) OR (item-array['id','type','accountId','party','amount','paymentMethod','date','reference'])<>'{}' OR item->>'type' NOT IN ('Cobro','Pago proveedor') OR item->>'paymentMethod' NOT IN ('Efectivo','Transferencia') OR (item->>'paymentMethod'='Transferencia' AND nullif(btrim(item->>'reference'),'') IS NULL) OR jsonb_typeof(item->'amount') IS DISTINCT FROM 'number' OR (item->>'amount')::numeric<=0 THEN RAISE EXCEPTION 'Invalid settlement command';END IF;
  IF NOT pg_input_is_valid(item->>'date','timestamptz') OR (item->>'date')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid settlement time';END IF;
  IF item->>'paymentMethod'='Efectivo' THEN
   SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE owner_id=auth.uid() AND closed_at IS NULL;
   IF NOT FOUND OR (item->>'date')::timestamptz<shift_row.opened_at THEN RAISE EXCEPTION 'Cash settlement requires current shift';END IF;
  END IF;
  debt_field:=CASE WHEN item->>'type'='Cobro' THEN 'receivables' ELSE 'payables' END;
  party_field:=CASE WHEN debt_field='receivables' THEN 'customer' ELSE 'supplier' END;
  debts:=coalesce(own.state->debt_field,'[]'::jsonb);payments:=coalesce(own.state->'paymentTransactions','[]'::jsonb);
  IF (SELECT count(*) FROM jsonb_array_elements(debts) d WHERE d->'id'=item->'accountId')<>1 THEN RAISE EXCEPTION 'Invalid settlement account';END IF;
  SELECT d INTO debt FROM jsonb_array_elements(debts) d WHERE d->'id'=item->'accountId';
  IF debt->>party_field IS DISTINCT FROM item->>'party' OR (item->>'amount')::numeric>(debt->>'total')::numeric-(debt->>'paid')::numeric THEN RAISE EXCEPTION 'Settlement exceeds outstanding balance or party mismatch';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(payments) x WHERE x->'id'=item->'id' OR (nullif(btrim(item->>'reference'),'') IS NOT NULL AND lower(btrim(x->>'reference'))=lower(btrim(item->>'reference')))) THEN RAISE EXCEPTION 'Duplicate settlement';END IF;
  SELECT jsonb_agg(CASE WHEN d->'id'=item->'accountId' THEN d||jsonb_build_object('paid',(d->>'paid')::numeric+(item->>'amount')::numeric,'lastPaymentDate',item->>'date') ELSE d END ORDER BY ord) INTO next_debts FROM jsonb_array_elements(debts) WITH ORDINALITY a(d,ord);
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,jsonb_build_object(debt_field,next_debts,'paymentTransactions',payments||jsonb_build_array(item)));
 ELSIF p_kind='sale.return' THEN
  adjustment:=p_payload->'adjustment';
  IF NOT(p_payload ?& array['adjustment','movementIds']) OR (p_payload-array['adjustment','movementIds'])<>'{}' OR jsonb_typeof(adjustment) IS DISTINCT FROM 'object' OR NOT(adjustment ?& array['id','saleId','invoiceNumber','date','type','reason','amount','netAmount','taxAmount','debtReduction','cashRefund','refundPending','paymentMethod','items']) OR (adjustment-array['id','saleId','invoiceNumber','date','type','reason','amount','netAmount','taxAmount','debtReduction','cashRefund','refundPending','paymentMethod','items','notes'])<>'{}' OR jsonb_typeof(p_payload->'movementIds') IS DISTINCT FROM 'array' OR jsonb_typeof(adjustment->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(adjustment->'items')=0 OR nullif(btrim(adjustment->>'reason'),'') IS NULL OR adjustment->>'type' NOT IN ('Devolución total','Devolución parcial','Anulación') THEN RAISE EXCEPTION 'Invalid return command';END IF;
  IF jsonb_typeof(adjustment->'date') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(adjustment->>'date','timestamptz') OR (adjustment->>'date')::timestamptz>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Invalid return time';END IF;
  occurred:=(adjustment->>'date')::timestamptz;
  SELECT v INTO original_sale FROM jsonb_array_elements(coalesce(own.state->'sales','[]')) v WHERE v->'id'=adjustment->'saleId';
  IF original_sale IS NULL OR original_sale?'fiscalAuthorization' OR nullif(btrim(own.state #>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR original_sale->>'invoiceNumber' IS DISTINCT FROM adjustment->>'invoiceNumber' OR original_sale->>'payment' IS DISTINCT FROM adjustment->>'paymentMethod' OR occurred<(original_sale->>'date')::timestamptz THEN RAISE EXCEPTION 'Invalid original return invoice or date';END IF;
  returns_history:=coalesce(own.state->'saleAdjustments','[]');
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(returns_history) a WHERE a->'id'=adjustment->'id' OR (a->'saleId'=adjustment->'saleId' AND a->>'type'='Anulación')) THEN RAISE EXCEPTION 'Duplicate return or voided invoice';END IF;
  IF jsonb_typeof(adjustment->'cashRefund') IS DISTINCT FROM 'number' OR jsonb_typeof(adjustment->'debtReduction') IS DISTINCT FROM 'number' OR jsonb_typeof(adjustment->'refundPending') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Return settlement breakdown required';END IF;
  cash_refund:=(adjustment->>'cashRefund')::numeric;credit_reduction:=(adjustment->>'debtReduction')::numeric;
  IF cash_refund<0 OR credit_reduction<0 OR (adjustment->>'refundPending')::numeric<0 THEN RAISE EXCEPTION 'Invalid return settlement';END IF;
  products:=coalesce(inv.state->'products','[]');movs:=coalesce(inv.state->'inventoryMovements','[]');
  FOR line IN SELECT value FROM jsonb_array_elements(adjustment->'items') LOOP
   IF jsonb_typeof(line->'returnToStock') IS DISTINCT FROM 'boolean' OR line?'lotAllocations' OR jsonb_typeof(line->'quantity') IS DISTINCT FROM 'number' OR (line->>'quantity')::numeric<=0 OR (line->>'quantity')::numeric<>trunc((line->>'quantity')::numeric) THEN RAISE EXCEPTION 'Invalid return line';END IF;
   IF line->'returnToStock'='true'::jsonb THEN
    SELECT v INTO product FROM jsonb_array_elements(products) v WHERE v->'id'=line->'productId';
    IF product IS NULL OR nullif(product->>'archivedAt','') IS NOT NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'fefoProductIds','[]')) v WHERE v=line->'productId') OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]')) v WHERE v->'productId'=line->'productId') THEN RAISE EXCEPTION 'Return requires supported non-lot inventory';END IF;
    quantity:=(line->>'quantity')::numeric*coalesce((line->>'baseUnitsPerSale')::numeric,1);
    IF quantity<=0 OR quantity<>trunc(quantity) THEN RAISE EXCEPTION 'Invalid return stock quantity';END IF;
    movement_id:=p_payload->'movementIds'->movement_index;movement_index:=movement_index+1;
    IF jsonb_typeof(movement_id) IS DISTINCT FROM 'number' OR EXISTS(SELECT 1 FROM jsonb_array_elements(movs) v WHERE v->'id'=movement_id) THEN RAISE EXCEPTION 'Invalid return movement ID';END IF;
    movs:=movs||jsonb_build_array(jsonb_build_object('id',movement_id,'productId',product->'id','productName',product->>'name','type','Ajuste','quantity',quantity,'stockBefore',product->'stock','stockAfter',(product->>'stock')::numeric+quantity,'unitCost',round((line->>'quantity')::numeric*(line->>'unitCost')::numeric/quantity,6),'referenceId',adjustment->'id','date',adjustment->>'date','note','Devolución de venta '|| (adjustment->>'invoiceNumber')));
    SELECT jsonb_agg(CASE WHEN v->'id'=product->'id' THEN jsonb_set(v,'{stock}',to_jsonb((product->>'stock')::numeric+quantity)) ELSE v END ORDER BY ord) INTO products FROM jsonb_array_elements(products) WITH ORDINALITY a(v,ord);
   END IF;
  END LOOP;
  IF movement_index<>jsonb_array_length(p_payload->'movementIds') THEN RAISE EXCEPTION 'Unexpected return movement IDs';END IF;
  patch:=jsonb_build_object('saleAdjustments',returns_history||jsonb_build_array(adjustment));
  IF movement_index>0 THEN patch:=patch||jsonb_build_object('products',products,'inventoryMovements',movs);END IF;
  IF credit_reduction>0 THEN
   debts:=coalesce(own.state->'receivables','[]');
   IF (SELECT count(*) FROM jsonb_array_elements(debts) d WHERE d->'saleId'=adjustment->'saleId')<>1 THEN RAISE EXCEPTION 'Return credit account mismatch';END IF;
   SELECT jsonb_agg(CASE WHEN d->'saleId'=adjustment->'saleId' THEN jsonb_set(d,'{total}',to_jsonb(round((d->>'total')::numeric-credit_reduction,2))) ELSE d END ORDER BY ord) INTO next_debts FROM jsonb_array_elements(debts) WITH ORDINALITY a(d,ord);
   patch:=patch||jsonb_build_object('receivables',next_debts);
  END IF;
  IF cash_refund>0 THEN
   SELECT * INTO shift_row FROM private.farmi_cash_shifts WHERE owner_id=auth.uid() AND closed_at IS NULL;
   IF NOT FOUND OR occurred<shift_row.opened_at THEN RAISE EXCEPTION 'Cash refund requires current shift';END IF;
   movs:=coalesce(own.state->'cashMovements','[]');
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(movs) v WHERE v->'id'=adjustment->'id') THEN RAISE EXCEPTION 'Duplicate refund movement';END IF;
   patch:=patch||jsonb_build_object('cashMovements',movs||jsonb_build_array(jsonb_build_object('id',adjustment->'id','type','Salida','description','Reembolso por '||(adjustment->>'type')||' '||(adjustment->>'invoiceNumber'),'amount',cash_refund,'category','Devoluciones de ventas','date',adjustment->>'date')));
  END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
 ELSIF p_kind='inventory.loss' THEN
  IF NOT(p_payload ?& array['movement','lotMovement']) OR (p_payload-array['movement','lotMovement'])<>'{}' OR jsonb_typeof(p_payload->'movement') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid loss command';END IF;
  IF jsonb_typeof(p_payload#>'{movement,date}') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(p_payload#>>'{movement,date}','timestamptz') THEN RAISE EXCEPTION 'Invalid loss time';END IF;
  occurred:=(p_payload#>>'{movement,date}')::timestamptz;
  IF occurred>clock_timestamp()+interval '5 seconds' OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]')) x WHERE x->>'id'=p_payload#>>'{movement,loss,lotId}' AND (x->>'receivedAt')::timestamptz>occurred) THEN RAISE EXCEPTION 'Invalid loss time';END IF;
  UPDATE sync_gate_candidate.replay_context SET command_kind='inventory.loss',event_time=occurred WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Authenticated sync loss context required';END IF;
  PERFORM public.farmi_register_inventory_loss(inv.revision,own.updated_at,p_payload->'movement',nullif(p_payload->'lotMovement','null'::jsonb));
 ELSIF p_kind='workspace.records' THEN
  patch:=p_payload->'patch';
  IF (p_payload-'patch')<>'{}' OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR patch='{}'::jsonb OR (patch-array['customers','quotes','suppliers','expenses','monthlyGoal','fixedExpenses','accountingAccounts','accountingEntries','missingProductRequests','purchaseLogistics','settings'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Unsupported workspace record patch';END IF;
  IF patch?'settings' AND (nullif(btrim(patch#>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR nullif(btrim(own.state#>>'{settings,billingInfo,cai}'),'') IS NOT NULL) THEN RAISE EXCEPTION 'Fiscal settings are not supported by sync';END IF;
  PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
 ELSIF p_kind='catalog.save' THEN
  IF NOT(p_payload?&array['product','isNew','movement']) OR (p_payload-array['product','isNew','movement'])<>'{}'::jsonb OR jsonb_typeof(p_payload->'product') IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'isNew') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid catalog command';END IF;
  PERFORM public.farmi_save_shared_product_delta(inv.revision,own.updated_at,p_payload->'product',(p_payload->>'isNew')::boolean,nullif(p_payload->'movement','null'::jsonb));
 ELSIF p_kind='pos.product.edit' THEN
  IF NOT(p_payload?&array['productId','changes']) OR (p_payload-array['productId','changes'])<>'{}'::jsonb OR jsonb_typeof(p_payload->'productId') IS DISTINCT FROM 'number' OR jsonb_typeof(p_payload->'changes') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid POS product edit';END IF;
  PERFORM public.farmi_edit_pos_product(inv.revision,own.updated_at,(p_payload->>'productId')::bigint,p_payload->'changes');
 ELSIF p_kind='inventory.transfer' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['patch','changedProducts']) OR (p_payload-array['patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR NOT(patch?'inventoryTransfers') OR (patch-array['inventoryTransfers','inventoryMovements','inventoryLots','lotKardex'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Unsupported inventory transfer command';END IF;
  products:=private.farmi_expand_inventory_images(inv.state)->'products';
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'stock'=n-'stock')) THEN RAISE EXCEPTION 'Transfer cannot change catalog metadata';END IF;
  IF jsonb_array_length(p_payload->'changedProducts')>0 THEN
   PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',patch);
  ELSE PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);END IF;
 ELSIF p_kind='document.commit' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['patch','changedProducts']) OR (p_payload-array['patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR NOT(patch?|array['orders','sales']) OR (patch-array['orders','sales','quotes','inventoryMovements','inventoryLots','lotKardex','fefoProductIds','receivables','settings','cashMovements'])<>'{}'::jsonb THEN RAISE EXCEPTION 'Unsupported document command';END IF;
  IF nullif(btrim(own.state#>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR nullif(btrim(patch#>>'{settings,billingInfo,cai}'),'') IS NOT NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(patch->'sales','[]'::jsonb)) n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(own.state->'sales','[]'::jsonb)) o WHERE o=n) AND (n->>'type' IS DISTINCT FROM 'factura_estandar' OR n?'fiscalAuthorization')) THEN RAISE EXCEPTION 'Unsupported fiscal or nonstandard invoice command';END IF;
  products:=private.farmi_expand_inventory_images(inv.state)->'products';
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'stock'=n-'stock')) THEN RAISE EXCEPTION 'Document cannot change catalog metadata';END IF;
  IF jsonb_array_length(p_payload->'changedProducts')>0 THEN
   PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',patch);
  ELSE
   PERFORM public.farmi_shared_inventory_commit(inv.revision,own.updated_at,patch);
  END IF;
 ELSIF p_kind='inventory.maintenance' THEN
  patch:=p_payload->'patch';
  IF NOT(p_payload?&array['mode','patch','changedProducts']) OR (p_payload-array['mode','patch','changedProducts'])<>'{}'::jsonb OR jsonb_typeof(patch) IS DISTINCT FROM 'object' OR jsonb_typeof(p_payload->'changedProducts') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'changedProducts') NOT BETWEEN 1 AND 250 OR (SELECT count(DISTINCT n->>'id') FROM jsonb_array_elements(p_payload->'changedProducts') n)<>jsonb_array_length(p_payload->'changedProducts') THEN RAISE EXCEPTION 'Invalid inventory maintenance command';END IF;
  IF NOT private.farmi_has_module(private.farmi_current_erp_access(),array['inventario']) AND private.farmi_current_erp_access()->>'farmi_role'<>'Administrador' THEN RAISE EXCEPTION 'Inventory maintenance permission denied' USING ERRCODE='42501';END IF;
  products:=private.farmi_expand_inventory_images(inv.state)->'products';
  IF p_payload->>'mode'='location' THEN
   IF patch<>'{}'::jsonb OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'physicalLocations'=n-'physicalLocations' AND nullif(o->>'archivedAt','') IS NULL) OR jsonb_typeof(n->'physicalLocations') IS DISTINCT FROM 'array' OR jsonb_array_length(n->'physicalLocations') NOT BETWEEN 1 AND 20) THEN RAISE EXCEPTION 'Invalid inventory location changes';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n CROSS JOIN LATERAL jsonb_array_elements(n->'physicalLocations') l WHERE jsonb_typeof(l) IS DISTINCT FROM 'object' OR NOT(l?&array['container','level','compartment']) OR (l-array['container','level','compartment'])<>'{}'::jsonb OR jsonb_typeof(l->'container') IS DISTINCT FROM 'string' OR jsonb_typeof(l->'level') IS DISTINCT FROM 'string' OR jsonb_typeof(l->'compartment') IS DISTINCT FROM 'string' OR length(btrim(l->>'container')) NOT BETWEEN 1 AND 80 OR length(l->>'level')>80 OR length(l->>'compartment')>80) THEN RAISE EXCEPTION 'Invalid physical location';END IF;
  ELSIF p_payload->>'mode'='count' THEN
   movs:=coalesce(inv.state->'inventoryMovements','[]'::jsonb);
   IF NOT(patch?'inventoryMovements') OR (patch-'inventoryMovements')<>'{}'::jsonb OR jsonb_typeof(patch->'inventoryMovements') IS DISTINCT FROM 'array' OR jsonb_array_length(patch->'inventoryMovements')<>jsonb_array_length(movs)+jsonb_array_length(p_payload->'changedProducts') OR EXISTS(SELECT 1 FROM generate_series(0,jsonb_array_length(movs)-1) i WHERE movs->i IS DISTINCT FROM patch->'inventoryMovements'->i) THEN RAISE EXCEPTION 'Invalid physical count movement history';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_payload->'changedProducts') n WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(products) o WHERE o->'id'=n->'id' AND o-'stock'=n-'stock' AND o->'stock'<>n->'stock' AND nullif(o->>'archivedAt','') IS NULL AND coalesce(o->>'itemType','')<>'Servicio' AND coalesce(o->>'unitInventoryEnabled','false')<>'true') OR jsonb_typeof(n->'stock') IS DISTINCT FROM 'number' OR (n->>'stock')::numeric<0 OR trunc((n->>'stock')::numeric)<>(n->>'stock')::numeric OR coalesce(inv.state->'fefoProductIds','[]'::jsonb)@>jsonb_build_array(n->'id') OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]'::jsonb)) l WHERE l->'productId'=n->'id') OR EXISTS(SELECT 1 FROM public.erp_state w CROSS JOIN LATERAL jsonb_array_elements(coalesce(w.state->'orders','[]'::jsonb)) ord CROSS JOIN LATERAL jsonb_array_elements(coalesce(ord->'items','[]'::jsonb)) it WHERE ord->>'status'='Pendiente' AND it->'id'=n->'id')) THEN RAISE EXCEPTION 'Invalid physical count product or reserved stock';END IF;
   FOR item IN SELECT n FROM jsonb_array_elements(p_payload->'changedProducts') n LOOP
    SELECT o INTO STRICT product FROM jsonb_array_elements(products) o WHERE o->'id'=item->'id';
    IF (SELECT count(*) FROM jsonb_array_elements(patch->'inventoryMovements') WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs) AND x->'productId'=item->'id' AND x->>'type'='Ajuste' AND x->'stockBefore'=product->'stock' AND x->'stockAfter'=item->'stock' AND x->'quantity'=to_jsonb(abs((item->>'stock')::numeric-(product->>'stock')::numeric)) AND x->'unitCost'=product->'cost' AND x->>'note' LIKE 'Conteo físico % · %' AND nullif(x->>'id','') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(movs) old WHERE old->'id'=x->'id'))<>1 THEN RAISE EXCEPTION 'Missing or invalid physical count movement';END IF;
   END LOOP;
   IF (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(patch->'inventoryMovements') WITH ORDINALITY m(x,i) WHERE i>jsonb_array_length(movs))<>jsonb_array_length(p_payload->'changedProducts') THEN RAISE EXCEPTION 'Duplicate physical count movement';END IF;
  ELSE RAISE EXCEPTION 'Unknown inventory maintenance mode';END IF;
  PERFORM public.farmi_save_catalog_delta(inv.revision,own.updated_at,p_payload->'changedProducts',patch);
 ELSIF p_kind='purchase.receive' THEN
  IF NOT(p_payload ?& array['changedProducts','patch','additions']) OR (p_payload-array['changedProducts','patch','additions'])<>'{}' THEN RAISE EXCEPTION 'Invalid purchase command';END IF;
  IF p_payload->'additions'='null'::jsonb THEN
   PERFORM public.farmi_save_purchase_delta(inv.revision,own.updated_at,p_payload->'changedProducts',p_payload->'patch');
  ELSE
   PERFORM public.farmi_candidate_purchase_incremental(inv.revision,own.updated_at,p_payload->'changedProducts',p_payload->'patch',p_payload->'additions');
  END IF;
 ELSE RAISE EXCEPTION 'Unsupported command';
 END IF;
END $$;
CREATE FUNCTION sync_transport_candidate.enqueue(p_device uuid,p_epoch bigint,p_operation uuid,p_kind text,p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; existing sync_transport_candidate.outbox%rowtype; seq bigint; actor uuid:=auth.uid(); before_hash text; after_hash text; packet jsonb;
BEGIN
 PERFORM private.farmi_current_erp_access();
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS DISTINCT FROM p_device OR a.device IS NULL OR a.epoch IS DISTINCT FROM p_epoch OR a.sealed IS NOT NULL OR p_operation IS NULL THEN RAISE EXCEPTION 'Local authority mismatch';END IF;
 SELECT * INTO existing FROM sync_transport_candidate.outbox WHERE operation_id=p_operation;
 IF FOUND THEN
  IF (existing.device,existing.epoch,existing.actor,existing.packet->>'kind',existing.packet->'payload') IS DISTINCT FROM (p_device,p_epoch,actor,p_kind,p_payload) THEN RAISE EXCEPTION 'Operation mismatch';END IF;
  RETURN existing.packet;
 END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.inbox WHERE operation_id=p_operation) THEN RAISE EXCEPTION 'Operation already exists in other direction';END IF;
 SELECT coalesce(max(o.sequence),0)+1 INTO seq FROM sync_transport_candidate.outbox o WHERE o.device=p_device AND o.epoch=p_epoch;
 IF NOT (SELECT enabled AND node_kind='local' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Local write fence required';END IF;
 before_hash:=sync_transport_candidate.state_digest(actor);
 INSERT INTO sync_gate_candidate.replay_context(backend,tx,device,epoch,actor) VALUES(pg_backend_pid(),txid_current(),p_device,p_epoch,actor);
 PERFORM sync_transport_candidate.dispatch(p_kind,p_payload);
 DELETE FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current();
 after_hash:=sync_transport_candidate.state_digest(actor);
 packet:=jsonb_build_object('operationId',p_operation,'device',p_device,'epoch',p_epoch,'sequence',seq,'actor',actor,'kind',p_kind,'payload',p_payload,'preDigest',before_hash,'postDigest',after_hash);
 INSERT INTO sync_transport_candidate.outbox(operation_id,device,epoch,sequence,actor,packet) VALUES(p_operation,p_device,p_epoch,seq,actor,packet);
 RETURN packet;
END $$;
CREATE FUNCTION sync_transport_candidate.receive(p_packet jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; old sync_transport_candidate.inbox%rowtype; actor uuid:=auth.uid();
 operation uuid; device uuid; epoch bigint; seq bigint; receipt jsonb; required constant text[]:=array['operationId','device','epoch','sequence','actor','kind','payload','preDigest','postDigest'];
BEGIN
 PERFORM private.farmi_current_erp_access();
 IF jsonb_typeof(p_packet) IS DISTINCT FROM 'object' OR NOT(p_packet ?& required) OR (p_packet-required)<>'{}' OR octet_length(p_packet::text)>1200000 THEN RAISE EXCEPTION 'Invalid packet';END IF;
 IF actor IS NULL OR actor IS DISTINCT FROM (p_packet->>'actor')::uuid THEN RAISE EXCEPTION 'Actor mismatch' USING ERRCODE='42501';END IF;
 operation:=(p_packet->>'operationId')::uuid;device:=(p_packet->>'device')::uuid;epoch:=(p_packet->>'epoch')::bigint;seq:=(p_packet->>'sequence')::bigint;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM sync_transport_candidate.inbox WHERE operation_id=operation;
 IF FOUND THEN
  IF old.packet IS DISTINCT FROM p_packet THEN RAISE EXCEPTION 'Operation mismatch';END IF;
  RETURN old.receipt;
 END IF;
 IF EXISTS(SELECT 1 FROM sync_transport_candidate.outbox WHERE operation_id=operation) THEN RAISE EXCEPTION 'Operation already exists in other direction';END IF;
 IF a.device IS NULL OR a.device IS DISTINCT FROM device OR a.epoch IS DISTINCT FROM epoch OR operation IS NULL THEN RAISE EXCEPTION 'Cloud authority mismatch';END IF;
 IF seq IS DISTINCT FROM a.applied+1 OR (a.sealed IS NOT NULL AND seq>a.sealed) THEN RAISE EXCEPTION 'Sequence gap';END IF;
 IF NOT (SELECT enabled AND node_kind='cloud' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Cloud write fence required';END IF;
 IF p_packet->>'preDigest' IS DISTINCT FROM sync_transport_candidate.state_digest(actor) THEN RAISE EXCEPTION 'State conflict before replay' USING ERRCODE='40001';END IF;
 -- This private context is bound to transaction and actor; no GUC bypass.
 INSERT INTO sync_gate_candidate.replay_context(backend,tx,device,epoch,actor) VALUES(pg_backend_pid(),txid_current(),device,epoch,actor);
 PERFORM sync_transport_candidate.dispatch(p_packet->>'kind',p_packet->'payload');
 IF p_packet->>'postDigest' IS DISTINCT FROM sync_transport_candidate.state_digest(actor) THEN RAISE EXCEPTION 'State conflict after replay' USING ERRCODE='40001';END IF;
 DELETE FROM sync_gate_candidate.replay_context WHERE backend=pg_backend_pid() AND tx=txid_current();
 receipt:=jsonb_build_object('operationId',operation,'device',device,'epoch',epoch,'sequence',seq,'packetHash',sync_transport_candidate.hash_json(p_packet),'postDigest',p_packet->>'postDigest');
 INSERT INTO sync_transport_candidate.inbox(operation_id,device,epoch,sequence,actor,packet,receipt) VALUES(operation,device,epoch,seq,actor,p_packet,receipt);
 UPDATE sync_candidate.authority SET applied=seq WHERE singleton;
 RETURN receipt;
END $$;
CREATE FUNCTION sync_transport_candidate.acknowledge(p_receipt jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE o sync_transport_candidate.outbox%rowtype; expected jsonb;
BEGIN
 PERFORM private.farmi_current_erp_access();
 SELECT * INTO STRICT o FROM sync_transport_candidate.outbox WHERE operation_id=(p_receipt->>'operationId')::uuid FOR UPDATE;
 IF o.actor IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Actor mismatch';END IF;
 expected:=jsonb_build_object('operationId',o.operation_id,'device',o.device,'epoch',o.epoch,'sequence',o.sequence,'packetHash',sync_transport_candidate.hash_json(o.packet),'postDigest',o.packet->>'postDigest');
 IF expected IS DISTINCT FROM p_receipt THEN RAISE EXCEPTION 'Receipt mismatch';END IF;
 UPDATE sync_transport_candidate.outbox SET acknowledged_at=coalesce(acknowledged_at,clock_timestamp()) WHERE operation_id=o.operation_id;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;

-- Fixed transport handoff. Do not use the generic demonstration journal's
-- return_to_cloud to release real transport commands.
CREATE TABLE sync_transport_candidate.handoff_receipts(
 device uuid NOT NULL,epoch bigint NOT NULL,seal jsonb NOT NULL,receipt jsonb NOT NULL,PRIMARY KEY(device,epoch)
);
CREATE FUNCTION sync_transport_candidate.seal_local(p_device uuid,p_epoch bigint) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; last_seq bigint; n bigint; pending bigint; packet_hash text; states jsonb;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Administrator required';END IF;
 IF NOT (SELECT enabled AND node_kind='local' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Local write fence required';END IF;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 IF a.device IS NULL OR a.device IS DISTINCT FROM p_device OR a.epoch IS DISTINCT FROM p_epoch THEN RAISE EXCEPTION 'Authority mismatch';END IF;
 SELECT coalesce(max(sequence),0),count(*),count(*) FILTER(WHERE acknowledged_at IS NULL),
 sync_transport_candidate.hash_json(coalesce(jsonb_agg(packet ORDER BY sequence),'[]'::jsonb))
 INTO last_seq,n,pending,packet_hash FROM sync_transport_candidate.outbox WHERE device=p_device AND epoch=p_epoch;
 IF pending<>0 THEN RAISE EXCEPTION 'Pending acknowledgements';END IF;
 IF n<>last_seq OR (a.sealed IS NOT NULL AND a.sealed IS DISTINCT FROM last_seq) THEN RAISE EXCEPTION 'Local receipt sequence mismatch';END IF;
 SELECT coalesce(jsonb_object_agg(actor::text,sync_transport_candidate.state_digest(actor)),'{}'::jsonb) INTO states FROM (SELECT DISTINCT actor FROM sync_transport_candidate.outbox WHERE device=p_device AND epoch=p_epoch) x;
 UPDATE sync_candidate.authority SET sealed=last_seq WHERE singleton;
 RETURN jsonb_build_object('device',p_device,'epoch',p_epoch,'lastSequence',last_seq,'packetDigest',packet_hash,'stateDigests',states,'globalDigest',sync_transport_candidate.state_digest('00000000-0000-4000-8000-000000000000'::uuid));
END $$;
CREATE FUNCTION sync_transport_candidate.release_cloud(p_seal jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; old sync_transport_candidate.handoff_receipts%rowtype;
 holder uuid; generation bigint; last_seq bigint; n bigint; packet_hash text; states jsonb; receipt jsonb;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Administrator required';END IF;
 IF NOT (SELECT enabled AND node_kind='cloud' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Cloud write fence required';END IF;
 holder:=(p_seal->>'device')::uuid;generation:=(p_seal->>'epoch')::bigint;last_seq:=(p_seal->>'lastSequence')::bigint;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM sync_transport_candidate.handoff_receipts WHERE device=holder AND epoch=generation;
 IF FOUND THEN IF old.seal IS DISTINCT FROM p_seal THEN RAISE EXCEPTION 'Handoff mismatch';END IF;RETURN old.receipt;END IF;
 IF holder IS NULL OR a.device IS DISTINCT FROM holder OR a.epoch IS DISTINCT FROM generation OR last_seq IS NULL OR last_seq<0 THEN RAISE EXCEPTION 'Authority mismatch';END IF;
 SELECT count(*),sync_transport_candidate.hash_json(coalesce(jsonb_agg(packet ORDER BY sequence),'[]'::jsonb))
 INTO n,packet_hash FROM sync_transport_candidate.inbox WHERE device=holder AND epoch=generation;
 IF n<>last_seq OR a.applied<>last_seq OR packet_hash IS DISTINCT FROM p_seal->>'packetDigest' THEN RAISE EXCEPTION 'Receipt sequence or digest mismatch';END IF;
 SELECT coalesce(jsonb_object_agg(actor::text,sync_transport_candidate.state_digest(actor)),'{}'::jsonb) INTO states FROM (SELECT DISTINCT actor FROM sync_transport_candidate.inbox WHERE device=holder AND epoch=generation) x;
 IF states IS DISTINCT FROM p_seal->'stateDigests' OR sync_transport_candidate.state_digest('00000000-0000-4000-8000-000000000000'::uuid) IS DISTINCT FROM p_seal->>'globalDigest' THEN RAISE EXCEPTION 'Handoff state mismatch';END IF;
 receipt:=jsonb_build_object('device',holder,'epoch',generation,'releasedEpoch',generation+1,'sealHash',sync_transport_candidate.hash_json(p_seal));
 INSERT INTO sync_transport_candidate.handoff_receipts VALUES(holder,generation,p_seal,receipt);
 UPDATE sync_candidate.authority SET device=NULL,epoch=epoch+1,sealed=NULL,applied=0 WHERE singleton;
 RETURN receipt;
END $$;
CREATE FUNCTION sync_transport_candidate.complete_return(p_receipt jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a sync_candidate.authority%rowtype; old sync_transport_candidate.handoff_receipts%rowtype; seal jsonb; holder uuid; generation bigint; expected jsonb;
BEGIN
 IF private.farmi_current_erp_access()->>'farmi_role' IS DISTINCT FROM 'Administrador' THEN RAISE EXCEPTION 'Administrator required';END IF;
 IF NOT (SELECT enabled AND node_kind='local' FROM sync_gate_candidate.control WHERE singleton) THEN RAISE EXCEPTION 'Local write fence required';END IF;
 holder:=(p_receipt->>'device')::uuid;generation:=(p_receipt->>'epoch')::bigint;
 SELECT * INTO STRICT a FROM sync_candidate.authority WHERE singleton FOR UPDATE;
 SELECT * INTO old FROM sync_transport_candidate.handoff_receipts WHERE device=holder AND epoch=generation;
 IF FOUND THEN IF old.receipt IS DISTINCT FROM p_receipt THEN RAISE EXCEPTION 'Handoff mismatch';END IF;RETURN;END IF;
 IF holder IS NULL OR a.device IS DISTINCT FROM holder OR a.epoch IS DISTINCT FROM generation OR a.sealed IS NULL THEN RAISE EXCEPTION 'Authority mismatch';END IF;
 seal:=sync_transport_candidate.seal_local(holder,generation);
 expected:=jsonb_build_object('device',holder,'epoch',generation,'releasedEpoch',generation+1,'sealHash',sync_transport_candidate.hash_json(seal));
 IF p_receipt IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Handoff receipt mismatch';END IF;
 INSERT INTO sync_transport_candidate.handoff_receipts VALUES(holder,generation,seal,p_receipt);
 UPDATE sync_candidate.authority SET device=NULL,epoch=epoch+1,sealed=NULL,applied=0 WHERE singleton;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sync_transport_candidate FROM PUBLIC,anon,authenticated,service_role;
