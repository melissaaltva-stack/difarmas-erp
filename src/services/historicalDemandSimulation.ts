import type {Product,InventoryLot} from '../domain/types';
import {estimateUnitCost,expiryRisk} from './purchasePlanner';
import {rotationPlanningPolicy} from './purchaseRecommendationService';
export type HistoricalDemandRow={id:string;product_name:string;unit:string;source_code:string;quantity:number;invoices:number;last_sale:string|null;revenue:number};
export type HistoricalDemandResult={from:string;to:string;days:number;rows:HistoricalDemandRow[]};
const norm=(s:string)=>s.normalize('NFC').trim().replace(/\s+/g,' ').replace(/\s*([+-])\s*/g,'$1').toUpperCase();
export function simulateHistoricalDemand(products:Product[],demand:HistoricalDemandResult,lots:InventoryLot[],fefoIds:number[],today:string,lead:number,coverage:number,pending:ReadonlyMap<number,number>=new Map(),leadTimes?:ReadonlyMap<number,number>){
 const index=new Map(products.map(p=>[String(p.id),p])),fefo=new Set(fefoIds);
 return demand.rows.flatMap(d=>{
 const p=index.get(d.id);if(!p||p.archivedAt||p.itemType==='Servicio')return [];
 const safePresentation=norm(p.name)===norm(d.product_name)&&norm(p.presentation)===norm(d.unit)&&(!p.unitInventoryEnabled||!!p.baseUnitName&&norm(p.baseUnitName)===norm(d.unit))&&!p.fractionParentId;
 const valid=Number.isFinite(d.quantity)&&d.quantity>=0&&Number.isFinite(p.stock)&&p.stock>=0&&Number.isFinite(p.minStock)&&p.minStock>=0;
 const daily=safePresentation&&valid&&Number.isFinite(demand.days)&&demand.days>0?d.quantity/demand.days:null;
 const lotRows=lots.filter(l=>l.productId===p.id&&l.quantityRemaining>0);
 const lotMismatch=fefo.has(p.id)&&Math.abs(lotRows.reduce((n,l)=>n+l.quantityRemaining,0)-p.stock)>1e-9;
 const risk=expiryRisk(p,lots,fefo,today)||(fefo.has(p.id)?lotRows.some(l=>!/^\d{4}-\d{2}-\d{2}$/.test(l.expiry)):false);
 const days=daily!==null&&daily>0?p.stock/daily:null;
 const policy=rotationPlanningPolicy(daily??0,coverage,null,0,0,demand.days);
 const documentedLead=leadTimes?.get(p.id),historicalLead=documentedLead!==undefined&&Number.isFinite(documentedLead)&&documentedLead>=0;
 const leadDays=historicalLead?documentedLead!:Math.max(0,Number.isFinite(lead)?lead:14);
 const pendingUnits=pending.get(p.id)??0,incoming=Number.isFinite(pendingUnits)?Math.max(0,pendingUnits):0;
 const target=daily===null||daily===0?0:Math.max(p.minStock,Math.ceil(daily*(leadDays+policy.plannedCoverageDays+7)));
 const needed=daily!==null&&daily>0&&(p.stock<=p.minStock||p.stock<=daily*(leadDays+7))?Math.max(0,Math.ceil(target-p.stock-incoming)):0;
 const unitCost=estimateUnitCost(p);
 const blocked=!safePresentation||!valid||lotMismatch||risk||!Number.isFinite(unitCost)||unitCost<=0;
 const status=!safePresentation?'Revisar presentación':!valid?'Revisar existencias':lotMismatch?'Conciliar lotes':risk?'Revisar vencimiento':!Number.isFinite(unitCost)||unitCost<=0?'Revisar costo':daily===0?'Sin ventas':needed>0?'Reponer':'Con cobertura';
 return [{product:p,demand:d,daily,days,...policy,leadDays,historicalLead,incoming,needed:blocked?0:needed,estimated:blocked?0:Math.round(needed*unitCost*100)/100,status,blocked}];
 }).sort((a,b)=>Number(b.needed>0)-Number(a.needed>0)||(a.days??Infinity)-(b.days??Infinity)||a.product.name.localeCompare(b.product.name));
}

/** Allocate a hypothetical budget in coverage-priority order. Never writes to a purchase draft. */
export function allocateHistoricalBudget(rows:ReturnType<typeof simulateHistoricalDemand>,budget:number|null){
 const valid=budget===null||(Number.isFinite(budget)&&budget>=0&&Number.isSafeInteger(Math.floor(budget*100)));
 let remaining=budget===null?Infinity:valid?Math.floor(budget*100+1e-8):0;
 let totalCents=0;
 const plannedRows=rows.map(r=>{
  const unitCents=Math.round(estimateUnitCost(r.product)*100);
  const planned=!r.blocked&&Number.isSafeInteger(unitCents)&&unitCents>0&&Number.isSafeInteger(r.needed)&&r.needed>0?Math.min(r.needed,Math.floor(remaining/unitCents)):0;
  const cents=planned>0?planned*unitCents:0;remaining-=cents;totalCents+=cents;
  return {...r,planned,plannedCost:cents/100};
 });
 return {rows:plannedRows,valid,total:totalCents/100,remaining:budget===null?null:remaining/100};
}
