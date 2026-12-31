import test from 'node:test';
import assert from 'node:assert/strict';
import {planRpcSyncCommand,planSnapshotSyncCommand,UnsupportedSyncRoute} from './command-routing.mjs';
test('existing ERP document and catalog writes map to validated closed commands',()=>{
 const patch={orders:[{id:1}],products:[{id:2,stock:3}],inventoryMovements:[]};
 const delta=[{id:2,stock:3}];
 assert.deepEqual(planSnapshotSyncCommand(patch,delta),{kind:'document.commit',payload:{patch:{orders:[{id:1}],inventoryMovements:[]},changedProducts:delta}});
 assert.equal(planRpcSyncCommand('farmi_save_shared_product_delta',{p_product:{id:2},p_is_new:false}).kind,'catalog.save');
 assert.equal(planRpcSyncCommand('farmi_save_catalog_delta',{p_patch:{inventoryTransfers:[]},p_changed_products:delta}).kind,'inventory.transfer');
 assert.equal(planSnapshotSyncCommand({quotes:[]}).kind,'workspace.records');
});
test('unsupported financial, fiscal or bulk paths cannot silently fall back',()=>{
 for(const [name,args] of [['farmi_company_collect',{}],['farmi_save_purchase_delta',{}],['farmi_open_cash_shift',{p_id:'x',p_opening:0}],['farmi_shared_inventory_commit',{p_patch:{products:[{id:1}]}}]])assert.throws(()=>planRpcSyncCommand(name,args),UnsupportedSyncRoute);
 assert.throws(()=>planSnapshotSyncCommand({paymentTransactions:[]}),UnsupportedSyncRoute);
 const date='2026-12-31T20:00:00.000Z';
 assert.equal(planRpcSyncCommand('farmi_open_cash_shift',{p_id:'x',p_opening:0},date).payload.occurredAt,date);
});
