-- Synthetic draft persistence only. Isolated from ERP settings, billing and numbering.
create table private.farmi_native_fiscal_drafts(
 owner_id uuid primary key references auth.users(id),
 revision uuid not null,
 fields jsonb not null check(jsonb_typeof(fields)='object'),
 updated_at timestamptz not null default clock_timestamp()
);
alter table private.farmi_native_fiscal_drafts enable row level security;
revoke all on private.farmi_native_fiscal_drafts from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.fiscal_draft_read(p_digest text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; saved private.farmi_native_fiscal_drafts%rowtype;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into saved from private.farmi_native_fiscal_drafts where owner_id=(u->>'id')::uuid;
 if not found then return '{"draft":null,"revision":null,"issuanceEnabled":false}';end if;
 return jsonb_build_object('draft',saved.fields,'revision',saved.revision,'updatedAt',saved.updated_at,'issuanceEnabled',false);
end $$;
create function farmi_native_auth.fiscal_draft_save(p_digest text,p_revision uuid,p_fields jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u jsonb; actor uuid; saved private.farmi_native_fiscal_drafts%rowtype; checked jsonb; next_rev uuid; stamp timestamptz;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 -- Do not persist real identifiers at this stage.
 if p_fields->>'rtn' is distinct from '00000000000000' or p_fields->>'cai' is distinct from 'XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX-XX' or p_fields->>'series' is distinct from '998-998-01' then return '{"syntheticOnly":true}';end if;
 actor:=(u->>'id')::uuid;
 -- Serialize creation and updates for this account, including when no draft exists yet.
 perform pg_advisory_xact_lock(hashtextextended('farmi-native-fiscal-draft:'||actor::text,0));
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' or u->>'id' is distinct from actor::text then return '{"denied":true}';end if;
 select * into saved from private.farmi_native_fiscal_drafts where owner_id=actor for update;
 if saved.revision is distinct from p_revision then return '{"conflict":true}';end if;
 checked:=farmi_native_auth.fiscal_draft_check(p_digest,p_fields);
 if checked is null or checked->>'mode' is distinct from 'draft-only' then return checked;end if;
 if saved.fields is not distinct from p_fields then return jsonb_build_object('draft',saved.fields,'revision',saved.revision,'updatedAt',saved.updated_at,'issuanceEnabled',false,'unchanged',true);end if;
 next_rev:=gen_random_uuid();stamp:=clock_timestamp();
 insert into private.farmi_native_fiscal_drafts(owner_id,revision,fields,updated_at) values(actor,next_rev,p_fields,stamp)
 on conflict(owner_id) do update set revision=excluded.revision,fields=excluded.fields,updated_at=excluded.updated_at;
 return jsonb_build_object('draft',p_fields,'revision',next_rev,'updatedAt',stamp,'issuanceEnabled',false,'unchanged',false);
end $$;
revoke all on function farmi_native_auth.fiscal_draft_read(text),farmi_native_auth.fiscal_draft_save(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.fiscal_draft_read(text),farmi_native_auth.fiscal_draft_save(text,uuid,jsonb) to farmi_native_auth_gateway;
