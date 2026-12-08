-- Disposable database only. All synthetic records are rolled back.
BEGIN;
UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' WHERE id='11111111-1111-4111-8111-111111111111';
UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' WHERE id='22222222-2222-4222-8222-222222222222';
INSERT INTO public.erp_state(user_id,state) VALUES
 ('11111111-1111-4111-8111-111111111111',jsonb_build_object('settings',jsonb_build_object('businessName','Test','logoDataUrl','data:image/png;base64,'||repeat('AAAA',83800),'documentLayouts',jsonb_build_object('ticket',jsonb_build_object('width',80))))),
 ('22222222-2222-4222-8222-222222222222','{"settings":{"logoDataUrl":"data:image/png;base64,BBBB"}}');
SET ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
DO $$ DECLARE cold jsonb; warm jsonb; restored jsonb; digest text; logo text; BEGIN
 cold:=public.farmi_candidate_bootstrap();
 logo:=cold#>>'{state,settings,logoDataUrl}';
 digest:=encode(sha256(convert_to(logo,'UTF8')),'hex');
 warm:=public.farmi_candidate_bootstrap_cached(digest);
 IF warm->>'cached_logo_sha256' IS DISTINCT FROM digest OR (warm->'state'->'settings') ? 'logoDataUrl' THEN RAISE EXCEPTION 'Cache hit invalid';END IF;
 restored:=jsonb_set(warm-'cached_logo_sha256','{state,settings,logoDataUrl}',to_jsonb(logo));
 IF restored IS DISTINCT FROM cold THEN RAISE EXCEPTION 'Restored snapshot differs';END IF;
 IF public.farmi_candidate_bootstrap_cached(repeat('0',64)) IS DISTINCT FROM cold OR public.farmi_candidate_bootstrap_cached('invalid') IS DISTINCT FROM cold THEN RAISE EXCEPTION 'Unexpected omission on a stale cache';END IF;
 IF public.farmi_candidate_bootstrap() IS DISTINCT FROM cold THEN RAISE EXCEPTION 'Read changed original snapshot';END IF;
 PERFORM set_config('farmi.logo_fixture_hash',digest,true);
 RAISE NOTICE 'FARMI_LOGO_CACHE cold_bytes=% warm_bytes=% logo_bytes=%',octet_length(cold::text),octet_length(warm::text),octet_length(logo);
END $$;
SELECT set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',true);
DO $$ DECLARE cold jsonb; warm jsonb; BEGIN
 cold:=public.farmi_candidate_bootstrap();
 warm:=public.farmi_candidate_bootstrap_cached(current_setting('farmi.logo_fixture_hash'));
 IF warm IS DISTINCT FROM cold OR warm#>>'{state,settings,logoDataUrl}' IS DISTINCT FROM 'data:image/png;base64,BBBB' THEN RAISE EXCEPTION 'Account logo isolation failed';END IF;
END $$;
RESET ROLE;
UPDATE public.erp_state SET state=jsonb_set(state,'{sales}',(SELECT jsonb_agg(jsonb_build_object('id',n,'invoiceNumber','LOGO-'||n) ORDER BY n) FROM generate_series(1,251)n)) WHERE user_id='11111111-1111-4111-8111-111111111111';
SET ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
DO $$ DECLARE cold jsonb;warm jsonb; BEGIN
 cold:=public.farmi_candidate_bootstrap();warm:=public.farmi_candidate_bootstrap_cached(current_setting('farmi.logo_fixture_hash'));
 IF cold->>'complete'<>'false' OR jsonb_set(warm-'cached_logo_sha256','{state,settings,logoDataUrl}',cold#>'{state,settings,logoDataUrl}') IS DISTINCT FROM cold THEN RAISE EXCEPTION 'Large history logo cache mismatch';END IF;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN BEGIN PERFORM public.farmi_candidate_bootstrap_cached(repeat('0',64));RAISE EXCEPTION 'Anonymous cache allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END $$;
RESET ROLE;
ROLLBACK;
