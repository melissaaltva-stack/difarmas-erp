import test from 'node:test';
import assert from 'node:assert/strict';
import {assessCoverage,tableClasses} from './bootstrap-coverage.mjs';
const fixture=[
 'private.admin_management_lock','private.farmi_accounting_history_rows','private.farmi_backup_access_log','private.farmi_backups','private.farmi_branch_directory','private.farmi_cash_shift_control','private.farmi_cash_shift_entries','private.farmi_cash_shifts','private.farmi_catalog_image_assets','private.farmi_commercial_audit','private.farmi_company_collection_receipts','private.farmi_current_backup_exports','private.farmi_delivery_zones','private.farmi_financial_history_rows','private.farmi_historical_link_reviews','private.farmi_historical_product_links','private.farmi_historical_sale_lines','private.farmi_historical_sales','private.farmi_inventory_audit','private.farmi_inventory_movement_rows','private.farmi_invoice_registry','private.farmi_lot_kardex_rows','private.farmi_purchase_cost_rows','private.farmi_purchase_history_rows','private.farmi_sale_history_rows','private.farmi_shared_inventory','private.farmi_store_customers','private.farmi_store_publication','private.farmi_store_sanitary_history','private.farmi_store_sanitary_reviews','private.farmi_store_settings','private.farmi_web_challenge_receipts','private.farmi_web_payment_events','private.farmi_web_payment_methods','private.farmi_web_request_history','private.farmi_web_requests','public.erp_state','public.farmi_account_workspaces','public.hr_attendance','public.hr_employees','public.hr_leave_requests'
];
test('41 known tables classified without credentials or ephemeral challenge data',()=>{
 assert.equal(fixture.length,41);
 assert.deepEqual(assessCoverage(fixture),{readyForDesign:true,unknown:[],missing:[]});
 assert.ok(tableClasses.authoritative.includes('private.farmi_cash_shifts'));
 assert.ok(tableClasses.excluded.includes('private.farmi_web_challenge_receipts'));
});
test('new or missing tables block bootstrap readiness',()=>{
 assert.deepEqual(assessCoverage([...fixture,'private.farmi_fiscal_runtime']),{readyForDesign:false,unknown:['private.farmi_fiscal_runtime'],missing:[]});
 assert.equal(assessCoverage(fixture.filter(x=>x!=='private.farmi_invoice_registry')).readyForDesign,false);
 assert.throws(()=>assessCoverage([...fixture,fixture[0]]));
});
