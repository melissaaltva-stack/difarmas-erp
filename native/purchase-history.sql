-- Separate read-only, account-scoped purchase history projection.
create function farmi_native_auth.purchase_history(p_digest text,p_kind text,p_supplier text,p_product text,p_invoice text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own jsonb; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_kind is null or p_kind not in ('purchases','costs') or p_supplier is null or char_length(p_supplier)>100 or p_product is null or char_length(p_product)>100 or p_invoice is null or char_length(p_invoice)>100 or p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 then return '{"invalid":true}';end if;
 select state into own from public.erp_state where user_id=(u->>'id')::uuid;
 own:=coalesce(own,'{}');
 if jsonb_typeof(coalesce(own->'purchases','[]')) is distinct from 'array' or jsonb_typeof(coalesce(own->'purchaseCostHistory','[]')) is distinct from 'array' then raise exception 'Purchase history unavailable';end if;
 if p_kind='purchases' then
  with filtered as (
   select x,ord from jsonb_array_elements(coalesce(own->'purchases','[]')) with ordinality t(x,ord)
   where strpos(lower(coalesce(x->>'supplier','')),lower(p_supplier))>0
    and strpos(lower(coalesce(x->>'invoiceNumber','')),lower(p_invoice))>0
    and (p_product='' or exists(select 1 from jsonb_array_elements(coalesce(own->'purchaseCostHistory','[]')) h where h->'purchaseId'=x->'id' and (strpos(lower(coalesce(h->>'productName','')),lower(p_product))>0 or strpos(lower(coalesce(h->>'productCode','')),lower(p_product))>0)))
  ), page as (select * from filtered order by (x->>'id')::numeric desc,ord desc offset p_offset limit 50)
  select jsonb_build_object('total',(select count(*) from filtered),'offset',p_offset,'records',coalesce((select jsonb_agg(jsonb_build_object('id',x->'id','supplier',x->>'supplier','invoiceNumber',x->>'invoiceNumber','date',x->>'date','paymentMethod',x->>'paymentMethod','total',x->'total','dueDate',x->>'dueDate') order by (x->>'id')::numeric desc,ord desc) from page),'[]'::jsonb)) into result;
 else
  with filtered as (
   select h,ord,coalesce(p->>'invoiceNumber','') invoice from jsonb_array_elements(coalesce(own->'purchaseCostHistory','[]')) with ordinality t(h,ord)
   left join lateral (select x p from jsonb_array_elements(coalesce(own->'purchases','[]')) x where x->'id'=h->'purchaseId' limit 1) doc on true
   where strpos(lower(coalesce(h->>'supplier','')),lower(p_supplier))>0
    and strpos(lower(coalesce(p->>'invoiceNumber','')),lower(p_invoice))>0
    and (strpos(lower(coalesce(h->>'productName','')),lower(p_product))>0 or strpos(lower(coalesce(h->>'productCode','')),lower(p_product))>0)
  ), page as (select * from filtered order by (h->>'id')::numeric desc,ord desc offset p_offset limit 50)
  select jsonb_build_object('total',(select count(*) from filtered),'offset',p_offset,'records',coalesce((select jsonb_agg(jsonb_build_object('id',h->'id','purchaseId',h->'purchaseId','supplier',h->>'supplier','invoiceNumber',invoice,'date',h->>'date','productName',h->>'productName','productCode',h->>'productCode','quantity',h->'quantity','unitCost',h->'unitCost') order by (h->>'id')::numeric desc,ord desc) from page),'[]'::jsonb)) into result;
 end if;
 return result;
end $$;
revoke all on function farmi_native_auth.purchase_history(text,text,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.purchase_history(text,text,text,text,text,integer) to farmi_native_auth_gateway;
