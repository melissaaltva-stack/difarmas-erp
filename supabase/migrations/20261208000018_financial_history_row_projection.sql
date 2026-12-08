-- Additive financial history projection. All existing financial guards remain authoritative.
LOCK TABLE public.erp_state IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE private.farmi_financial_history_rows(
 owner_id uuid NOT NULL REFERENCES public.erp_state(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
 scope text NOT NULL CHECK(scope IN ('receivables','payables','paymentTransactions','cashMovements','cashClosures','cashOpenings')),
 ordinal bigint NOT NULL CHECK(ordinal>0),
 payload jsonb NOT NULL,
 record_id text GENERATED ALWAYS AS (payload->>'id') STORED,
 occurred_at text GENERATED ALWAYS AS (payload->>'date') STORED,
 PRIMARY KEY(owner_id,scope,ordinal)
);
ALTER TABLE private.farmi_financial_history_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.farmi_financial_history_rows FROM PUBLIC,anon,authenticated;
CREATE INDEX farmi_financial_rows_date_idx ON private.farmi_financial_history_rows(owner_id,scope,occurred_at DESC,ordinal);
CREATE INDEX farmi_financial_rows_id_idx ON private.farmi_financial_history_rows(owner_id,scope,record_id);
CREATE FUNCTION private.farmi_sync_financial_history_rows() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE k text; records jsonb;
BEGIN
 FOREACH k IN ARRAY ARRAY['receivables','payables','paymentTransactions','cashMovements','cashClosures','cashOpenings'] LOOP
 IF TG_OP='UPDATE' AND NEW.user_id=OLD.user_id AND NEW.state->k IS NOT DISTINCT FROM OLD.state->k THEN CONTINUE;END IF;
 records:=coalesce(nullif(NEW.state->k,'null'::jsonb),'[]'::jsonb);
 IF jsonb_typeof(records)<>'array' THEN RAISE EXCEPTION 'Invalid financial history' USING ERRCODE='22023';END IF;
 INSERT INTO private.farmi_financial_history_rows(owner_id,scope,ordinal,payload)
 SELECT NEW.user_id,k,n,r FROM jsonb_array_elements(records) WITH ORDINALITY t(r,n)
 LEFT JOIN private.farmi_financial_history_rows existing ON existing.owner_id=NEW.user_id AND existing.scope=k AND existing.ordinal=n
 WHERE existing.ordinal IS NULL OR existing.payload IS DISTINCT FROM r
 ON CONFLICT(owner_id,scope,ordinal) DO UPDATE SET payload=EXCLUDED.payload;
 DELETE FROM private.farmi_financial_history_rows WHERE owner_id=NEW.user_id AND scope=k AND ordinal>jsonb_array_length(records);
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.farmi_sync_financial_history_rows() FROM PUBLIC,anon,authenticated;
INSERT INTO private.farmi_financial_history_rows(owner_id,scope,ordinal,payload)
SELECT e.user_id,k,n,r FROM public.erp_state e CROSS JOIN unnest(ARRAY['receivables','payables','paymentTransactions','cashMovements','cashClosures','cashOpenings']) k CROSS JOIN LATERAL jsonb_array_elements(coalesce(nullif(e.state->k,'null'::jsonb),'[]')) WITH ORDINALITY t(r,n);
CREATE TRIGGER farmi_financial_history_rows_sync AFTER INSERT OR UPDATE OF state,user_id ON public.erp_state
FOR EACH ROW EXECUTE FUNCTION private.farmi_sync_financial_history_rows();
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.erp_state e CROSS JOIN unnest(ARRAY['receivables','payables','paymentTransactions','cashMovements','cashClosures','cashOpenings']) k WHERE coalesce(nullif(e.state->k,'null'::jsonb),'[]') IS DISTINCT FROM
 (SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') FROM private.farmi_financial_history_rows r WHERE r.owner_id=e.user_id AND r.scope=k))
 THEN RAISE EXCEPTION 'Financial projection backfill mismatch'; END IF;
END $$;

