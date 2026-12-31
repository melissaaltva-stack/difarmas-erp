// Candidate mapping of existing frontend write paths to the closed command
// vocabulary. No fallback to an unjournalled RPC is permitted when the sync
// engine is eventually active. This module is not wired into Farmi yet.
const recordKeys=new Set(['customers','quotes','suppliers','monthlyGoal','fixedExpenses','accountingAccounts','accountingEntries','missingProductRequests','purchaseLogistics','settings']);
const documentKeys=new Set(['orders','sales','quotes','inventoryMovements','inventoryLots','lotKardex','fefoProductIds','receivables','settings','cashMovements']);
const returnKeys=new Set(['saleAdjustments','inventoryMovements','inventoryLots','lotKardex','receivables','cashMovements']);
const supplierReturnKeys=new Set(['supplierReturns','inventoryMovements','inventoryLots','lotKardex','payables']);
const lotKeys=new Set(['inventoryLots','lotKardex','fefoProductIds','inventoryMovements']);
const financeKeys=new Set(['expenses','cashMovements','cashOpenings','cashClosures','paymentTransactions','receivables','payables']);
const transferKeys=new Set(['inventoryTransfers','inventoryMovements','inventoryLots','lotKardex']);
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
export class UnsupportedSyncRoute extends Error{
 constructor(route){super('Write route not yet supported by synchronized mode: '+route);this.route=route;}
}
const unsupported=route=>{throw new UnsupportedSyncRoute(route)};
// The browser already holds its immutable baseline. Derive only the
// changed/new rows for catalog operations; reject removal/reordering rather
// than serializing a 1,700-product full catalog as a journal packet.
function catalogPlan(patch,changedProducts,baseline){
 if(!plain(baseline)||!Array.isArray(baseline.products))return null;
 const old=baseline.products;
 const next=Array.isArray(patch.products)?patch.products:changedProducts.length?old.map(p=>changedProducts.find(n=>n.id===p.id)??p):old;
 if(next.length<old.length||old.some((p,i)=>p.id!==next[i]?.id)||new Set(next.map(p=>p?.id)).size!==next.length)return unsupported('catalog-removal-or-reorder');
 const added=next.slice(old.length),changed=old.flatMap((p,i)=>JSON.stringify(p)===JSON.stringify(next[i])?[]:[next[i]]);
 if(!added.length&&!changed.length)return null;
 const {products,...rest}=patch,keys=Object.keys(rest);
 let mode;
 if(!keys.length&&added.length&&!changed.length)mode='import';
 else if(keys.length===1&&keys[0]==='inventoryMovements'&&Array.isArray(rest.inventoryMovements)&&Array.isArray(baseline.inventoryMovements)){
  const prior=baseline.inventoryMovements,after=rest.inventoryMovements;
  if(after.length===prior.length+2&&prior.every((m,i)=>JSON.stringify(m)===JSON.stringify(after[i]))&&after.slice(prior.length).every(m=>plain(m.fraction)))mode='fraction';
 }
 if(!mode&&keys.some(k=>['inventoryLots','lotKardex','fefoProductIds'].includes(k))&&keys.every(k=>lotKeys.has(k))&&added.length+changed.length===1)mode='product-lots';
 if(!mode&&!keys.length&&!added.length&&changed.length&&changed.every(p=>{const before=old.find(o=>o.id===p.id),strip=x=>Object.fromEntries(Object.entries(x).filter(([k])=>!['archivedAt','archiveReason'].includes(k)));return JSON.stringify(strip(p))===JSON.stringify(strip(before));}))mode='archive';
 if(!mode)return added.length?unsupported('catalog-addition-combined'):null;
 if(added.length+changed.length>(['import','archive'].includes(mode)?10000:250))return unsupported('catalog-batch-limit');
 return {kind:'catalog.batch',payload:{mode,patch:rest,changedProducts:changed,addedProducts:added}};
}
export function planSnapshotSyncCommand(patch,changedProducts=[],baseline){
 if(!plain(patch)||!Array.isArray(changedProducts)||(!Object.keys(patch).length&&!changedProducts.length))return unsupported('snapshot');
 const planned=catalogPlan(patch,changedProducts,baseline);if(planned)return planned;
 const {products,...rest}=patch;
 if(products!==undefined&&(!Array.isArray(products)||changedProducts.length===0))return unsupported('catalog-bulk');
 const keys=Object.keys(rest);
 if(!keys.length){
  if(changedProducts.length&&changedProducts.every(p=>Array.isArray(p?.physicalLocations)))return {kind:'inventory.maintenance',payload:{mode:'location',patch:{},changedProducts}};
  return unsupported('catalog-bulk');
 }
 if(keys.length===1&&keys[0]==='inventoryMovements'&&changedProducts.length)return {kind:'inventory.maintenance',payload:{mode:'count',patch:rest,changedProducts}};
 if(keys.includes('saleAdjustments'))return keys.every(k=>returnKeys.has(k))?{kind:'sale.return',payload:{patch:rest,changedProducts}}:unsupported('combined-sale-return');
 if(keys.includes('supplierReturns'))return keys.every(k=>supplierReturnKeys.has(k))?{kind:'supplier.return',payload:{patch:rest,changedProducts}}:unsupported('combined-supplier-return');
 if(keys.includes('inventoryTransfers')&&keys.every(k=>transferKeys.has(k)))return {kind:'inventory.transfer',payload:{patch:rest,changedProducts}};
 if((keys.includes('orders')||keys.includes('sales'))&&keys.every(k=>documentKeys.has(k)))return {kind:'document.commit',payload:{patch:rest,changedProducts}};
 if(keys.some(k=>['inventoryLots','lotKardex','fefoProductIds'].includes(k))&&keys.every(k=>lotKeys.has(k)))return {kind:'inventory.lots',payload:{patch:rest,changedProducts}};
 if(!changedProducts.length&&keys.every(k=>financeKeys.has(k)))return {kind:'finance.patch',payload:{patch:rest}};
 if(changedProducts.length===0&&keys.every(k=>recordKeys.has(k)))return {kind:'workspace.records',payload:{patch:rest}};
 return unsupported('snapshot:'+keys.sort().join(','));
}
export function planRpcSyncCommand(name,args,occurredAt,baseline){
 if(!plain(args))return unsupported(name);
 switch(name){
  case 'farmi_shared_inventory_commit':return planSnapshotSyncCommand(args.p_patch,[],baseline);
  case 'farmi_save_catalog_delta':return planSnapshotSyncCommand(args.p_patch,args.p_changed_products,baseline);
  case 'farmi_save_shared_product_delta':return {kind:'catalog.save',payload:{product:args.p_product,isNew:args.p_is_new,movement:args.p_movement??null}};
  case 'farmi_edit_pos_product':return {kind:'pos.product.edit',payload:{productId:args.p_product_id,changes:args.p_changes}};
  case 'farmi_save_purchase_delta':
   if(!Array.isArray(args.p_changed_products)||!args.p_changed_products.length||!plain(args.p_patch)||!Array.isArray(args.p_patch.purchases))return unsupported(name);
   return {kind:'purchase.receive',payload:{changedProducts:args.p_changed_products,patch:args.p_patch,additions:null}};
  case 'farmi_candidate_purchase_incremental':return {kind:'purchase.receive',payload:{changedProducts:args.p_changed_products,patch:args.p_patch,additions:args.p_additions}};
  case 'farmi_save_pos_sale_delta':return {kind:'pos.sale',payload:{sale:args.p_sale,movements:args.p_movements}};
  case 'farmi_register_inventory_loss':return {kind:'inventory.loss',payload:{movement:args.p_movement,lotMovement:args.p_lot_movement??null}};
  case 'farmi_delivery_zone_save':
   if(Object.keys(args).sort().join(',')!=='p_active,p_expected,p_fee,p_free_from,p_id,p_name'||!(args.p_id===null&&args.p_expected===null||typeof args.p_id==='string'&&typeof args.p_expected==='string')||typeof args.p_name!=='string'||typeof args.p_fee!=='number'||!(args.p_free_from===null||typeof args.p_free_from==='number')||typeof args.p_active!=='boolean'||typeof occurredAt!=='string')return unsupported(name);
   return {kind:'web.zone',payload:{id:args.p_id,expected:args.p_expected,name:args.p_name,fee:args.p_fee,freeFrom:args.p_free_from,active:args.p_active,occurredAt}};
  case 'farmi_sync_historical_review_candidate':
   if(Object.keys(args).sort().join(',')!=='p_candidate,p_confirm,p_expected_name,p_expected_reviewed_at,p_expected_unit,p_note,p_source'||![args.p_candidate,args.p_expected_name,args.p_expected_unit,args.p_note,args.p_source].every(x=>typeof x==='string')||typeof args.p_confirm!=='boolean'||!(args.p_expected_reviewed_at===null||typeof args.p_expected_reviewed_at==='string')||typeof occurredAt!=='string')return unsupported(name);
   return {kind:'historical.review',payload:{source:args.p_source,candidate:args.p_candidate,name:args.p_expected_name,unit:args.p_expected_unit,note:args.p_note,confirm:args.p_confirm,expectedReviewedAt:args.p_expected_reviewed_at,occurredAt}};
  case 'farmi_sync_portal_review_candidate': {
   const p=args.p_command;
   if(Object.keys(args).join(',')!=='p_command'||!plain(p)||Object.keys(p).sort().join(',')!=='customerId,expected,expectedUpdatedAt,id,status,type'||![p.id,p.expected,p.expectedUpdatedAt,p.status,p.type].every(x=>typeof x==='string')||!(p.customerId===null||typeof p.customerId==='string')||typeof occurredAt!=='string')return unsupported(name);
   return {kind:'portal.review',payload:{...p,occurredAt}};
  }
  case 'farmi_sync_store_policy_write_candidate': {
   const p=args.p_command;
   if(Object.keys(args).join(',')!=='p_command'||!plain(p)||typeof p.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(p.expectedRevision)||typeof occurredAt!=='string')return unsupported(name);
   const keys=Object.keys(p).sort().join(',');
   if(!(p.mode==='flag'&&keys==='enabled,expectedRevision,field,mode'&&['enabled','requests_enabled','wholesale_enabled','promotions_enabled','customer_portal_enabled'].includes(p.field)&&typeof p.enabled==='boolean'||p.mode==='method'&&keys==='code,enabled,expectedRevision,mode'&&['transferencia','efectivo_retiro','efectivo_domicilio'].includes(p.code)&&typeof p.enabled==='boolean'||['product','promotion'].includes(p.mode)&&keys==='approved,expectedRevision,mode,productId'&&typeof p.productId==='string'&&typeof p.approved==='boolean'||p.mode==='wholesale'&&keys==='expectedRevision,minQty,mode,productId'&&typeof p.productId==='string'&&(p.minQty===null||Number.isSafeInteger(p.minQty))||p.mode==='sanitary'&&keys==='decision,evidence,expected,expectedRevision,mode,productId,validUntil'&&[p.productId,p.decision,p.evidence].every(x=>typeof x==='string')&&(p.expected===null||typeof p.expected==='string')&&(p.validUntil===null||typeof p.validUntil==='string')))return unsupported(name);
   return {kind:'web.policy',payload:{...p,occurredAt}};
  }
  case 'farmi_web_payment_record':
   if(Object.keys(args).sort().join(',')!=='p_action,p_amount,p_expected,p_id,p_method,p_reason,p_reference'||typeof args.p_id!=='string'||!(args.p_expected===null||typeof args.p_expected==='string')||!['Confirmado','Revertido'].includes(args.p_action)||!(args.p_method===null||typeof args.p_method==='string')||!(args.p_amount===null||typeof args.p_amount==='number')||!(args.p_reference===null||typeof args.p_reference==='string')||typeof args.p_reason!=='string'||typeof occurredAt!=='string')return unsupported(name);
   return {kind:'web.payment',payload:{id:args.p_id,expected:args.p_expected,action:args.p_action,method:args.p_method,amount:args.p_amount,reference:args.p_reference,reason:args.p_reason,occurredAt}};
  case 'farmi_sync_web_admin_candidate': {
   const p=args.p_command;
   if(Object.keys(args).join(',')!=='p_command'||!plain(p)||typeof p.id!=='string'||typeof p.expectedUpdatedAt!=='string'||typeof p.expected!=='string'||typeof occurredAt!=='string')return unsupported(name);
   const keys=Object.keys(p).sort().join(',');
   if(!(p.mode==='status'&&keys==='expected,expectedUpdatedAt,id,mode,next,note'&&typeof p.next==='string'&&typeof p.note==='string'||p.mode==='logistics'&&keys==='courier,expected,expectedUpdatedAt,fulfillmentMode,id,mode,next'&&[p.next,p.fulfillmentMode,p.courier].every(v=>typeof v==='string')||p.mode==='prepare'&&keys==='customerId,expected,expectedUpdatedAt,id,mode'&&typeof p.customerId==='string'))return unsupported(name);
   return {kind:'web.admin',payload:{...p,occurredAt}};
  }
  case 'farmi_sync_identity_write_candidate': {
   const changes=args.p_changes;
   if(Object.keys(args).sort().join(',')!=='p_changes,p_expected,p_target'||typeof args.p_target!=='string'||typeof args.p_expected!=='string'||!/^[a-f0-9]{64}$/.test(args.p_expected)||!plain(changes))return unsupported(name);
   const keys=Object.keys(changes).sort().join(',');
   if(!(keys==='posEditProduct'&&typeof changes.posEditProduct==='boolean'||keys==='active,permissions,role'&&typeof changes.active==='boolean'&&Array.isArray(changes.permissions)&&changes.permissions.length<=64&&changes.permissions.every(p=>typeof p==='string')&&typeof changes.role==='string'))return unsupported(name);
   return {kind:'identity.access',payload:{targetId:args.p_target,expectedRevision:args.p_expected,changes}};
  }
  case 'farmi_sync_branch_write_candidate':
   if(Object.keys(args).sort().join(',')!=='p_expected,p_id,p_input'||!plain(args.p_input)||!(args.p_id===null&&args.p_expected===null||typeof args.p_id==='string'&&plain(args.p_expected))||typeof occurredAt!=='string')return unsupported(name);
   return {kind:'branch.save',payload:{id:args.p_id,input:args.p_input,expected:args.p_expected,occurredAt}};
  case 'farmi_sync_hr_write_candidate':
   if(Object.keys(args).sort().join(',')!=='p_expected_updated_at,p_mode,p_row'||!['employee','attendance','leave.create','leave.review'].includes(args.p_mode)||!plain(args.p_row)||!(args.p_expected_updated_at===null||typeof args.p_expected_updated_at==='string'))return unsupported(name);
   return {kind:'hr.record',payload:{mode:args.p_mode,row:args.p_row,expectedUpdatedAt:args.p_expected_updated_at}};
  case 'farmi_sync_workspace_write_candidate':
   if(!['order_drafts','social_sales'].includes(args.p_scope)||!plain(args.p_payload)||!(args.p_expected_revision===null||typeof args.p_expected_revision==='string'))return unsupported(name);
   return {kind:'workspace.personal',payload:{scope:args.p_scope,payload:args.p_payload,expectedRevision:args.p_expected_revision,newRevision:null}};
  case 'farmi_company_collect':
  case 'farmi_company_collect_cash':
  case 'farmi_company_pay_supplier':
  case 'farmi_company_refund': {
   if(typeof occurredAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/.test(occurredAt)||typeof args.p_request!=='string'||typeof args.p_owner!=='string'||typeof args.p_revision!=='string'||!Number.isSafeInteger(args.p_account)||typeof args.p_amount!=='number'||typeof args.p_reference!=='string'||typeof args.p_invoice!=='string')return unsupported(name+':missing-settlement-context');
   const mode={farmi_company_collect:'collection',farmi_company_collect_cash:'cash_collection',farmi_company_pay_supplier:'supplier_payment',farmi_company_refund:'refund'}[name];
   if(mode==='cash_collection'&&typeof args.p_cash_revision!=='string'||mode==='supplier_payment'&&typeof args.p_supplier!=='string')return unsupported(name+':missing-settlement-context');
   return {kind:'company.settlement',payload:{mode,requestId:args.p_request,ownerId:args.p_owner,accountId:args.p_account,invoice:args.p_invoice,ownerRevision:args.p_revision,cashRevision:args.p_cash_revision??null,supplier:args.p_supplier??null,amount:args.p_amount,reference:args.p_reference,occurredAt}};
  }
  case 'farmi_open_cash_shift':
  case 'farmi_close_cash_shift':
   if(typeof occurredAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/.test(occurredAt))return unsupported(name+':missing-stable-event-time');
   return name==='farmi_open_cash_shift'?{kind:'cash.open',payload:{id:args.p_id,opening:args.p_opening,occurredAt}}:{kind:'cash.close',payload:{id:args.p_id,counted:args.p_counted,note:args.p_note??'',denominations:args.p_denominations??null,occurredAt}};
  default:return unsupported(name);
 }
}
