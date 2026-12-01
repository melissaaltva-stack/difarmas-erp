-- Read-only release preflight. Run as an authorized database operator.
-- Reports aggregate counts, not customer details or account identifiers.
-- Do not merge stock or discard history on the basis of these counts.
with snap as (
 select user_id,state,updated_at from public.erp_state
), fields as (
 select s.user_id,k.field,case when jsonb_typeof(s.state->k.field)='array' then s.state->k.field else '[]'::jsonb end as entries,
        s.state?k.field and jsonb_typeof(s.state->k.field) is distinct from 'array' as invalid_shape
 from snap s cross join unnest(array['products','sales','orders','quotes','purchases','inventoryMovements','inventoryLots','lotKardex','inventoryTransfers','purchaseCostHistory','purchaseLogistics','saleAdjustments','supplierReturns','receivables','payables','paymentTransactions']) k(field)
), rows as (
 select f.user_id,f.field,x.entry from fields f cross join lateral jsonb_array_elements(f.entries) x(entry)
), products as (
 select user_id,entry,entry->>'id' as id,nullif(lower(btrim(entry->>'code')),'') as code from rows where field='products'
), refs as (
 select user_id,field,entry->>'productId' as product_id from rows where field in ('inventoryMovements','inventoryLots','lotKardex','inventoryTransfers','purchaseCostHistory')
 union all
 select r.user_id,r.field,case when r.field in ('orders','quotes','purchaseLogistics') then x.line->>'id' else x.line->>'productId' end
 from rows r cross join lateral jsonb_array_elements(case when jsonb_typeof(r.entry->(case when r.field='quotes' then 'lines' else 'items' end))='array' then r.entry->(case when r.field='quotes' then 'lines' else 'items' end) else '[]'::jsonb end) x(line)
 where r.field in ('sales','orders','quotes','purchaseLogistics','saleAdjustments','supplierReturns')
 union all
 select user_id,'productFraction',entry->>'fractionParentId' from products where entry?'fractionParentId'
), code_groups as (
 select code,count(distinct user_id) as owners,count(distinct entry->'stock') as stocks,count(distinct id) as ids,
 count(distinct lower(btrim(entry->>'name'))) as names from products where code is not null group by code
), id_groups as (
 select id,count(distinct code) as codes from products where id is not null group by id
), duplicates as (
 select field,user_id,entry->>'id' as id from rows group by field,user_id,entry->>'id' having count(*)>1
), shared_record_collisions as (
 select field,entry->>'id' as id,count(distinct entry) as versions
 from rows where field in ('inventoryMovements','inventoryLots','lotKardex','inventoryTransfers') and entry->>'id' is not null
 group by field,entry->>'id' having count(distinct user_id)>1
), invoice_groups as (
 select lower(btrim(entry->>'invoiceNumber')) as number from rows where field='sales' and nullif(btrim(entry->>'invoiceNumber'),'') is not null group by 1 having count(*)>1
), finance_refs as (
 select user_id,field,case when field='receivables' then 'sales' else 'purchases' end as target,
 case when field='receivables' then entry->>'saleId' else entry->>'purchaseId' end as target_id
 from rows where field in ('receivables','payables')
), report as (
 select
 (select count(*) from snap) as snapshots,
 (select count(distinct code) from products) as unique_product_codes,
 (select count(*) from fields where invalid_shape) as malformed_arrays,
 (select count(*) from products where code is null or id is null or jsonb_typeof(entry->'id') is distinct from 'number') as invalid_product_keys,
 (select count(*) from products where case when jsonb_typeof(entry->'stock')='number' then (entry->>'stock')::numeric<0 or (entry->>'stock')::numeric<>trunc((entry->>'stock')::numeric) else true end) as invalid_stock,
 (select count(*) from code_groups where owners>1 and stocks>1) as stock_conflicts,
 (select count(*) from code_groups where owners>1 and names>1) as product_name_conflicts,
 (select count(*) from code_groups where ids>1) as code_to_multiple_ids,
 (select count(*) from id_groups where codes>1) as id_to_multiple_codes,
 (select count(*) from duplicates) as duplicate_ids_within_account,
 (select count(*) from shared_record_collisions where versions>1) as conflicting_shared_history_ids,
 (select count(*) from shared_record_collisions where versions=1) as identical_shared_history_ids,
 (select count(*) from refs r where r.product_id is null or not exists(select 1 from products p where p.id=r.product_id)) as product_refs_missing_from_union,
 (select count(*) from refs r where r.product_id is not null and not exists(select 1 from products p where p.id=r.product_id and p.user_id=r.user_id)) as product_refs_missing_from_owner,
 (select coalesce(jsonb_object_agg(field,n),'{}'::jsonb) from (select field,count(*) n from refs r where r.product_id is null or not exists(select 1 from products p where p.id=r.product_id) group by field) a) as missing_product_refs_by_module,
 (select count(*) from finance_refs f where f.target_id is null or not exists(select 1 from rows r where r.user_id=f.user_id and r.field=f.target and r.entry->>'id'=f.target_id)) as unlinked_financial_records,
 (select count(*) from invoice_groups) as duplicate_invoice_numbers,
 (select count(*) from rows where field='sales' and nullif(btrim(entry->>'invoiceNumber'),'') is null) as legacy_unnumbered_sales,
 (select count(*) from rows where field='sales' and entry->>'id' is null) as sales_without_id,
 (select count(*) from rows where field='sales' and case when jsonb_typeof(entry->'items')='array' then jsonb_array_length(entry->'items')=0 else true end) as sales_without_lines
)
select to_jsonb(report)||jsonb_build_object('requires_reconciliation',
 malformed_arrays+invalid_product_keys+invalid_stock+stock_conflicts+product_name_conflicts+code_to_multiple_ids+id_to_multiple_codes+duplicate_ids_within_account+conflicting_shared_history_ids+identical_shared_history_ids+product_refs_missing_from_union+product_refs_missing_from_owner+unlinked_financial_records+duplicate_invoice_numbers+legacy_unnumbered_sales+sales_without_id+sales_without_lines>0) as preflight from report;
