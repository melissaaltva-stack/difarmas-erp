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
 SELECT sync_transport_candidate.hash_json(jsonb_build_object('owner',p_actor,'personal',(SELECT state FROM public.erp_state WHERE user_id=p_actor),'shared',(SELECT state FROM private.farmi_shared_inventory WHERE singleton),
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
DECLARE inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; customers jsonb; movs jsonb; item jsonb; debt_field text; party_field text; debts jsonb; debt jsonb; next_debts jsonb; payments jsonb; occurred timestamptz; target_shift_id uuid; shift_row private.farmi_cash_shifts%rowtype;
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
 ELSIF p_kind='inventory.loss' THEN
  IF NOT(p_payload ?& array['movement','lotMovement']) OR (p_payload-array['movement','lotMovement'])<>'{}' OR jsonb_typeof(p_payload->'movement') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid loss command';END IF;
  IF jsonb_typeof(p_payload#>'{movement,date}') IS DISTINCT FROM 'string' OR NOT pg_input_is_valid(p_payload#>>'{movement,date}','timestamptz') THEN RAISE EXCEPTION 'Invalid loss time';END IF;
  occurred:=(p_payload#>>'{movement,date}')::timestamptz;
  IF occurred>clock_timestamp()+interval '5 seconds' OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(inv.state->'inventoryLots','[]')) x WHERE x->>'id'=p_payload#>>'{movement,loss,lotId}' AND (x->>'receivedAt')::timestamptz>occurred) THEN RAISE EXCEPTION 'Invalid loss time';END IF;
  UPDATE sync_gate_candidate.replay_context SET command_kind='inventory.loss',event_time=occurred WHERE backend=pg_backend_pid() AND tx=txid_current() AND actor=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Authenticated sync loss context required';END IF;
  PERFORM public.farmi_register_inventory_loss(inv.revision,own.updated_at,p_payload->'movement',nullif(p_payload->'lotMovement','null'::jsonb));
 ELSIF p_kind='purchase.receive' THEN
  IF NOT(p_payload ?& array['changedProducts','patch','additions']) OR (p_payload-array['changedProducts','patch','additions'])<>'{}' THEN RAISE EXCEPTION 'Invalid purchase command';END IF;
  PERFORM public.farmi_candidate_purchase_incremental(inv.revision,own.updated_at,p_payload->'changedProducts',p_payload->'patch',p_payload->'additions');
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
 RETURN jsonb_build_object('device',p_device,'epoch',p_epoch,'lastSequence',last_seq,'packetDigest',packet_hash,'stateDigests',states);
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
 IF states IS DISTINCT FROM p_seal->'stateDigests' THEN RAISE EXCEPTION 'Handoff state mismatch';END IF;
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
