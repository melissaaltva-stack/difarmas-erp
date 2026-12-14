-- Historical acquisition costs, not live supplier offers.
-- Group multiple lots of the same invoice before comparing purchases.
create function farmi_native_auth.supplier_comparison(p_digest text,p_product_id bigint,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; own jsonb; result jsonb;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if p_product_id is null or p_product_id<1 or p_product_id>9007199254740991 or p_offset is null or p_offset<0 or p_offset>1000000 or p_offset%50<>0 then return '{"invalid":true}';end if;
 select state into own from public.erp_state where user_id=(u->>'id')::uuid;
 own:=coalesce(own,'{}');
 if jsonb_typeof(coalesce(own->'purchases','[]')) is distinct from 'array' or jsonb_typeof(coalesce(own->'purchaseCostHistory','[]')) is distinct from 'array' then raise exception 'Purchase history unavailable';end if;
 with invoices as (
  select x from jsonb_array_elements(coalesce(own->'purchases','[]')) x
 ), lines as (
  select p.x->'id' purchase_id,p.x->>'invoiceNumber' invoice,p.x->>'date' purchased_at,
   case when jsonb_typeof(p.x->'supplierId')='number' then 'id:'||(p.x->>'supplierId') else 'name:'||lower(btrim(p.x->>'supplier')) end supplier_key,
   p.x->>'supplier' supplier,(h->>'quantity')::numeric quantity,(h->>'unitCost')::numeric cost
  from jsonb_array_elements(coalesce(own->'purchaseCostHistory','[]')) h
  join invoices p on p.x->'id'=h->'purchaseId'
  where h->'productId'=to_jsonb(p_product_id)
   and jsonb_typeof(h->'quantity')='number' and jsonb_typeof(h->'unitCost')='number'
   and (h->>'quantity')::numeric>0 and (h->>'unitCost')::numeric>=0
   and nullif(btrim(p.x->>'supplier'),'') is not null
 ), receipts as (
  select supplier_key,purchase_id,invoice,purchased_at,supplier,sum(quantity) quantity,
   sum(quantity*cost)/sum(quantity) unit_cost
  from lines group by supplier_key,purchase_id,invoice,purchased_at,supplier
 ), ranked as (
  select *,row_number() over(partition by supplier_key order by (purchase_id#>>'{}')::numeric desc) rn,
   lead(unit_cost) over(partition by supplier_key order by (purchase_id#>>'{}')::numeric desc) previous_cost,
   lead(invoice) over(partition by supplier_key order by (purchase_id#>>'{}')::numeric desc) previous_invoice
  from receipts
 ), latest as (
  select *,case when previous_cost>0 then round((unit_cost-previous_cost)*100/previous_cost,2) end variation
  from ranked where rn=1
 ), page as (
  select * from latest order by unit_cost,supplier_key offset p_offset limit 50
 )
 select jsonb_build_object('total',(select count(*) from latest),'offset',p_offset,
  'bestCost',(select round(min(unit_cost),4) from latest),
  'increases',(select count(*) from latest where unit_cost>previous_cost),
  'records',coalesce((select jsonb_agg(jsonb_build_object('supplier',supplier,'invoice',invoice,'date',purchased_at,'quantity',quantity,'unitCost',round(unit_cost,4),'previousCost',round(previous_cost,4),'previousInvoice',previous_invoice,'variation',variation,'increased',coalesce(unit_cost>previous_cost,false)) order by unit_cost,supplier_key) from page),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function farmi_native_auth.supplier_comparison(text,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.supplier_comparison(text,bigint,integer) to farmi_native_auth_gateway;
