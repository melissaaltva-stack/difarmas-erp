// Candidate mapping of existing frontend write paths to the closed command
// vocabulary. No fallback to an unjournalled RPC is permitted when the sync
// engine is eventually active. This module is not wired into Farmi yet.
const recordKeys=new Set(['customers','quotes','suppliers','expenses','monthlyGoal','fixedExpenses','accountingAccounts','accountingEntries','missingProductRequests','purchaseLogistics','settings']);
const documentKeys=new Set(['orders','sales','quotes','inventoryMovements','inventoryLots','lotKardex','fefoProductIds','receivables','settings','cashMovements']);
const returnKeys=new Set(['saleAdjustments','inventoryMovements','inventoryLots','lotKardex','receivables','cashMovements']);
const supplierReturnKeys=new Set(['supplierReturns','inventoryMovements','inventoryLots','lotKardex','payables']);
const lotKeys=new Set(['inventoryLots','lotKardex','fefoProductIds','inventoryMovements']);
const transferKeys=new Set(['inventoryTransfers','inventoryMovements','inventoryLots','lotKardex']);
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
export class UnsupportedSyncRoute extends Error{
 constructor(route){super('Write route not yet supported by synchronized mode: '+route);this.route=route;}
}
const unsupported=route=>{throw new UnsupportedSyncRoute(route)};
export function planSnapshotSyncCommand(patch,changedProducts=[]){
 if(!plain(patch)||!Array.isArray(changedProducts)||(!Object.keys(patch).length&&!changedProducts.length))return unsupported('snapshot');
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
 if(changedProducts.length===0&&keys.every(k=>recordKeys.has(k)))return {kind:'workspace.records',payload:{patch:rest}};
 return unsupported('snapshot:'+keys.sort().join(','));
}
export function planRpcSyncCommand(name,args,occurredAt){
 if(!plain(args))return unsupported(name);
 switch(name){
  case 'farmi_shared_inventory_commit':return planSnapshotSyncCommand(args.p_patch,[]);
  case 'farmi_save_catalog_delta':return planSnapshotSyncCommand(args.p_patch,args.p_changed_products);
  case 'farmi_save_shared_product_delta':return {kind:'catalog.save',payload:{product:args.p_product,isNew:args.p_is_new,movement:args.p_movement??null}};
  case 'farmi_edit_pos_product':return {kind:'pos.product.edit',payload:{productId:args.p_product_id,changes:args.p_changes}};
  case 'farmi_save_purchase_delta':
   if(!Array.isArray(args.p_changed_products)||!args.p_changed_products.length||!plain(args.p_patch)||!Array.isArray(args.p_patch.purchases))return unsupported(name);
   return {kind:'purchase.receive',payload:{changedProducts:args.p_changed_products,patch:args.p_patch,additions:null}};
  case 'farmi_candidate_purchase_incremental':return {kind:'purchase.receive',payload:{changedProducts:args.p_changed_products,patch:args.p_patch,additions:args.p_additions}};
  case 'farmi_save_pos_sale_delta':return {kind:'pos.sale',payload:{sale:args.p_sale,movements:args.p_movements}};
  case 'farmi_register_inventory_loss':return {kind:'inventory.loss',payload:{movement:args.p_movement,lotMovement:args.p_lot_movement??null}};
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
