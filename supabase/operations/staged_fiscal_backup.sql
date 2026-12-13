-- Preserve all existing fields and image expansion, adding fiscal records
-- within the same statement snapshot before hashing/storing the payload.
-- Refuse unknown backup function definitions instead of overwriting drift.
do $upgrade$
declare source text; updated text; anchor text:=' ''invoice_registry'',(select coalesce(jsonb_agg(to_jsonb(t)),''[]'') from private.farmi_invoice_registry t),'; version_anchor text:='''format'',''farmi-logical-backup-v1''';
begin
 if to_regprocedure('private.farmi_make_backup(text,uuid)') is null then raise exception 'Existing backup function required';end if;
 select pg_get_functiondef('private.farmi_make_backup(text,uuid)'::regprocedure) into source;
 if source is null or position(anchor in source)=0 or position(version_anchor in source)=0 or position('private.farmi_expand_inventory_images(t.state)' in source)=0 or position('extensions.digest(convert_to(v_payload::text' in source)=0 or position('fiscal_runtime' in source)>0 then raise exception 'Unexpected backup function; review deployment baseline';end if;
 -- The CI fixture and live Testing share the same body. A real release
 -- must additionally check the recorded live function fingerprint.
 updated:=replace(source,version_anchor,'''format'',''farmi-logical-backup-v2''');
 updated:=replace(updated,anchor,anchor||$fields$
 'fiscal_runtime',(select coalesce(jsonb_agg(to_jsonb(t) order by singleton),'[]') from private.farmi_fiscal_runtime t),
 'fiscal_versions',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from private.farmi_fiscal_authorization_versions t),
 'fiscal_snapshots',(select coalesce(jsonb_agg(to_jsonb(t) order by invoice_number),'[]') from private.farmi_internal_fiscal_snapshots t),
 'fiscal_credit_drafts',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from private.farmi_internal_credit_note_drafts t),
 'fiscal_debit_drafts',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from private.farmi_internal_debit_note_drafts t),$fields$);
 execute updated;
end $upgrade$;
revoke all on function private.farmi_make_backup(text,uuid) from public,anon,authenticated,service_role;
