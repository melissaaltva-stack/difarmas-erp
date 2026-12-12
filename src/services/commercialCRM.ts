import type {Customer,SaleRecord,SaleAdjustmentRecord,Receivable,CommercialFollowUp} from '../domain/types';
import {businessDateKey,salesEvents,receivableBalance,roundMoney} from './reportingService';
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
const rtnKey=(s:string)=>s.replace(/[^0-9A-Za-z]/g,'').toLowerCase();
const dayDiff=(a:string,b:string)=>(Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000;
export function buildCommercialCRM(customers:Customer[],sales:SaleRecord[],adjustments:SaleAdjustmentRecord[],receivables:Receivable[],today:string){
 const names=new Map<string,Set<number>>(),rtns=new Map<string,Set<number>>();
 function index(map:Map<string,Set<number>>,key:string,id:number){if(!key)return;const set=map.get(key)??new Set<number>();set.add(id);map.set(key,set);}
 for(const c of customers){index(names,norm(c.name),c.id);if(c.legalName)index(names,norm(c.legalName),c.id);if(c.rtn)index(rtns,rtnKey(c.rtn),c.id);}
 function unique(set:Set<number>|undefined){return set?.size===1?[...set][0]:undefined;}
 function match(name:string|undefined,rtn?:string){if(rtn&&rtnKey(rtn)){const set=rtns.get(rtnKey(rtn));return unique(set);}const k=norm(name??'');if(['','consumidor final','cliente general','venta general','contado'].includes(k))return undefined;return unique(names.get(k));}
 const matched=new Map<number,number>();let unmatched=0;
 const validSales=sales.filter(s=>{const d=businessDateKey(s.date);return d&&d<=today;});
 const saleIds=new Set(validSales.map(s=>s.id));
 const validAdjustments=adjustments.filter(a=>saleIds.has(a.saleId)&&businessDateKey(a.date)&&businessDateKey(a.date)<=today);
 const cancelled=new Set(validAdjustments.filter(a=>a.type==='Anulación'||a.type==='Devolución total').map(a=>a.saleId));
 const byCustomer=new Map<number,{dates:string[];revenue:number;profit:number;orders:number;last90:number;balance:number}>();
 const get=(id:number)=>{let r=byCustomer.get(id);if(!r){r={dates:[],revenue:0,profit:0,orders:0,last90:0,balance:0};byCustomer.set(id,r);}return r;};
 for(const s of validSales){const id=match(s.customer,s.customerRtn);if(id===undefined){unmatched++;continue;}matched.set(s.id,id);const r=get(id);if(!cancelled.has(s.id)){r.dates.push(businessDateKey(s.date));r.orders++;}}
 const eventCustomer=new Map(validSales.map(s=>['sale-'+s.id,matched.get(s.id)]));
 for(const a of validAdjustments)eventCustomer.set('adjustment-'+a.id,matched.get(a.saleId));
 for(const e of salesEvents(validSales,validAdjustments)){const id=eventCustomer.get(e.key);if(id===undefined)continue;const r=get(id);r.revenue+=e.revenue;r.profit+=e.profit;if(dayDiff(businessDateKey(e.date),today)<90)r.last90+=e.revenue;}
 for(const r of receivables){const id=matched.get(r.saleId)??(saleIds.has(r.saleId)?undefined:match(r.customer));if(id!==undefined)get(id).balance+=receivableBalance(r);}
 const rows=customers.filter(c=>c.active).map(customer=>{
  const r=get(customer.id),dates=[...new Set(r.dates)].sort(),last=dates[dates.length-1]??'',elapsed=last?dayDiff(last,today):null;
  const interval=dates.length>=2?dayDiff(dates[0],last)/(dates.length-1):null;
  const pending=(customer.commercialFollowUps??[]).filter(f=>f.status==='Pendiente').sort((a,b)=>a.nextDate.localeCompare(b.nextDate));
  const overdue=pending.filter(f=>f.nextDate<=today);
  const wholesale=/mayor|mayoreo/i.test(customer.priceList??'');
  const inactive=elapsed!==null&&elapsed>=60;
  const opportunity=elapsed!==null&&interval!==null&&elapsed>=Math.max(7,interval)&&!inactive;
  return {customer,last,elapsed,interval,wholesale,inactive,opportunity,orders:r.orders,revenue:roundMoney(r.revenue),profit:roundMoney(r.profit),last90:roundMoney(r.last90),balance:roundMoney(r.balance),pending,overdue};
 }).sort((a,b)=>b.overdue.length-a.overdue.length||Number(b.inactive)-Number(a.inactive)||Number(b.opportunity)-Number(a.opportunity)||b.last90-a.last90);
 return {rows,unmatched};
}
export function addCommercialFollowUp(customer:Customer,followUp:CommercialFollowUp):Customer{return {...customer,commercialFollowUps:[followUp,...(customer.commercialFollowUps??[])]};}
export function completeCommercialFollowUp(customer:Customer,id:string,date:string):Customer{return {...customer,commercialFollowUps:(customer.commercialFollowUps??[]).map(f=>f.id===id&&f.status==='Pendiente'?{...f,status:'Completado',completedAt:date}:f)};}

export type CommercialCRMRow=ReturnType<typeof buildCommercialCRM>['rows'][number];
export const commercialSegments=[{id:'all',label:'Todos'},{id:'wholesale',label:'Mayoristas'},{id:'inactive',label:'Sin compras (60 días)'},{id:'opportunity',label:'Oportunidad de recompra'},{id:'due',label:'Seguimiento por atender'},{id:'new',label:'Sin compra identificada'}] as const;
export type CommercialSegment=typeof commercialSegments[number]['id'];
export function matchesCommercialSegment(row:CommercialCRMRow|undefined,segment:CommercialSegment):boolean{
 if(segment==='all')return true;
 if(!row)return false;
 return segment==='wholesale'?row.wholesale:segment==='inactive'?row.inactive:segment==='opportunity'?row.opportunity:segment==='due'?row.overdue.length>0:!row.last;
}
