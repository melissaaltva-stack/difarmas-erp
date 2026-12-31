alter function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) set statement_timeout to '25s'; notify pgrst, 'reload schema';
