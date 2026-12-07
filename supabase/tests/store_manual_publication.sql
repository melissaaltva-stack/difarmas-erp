\set ON_ERROR_STOP on
set role anon;
do $$ declare items jsonb;begin
 items:=public.farmi_public_store_catalog()->'products';
 if not exists(select 1 from jsonb_array_elements(items) p where p->>'id'='999993') or exists(select 1 from jsonb_array_elements(items) p where p->>'id' in ('999991','999992')) then raise exception 'Migration exposed hidden product or lost visible approval';end if;
 begin perform public.farmi_store_set_product('999992',true);raise exception 'Anonymous publication allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',false);
do $$ declare s jsonb;items jsonb;photo text;begin
 s:=public.farmi_store_settings();
 if s->>'publicationMode' is distinct from 'manual' or not (s->'pendingConfirmationIds' ? '999991') then raise exception 'Manual configuration not returned';end if;
 s:=public.farmi_store_set_product('999992',true);
 if not (s->'approvedIds' ? '999992') then raise exception 'Approval without sanitary review failed';end if;
 s:=public.farmi_store_set_product('999991',true);
 if not (s->'approvedIds' ? '999991') or s->'pendingConfirmationIds' ? '999991' then raise exception 'Manual reconfirmation failed';end if;
 items:=public.farmi_public_store_catalog()->'products';
 if not exists(select 1 from jsonb_array_elements(items) p where p->>'id'='999992') then raise exception 'Manually approved product missing';end if;
 select p->>'imageVersion' into photo from jsonb_array_elements(items) p where p->>'id'='999992';
 if photo is null or public.farmi_public_store_image('999992',photo) is null then raise exception 'Approved product photo missing';end if;
 begin perform public.farmi_store_set_product('999994',true);raise exception 'Service publication allowed';exception when invalid_parameter_value then null;end;
 begin perform public.farmi_store_set_product('999995',true);raise exception 'Archived product publication allowed';exception when invalid_parameter_value then null;end;
 perform public.farmi_store_set_product('999992',false);
 if exists(select 1 from jsonb_array_elements(public.farmi_public_store_catalog()->'products') p where p->>'id'='999992') then raise exception 'Removed authorization still visible';end if;
 if public.farmi_public_store_image('999992',photo) is not null then raise exception 'Removed authorization still exposes photo';end if;
end $$;
reset role;
select 'Manual store publication tests passed' as result;
