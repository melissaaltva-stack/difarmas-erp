-- Experimental read endpoint; disposable database only, not a migration.
BEGIN;
CREATE FUNCTION public.farmi_candidate_report_period(p_scope text,p_inventory_revision uuid,p_personal_revision timestamptz,p_from text,p_to text,p_offset integer,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE meta jsonb; inv_rev uuid; own_rev timestamptz; result jsonb;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF auth.uid() IS NULL OR NOT private.farmi_has_module(meta,array['reportes']) THEN RAISE EXCEPTION 'Report permission required' USING ERRCODE='42501'; END IF;
 IF p_scope IS NULL OR p_scope NOT IN ('purchases','inventoryMovements','paymentTransactions','cashMovements','cashClosures') OR p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 250 OR (coalesce(p_from,'')<>'' AND p_from !~ '^\d{4}-\d{2}-\d{2}$') OR (coalesce(p_to,'')<>'' AND p_to !~ '^\d{4}-\d{2}-\d{2}$') THEN RAISE EXCEPTION 'Invalid report period' USING ERRCODE='22023'; END IF;
 SELECT revision INTO inv_rev FROM private.farmi_shared_inventory WHERE singleton;
 IF NOT FOUND OR inv_rev IS DISTINCT FROM p_inventory_revision THEN RAISE EXCEPTION 'Inventory revision conflict' USING ERRCODE='40001'; END IF;
 SELECT updated_at INTO own_rev FROM public.erp_state WHERE user_id=auth.uid();
 IF own_rev IS DISTINCT FROM p_personal_revision THEN RAISE EXCEPTION 'Personal revision conflict' USING ERRCODE='40001'; END IF;
 WITH source AS (
  SELECT ordinal,payload FROM private.farmi_purchase_history_rows WHERE owner_id=auth.uid() AND p_scope='purchases'
  UNION ALL SELECT ordinal,payload FROM private.farmi_inventory_movement_rows WHERE p_scope='inventoryMovements'
  UNION ALL SELECT ordinal,payload FROM private.farmi_financial_history_rows WHERE owner_id=auth.uid() AND scope=p_scope
 ), days AS (
  SELECT ordinal,payload,CASE WHEN payload->>'date' ~ '^\d{4}-\d{2}-\d{2}$' THEN payload->>'date'
  WHEN pg_input_is_valid(payload->>'date','timestamp with time zone') THEN to_char((payload->>'date')::timestamptz AT TIME ZONE 'America/Tegucigalpa','YYYY-MM-DD') ELSE '' END AS day
  FROM source
 ), selected AS MATERIALIZED (
  SELECT ordinal,payload FROM days WHERE day<>'' AND (coalesce(p_from,'')='' OR day>=p_from) AND (coalesce(p_to,'')='' OR day<=p_to)
 ), page AS (SELECT ordinal,payload FROM selected ORDER BY ordinal OFFSET p_offset LIMIT p_limit)
 SELECT jsonb_build_object('scope',p_scope,'inventory_revision',inv_rev,'personal_revision',own_rev,'offset',p_offset,'total',(SELECT count(*) FROM selected),'rows',coalesce((SELECT jsonb_agg(payload ORDER BY ordinal) FROM page),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_report_period(text,uuid,timestamptz,text,text,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_report_period(text,uuid,timestamptz,text,text,integer,integer) TO authenticated;

UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' WHERE id='11111111-1111-4111-8111-111111111111';
UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' WHERE id='22222222-2222-4222-8222-222222222222';
INSERT INTO public.erp_state(user_id,state) VALUES
 ('11111111-1111-4111-8111-111111111111',jsonb_build_object('purchases',(SELECT jsonb_agg(jsonb_build_object('id',n,'date',CASE WHEN n<=251 THEN '2026-12-02T03:00:00Z' ELSE '2026-11-01' END,'invoiceDate','2026-11-01','total',10) ORDER BY n) FROM generate_series(1,2500)n),'paymentTransactions','[{"id":1,"date":"2026-12-01"},{"id":2,"date":"2026-12-02T06:00:00Z"}]'::jsonb,'cashMovements','[{"id":3,"date":"2026-12-01"}]'::jsonb)),
 ('22222222-2222-4222-8222-222222222222','{"purchases":[{"id":99999,"date":"2026-12-01"}]}');
UPDATE private.farmi_shared_inventory SET state='{"products":[],"inventoryMovements":[{"id":1,"date":"2026-12-02T03:00:00Z"},{"id":2,"date":"2026-12-02T06:00:00Z"}]}'::jsonb WHERE singleton;
SET ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
DO $$ DECLARE r jsonb; first_page jsonb; second_page jsonb; rows jsonb; expected jsonb; inv uuid; personal timestamptz; k text; BEGIN
 r:=public.farmi_shared_inventory_read();inv:=(r->>'inventory_revision')::uuid;personal:=(r->>'personal_revision')::timestamptz;
 first_page:=public.farmi_candidate_report_period('purchases',inv,personal,'2026-12-01','2026-12-01',0,250);
 second_page:=public.farmi_candidate_report_period('purchases',inv,personal,'2026-12-01','2026-12-01',250,250);
 rows:=(first_page->'rows')||(second_page->'rows');
 SELECT jsonb_agg(x ORDER BY n) INTO expected FROM jsonb_array_elements(r->'state'->'purchases') WITH ORDINALITY t(x,n) WHERE n<=251;
 IF first_page->>'total'<>'251' OR second_page->>'total'<>'251' OR rows IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Period purchase mismatch'; END IF;
 IF public.farmi_candidate_report_period('inventoryMovements',inv,personal,'2026-12-01','2026-12-01',0,250)->'rows' IS DISTINCT FROM '[{"id":1,"date":"2026-12-02T03:00:00Z"}]'::jsonb THEN RAISE EXCEPTION 'Honduras midnight mismatch'; END IF;
 IF public.farmi_candidate_report_period('paymentTransactions',inv,personal,'2026-12-01','2026-12-01',0,250)->>'total'<>'1' OR public.farmi_candidate_report_period('cashMovements',inv,personal,'2026-12-01','2026-12-01',0,250)->>'total'<>'1' OR public.farmi_candidate_report_period('cashClosures',inv,personal,'2026-12-01','2026-12-01',0,250)->>'total'<>'0' THEN RAISE EXCEPTION 'Financial period mismatch'; END IF;
 BEGIN PERFORM public.farmi_candidate_report_period('purchases',gen_random_uuid(),personal,'','',0,250); RAISE EXCEPTION 'Stale revision accepted'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.farmi_candidate_report_period('settings',inv,personal,'','',0,250); RAISE EXCEPTION 'Invalid scope accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.farmi_candidate_report_period('purchases',inv,personal,'','',0,251); RAISE EXCEPTION 'Invalid limit accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 RAISE NOTICE 'FARMI_REPORT_PERIOD all_rows=2500 selected_rows=251 full_bytes=% selected_bytes=%',octet_length((r->'state'->'purchases')::text),octet_length(rows::text);
END $$;
SELECT set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
DO $$ BEGIN BEGIN PERFORM public.farmi_candidate_report_period('purchases',gen_random_uuid(),NULL,'','',0,250); RAISE EXCEPTION 'Unauthorized report accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN BEGIN PERFORM public.farmi_candidate_report_period('purchases',gen_random_uuid(),NULL,'','',0,250); RAISE EXCEPTION 'Anonymous report accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
RESET ROLE;
ROLLBACK;
