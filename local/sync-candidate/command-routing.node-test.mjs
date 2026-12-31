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
 assert.throws(()=>planSnapshotSyncCommand({paymentTransactions:[],customers:[]}),UnsupportedSyncRoute);
 const date='2026-12-31T20:00:00.000Z';
 assert.equal(planRpcSyncCommand('farmi_open_cash_shift',{p_id:'x',p_opening:0},date).payload.occurredAt,date);
});

test('inventory location and physical count requests map to restricted maintenance commands',()=>{
 const changed=[{id:1,stock:3,physicalLocations:[{container:'Estante',level:'2',compartment:'B'}]}];
 assert.deepEqual(planSnapshotSyncCommand({products:changed},changed),{kind:'inventory.maintenance',payload:{mode:'location',patch:{},changedProducts:changed}});
 assert.equal(planSnapshotSyncCommand({products:changed,inventoryMovements:[{id:2}]},changed).payload.mode,'count');
});

test('existing non-incremental purchase RPC preserves its closed purchase patch',()=>{
 const changed=[{id:1,stock:2}],patch={purchases:[{id:5}],inventoryMovements:[]};
 assert.deepEqual(planRpcSyncCommand('farmi_save_purchase_delta',{p_changed_products:changed,p_patch:patch}),{kind:'purchase.receive',payload:{changedProducts:changed,patch,additions:null}});
});
test('returns including lot restitution route as one journalled ERP patch',()=>{
 const adjustment={id:30,saleId:12,items:[{productId:1,lotAllocations:[{lotId:'lot-original',quantity:1}]}]};
 const changes=[{id:1,stock:4}],patch={saleAdjustments:[adjustment],inventoryMovements:[{id:31}],inventoryLots:[{id:'lot-original',quantityRemaining:2}],lotKardex:[{id:'lot-return'}]};
 assert.deepEqual(planSnapshotSyncCommand({products:changes,...patch},changes),{kind:'sale.return',payload:{patch,changedProducts:changes}});
 assert.throws(()=>planSnapshotSyncCommand({...patch,sales:[]},changes),UnsupportedSyncRoute);
});
test('supplier return transitions preserve one bounded journalled purchase patch',()=>{
 const changes=[{id:1,stock:2}],patch={supplierReturns:[{id:30,status:'Enviado al proveedor'}],inventoryMovements:[{id:31}],inventoryLots:[],lotKardex:[]};
 assert.deepEqual(planSnapshotSyncCommand({products:changes,...patch},changes),{kind:'supplier.return',payload:{patch,changedProducts:changes}});
 assert.throws(()=>planSnapshotSyncCommand({...patch,cashMovements:[]},changes),UnsupportedSyncRoute);
});
test('company settlement maps explicit request, target revision and authoritative event time',()=>{
 const request='00000000-0000-4000-8000-000000000071',owner='22222222-2222-4222-8222-222222222222',stamp='2026-12-31T20:00:00.000Z';
 const args={p_request:request,p_owner:owner,p_account:71,p_invoice:'FAC-X',p_revision:stamp,p_amount:12,p_reference:'REF-1'};
 assert.deepEqual(planRpcSyncCommand('farmi_company_collect',args,stamp),{kind:'company.settlement',payload:{mode:'collection',requestId:request,ownerId:owner,accountId:71,invoice:'FAC-X',ownerRevision:stamp,cashRevision:null,supplier:null,amount:12,reference:'REF-1',occurredAt:stamp}});
 assert.throws(()=>planRpcSyncCommand('farmi_company_collect',args),UnsupportedSyncRoute);
 assert.equal(planRpcSyncCommand('farmi_company_collect_cash',{...args,p_cash_revision:stamp},stamp).payload.mode,'cash_collection');
});

test('opening lots and FEFO activation use scoped inventory commands',()=>{
 assert.deepEqual(planSnapshotSyncCommand({inventoryLots:[],lotKardex:[]}),{kind:'inventory.lots',payload:{patch:{inventoryLots:[],lotKardex:[]},changedProducts:[]}});
 assert.equal(planSnapshotSyncCommand({fefoProductIds:[1]}).kind,'inventory.lots');
});
test('catalog import, fraction and new product with lots are reduced to bounded product deltas',()=>{
 const source={id:1,code:'PKG',stock:2,cost:12},baseline={products:[source],inventoryMovements:[]};
 const added={id:2,code:'NEW',stock:3};
 assert.deepEqual(planSnapshotSyncCommand({products:[source,added]},[],baseline),{kind:'catalog.batch',payload:{mode:'import',patch:{},changedProducts:[],addedProducts:[added]}});
 const derived={id:2,code:'FR',stock:4,fractionParentId:1},updated={...source,stock:1},moves=[{id:3,fraction:{role:'source'}},{id:4,fraction:{role:'child'}}];
 assert.deepEqual(planSnapshotSyncCommand({products:[updated,derived],inventoryMovements:moves},[],baseline),{kind:'catalog.batch',payload:{mode:'fraction',patch:{inventoryMovements:moves},changedProducts:[updated],addedProducts:[derived]}});
 assert.equal(planSnapshotSyncCommand({products:[source,added],inventoryLots:[],lotKardex:[],fefoProductIds:[2]},[],baseline).payload.mode,'product-lots');
 assert.throws(()=>planSnapshotSyncCommand({products:[]},[],baseline),UnsupportedSyncRoute);
});
test('own payments, cash edits and credit notes preserve the exact finance patch',()=>{
 const patch={cashMovements:[{id:1,amount:30}]};
 assert.deepEqual(planSnapshotSyncCommand(patch),{kind:'finance.patch',payload:{patch}});
 assert.equal(planSnapshotSyncCommand({receivables:[],paymentTransactions:[]}).kind,'finance.patch');
 assert.throws(()=>planSnapshotSyncCommand({cashMovements:[],products:[]}),UnsupportedSyncRoute);
});
test('account workspace drafts synchronize only scoped payload and optimistic revision',()=>{
 assert.deepEqual(planRpcSyncCommand('farmi_sync_workspace_write_candidate',{p_scope:'order_drafts',p_payload:{drafts:[]},p_expected_revision:null}),{kind:'workspace.personal',payload:{scope:'order_drafts',payload:{drafts:[]},expectedRevision:null,newRevision:null}});
 assert.throws(()=>planRpcSyncCommand('farmi_sync_workspace_write_candidate',{p_scope:'arbitrary',p_payload:{},p_expected_revision:null}),UnsupportedSyncRoute);
});
test('HR mapper limits direct mutations to the four scoped record operations',()=>{
 const row={id:'employee-1',full_name:'Synthetic'};
 const args={p_mode:'employee',p_row:row,p_expected_updated_at:null};
 assert.deepEqual(planRpcSyncCommand('farmi_sync_hr_write_candidate',args),{kind:'hr.record',payload:{mode:'employee',row,expectedUpdatedAt:null}});
 assert.throws(()=>planRpcSyncCommand('farmi_sync_hr_write_candidate',{...args,p_mode:'delete'}));
 assert.throws(()=>planRpcSyncCommand('farmi_sync_hr_write_candidate',{...args,p_actor:'spoof'}));
});
test('branch mapper uses expected directory data, stable operation timestamp and no inventory scope',()=>{
 const input={name:'North',code:'N-01',location:''},time='2026-12-31T20:00:00.000Z';
 assert.deepEqual(planRpcSyncCommand('farmi_sync_branch_write_candidate',{p_id:null,p_input:input,p_expected:null},time),{kind:'branch.save',payload:{id:null,input,expected:null,occurredAt:time}});
 assert.throws(()=>planRpcSyncCommand('farmi_sync_branch_write_candidate',{p_id:'local-id',p_input:input,p_expected:null},time));
});
test('identity access routing carries only optimistic role or POS metadata, never credentials',()=>{
 const args={p_target:'22222222-2222-4222-8222-222222222222',p_expected:'a'.repeat(64),p_changes:{posEditProduct:true}};
 assert.deepEqual(planRpcSyncCommand('farmi_sync_identity_write_candidate',args),{kind:'identity.access',payload:{targetId:args.p_target,expectedRevision:args.p_expected,changes:args.p_changes}});
 assert.throws(()=>planRpcSyncCommand('farmi_sync_identity_write_candidate',{...args,p_changes:{...args.p_changes,password:'not allowed'}}));
});

test('historical review includes exact previous review version and stable event time',()=>{
 const happened='2026-12-31T23:00:00.000Z',args={p_source:'H-1',p_candidate:'1',p_expected_name:'Synthetic',p_expected_unit:'Unidad',p_note:'Verified equivalence',p_confirm:true,p_expected_reviewed_at:null};
 assert.deepEqual(planRpcSyncCommand('farmi_sync_historical_review_candidate',args,happened),{kind:'historical.review',payload:{source:'H-1',candidate:'1',name:'Synthetic',unit:'Unidad',note:'Verified equivalence',confirm:true,expectedReviewedAt:null,occurredAt:happened}});
 assert.throws(()=>planRpcSyncCommand('farmi_sync_historical_review_candidate',{...args,p_expected_reviewed_at:1},happened));
});
