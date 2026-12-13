import type {Customer,InventoryLot,Product,SaleAdjustmentRecord,SaleRecord} from '../domain/types';
import {businessDateKey,inventoryValuation,salesEvents,summarizeSales,roundMoney} from './reportingService';
const dayMs=86400000;
export function shiftDay(day:string,offset:number){return new Date(Date.parse(day+'T00:00:00Z')+offset*dayMs).toISOString().slice(0,10);}
const validDay=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const customerKey=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const priceMargin=(price:number,cost:number)=>price>0?(price-cost)/price:null;
export function buildIntelligence360({products,sales,adjustments,customers,lots,fefoIds,today,monthlyGoal}:{products:Product[];sales:SaleRecord[];adjustments:SaleAdjustmentRecord[];customers:Customer[];lots:InventoryLot[];fefoIds:number[];today:string;monthlyGoal:number}){
 const month=today.slice(0,7),monthStart=month+'-01',rotationStart=shiftDay(today,-89),inactiveCutoff=shiftDay(today,-60),expiryEnd=shiftDay(today,120);
 const events=salesEvents(sales,adjustments).filter(e=>{const d=businessDateKey(e.date);return d&&d<=today;});
 const monthTotals=summarizeSales(events.filter(e=>businessDateKey(e.date)>=monthStart));
 const byMonth=new Map<string,number>();
 const months=Array.from({length:6},(_,i)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-1+i-5,1)).toISOString().slice(0,7));
 for(const e of events){const key=businessDateKey(e.date).slice(0,7);byMonth.set(key,(byMonth.get(key)??0)+e.revenue);}
 const trend=months.map(key=>({month:key,revenue:roundMoney(byMonth.get(key)??0)}));
 const monthDays=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();
 const elapsed=Number(today.slice(8,10));
 const projection=elapsed>0&&monthTotals.revenue>=0?roundMoney(monthTotals.revenue/elapsed*monthDays):null;
 const catalog=products.filter(p=>!p.archivedAt&&p.itemType!=='Servicio');
 const valuation=inventoryValuation(catalog,lots,fefoIds);
 const valueById=new Map(valuation.map(v=>[v.productId,v.value]));
 const recentUnits=new Map<number,number>(),profits=new Map<number,{name:string;units:number;revenue:number;cost:number}>();
 const catalogNames=new Map(products.map(p=>[p.id,p.name]));
 // Older imports may carry `name` rather than `productName`, or neither.
 // Keep financial totals and the product identity even when its label is missing.
 const productName=(line:{productId:number;productName?:string})=>{
  const legacy=(line as {name?:unknown}).name;
  return [line.productName,legacy,catalogNames.get(line.productId)].find((value):value is string=>typeof value==='string'&&value.trim().length>0)?.trim()??`Producto #${line.productId}`;
 };
 const saleById=new Map(sales.map(s=>[s.id,s]));
 const lastPurchase=new Map<string,string>(),activeSales=new Set<string>();
 const cancelled=new Set(adjustments.filter(a=>a.type==='Anulación'&&businessDateKey(a.date)<=today).map(a=>a.saleId));
 function add(id:number,name:string,units:number,revenue:number,cost:number,day:string){
  if(!day||day>today)return;
  if(day>=rotationStart)recentUnits.set(id,(recentUnits.get(id)??0)+units);
  if(day>=monthStart){const r=profits.get(id)??{name,units:0,revenue:0,cost:0};r.units+=units;r.revenue+=revenue;r.cost+=cost;profits.set(id,r);}
 }
 for(const s of sales){
  const day=businessDateKey(s.date);if(!day||day>today)continue;
  if(s.customer&&!cancelled.has(s.id)){const k=customerKey(s.customer);if(day>(lastPurchase.get(k)??''))lastPurchase.set(k,day);activeSales.add(k);}
  for(const l of s.items??[])add(l.productId,productName(l),l.qty*(l.baseUnitsPerSale??1),l.revenue,l.cost,day);
 }
 for(const a of adjustments){
  const original=saleById.get(a.saleId);if(!original)continue;
  for(const l of a.items){const prior=original.items?.find(i=>i.productId===l.productId);if(!prior)continue;
   add(l.productId,productName(prior),-l.quantity*(l.baseUnitsPerSale??prior.baseUnitsPerSale??1),-(l.netAmount??l.quantity*l.unitPrice),l.returnToStock?-l.quantity*l.unitCost:0,businessDateKey(a.date));}
 }
 const hasRotationData=sales.some(s=>{const d=businessDateKey(s.date);return d&&d<=rotationStart&&!!s.items?.length;})&&sales.some(s=>{const d=businessDateKey(s.date);return d>=rotationStart&&d<=today&&!!s.items?.length;});
 const slow=catalog.filter(p=>p.stock>0&&(recentUnits.get(p.id)??0)<=0).map(p=>({id:p.id,name:p.name,stock:p.stock,value:valueById.get(p.id)??null})).sort((a,b)=>(b.value??-1)-(a.value??-1));
 const capital=slow.reduce((n,r)=>n+(r.value??0),0);
 const margins=catalog.filter(p=>p.cost>0).map(p=>({id:p.id,name:p.name,retail:priceMargin(p.retail,p.cost),wholesale:priceMargin(p.wholesale,p.cost)})).filter(p=>(p.retail!==null&&p.retail<.4)||(p.wholesale!==null&&p.wholesale<.2));
 const inactive=customers.filter(c=>c.active&&activeSales.has(customerKey(c.name))&&(lastPurchase.get(customerKey(c.name))??'')<=inactiveCutoff).map(c=>({id:c.id,name:c.name,last:lastPurchase.get(customerKey(c.name))!})).sort((a,b)=>a.last.localeCompare(b.last));
 const byProduct=new Map(catalog.map(p=>[p.id,p])),fefo=new Set(fefoIds);
 const expiryRows:{key:string;name:string;lot:string;date:string;stock:number;value:number}[]=[];
 for(const p of catalog)if(!fefo.has(p.id)&&p.stock>0&&validDay(p.expiry)&&p.expiry<=expiryEnd)expiryRows.push({key:'p-'+p.id,name:p.name,lot:p.lot,date:p.expiry,stock:p.stock,value:roundMoney(p.stock*p.cost)});
 for(const l of lots){const p=byProduct.get(l.productId);if(p&&fefo.has(p.id)&&l.quantityRemaining>0&&validDay(l.expiry)&&l.expiry<=expiryEnd)expiryRows.push({key:l.id,name:p.name,lot:l.lotCode,date:l.expiry,stock:l.quantityRemaining,value:roundMoney(l.quantityRemaining*l.unitCost)});}
 expiryRows.sort((a,b)=>a.date.localeCompare(b.date));
 const topProducts=[...profits.entries()].map(([id,p])=>({...p,id,profit:roundMoney(p.revenue-p.cost)})).sort((a,b)=>b.profit-a.profit);
 return {monthTotals,trend,projection,monthlyGoal,capital:roundMoney(capital),slow,margins,inactive,expiryRows,expiryValue:roundMoney(expiryRows.reduce((n,r)=>n+r.value,0)),topProducts,hasRotationData,unreconciled:valuation.filter(v=>!v.reconciled).length,missingDetail:sales.filter(s=>{const d=businessDateKey(s.date);return d>=rotationStart&&d<=today&&!s.items?.length;}).length};
}
