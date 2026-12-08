-- Pure SQL contract, not a migration or a live write endpoint.
BEGIN;
CREATE FUNCTION pg_temp.add_history(previous jsonb, additions jsonb, prepend boolean)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE combined jsonb;
BEGIN
 IF jsonb_typeof(previous) IS DISTINCT FROM 'array' OR jsonb_typeof(additions) IS DISTINCT FROM 'array' OR prepend IS NULL THEN
  RAISE EXCEPTION 'Invalid history' USING ERRCODE='22023';
 END IF;
 combined:=CASE WHEN prepend THEN additions||previous ELSE previous||additions END;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(combined) r WHERE jsonb_typeof(r) IS DISTINCT FROM 'object' OR coalesce(jsonb_typeof(r->'id'),'') NOT IN ('string','number') OR btrim(coalesce(r->>'id',''))='' OR (jsonb_typeof(r->'id')='number' AND ((r->>'id')::numeric<>trunc((r->>'id')::numeric) OR abs((r->>'id')::numeric)>9007199254740991))) THEN
  RAISE EXCEPTION 'Invalid identifier' USING ERRCODE='22023';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(combined) r GROUP BY r->>'id' HAVING count(*)>1) THEN
  RAISE EXCEPTION 'Duplicate identifier' USING ERRCODE='23505';
 END IF;
 RETURN combined;
END $$;
DO $$
DECLARE old_rows jsonb; new_rows jsonb:='[{"id":2501,"cost":10}]'; result jsonb;
BEGIN
 SELECT jsonb_agg(jsonb_build_object('id',i,'cost',i+1) ORDER BY i) INTO old_rows FROM generate_series(1,2500) i;
 result:=pg_temp.add_history(old_rows,new_rows,false);
 IF result IS DISTINCT FROM old_rows||new_rows THEN RAISE EXCEPTION 'Append mismatch'; END IF;
 IF pg_temp.add_history(old_rows,new_rows,true) IS DISTINCT FROM new_rows||old_rows THEN RAISE EXCEPTION 'Prepend mismatch'; END IF;
 IF pg_temp.add_history(old_rows,'[]',false) IS DISTINCT FROM old_rows THEN RAISE EXCEPTION 'Empty addition changed history'; END IF;
 BEGIN PERFORM pg_temp.add_history(old_rows,'[{"id":"1"}]',false); RAISE EXCEPTION 'Duplicate accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM pg_temp.add_history(old_rows,'[{"id":1.5}]',false); RAISE EXCEPTION 'Invalid ID accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM pg_temp.add_history(old_rows,'[{}]',true); RAISE EXCEPTION 'Missing ID accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 RAISE NOTICE 'FARMI_HISTORY_SQL rows=% additions=%',jsonb_array_length(result),jsonb_array_length(new_rows);
END $$;
ROLLBACK;
