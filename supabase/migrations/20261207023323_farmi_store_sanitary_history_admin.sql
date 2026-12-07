create function public.farmi_store_sanitary_history(p_product_id text) returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='5s' as $$
begin
 perform private.farmi_require_store_admin();
 if p_product_id is null or p_product_id !~ '^[0-9]{1,16}$' then raise exception 'Producto inválido' using errcode='22023';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'decision',decision,'evidence',evidence,'validUntil',valid_until,'reviewedAt',reviewed_at,'reviewedBy',reviewed_by) order by reviewed_at desc,id desc) from (select * from private.farmi_store_sanitary_history where product_id=p_product_id order by reviewed_at desc,id desc limit 100) h),'[]'::jsonb);
end $$;
revoke all on function public.farmi_store_sanitary_history(text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_store_sanitary_history(text) to authenticated;