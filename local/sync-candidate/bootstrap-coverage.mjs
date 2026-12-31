// Candidate inventory of authoritative data, derived data and local-only/security data.
// Unclassified tables block bootstrap until reviewed; no database connection or data read.
export const tableClasses=Object.freeze({
 authoritative:Object.freeze([
 'public.erp_state','public.farmi_account_workspaces','public.hr_employees','public.hr_attendance','public.hr_leave_requests',
 'private.farmi_shared_inventory','private.farmi_catalog_image_assets','private.farmi_invoice_registry','private.farmi_cash_shifts','private.farmi_cash_shift_entries','private.farmi_branch_directory',
 'private.farmi_inventory_audit','private.farmi_commercial_audit','private.farmi_company_collection_receipts',
 'private.farmi_historical_sales','private.farmi_historical_sale_lines','private.farmi_historical_product_links','private.farmi_historical_link_reviews',
 'private.farmi_store_publication','private.farmi_store_sanitary_history','private.farmi_store_sanitary_reviews','private.farmi_store_customers',
 'private.farmi_delivery_zones','private.farmi_web_payment_events','private.farmi_web_request_history','private.farmi_web_requests'
 ]),
 derived:Object.freeze([
 'private.farmi_inventory_movement_rows','private.farmi_sale_history_rows','private.farmi_purchase_history_rows','private.farmi_purchase_cost_rows',
 'private.farmi_financial_history_rows','private.farmi_accounting_history_rows','private.farmi_lot_kardex_rows'
 ]),
 localPolicy:Object.freeze([
 'private.farmi_cash_shift_control','private.farmi_store_settings','private.farmi_web_payment_methods'
 ]),
 excluded:Object.freeze([
 'private.admin_management_lock','private.farmi_backup_access_log','private.farmi_backups','private.farmi_current_backup_exports','private.farmi_web_challenge_receipts'
 ])
});
export function assessCoverage(observed){
 if(!Array.isArray(observed)||observed.some(x=>typeof x!=='string')||new Set(observed).size!==observed.length)throw Error('Invalid table inventory');
 const all=Object.values(tableClasses).flat();
 if(new Set(all).size!==all.length)throw Error('Duplicate classification');
 const unknown=observed.filter(x=>!all.includes(x)).sort();
 const missing=all.filter(x=>!observed.includes(x)).sort();
 return {readyForDesign:unknown.length===0&&missing.length===0,unknown,missing};
}
