-- A read-only, revision-bound history page; no sales are archived or deleted.
CREATE FUNCTION public.farmi_pos_history_page(p_personal_revision timestamptz,p_from text,p_to text,p_search text,p_timezone text,p_page integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE meta jsonb; own public.erp_state%rowtype; term text; result jsonb;
BEGIN
 meta:=private.farmi_current_erp_access();
 IF meta->>'farmi_role'<>'Solo lectura' AND NOT private.farmi_has_module(meta,array['ventas']) THEN RAISE EXCEPTION 'POS history permission required' USING ERRCODE='42501'; END IF;
 IF p_page IS NULL OR p_page NOT BETWEEN 1 AND 1000000 OR length(coalesce(p_search,''))>500 OR (coalesce(p_from,'')<>'' AND p_from !~ '^\d{4}-\d{2}-\d{2}$') OR (coalesce(p_to,'')<>'' AND p_to !~ '^\d{4}-\d{2}-\d{2}$') OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_timezone) THEN RAISE EXCEPTION 'Invalid history filter' USING ERRCODE='22023';END IF;
 SELECT * INTO own FROM public.erp_state WHERE user_id=auth.uid();
 IF own.updated_at IS DISTINCT FROM p_personal_revision THEN RAISE EXCEPTION 'Snapshot revision conflict' USING ERRCODE='40001';END IF;
 term:=lower(regexp_replace(normalize(btrim(coalesce(p_search,'')),NFD),U&'[\0300-\036f]','','g'));
 WITH source AS MATERIALIZED (
 SELECT s,ord, CASE WHEN s->>'date' ~ '^\d{4}-\d{2}-\d{2}$' THEN s->>'date'
 WHEN pg_input_is_valid(s->>'date','timestamp with time zone') THEN to_char((s->>'date')::timestamptz AT TIME ZONE p_timezone,'YYYY-MM-DD') ELSE left(s->>'date',10) END AS day,
 CASE WHEN pg_input_is_valid(s->>'date','timestamp with time zone') THEN (s->>'date')::timestamptz END AS stamp
 FROM jsonb_array_elements(coalesce(own.state->'sales','[]')) WITH ORDINALITY t(s,ord) WHERE s->>'type' IN ('minorista','mayorista')
 ), filtered AS MATERIALIZED (
 SELECT s,ord,stamp FROM source WHERE (coalesce(p_from,'')='' OR day>=p_from) AND (coalesce(p_to,'')='' OR day<=p_to)
 AND (term='' OR strpos(lower(regexp_replace(normalize(concat_ws(' ',coalesce(s->>'invoiceNumber',''),coalesce(s->>'customer',''),coalesce(s->>'customerRtn',''),(SELECT string_agg(coalesce(i->>'productName',''),' ' ORDER BY n) FROM jsonb_array_elements(coalesce(s->'items','[]')) WITH ORDINALITY t(i,n))),NFD),U&'[\0300-\036f]','','g')),term)>0)
 ), counted AS (SELECT count(*) AS total FROM filtered),
 page_info AS (SELECT total,least(p_page,greatest(1,ceil(total/25.0)::int)) AS page FROM counted),
 page_rows AS (SELECT s,ord,stamp FROM filtered ORDER BY stamp DESC NULLS LAST,ord LIMIT 25 OFFSET (SELECT (page-1)*25 FROM page_info))
 SELECT jsonb_build_object('total',total,'page',page,'rows',coalesce((SELECT jsonb_agg(s ORDER BY stamp DESC NULLS LAST,ord) FROM page_rows),'[]'::jsonb)) INTO result FROM page_info;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.farmi_pos_history_page(timestamptz,text,text,text,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_pos_history_page(timestamptz,text,text,text,text,integer) TO authenticated;
