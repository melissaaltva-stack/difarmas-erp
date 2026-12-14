-- Additive local-only pilot rounding policy. The legacy pricing rule remains for all other documents.
create function private.farmi_native_trial_tax(p_sale jsonb,p_net numeric,p_rate numeric)
returns numeric language sql stable set search_path='' as $$
 select case when p_sale->>'type'='factura_estandar' and p_sale->'nativeTrial'='true'::jsonb
  and p_sale->'nativeStandardTrial'='true'::jsonb
  and exists(select 1 from auth.users u join public.erp_state e on e.user_id=u.id
   where u.id=auth.uid() and u.email like '%@users.farmi.invalid'
   and u.raw_app_meta_data->>'farmi_role'='Administrador' and u.raw_app_meta_data->'farmi_active'='true'::jsonb
   and e.state#>'{settings,nativeStandardTrial}'='true'::jsonb
   and e.state#>>'{settings,documentNumbering,factura,prefix}'='PILOTO-'
   and nullif(btrim(e.state#>>'{settings,billingInfo,cai}'),'') is null)
 then round(p_net*p_rate/100,2) else p_net*p_rate/100 end;
$$;
revoke all on function private.farmi_native_trial_tax(jsonb,numeric,numeric) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
do $migration$
declare source text; old_fragment text:='abs(tax-net*rate/100)>0.000001'; new_fragment text:='abs(tax-private.farmi_native_trial_tax(p_sale,net,rate))>0.000001';
begin
 source:=pg_get_functiondef('private.farmi_validate_sale_pricing(jsonb,jsonb)'::regprocedure);
 if (length(source)-length(replace(source,old_fragment,'')))/length(old_fragment)<>1 then raise exception 'Unexpected legacy tax validation definition';end if;
 execute replace(source,old_fragment,new_fragment);
 -- The private trial engine already recalculates rounded taxes under the inventory lock.
 source:=pg_get_functiondef('private.farmi_native_standard_trial_commit(text,uuid,uuid,jsonb,numeric,jsonb)'::regprocedure);
 old_fragment:=$old$if exists(select 1 from jsonb_array_elements(preview->'lines') x where (x->>'subtotal')::numeric*(x->>'taxRate')::numeric/100 is distinct from (x->>'tax')::numeric) then return '{"roundingReview":true}';end if;$old$;
 new_fragment:=$new$if exists(select 1 from jsonb_array_elements(preview->'lines') x where round((x->>'subtotal')::numeric*(x->>'taxRate')::numeric/100,2) is distinct from (x->>'tax')::numeric) then return '{"roundingReview":true}';end if;$new$;
 if (length(source)-length(replace(source,old_fragment,'')))/length(old_fragment)<>1 then raise exception 'Unexpected trial tax definition';end if;
 execute replace(source,old_fragment,new_fragment);
end $migration$;
