-- Read-only per-offer revision history, including after conversion.
create function farmi_native_auth.purchase_offer_history(p_digest text,p_id uuid,p_offer_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own public.erp_state%rowtype; doc jsonb; offer jsonb; revisions jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 select * into own from public.erp_state where user_id=(u->>'id')::uuid;
 select x into doc from jsonb_array_elements(coalesce(own.state->'purchaseLogistics','[]')) x where x->>'id'=p_id::text and x->'nativeRequestVersion'='1'::jsonb;
 if doc is null then return '{"missing":true}';end if;
 select x into offer from jsonb_array_elements(coalesce(doc#>'{procurement,offers}','[]')) x where x->>'id'=p_offer_id::text;
 if offer is null then return '{"offerMissing":true}';end if;
 select coalesce(jsonb_agg(jsonb_build_object('version',r->'version','replacedAt',r->>'replacedAt','replacedBy',r->>'replacedBy','reason',r->>'reason','offer',private.farmi_native_offer_summary(doc#>'{procurement,lines}',r->'offer')) order by ord desc),'[]') into revisions from jsonb_array_elements(coalesce(offer->'nativeRevisions','[]')) with ordinality t(r,ord);
 return jsonb_build_object('id',p_id,'offerId',p_offer_id,'revision',own.updated_at,'current',private.farmi_native_offer_summary(doc#>'{procurement,lines}',offer),'revisions',revisions);
end $$;
revoke all on function farmi_native_auth.purchase_offer_history(text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_offer_history(text,uuid,uuid) to farmi_native_auth_gateway;
