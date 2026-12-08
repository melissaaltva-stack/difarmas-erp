-- Disposable database only. All synthetic records are rolled back.
BEGIN;
UPDATE auth.users SET raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' WHERE id='11111111-1111-4111-8111-111111111111';
INSERT INTO public.erp_state(user_id,state) VALUES ('11111111-1111-4111-8111-111111111111','{"settings":{"logoDataUrl":"data:image/png;base64,AAAA"}}');
UPDATE private.farmi_shared_inventory SET state=jsonb_build_object('products',(SELECT jsonb_agg(jsonb_build_object('id',n,'name','Producto '||n,'stock',5,'retail',20,'cost',10,'expiry','2027-01-01','imageUrl','https://example.invalid/'||n) ORDER BY n) FROM generate_series(1,1754)n)),revision=gen_random_uuid() WHERE singleton;
SET ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
DO $$ DECLARE cold jsonb; warm jsonb; base jsonb; catalog text; digest text; logo text; restored jsonb; BEGIN
 base:=public.farmi_candidate_bootstrap();cold:=public.farmi_candidate_bootstrap_catalog(NULL,NULL);
 catalog:=(cold->'state'->'products')::text;digest:=cold->>'catalog_sha256';logo:=encode(sha256(convert_to(base#>>'{state,settings,logoDataUrl}','UTF8')),'hex');
 IF digest IS DISTINCT FROM encode(sha256(convert_to(catalog,'UTF8')),'hex') OR catalog::jsonb IS DISTINCT FROM base->'state'->'products' THEN RAISE EXCEPTION 'Invalid cold catalog';END IF;
 restored:=cold-'catalog_sha256';
 IF restored IS DISTINCT FROM base OR cold ? 'catalog_json' OR octet_length(cold::text)>octet_length(base::text)+100 THEN RAISE EXCEPTION 'Cold state differs or excessive transport';END IF;
 warm:=public.farmi_candidate_bootstrap_catalog(digest,logo);
 IF warm->>'cached_catalog_sha256' IS DISTINCT FROM digest OR warm->>'cached_logo_sha256' IS DISTINCT FROM logo OR (warm->'state') ? 'products' THEN RAISE EXCEPTION 'Invalid warm response';END IF;
 restored:=jsonb_set(jsonb_set(warm-'cached_catalog_sha256'-'cached_logo_sha256','{state,products}',catalog::jsonb),'{state,settings,logoDataUrl}',base#>'{state,settings,logoDataUrl}');
 IF restored IS DISTINCT FROM base THEN RAISE EXCEPTION 'Warm state differs';END IF;
 PERFORM set_config('farmi.catalog_fixture_hash',digest,true);
 RAISE NOTICE 'FARMI_CATALOG_CACHE products=1754 base_bytes=% cold_bytes=% warm_bytes=% catalog_bytes=%',octet_length(base::text),octet_length(cold::text),octet_length(warm::text),octet_length(catalog);
END $$;
RESET ROLE;
UPDATE private.farmi_shared_inventory SET state=jsonb_set(state,'{products}',jsonb_set(state->'products','{0}',((state->'products'->0)||'{"stock":4,"retail":22,"cost":11,"expiry":"2027-02-01"}'::jsonb))-1753),revision=gen_random_uuid() WHERE singleton;
SET ROLE authenticated;
DO $$ DECLARE response jsonb; catalog jsonb; BEGIN
 response:=public.farmi_candidate_bootstrap_catalog(current_setting('farmi.catalog_fixture_hash'),NULL);
 catalog:=response->'state'->'products';
 IF response ? 'cached_catalog_sha256' OR jsonb_array_length(catalog)<>1753 OR catalog->0->>'stock'<>'4' OR catalog->0->>'retail'<>'22' OR catalog->0->>'cost'<>'11' OR catalog->0->>'expiry'<>'2027-02-01' THEN RAISE EXCEPTION 'Stale product accepted';END IF;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN BEGIN PERFORM public.farmi_candidate_bootstrap_catalog(NULL,NULL);RAISE EXCEPTION 'Anonymous catalog allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END $$;
RESET ROLE;
ROLLBACK;
