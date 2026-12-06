-- Scope working memory to the existing shared commit RPCs; retain all validators, revision checks and timeouts.
ALTER FUNCTION public.farmi_save_catalog_delta(uuid, timestamp with time zone, jsonb, jsonb) SET work_mem TO '16MB';
ALTER FUNCTION public.farmi_shared_inventory_commit(uuid, timestamp with time zone, jsonb) SET work_mem TO '16MB';
