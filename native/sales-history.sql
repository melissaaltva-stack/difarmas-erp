-- Account-scoped, read-only projection of saved synthetic sales. No fiscal document issuance.
create function private.farmi_native_sale_trial_summary(s jsonb)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('id',s->'id','number',s->>'invoiceNumber','date',s->>'date','type',s->>'type','payment',s->>'payment','total',s->'total','tax',coalesce(s->'taxTotal','0'::jsonb),'subtotal',(s->>'total')::numeric-coalesce((s->>'taxTotal')::numeric,0),'lineCount',jsonb_array_length(s->'items'),'trial',true);
$$;
revoke all on function private.farmi_native_sale_trial_summary(jsonb) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.sales_trial_history(p_digest text,p_query text,p_kind text,p_offset integer,p_id bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own jsonb; s jsonb; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_query is null or char_length(p_query)>100 or p_kind is null or p_kind not in ('all','minorista','mayorista','factura_estandar') or p_offset is null or p_offset not between 0 and 1000000 or p_offset%50<>0 or (p_id is not null and p_id not between 1 and 9007199254740991) then return '{"invalid":true}';end if;
 select state into own from public.erp_state where user_id=(u->>'id')::uuid;
 if p_id is not null then
  select x into s from jsonb_array_elements(coalesce(own->'sales','[]')) x where x->'id'=to_jsonb(p_id) and x->'nativeTrial'='true'::jsonb;
  if s is null then return '{"missing":true}';end if;
  return jsonb_build_object('sale',private.farmi_native_sale_trial_summary(s)||jsonb_build_object('items',(select coalesce(jsonb_agg(jsonb_build_object('name',i->>'name','code',i->>'code','quantity',i->'qty','unitPrice',i->'unitPrice','subtotal',i->'revenue','tax',i->'taxAmount','total',i->'lineTotal') order by ord),'[]') from jsonb_array_elements(s->'items') with ordinality t(i,ord)),'paymentDetail',case when s->'nativePayment'->'trial'='true'::jsonb then jsonb_build_object('received',s#>'{nativePayment,received}','change',s#>'{nativePayment,change}','reference',s#>>'{nativePayment,reference}') else null end));
 end if;
 with filtered as (
  select x from jsonb_array_elements(coalesce(own->'sales','[]')) x where x->'nativeTrial'='true'::jsonb and (p_kind='all' or x->>'type'=p_kind) and (strpos(lower(coalesce(x->>'invoiceNumber','')),lower(p_query))>0 or exists(select 1 from jsonb_array_elements(x->'items') i where strpos(lower(coalesce(i->>'name','')),lower(p_query))>0 or strpos(lower(coalesce(i->>'code','')),lower(p_query))>0))
 ), page as (select x from filtered order by (x->>'id')::numeric desc offset p_offset limit 50)
 select jsonb_build_object('total',(select count(*) from filtered),'offset',p_offset,'records',coalesce((select jsonb_agg(private.farmi_native_sale_trial_summary(x) order by (x->>'id')::numeric desc) from page),'[]')) into result;
 return result;
end $$;
revoke all on function farmi_native_auth.sales_trial_history(text,text,text,integer,bigint) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.sales_trial_history(text,text,text,integer,bigint) to farmi_native_auth_gateway;
