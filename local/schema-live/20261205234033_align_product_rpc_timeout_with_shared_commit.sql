alter function public.farmi_save_shared_product_delta(uuid,timestamptz,jsonb,boolean,jsonb) set statement_timeout to '25s';
alter function public.farmi_save_shared_product_fields(uuid,timestamptz,jsonb,text[],boolean,jsonb) set statement_timeout to '25s';
notify pgrst,'reload schema';
