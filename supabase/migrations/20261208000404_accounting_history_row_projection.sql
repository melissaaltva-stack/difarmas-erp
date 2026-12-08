-- Synchronized, protected accounting projection. Keep posted-entry and account guards unchanged.
LOCK TABLE public.erp_state IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE private.farmi_accounting_history_rows(
 owner_id uuid NOT NULL REFERENCES public.erp_state(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
 scope text NOT NULL CHECK(scope IN ('accountingAccounts','accountingEntries')),
 ordinal bigint NOT NULL CHECK(ordinal>0), payload jsonb NOT NULL,
 record_id text GENERATED ALWAYS AS (payload->>'id') STORED,
 entry_date text GENERATED ALWAYS AS (payload->>'date') STORED,
 account_code text GENERATED ALWAYS AS (payload->>'code') STORED,
 PRIMARY KEY(owner_id,scope,ordinal)
);
ALTER TABLE private.farmi_accounting_history_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.farmi_accounting_history_rows FROM PUBLIC,anon,authenticated;
CREATE INDEX farmi_accounting_rows_date_idx ON private.farmi_accounting_history_rows(owner_id,scope,entry_date,ordinal);
CREATE INDEX farmi_accounting_rows_id_idx ON private.farmi_accounting_history_rows(owner_id,scope,record_id);
CREATE INDEX farmi_accounting_rows_code_idx ON private.farmi_accounting_history_rows(owner_id,scope,account_code);
CREATE FUNCTION private.farmi_sync_accounting_history_rows() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE scope_key text; records jsonb;
BEGIN
 FOREACH scope_key IN ARRAY ARRAY['accountingAccounts','accountingEntries'] LOOP
 IF TG_OP='UPDATE' AND NEW.user_id=OLD.user_id AND NEW.state->scope_key IS NOT DISTINCT FROM OLD.state->scope_key THEN CONTINUE;END IF;
 records:=coalesce(nullif(NEW.state->scope_key,'null'::jsonb),'[]'::jsonb);
 IF jsonb_typeof(records)<>'array' THEN RAISE EXCEPTION 'Invalid accounting history' USING ERRCODE='22023';END IF;
 INSERT INTO private.farmi_accounting_history_rows(owner_id,scope,ordinal,payload)
 SELECT NEW.user_id,scope_key,n,r FROM jsonb_array_elements(records) WITH ORDINALITY t(r,n)
 LEFT JOIN private.farmi_accounting_history_rows existing ON existing.owner_id=NEW.user_id AND existing.scope=scope_key AND existing.ordinal=n
 WHERE existing.ordinal IS NULL OR existing.payload IS DISTINCT FROM r
 ON CONFLICT(owner_id,scope,ordinal) DO UPDATE SET payload=EXCLUDED.payload;
 DELETE FROM private.farmi_accounting_history_rows WHERE owner_id=NEW.user_id AND scope=scope_key AND ordinal>jsonb_array_length(records);
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.farmi_sync_accounting_history_rows() FROM PUBLIC,anon,authenticated;
INSERT INTO private.farmi_accounting_history_rows(owner_id,scope,ordinal,payload)
SELECT e.user_id,k,n,r FROM public.erp_state e CROSS JOIN unnest(ARRAY['accountingAccounts','accountingEntries']) AS keys(k) CROSS JOIN LATERAL jsonb_array_elements(coalesce(nullif(e.state->keys.k,'null'::jsonb),'[]')) WITH ORDINALITY t(r,n);
CREATE TRIGGER farmi_accounting_history_rows_sync AFTER INSERT OR UPDATE OF state,user_id ON public.erp_state
FOR EACH ROW EXECUTE FUNCTION private.farmi_sync_accounting_history_rows();
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.erp_state e CROSS JOIN unnest(ARRAY['accountingAccounts','accountingEntries']) AS keys(k) WHERE coalesce(nullif(e.state->keys.k,'null'::jsonb),'[]') IS DISTINCT FROM
 (SELECT coalesce(jsonb_agg(payload ORDER BY ordinal),'[]') FROM private.farmi_accounting_history_rows r WHERE r.owner_id=e.user_id AND r.scope=keys.k))
 THEN RAISE EXCEPTION 'Accounting projection backfill mismatch'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.farmi_company_accounting(p_from text, p_to text, p_code text, p_offset integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare meta jsonb; lo date; hi date; workspaces jsonb;
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Administrador' and (meta->>'farmi_role' not in ('Supervisor','Finanzas') or not private.farmi_has_module(meta,array['finanzas']) or not private.farmi_has_module(meta,array['reportes']) or not private.farmi_has_module(meta,array['contabilidad'])) then raise exception 'Company accounting reporting permission required' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or p_to !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid accounting dates' using errcode='22023';end if;
 lo:=private.farmi_audit_day(p_from);hi:=private.farmi_audit_day(p_to);
 if lo is null or hi is null or lo>hi or hi>(now() at time zone 'America/Tegucigalpa')::date then raise exception 'Invalid accounting range' using errcode='22023';end if;
 select coalesce(jsonb_agg(jsonb_build_object('ownerId',ws.user_id,'ownerLabel',coalesce(u.email,ws.user_id::text),'state',jsonb_build_object('accountingAccounts',(select coalesce(jsonb_agg(r.payload order by r.ordinal),'[]') from private.farmi_accounting_history_rows r where r.owner_id=ws.user_id and r.scope='accountingAccounts'),'accountingEntries',(select coalesce(jsonb_agg(r.payload order by r.ordinal),'[]') from private.farmi_accounting_history_rows r where r.owner_id=ws.user_id and r.scope='accountingEntries'))) order by ws.user_id),'[]') into workspaces
 from public.erp_state ws left join auth.users u on u.id=ws.user_id;
 return private.farmi_company_accounting_rows(workspaces,lo,hi,p_code,p_offset);
end $function$
;
REVOKE ALL ON FUNCTION public.farmi_company_accounting(text,text,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.farmi_company_accounting(text,text,text,integer) TO authenticated;

