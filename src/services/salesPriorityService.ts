import type {Product,InventoryLot,SaleRecord,SaleAdjustmentRecord,InventoryMovement} from '../domain/types';
import {isValidDateOnly,localDateKey,dateKey} from '../utils/dates';
export type PriorityReason={kind:'expiry'|'manual'|'excess'|'rotation'|'promotion';text:string;rank:number};
export type ExpiringLot={key:string;lotCode:string;expiry:string;daysRemaining:number;quantity:number;source:'fefo'|'product'};
export type SalesPriority={expiringLots:ExpiringLot[];product:Product;available:number;reasons:PriorityReason[];rank:number;daysRemaining:number;expiringUnits:number;campaignUnits?:number};
const days=(a:string,b:string)=>(Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000;
const valid=(s:unknown):s is string=>typeof s==='string'&&isValidDateOnly(s);
const positive=(n:number)=>Number.isFinite(n)&&n>0;
const base=(q:number,u?:number)=>positive(q)&&positive(u??1)?q*(u??1):0;
const active=(start:unknown,end:unknown,today:string)=>valid(start)&&valid(end)&&start<=today&&today<=end;
export function buildSalesPriorities({products,lots,fefoProductIds,sales,adjustments,movements,now=new Date()}:{products:Product[];lots:InventoryLot[];fefoProductIds:number[];sales:SaleRecord[];adjustments:SaleAdjustmentRecord[];movements:InventoryMovement[];now?:Date}):SalesPriority[]{
 const today=localDateKey(now),managed=new Set(fefoProductIds),byProduct=new Map<number,InventoryLot[]>(),bySale=new Map<number,SaleAdjustmentRecord[]>(),activity=new Map<number,{last:string;recent:number;first:string;net:Array<{date:string;qty:number}>}>();
 for(const lot of lots){const group=byProduct.get(lot.productId)??[];group.push(lot);byProduct.set(lot.productId,group);}
 for(const adj of adjustments){const group=bySale.get(adj.saleId)??[];group.push(adj);bySale.set(adj.saleId,group);}
 function record(id:number){let item=activity.get(id);if(!item){item={last:'',recent:0,first:'',net:[]};activity.set(id,item);}return item;}
 for(const m of movements){const d=dateKey(m.date);if(m.type!=='Compra'||!valid(d)||d>today)continue;const item=record(m.productId);if(!item.first||d<item.first)item.first=d;}
 for(const sale of sales){
  const d=dateKey(sale.date);if(!valid(d)||d>today)continue;
  const quantities=new Map<number,number>();
  for(const line of sale.items??[])quantities.set(line.productId,(quantities.get(line.productId)??0)+base(line.qty,line.baseUnitsPerSale));
  for(const adj of bySale.get(sale.id)??[]){const ad=dateKey(adj.date);if(!valid(ad)||ad>today)continue;for(const line of adj.items??[])if(quantities.has(line.productId))quantities.set(line.productId,Math.max(0,quantities.get(line.productId)!-base(line.quantity,line.baseUnitsPerSale)));}
  for(const [id,qty] of quantities){const item=record(id);if(!item.first||d<item.first)item.first=d;if(qty<=0)continue;if(d>item.last)item.last=d;if(days(today,d)<60)item.recent+=qty;item.net.push({date:d,qty});}
 }
 const out:SalesPriority[]=[];
 for(const product of products){
  if(product.itemType==='Servicio'||product.itemType==='Insumo'||!positive(product.stock))continue;
  let available=product.stock,expiry=product.expiry,expiringUnits=0;let expiringLots:ExpiringLot[]=[];
  if(managed.has(product.id)||byProduct.has(product.id)){
   const group=byProduct.get(product.id)??[];
   if(!managed.has(product.id)||!group.length||group.some(l=>!Number.isFinite(l.quantityRemaining)||l.quantityRemaining<0||(l.quantityRemaining>0&&!valid(l.expiry)))||Math.abs(group.reduce((n,l)=>n+l.quantityRemaining,0)-product.stock)>1e-8)continue;
   const eligible=group.filter(l=>positive(l.quantityRemaining)&&l.expiry>today&&!['Bloqueado','Vencido','Agotado'].includes(String((l as InventoryLot&{status?:string}).status??'')));
   available=eligible.reduce((n,l)=>n+l.quantityRemaining,0);if(!positive(available))continue;
   expiry=eligible.reduce((earliest,l)=>!earliest||l.expiry<earliest?l.expiry:earliest,'');
   expiringLots=eligible.filter(l=>days(l.expiry,today)<=120).map(l=>({key:'lot:'+l.id,lotCode:l.lotCode,expiry:l.expiry,daysRemaining:days(l.expiry,today),quantity:l.quantityRemaining,source:'fefo'}));
   expiringUnits=expiringLots.reduce((n,l)=>n+l.quantity,0);
  }else{if(!valid(expiry)||expiry<=today)continue;if(days(expiry,today)<=120){expiringUnits=available;expiringLots=[{key:'product:'+product.id,lotCode:product.lot,expiry,daysRemaining:days(expiry,today),quantity:available,source:'product'}];}}
  const remaining=days(expiry,today),reasons:PriorityReason[]=[];
  if(remaining<=120)reasons.push({kind:'expiry',rank:remaining<=30?1:2,text:'Vence en '+remaining+' d · '+expiringUnits+' unidades por vencer'});
  const manual=product.salesPriority,history=activity.get(product.id);let campaignUnits:number|undefined;
  if(manual?.active===true&&active(manual.startsAt,manual.endsAt,today)){reasons.push({kind:'manual',rank:3,text:'Prioridad de administración'});campaignUnits=(history?.net??[]).filter(n=>n.date>=manual.startsAt&&n.date<=manual.endsAt).reduce((n,x)=>n+x.qty,0);}
  if(history?.first&&days(today,history.first)>=60){
   if(!history.last||days(today,history.last)>=60)reasons.push({kind:'rotation',rank:4,text:'Sin ventas netas registradas en esta cuenta en 60 d'});
   else if(history.recent>0&&available/history.recent>=2)reasons.push({kind:'excess',rank:4,text:'Cobertura estimada ≥120 d según ventas de esta cuenta'});
  }
  if(positive(product.minStock)&&available>=Math.max(3*product.minStock,product.minStock+5))reasons.push({kind:'excess',rank:4,text:'Existencia ≥3 veces el mínimo'});
  if(product.promotion?.active&&active(product.promotion.startsAt,product.promotion.endsAt,today))reasons.push({kind:'promotion',rank:5,text:'Promoción registrada vigente'});
  if(reasons.length)out.push({product,available,reasons,rank:Math.min(...reasons.map(r=>r.rank)),daysRemaining:remaining,expiringUnits,expiringLots,campaignUnits});
 }
 return out.sort((a,b)=>a.rank-b.rank||a.daysRemaining-b.daysRemaining||b.available-a.available||a.product.id-b.product.id);
}

/** One entry per product, using only its closest eligible expiry. */
export function selectUrgentExpiryProducts(items:Iterable<SalesPriority>):SalesPriority[]{
 return Array.from(items).filter(p=>p.expiringLots.some(l=>l.daysRemaining>=1&&l.daysRemaining<=30&&l.quantity>0)).sort((a,b)=>a.daysRemaining-b.daysRemaining||a.product.name.localeCompare(b.product.name,'es')||a.product.id-b.product.id).slice(0,10);
}

/** Up to ten closest eligible products, including early warnings up to 120 days. */
export function selectUpcomingExpiryProducts(items:Iterable<SalesPriority>,limit=10):SalesPriority[]{
 return Array.from(items).filter(p=>p.expiringLots.some(l=>l.daysRemaining>=1&&l.daysRemaining<=120&&l.quantity>0)).sort((a,b)=>a.daysRemaining-b.daysRemaining||a.product.name.localeCompare(b.product.name,'es')||a.product.id-b.product.id).slice(0,limit);
}
