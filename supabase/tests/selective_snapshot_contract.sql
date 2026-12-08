-- Experimental read contract. Disposable database only. Not a migration.
-- No partial snapshot may enter the existing write path.
BEGIN;
CREATE FUNCTION private.farmi_candidate_snapshot() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE meta jsonb; result jsonb;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF meta->>'farmi_role'<>'Solo lectura' AND NOT private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) THEN
  RAISE EXCEPTION 'Inventory read permission required' USING ERRCODE='42501';
 END IF;
 -- One statement: both revisions and payload originate from the same MVCC snapshot.
 SELECT jsonb_build_object('state',coalesce(o.state,'{}'::jsonb)||i.state,
  'inventory_revision',i.revision,'personal_revision',o.updated_at)
 INTO result FROM private.farmi_shared_inventory i
 LEFT JOIN public.erp_state o ON o.user_id=auth.uid() WHERE i.singleton;
 IF result IS NULL THEN RAISE EXCEPTION 'Shared inventory not initialized' USING ERRCODE='55000'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION private.farmi_candidate_snapshot() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.farmi_candidate_core() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE snapshot jsonb:=private.farmi_candidate_snapshot(); manifest jsonb:='{}'; k text;
 keys constant text[]:=array['sales','purchases','purchaseCostHistory','inventoryMovements','lotKardex','accountingEntries','paymentTransactions','cashMovements'];
BEGIN
 FOREACH k IN ARRAY keys LOOP
  IF snapshot->'state' ? k THEN
   IF jsonb_typeof(snapshot->'state'->k) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid history' USING ERRCODE='22023'; END IF;
   manifest:=manifest||jsonb_build_object(k,jsonb_array_length(snapshot->'state'->k));
  END IF;
 END LOOP;
 RETURN (snapshot-'state')||jsonb_build_object('state',(snapshot->'state')-keys,'history_counts',manifest,'complete',false);
END $$;

CREATE FUNCTION public.farmi_candidate_history(p_scope text,p_inventory_revision uuid,p_personal_revision timestamptz,p_offset integer,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE snapshot jsonb:=private.farmi_candidate_snapshot(); records jsonb; result jsonb;
BEGIN
 IF p_scope IS NULL OR p_scope NOT IN ('sales','purchases','purchaseCostHistory','inventoryMovements','lotKardex','accountingEntries','paymentTransactions','cashMovements')
 OR p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 250 THEN
  RAISE EXCEPTION 'Invalid history page' USING ERRCODE='22023';
 END IF;
 IF (snapshot->>'inventory_revision')::uuid IS DISTINCT FROM p_inventory_revision OR (snapshot->>'personal_revision')::timestamptz IS DISTINCT FROM p_personal_revision THEN
  RAISE EXCEPTION 'Snapshot revision conflict' USING ERRCODE='40001';
 END IF;
 records:=snapshot->'state'->p_scope;
 IF jsonb_typeof(records) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Unavailable history' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(payload ORDER BY n),'[]'::jsonb) INTO result
 FROM jsonb_array_elements(records) WITH ORDINALITY t(payload,n)
 WHERE n>p_offset AND n<=p_offset::bigint+p_limit;
 RETURN jsonb_build_object('scope',p_scope,'offset',p_offset,'total',jsonb_array_length(records),'rows',result,
  'inventory_revision',p_inventory_revision,'personal_revision',p_personal_revision);
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_core(),public.farmi_candidate_history(text,uuid,timestamptz,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_core(),public.farmi_candidate_history(text,uuid,timestamptz,integer,integer) TO authenticated;

UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' WHERE id='11111111-1111-4111-8111-111111111111';
UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' WHERE id='22222222-2222-4222-8222-222222222222';
INSERT INTO public.erp_state(user_id,state) VALUES
 ('11111111-1111-4111-8111-111111111111',jsonb_build_object('sales',(SELECT jsonb_agg(jsonb_build_object('id',n,'invoiceNumber','PERF-'||n,'items',jsonb_build_array(jsonb_build_object('productId',1,'qty',1,'name','Synthetic product'))) ORDER BY n) FROM generate_series(1,2500) n),'purchases','[]'::jsonb,'monthlyGoal',100000)),
 ('22222222-2222-4222-8222-222222222222','{"sales":[{"id":99999,"invoiceNumber":"PERF-OTHER-99999"}]}');
INSERT INTO private.farmi_shared_inventory(state) VALUES(jsonb_build_object('products','[{"id":1,"stock":5}]'::jsonb,'inventoryMovements',(SELECT jsonb_agg(jsonb_build_object('id',n,'referenceId',n) ORDER BY n) FROM generate_series(1,501) n),'lotKardex','[]'::jsonb));
SET ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
DO $$ DECLARE core jsonb; full_read jsonb; rows jsonb:='[]'; page jsonb; inv uuid; personal timestamptz; n int; k text; BEGIN
 core:=public.farmi_candidate_core();full_read:=public.farmi_shared_inventory_read();
 inv:=(core->>'inventory_revision')::uuid;personal:=(core->>'personal_revision')::timestamptz;
 IF core->>'complete'<>'false' OR core->'state' ? 'sales' OR core->'state' ? 'inventoryMovements'
 OR core->'history_counts'->>'sales'<>'2500' OR core->'history_counts'->>'inventoryMovements'<>'501'
 OR core->'history_counts' ? 'accountingEntries' OR core->'state'->'products' IS DISTINCT FROM full_read->'state'->'products' THEN RAISE EXCEPTION 'Invalid core manifest'; END IF;
 FOR k IN SELECT jsonb_object_keys(core->'history_counts') LOOP
  rows:='[]';n:=0;
  WHILE n<(core->'history_counts'->>k)::int LOOP
   page:=public.farmi_candidate_history(k,inv,personal,n,250);
   IF jsonb_array_length(page->'rows')>250 OR (page->>'total')::int<>(core->'history_counts'->>k)::int THEN RAISE EXCEPTION 'Invalid page'; END IF;
   rows:=rows||(page->'rows');n:=n+250;
  END LOOP;
  IF rows IS DISTINCT FROM full_read->'state'->k THEN RAISE EXCEPTION 'History reconstruction mismatch: %',k; END IF;
 END LOOP;
 BEGIN PERFORM public.farmi_candidate_history('sales',gen_random_uuid(),personal,0,25); RAISE EXCEPTION 'Stale inventory accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.farmi_candidate_history('sales',inv,personal-interval '1 second',0,25); RAISE EXCEPTION 'Stale personal accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.farmi_candidate_history('sales',inv,personal,0,251); RAISE EXCEPTION 'Unbounded page accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.farmi_candidate_history('settings',inv,personal,0,25); RAISE EXCEPTION 'Unknown scope accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF octet_length(core::text)>=octet_length(full_read::text) THEN RAISE EXCEPTION 'Core payload not reduced'; END IF;
 RAISE NOTICE 'FARMI_SELECTIVE_READ full_bytes=% core_bytes=% sales=2500 movements=501',octet_length(full_read::text),octet_length(core::text);
END $$;
SELECT set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
DO $$ DECLARE c jsonb; p jsonb; BEGIN
 c:=public.farmi_candidate_core();
 p:=public.farmi_candidate_history('sales',(c->>'inventory_revision')::uuid,(c->>'personal_revision')::timestamptz,0,25);
 IF p->'rows' IS DISTINCT FROM '[{"id":99999,"invoiceNumber":"PERF-OTHER-99999"}]'::jsonb THEN RAISE EXCEPTION 'Account isolation failed'; END IF;
END $$;
RESET ROLE;
UPDATE auth.users SET raw_app_meta_data='{"farmi_active":false,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' WHERE id='22222222-2222-4222-8222-222222222222';
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.farmi_candidate_core(); RAISE EXCEPTION 'Disabled user allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.farmi_candidate_history('sales',gen_random_uuid(),NULL,0,25); RAISE EXCEPTION 'Disabled history allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.farmi_candidate_core(); RAISE EXCEPTION 'Anonymous core allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.farmi_candidate_history('sales',gen_random_uuid(),NULL,0,25); RAISE EXCEPTION 'Anonymous history allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
