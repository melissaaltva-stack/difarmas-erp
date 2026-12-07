CREATE OR REPLACE FUNCTION public.farmi_operational_history_page(p_scope text, p_inventory_revision uuid, p_personal_revision timestamp with time zone, p_from text, p_to text, p_search text, p_supplier text, p_payment text, p_timezone text, p_page integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE meta jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype; source jsonb; catalog jsonb:='[]'; term text; result jsonb;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF p_scope IS NULL OR p_scope NOT IN ('purchases','inventoryMovements') OR p_page IS NULL OR p_page NOT BETWEEN 1 AND 1000000 OR length(coalesce(p_search,''))>500 OR length(coalesce(p_supplier,''))>500 OR length(coalesce(p_payment,''))>100 OR (coalesce(p_from,'')<>'' AND p_from !~ '^\d{4}-\d{2}-\d{2}$') OR (coalesce(p_to,'')<>'' AND p_to !~ '^\d{4}-\d{2}-\d{2}$') OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_timezone) THEN RAISE EXCEPTION 'Invalid history filter' USING ERRCODE='22023';END IF;
 IF meta->>'farmi_role'<>'Solo lectura' AND NOT private.farmi_has_module(meta,CASE p_scope WHEN 'purchases' THEN array['compras'] ELSE array['inventario'] END) THEN RAISE EXCEPTION 'History permission required' USING ERRCODE='42501';END IF;
 IF p_scope='purchases' THEN
  SELECT * INTO own FROM public.erp_state WHERE user_id=auth.uid();
  IF own.updated_at IS DISTINCT FROM p_personal_revision THEN RAISE EXCEPTION 'Snapshot revision conflict' USING ERRCODE='40001';END IF;
  source:='[]'::jsonb;
  term:=lower(btrim(coalesce(p_search,'')));
 ELSE
  SELECT * INTO inv FROM private.farmi_shared_inventory WHERE singleton;
  IF NOT FOUND OR inv.revision IS DISTINCT FROM p_inventory_revision THEN RAISE EXCEPTION 'Snapshot revision conflict' USING ERRCODE='40001';END IF;
  source:='[]'::jsonb;catalog:=coalesce(inv.state->'products','[]');
  term:=lower(regexp_replace(normalize(btrim(coalesce(p_search,'')),NFD),U&'[\0300-\036f]','','g'));
 END IF;
 WITH product_lookup AS MATERIALIZED (SELECT p->'id' id,p->>'name' name,p->>'code' code FROM jsonb_array_elements(catalog) p),
 base AS MATERIALIZED (
 SELECT r,ord,CASE WHEN p_scope='purchases' THEN left(coalesce(nullif(r->>'invoiceDate',''),r->>'date',''),10)
 WHEN r->>'date' ~ '^\d{4}-\d{2}-\d{2}$' AND pg_input_is_valid(r->>'date','date') THEN r->>'date'
 WHEN pg_input_is_valid(r->>'date','timestamp with time zone') THEN to_char((r->>'date')::timestamptz AT TIME ZONE p_timezone,'YYYY-MM-DD') ELSE '' END AS day,
 CASE WHEN p_scope='purchases' THEN lower(concat_ws(' ',coalesce(r->>'supplier',''),coalesce(r->>'invoiceNumber',''),coalesce(r->>'notes','')))
 ELSE lower(regexp_replace(normalize(concat_ws(' ',coalesce(r->>'productName',''),coalesce(p.name,''),coalesce(p.code,''),coalesce(r->>'type',''),coalesce(r->>'note',''),coalesce(r->>'referenceId','')),NFD),U&'[\0300-\036f]','','g')) END AS search_text
 FROM (
 SELECT payload AS r,ordinal AS ord FROM private.farmi_purchase_history_rows WHERE owner_id=auth.uid() AND p_scope='purchases'
 UNION ALL
 SELECT payload,ordinal FROM private.farmi_inventory_movement_rows WHERE p_scope='inventoryMovements'
 ) t LEFT JOIN product_lookup p ON p_scope='inventoryMovements' AND p.id=r->'productId'
 ), filtered AS MATERIALIZED (
 SELECT r,ord,day FROM base WHERE (coalesce(p_from,'')='' OR day>=p_from) AND (coalesce(p_to,'')='' OR (day<>'' AND day<=p_to))
 AND (p_scope<>'purchases' OR ((coalesce(p_supplier,'')='' OR r->>'supplier'=p_supplier) AND (coalesce(p_payment,'')='' OR r->>'paymentMethod'=p_payment)))
 AND (term='' OR CASE WHEN p_scope='purchases' THEN strpos(search_text,term)>0 ELSE NOT EXISTS(SELECT 1 FROM regexp_split_to_table(term,'\s+') word WHERE word<>'' AND strpos(search_text,word)=0) END)
 ), counted AS (SELECT count(*) total FROM filtered),
 page_info AS (SELECT total,least(p_page,greatest(1,ceil(total/25.0)::int)) page FROM counted),
 ranked AS (SELECT r,row_number() OVER(ORDER BY CASE WHEN p_scope='purchases' THEN day ELSE coalesce(r->>'date','') END COLLATE "C" DESC,CASE WHEN p_scope='purchases' AND jsonb_typeof(r->'id')='number' THEN (r->>'id')::numeric END DESC NULLS LAST,ord) rn FROM filtered)
 SELECT jsonb_build_object('total',total,'page',page,'rows',coalesce((SELECT jsonb_agg(r ORDER BY rn) FROM ranked WHERE rn>(page-1)*25 AND rn<=page*25),'[]'::jsonb)) INTO result FROM page_info;
 RETURN result;
END $function$
;
REVOKE ALL ON FUNCTION public.farmi_operational_history_page(text,uuid,timestamptz,text,text,text,text,text,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_operational_history_page(text,uuid,timestamptz,text,text,text,text,text,text,integer) TO authenticated;
