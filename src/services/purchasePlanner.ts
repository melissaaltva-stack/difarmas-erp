import type {Product,PurchaseItem,PurchaseCostHistoryEntry,Supplier,InventoryLot} from '../domain/types';
import type {PurchaseRecommendation} from './purchaseRecommendationService';
import {businessDateKey} from './reportingService';
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
export const purchaseTax=(p:Product)=>p.taxEnabled&&Number.isFinite(Number(p.taxRate??15))?Math.max(0,Number(p.taxRate??15)):0;
export const estimateUnitCost=(p:Product)=>Math.ceil(p.cost*(1+purchaseTax(p)/100)*100-1e-8)/100;
export function latestSupplierCosts(history:PurchaseCostHistoryEntry[],suppliers:Supplier[],today:string){
 const active=new Map(suppliers.filter(s=>s.active).map(s=>[normalize(s.name),s.name]));
 const byProduct=new Map<number,Map<string,PurchaseCostHistoryEntry>>();
 for(const h of history){const k=normalize(h.supplier),day=businessDateKey(h.date);if(!active.has(k)||!day||day>today||!Number.isFinite(h.unitCost)||h.unitCost<=0)continue;const vendors=byProduct.get(h.productId)??new Map<string,PurchaseCostHistoryEntry>();const old=vendors.get(k);if(!old||Date.parse(h.date)>Date.parse(old.date)||(h.date===old.date&&h.id>old.id))vendors.set(k,h);byProduct.set(h.productId,vendors);}
 return new Map([...byProduct].map(([id,vendors])=>[id,[...vendors.values()].sort((a,b)=>a.unitCost-b.unitCost||b.date.localeCompare(a.date))]));
}
export function cartBaseQuantities(cart:PurchaseItem[]){const result=new Map<number,number>();for(const i of cart)result.set(i.id,(result.get(i.id)??0)+i.qty*(i.baseUnitsPerPurchase??1));return result;}
export function allocatePurchaseBudget(rows:PurchaseRecommendation[],cart:PurchaseItem[],budget:number|null){
 const quantities=cartBaseQuantities(cart);
 const cartTotal=cart.reduce((n,i)=>n+Math.ceil(i.qty*i.unitCost*(1+Math.max(0,i.purchaseTaxRate??purchaseTax(i))/100)*100-1e-8),0);
 let remaining=budget===null?Infinity:Math.max(0,Math.floor(budget*100+1e-8)-cartTotal);
 const result=rows.map(r=>{const needed=Math.max(0,Math.ceil(r.suggestedQuantity-(quantities.get(r.product.id)??0)));const unitCents=Math.round(estimateUnitCost(r.product)*100);const planned=Number.isFinite(unitCents)&&unitCents>0?Math.min(needed,Math.floor(remaining/unitCents)):0;const estimated=planned>0?planned*unitCents:0;remaining-=estimated;return {...r,needed,planned,estimated:estimated/100};});
 return {rows:result,cartTotal:cartTotal/100,estimated:result.reduce((n,r)=>n+Math.round(r.estimated*100),0)/100};
}
export function expiryRisk(product:Product,lots:InventoryLot[],fefoIds:Set<number>,today:string){const horizon=new Date(Date.parse(today+'T00:00:00Z')+120*86400000).toISOString().slice(0,10);return fefoIds.has(product.id)?lots.some(l=>l.productId===product.id&&l.quantityRemaining>0&&/^\d{4}-\d{2}-\d{2}$/.test(l.expiry)&&l.expiry<=horizon):product.stock>0&&/^\d{4}-\d{2}-\d{2}$/.test(product.expiry)&&product.expiry<=horizon;}
