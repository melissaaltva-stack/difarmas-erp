-- Experimental testing-only API. The original logo remains in the source snapshot.
-- Only omit the logo if its exact UTF-8 SHA-256 matches the caller's cached bytes.
CREATE FUNCTION public.farmi_candidate_bootstrap_cached(p_logo_sha256 text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE response jsonb; logo text; actual_hash text;
BEGIN
 response:=public.farmi_candidate_bootstrap();
 logo:=response#>>'{state,settings,logoDataUrl}';
 IF logo IS NOT NULL AND p_logo_sha256 ~ '^[0-9a-f]{64}$' THEN
  actual_hash:=encode(sha256(convert_to(logo,'UTF8')),'hex');
  IF actual_hash=p_logo_sha256 THEN
   RETURN (response#-'{state,settings,logoDataUrl}')||jsonb_build_object('cached_logo_sha256',actual_hash);
  END IF;
 END IF;
 RETURN response;
END $$;
REVOKE ALL ON FUNCTION public.farmi_candidate_bootstrap_cached(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.farmi_candidate_bootstrap_cached(text) TO authenticated;
