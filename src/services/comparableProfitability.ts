import type {Product,SaleLine,SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import {businessDateKey,roundMoney,salesEventsForPeriod,summarizeSales} from './reportingService';

export type ProfitabilitySpan=3|6|12;
type ProfitSummary={revenue:number;cost:number;profit:number;margin:number|null};
export type ProfitabilityPeriod={month:string;from:string;to:string;summary:ProfitSummary|null;eventCount:number;missingDetail:number;orphanAdjustments:number;taxWarnings:number};
export type ComparableProduct={id:number;name:string;units:number;revenue:number;cost:number;profit:number;margin:number|null};

const validMonth=(value:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(value)&&Number(value.slice(0,4))>=1900;
function shiftMonth(month:string,offset:number){
 return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-1+offset,1)).toISOString().slice(0,7);
}
const lastDay=(month:string)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();
const cutoff=(month:string,day:number)=>month+'-'+String(Math.min(day,lastDay(month))).padStart(2,'0');
const isIn=(date:string,from:string,to:string)=>{const day=businessDateKey(date);return !!day&&day>=from&&day<=to;};
const percentChange=(current:number|undefined,previous:number|undefined)=>current!==undefined&&previous!==undefined&&previous>0?roundMoney((current-previous)/previous*100):null;

/** Account-scoped, read-only calendar month reporting. No missing history is
 * reconstructed, and period totals use the same revenue/return events as Farmi's
 * financial reports. A period without recorded events has no displayed total. */
export function buildComparableProfitability({sales,adjustments,products,today,month,span}:{sales:SaleRecord[];adjustments:SaleAdjustmentRecord[];products:Product[];today:string;month:string;span:ProfitabilitySpan}){
 const currentMonth=today.slice(0,7);
 const selected=validMonth(month)&&month<=currentMonth?month:currentMonth;
 const finalDay=selected===currentMonth?Number(today.slice(8,10)):lastDay(selected);
 const previousMonth=shiftMonth(selected,-1);
 const isPartial=finalDay<lastDay(selected);
 const comparisonDay=isPartial?finalDay:lastDay(previousMonth);
 const bySale=new Map(sales.map(s=>[s.id,s]));
 const byProduct=new Map(products.map(p=>[p.id,p]));
 function period(key:string,day=lastDay(key)):ProfitabilityPeriod{
  const from=key+'-01',to=cutoff(key,day);
  const {events,warnings}=salesEventsForPeriod(sales,adjustments,from,to);
  const totals=summarizeSales(events);
  return {month:key,from,to,summary:events.length?{revenue:totals.revenue,cost:roundMoney(totals.revenue-totals.profit),profit:totals.profit,margin:totals.margin}:null,eventCount:events.length,
   missingDetail:sales.filter(s=>isIn(s.date,from,to)&&!s.items?.length).length,
   orphanAdjustments:adjustments.filter(a=>isIn(a.date,from,to)&&!bySale.has(a.saleId)).length,taxWarnings:warnings.length};
 }
 const current=period(selected,finalDay),previous=period(previousMonth,comparisonDay);
 const size=[3,6,12].includes(span)?span:6;
 const timeline=Array.from({length:size},(_,i)=>shiftMonth(selected,i-size+1)).map(key=>key===selected?current:period(key));
 const rows=new Map<number,{id:number;name:string;units:number;revenue:number;cost:number}>();
 function add(line:SaleLine,units:number,revenue:number,cost:number){
  const legacy=(line as {name?:unknown}).name;
  const name=[line.productName,legacy,byProduct.get(line.productId)?.name].find((v):v is string=>typeof v==='string'&&v.trim().length>0)?.trim()??`Producto #${line.productId}`;
  const row=rows.get(line.productId)??{id:line.productId,name,units:0,revenue:0,cost:0};
  row.units+=units;row.revenue+=revenue;row.cost+=cost;rows.set(line.productId,row);
 }
 for(const s of sales)if(isIn(s.date,current.from,current.to))for(const l of s.items??[])add(l,l.qty*(l.baseUnitsPerSale??1),l.revenue,l.cost);
 let missingAdjustmentDetail=0;
 for(const a of adjustments)if(isIn(a.date,current.from,current.to)){
  const original=bySale.get(a.saleId);
  if(!original)continue;
  if(!a.items.length){missingAdjustmentDetail++;continue;}
  let missing=false;
  for(const l of a.items){
   const prior=original.items?.find(i=>i.productId===l.productId);
   if(!prior){missing=true;continue;}
   // Restore historical cost only for stock actually returned, never a fresh
   // catalog cost. Preserve the original selling-unit conversion if needed.
   add(prior,-l.quantity*(l.baseUnitsPerSale??prior.baseUnitsPerSale??1),-(l.netAmount??l.quantity*l.unitPrice),l.returnToStock?-l.quantity*l.unitCost:0);
  }
  if(missing)missingAdjustmentDetail++;
 }
 const productRows:ComparableProduct[]=[...rows.values()].map(r=>{
  const revenue=roundMoney(r.revenue),cost=roundMoney(r.cost),profit=roundMoney(revenue-cost);
  return {...r,revenue,cost,profit,margin:revenue>0?profit/revenue:null};
 }).sort((a,b)=>b.profit-a.profit||a.name.localeCompare(b.name));
 const detailRevenue=roundMoney(productRows.reduce((n,r)=>n+r.revenue,0)),detailProfit=roundMoney(productRows.reduce((n,r)=>n+r.profit,0));
 return {current,previous,timeline,products:productRows,missingAdjustmentDetail,
  revenueChange:percentChange(current.summary?.revenue,previous.summary?.revenue),
  profitChange:percentChange(current.summary?.profit,previous.summary?.profit),
  detailDifference:current.summary?{revenue:roundMoney(current.summary.revenue-detailRevenue),profit:roundMoney(current.summary.profit-detailProfit)}:null};
}
