-- Testing-only adaptive bootstrap. Small histories avoid extra network calls.
-- Keep original candidate endpoints available for comparison and rollback.
CREATE FUNCTION public.farmi_candidate_bootstrap() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE snapshot jsonb:=private.farmi_candidate_snapshot(); manifest jsonb:='{}'; k text;
 keys constant text[]:=array['sales','purchases','purchaseCostHistory','inventoryMovements','lotKardex','accountingEntries','paymentTransactions','cashMovements'];
 total bigint:=0; history_bytes bigint:=0; n integer;
BEGIN
 FOREACH k IN ARRAY keys LOOP
  IF snapshot->'state' ? k THEN
   IF jsonb_typeof(snapshot->'state'->k) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid history' USING ERRCODE='22023';END IF;
   n:=jsonb_array_length(snapshot->'state'->k); total:=total+n;
   manifest:=manifest||jsonb_build_object(k,n);
  END IF;
 END LOOP;
 IF total<=250 THEN
  FOREACH k IN ARRAY keys LOOP
   IF snapshot->'state' ? k THEN history_bytes:=history_bytes+octet_length((snapshot->'state'->k)::text);END IF;
  END LOOP;
  IF history_bytes<=131072 THEN RETURN snapshot||jsonb_build_object('complete',true);END IF;
 END IF;
 RETURN (snapshot-'state')||jsonb_build_object('state',(snapshot->'state')-keys,'history_counts',manifest,'complete',false);
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_bootstrap() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_bootstrap() TO authenticated;
