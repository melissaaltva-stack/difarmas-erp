import type {Product,PurchaseItem,PurchaseCostHistoryEntry,Supplier,InventoryLot,PurchaseLogisticsRecord} from '../domain/types';
import type {PurchaseRecommendation} from './purchaseRecommendationService';
import {businessDateKey} from './reportingService';
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
/** Median days from order creation to complete receipt, using at least three recent orders per supplier. */
export function estimatedSupplierLeadTimes(products:Product[],orders:PurchaseLogisticsRecord[],asOf=new Date()){
 const window=180*86400000,now=asOf.getTime(),bySupplier=new Map<string,number[]>(),seen=new Set<string>();
 for(const o of orders){if(o.status!=='Recibida'||o.procurement?.kind==='solicitud'||!o.receivedAt||!o.supplier.trim()||seen.has(o.id))continue;
  const start=Date.parse(o.createdAt),end=Date.parse(o.receivedAt);if(!Number.isFinite(start)||!Number.isFinite(end)||start>end||end>now||end<now-window)continue;
  seen.add(o.id);const key=normalize(o.supplier),list=bySupplier.get(key)??[];list.push(Math.ceil((end-start)/86400000));bySupplier.set(key,list);
 }
 const medians=new Map<string,number>();
 for(const [key,list] of bySupplier){if(list.length<3)continue;list.sort((a,b)=>a-b);const mid=Math.floor(list.length/2);medians.set(key,Math.ceil(list.length%2?list[mid]:(list[mid-1]+list[mid])/2));}
 const result=new Map<number,number>();for(const p of products){const lead=medians.get(normalize(p.supplier??''));if(lead!==undefined)result.set(p.id,lead);}
 return result;
}
export const purchaseTax=(p:Product)=>p.taxEnabled&&Number.isFinite(Number(p.taxRate??15))?Math.max(0,Number(p.taxRate??15)):0;
export const estimateUnitCost=(p:Product)=>Math.ceil(p.cost*(1+purchaseTax(p)/100)*100-1e-8)/100;
export function latestSupplierCosts(history:PurchaseCostHistoryEntry[],suppliers:Supplier[],today:string){
 const active=new Map(suppliers.filter(s=>s.active).map(s=>[normalize(s.name),s.name]));
 const byProduct=new Map<number,Map<string,PurchaseCostHistoryEntry>>();
 for(const h of history){const k=normalize(h.supplier),day=businessDateKey(h.date);if(!active.has(k)||!day||day>today||!Number.isFinite(h.unitCost)||h.unitCost<=0)continue;const vendors=byProduct.get(h.productId)??new Map<string,PurchaseCostHistoryEntry>();const old=vendors.get(k);if(!old||Date.parse(h.date)>Date.parse(old.date)||(h.date===old.date&&h.id>old.id))vendors.set(k,h);byProduct.set(h.productId,vendors);}
 return new Map([...byProduct].map(([id,vendors])=>[id,[...vendors.values()].sort((a,b)=>a.unitCost-b.unitCost||b.date.localeCompare(a.date))]));
}
export function cartBaseQuantities(cart:PurchaseItem[]){const result=new Map<number,number>();for(const i of cart)result.set(i.id,(result.get(i.id)??0)+i.qty*(i.baseUnitsPerPurchase??1));return result;}
export function allocatePurchaseBudget(rows:PurchaseRecommendation[],cart:PurchaseItem[],budget:number|null,pending:ReadonlyMap<number,number>=new Map()){
 const quantities=cartBaseQuantities(cart);
 const cartTotal=cart.reduce((n,i)=>n+Math.ceil(i.qty*i.unitCost*(1+Math.max(0,i.purchaseTaxRate??purchaseTax(i))/100)*100-1e-8),0);
 let remaining=budget===null?Infinity:Math.max(0,Math.floor(budget*100+1e-8)-cartTotal);
 const result=rows.map(r=>{const needed=Math.max(0,Math.ceil(r.suggestedQuantity-(quantities.get(r.product.id)??0)-(pending.get(r.product.id)??0)));const unitCents=Math.round(estimateUnitCost(r.product)*100);const planned=Number.isFinite(unitCents)&&unitCents>0?Math.min(needed,Math.floor(remaining/unitCents)):0;const estimated=planned>0?planned*unitCents:0;remaining-=estimated;return {...r,needed,planned,estimated:estimated/100};});
 return {rows:result,cartTotal:cartTotal/100,estimated:result.reduce((n,r)=>n+Math.round(r.estimated*100),0)/100};
}
export function expiryRisk(product:Product,lots:InventoryLot[],fefoIds:Set<number>,today:string){const horizon=new Date(Date.parse(today+'T00:00:00Z')+120*86400000).toISOString().slice(0,10);return fefoIds.has(product.id)?lots.some(l=>l.productId===product.id&&l.quantityRemaining>0&&/^\d{4}-\d{2}-\d{2}$/.test(l.expiry)&&l.expiry<=horizon):product.stock>0&&/^\d{4}-\d{2}-\d{2}$/.test(product.expiry)&&product.expiry<=horizon;}

/** Pending incoming base units, excluding received orders and already received quantities. */
export function pendingPurchaseQuantities(orders:PurchaseLogisticsRecord[]){
 const result=new Map<number,number>();
 const units=(i:PurchaseItem)=>{const n=i.qty*(i.baseUnitsPerPurchase??1);return Number.isFinite(n)&&n>0?n:0;};
 const seen=new Set<string>();
 for(const order of orders){
  if(order.status==='Recibida'||order.status==='Cancelada'||order.procurement?.kind==='solicitud'||seen.has(order.id))continue;
  seen.add(order.id);
  const ordered=cartBaseQuantities(order.items.filter(i=>units(i)>0));
  const received=cartBaseQuantities((order.receivedItems??[]).filter(i=>units(i)>0));
  for(const [id,qty] of ordered){const left=Math.max(0,qty-(received.get(id)??0));if(left>0)result.set(id,(result.get(id)??0)+left);}
 }
 return result;
}
/** Filter and rank the existing recommendations, not a second demand calculation. */
export function priorityRestockRows(recommendations:PurchaseRecommendation[],cart:PurchaseItem[],pending:ReadonlyMap<number,number>,lots:InventoryLot[],fefoIds:number[]){
 const managed=new Set(fefoIds),nonzeroLots=new Set(lots.filter(l=>!Number.isFinite(l.quantityRemaining)||l.quantityRemaining!==0).map(l=>l.productId));
 const eligible=recommendations.filter(r=>r.product.stock===0&&r.soldUnits>0&&!r.product.archivedAt&&r.product.itemType!=='Servicio'&&r.product.itemType!=='Insumo'&&Number.isFinite(r.product.cost)&&r.product.cost>0&&(!managed.has(r.product.id)||!nonzeroLots.has(r.product.id)))
  .sort((a,b)=>b.soldUnits-a.soldUnits||a.product.name.localeCompare(b.product.name,'es')||a.product.id-b.product.id);
 const draft=cartBaseQuantities(cart);
 return allocatePurchaseBudget(eligible,cart,null,pending).rows.filter(r=>r.planned>0).map(r=>({...r,inDraft:draft.get(r.product.id)??0,incoming:pending.get(r.product.id)??0}));
}
