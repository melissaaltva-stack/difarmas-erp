-- Experimental only. Keep the authoritative product array in the shared snapshot.
-- A client may omit a download only if SHA-256 of its exact cached JSON matches.
CREATE FUNCTION public.farmi_candidate_bootstrap_catalog(p_catalog_sha256 text,p_logo_sha256 text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE response jsonb; catalog jsonb; serialized text; actual_hash text;
BEGIN
 response:=public.farmi_candidate_bootstrap_cached(p_logo_sha256);
 catalog:=response->'state'->'products';
 IF jsonb_typeof(catalog) IS DISTINCT FROM 'array' THEN RETURN response;END IF;
 serialized:=catalog::text;
 -- Large or image-heavy catalogs retain the existing transport and cache policy.
 IF octet_length(serialized)>1572864 THEN RETURN response;END IF;
 actual_hash:=encode(sha256(convert_to(serialized,'UTF8')),'hex');
 IF p_catalog_sha256=actual_hash THEN
  RETURN (response#-'{state,products}')||jsonb_build_object('cached_catalog_sha256',actual_hash);
 END IF;
 RETURN (response#-'{state,products}')||jsonb_build_object('catalog_json',serialized,'catalog_sha256',actual_hash);
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_bootstrap_catalog(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_bootstrap_catalog(text,text) TO authenticated;
