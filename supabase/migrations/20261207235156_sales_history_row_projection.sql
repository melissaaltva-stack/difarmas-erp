-- Phase 1: transactionally synchronized sales projection. Preserve the authoritative
-- snapshot, all invoice items, ordinals and account isolation.
LOCK TABLE public.erp_state IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE private.farmi_sale_history_rows(
 owner_id uuid NOT NULL REFERENCES public.erp_state(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
 ordinal bigint NOT NULL CHECK(ordinal>0),
 payload jsonb NOT NULL,
 sale_id text GENERATED ALWAYS AS (payload->>'id') STORED,
 sale_type text GENERATED ALWAYS AS (payload->>'type') STORED,
 occurred_at text GENERATED ALWAYS AS (payload->>'date') STORED,
 invoice_number text GENERATED ALWAYS AS (payload->>'invoiceNumber') STORED,
 PRIMARY KEY(owner_id,ordinal)
);
ALTER TABLE private.farmi_sale_history_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.farmi_sale_history_rows FROM PUBLIC,anon,authenticated;
CREATE INDEX farmi_sale_rows_owner_type_date_idx ON private.farmi_sale_history_rows(owner_id,sale_type,occurred_at DESC,ordinal);
CREATE INDEX farmi_sale_rows_owner_invoice_idx ON private.farmi_sale_history_rows(owner_id,invoice_number);
CREATE INDEX farmi_sale_rows_owner_id_idx ON private.farmi_sale_history_rows(owner_id,sale_id);
CREATE FUNCTION private.farmi_sync_sale_history_rows() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE records jsonb;
BEGIN
 IF TG_OP='UPDATE' AND NEW.user_id=OLD.user_id AND NEW.state->'sales' IS NOT DISTINCT FROM OLD.state->'sales' THEN RETURN NEW;END IF;
 records:=coalesce(nullif(NEW.state->'sales','null'::jsonb),'[]'::jsonb);
 IF jsonb_typeof(records)<>'array' THEN RAISE EXCEPTION 'Invalid sales history' USING ERRCODE='22023';END IF;
 INSERT INTO private.farmi_sale_history_rows(owner_id,ordinal,payload)
 SELECT NEW.user_id,n,r FROM jsonb_array_elements(records) WITH ORDINALITY t(r,n)
 LEFT JOIN private.farmi_sale_history_rows existing ON existing.owner_id=NEW.user_id AND existing.ordinal=n
 WHERE existing.ordinal IS NULL OR existing.payload IS DISTINCT FROM r
 ON CONFLICT(owner_id,ordinal) DO UPDATE SET payload=EXCLUDED.payload;
 DELETE FROM private.farmi_sale_history_rows WHERE owner_id=NEW.user_id AND ordinal>jsonb_array_length(records);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.farmi_sync_sale_history_rows() FROM PUBLIC,anon,authenticated;
INSERT INTO private.farmi_sale_history_rows(owner_id,ordinal,payload)
SELECT e.user_id,n,r FROM public.erp_state e CROSS JOIN LATERAL jsonb_array_elements(coalesce(nullif(e.state->'sales','null'::jsonb),'[]')) WITH ORDINALITY t(r,n);
CREATE TRIGGER farmi_sale_history_rows_sync AFTER INSERT OR UPDATE OF state,user_id ON public.erp_state
FOR EACH ROW EXECUTE FUNCTION private.farmi_sync_sale_history_rows();
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.erp_state e WHERE coalesce(nullif(e.state->'sales','null'::jsonb),'[]') IS DISTINCT FROM
 (SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') FROM private.farmi_sale_history_rows r WHERE r.owner_id=e.user_id))
 THEN RAISE EXCEPTION 'Sales projection backfill mismatch'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.farmi_pos_history_page(p_personal_revision timestamp with time zone, p_from text, p_to text, p_search text, p_timezone text, p_page integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 FROM (SELECT payload AS s,ordinal AS ord FROM private.farmi_sale_history_rows WHERE owner_id=auth.uid() AND sale_type IN ('minorista','mayorista')) t
 ), filtered AS MATERIALIZED (
 SELECT s,ord,stamp FROM source WHERE (coalesce(p_from,'')='' OR day>=p_from) AND (coalesce(p_to,'')='' OR day<=p_to)
 AND (term='' OR strpos(lower(regexp_replace(normalize(concat_ws(' ',coalesce(s->>'invoiceNumber',''),coalesce(s->>'customer',''),coalesce(s->>'customerRtn',''),(SELECT string_agg(coalesce(i->>'productName',''),' ' ORDER BY n) FROM jsonb_array_elements(coalesce(s->'items','[]')) WITH ORDINALITY t(i,n))),NFD),U&'[\0300-\036f]','','g')),term)>0)
 ), counted AS (SELECT count(*) AS total FROM filtered),
 page_info AS (SELECT total,least(p_page,greatest(1,ceil(total/25.0)::int)) AS page FROM counted),
 page_rows AS (SELECT s,ord,stamp FROM filtered ORDER BY stamp DESC NULLS LAST,ord LIMIT 25 OFFSET (SELECT (page-1)*25 FROM page_info))
 SELECT jsonb_build_object('total',total,'page',page,'rows',coalesce((SELECT jsonb_agg(s ORDER BY stamp DESC NULLS LAST,ord) FROM page_rows),'[]'::jsonb)) INTO result FROM page_info;
 RETURN result;
END $function$
;
REVOKE ALL ON FUNCTION public.farmi_pos_history_page(timestamptz,text,text,text,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_pos_history_page(timestamptz,text,text,text,text,integer) TO authenticated;

