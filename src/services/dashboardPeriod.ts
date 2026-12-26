import type {Expense,PurchaseRecord,SaleAdjustmentRecord,SaleRecord} from '../domain/types';
import {businessDateKey,roundMoney,salesEvents} from './reportingService';
export type DashboardPeriodChoice='1'|'7'|'14'|'30'|'60'|'month';
export type DashboardPeriod={from:string;to:string;previousFrom:string;previousTo:string;length:number};
export type DashboardPoint={day:string;end:string;revenue:number;purchases:number;profit:number;net:number};
export type DashboardMovement={id:string;date:string;kind:string;party:string;document:string;method:string;amount:number;profit?:number;detail?:string};
const shift=(day:string,delta:number)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);};
export function dashboardPeriod(today:string,choice:DashboardPeriodChoice):DashboardPeriod{
 const length=choice==='month'?Number(today.slice(-2)):Number(choice);
 const from=shift(today,1-length),previousTo=shift(from,-1);
 return {from,to:today,previousFrom:shift(previousTo,1-length),previousTo,length};
}
export function compareDashboardValue(value:number,previous:number):number|null{
 return previous===0?null:Math.round((value-previous)/Math.abs(previous)*1000)/10;
}
export function buildDashboardSeries(period:DashboardPeriod,sales:SaleRecord[],adjustments:SaleAdjustmentRecord[],purchases:PurchaseRecord[],expenses:Expense[]){
 const events=salesEvents(sales,adjustments),keys=new Map<string,string>(),dayKey=(date:string)=>{if(!keys.has(date))keys.set(date,businessDateKey(date));return keys.get(date)!;},contains=(date:string,from:string,to:string)=>{const day=dayKey(date);return day>=from&&day<=to;};
 const makeTotals=()=>({amount:0,revenue:0,profit:0,purchases:0,expenses:0,saleCount:0,purchaseCount:0});
 type Totals=ReturnType<typeof makeTotals>;
 const indexed=new Map<string,Totals>();
 const daily=(date:string)=>{const day=dayKey(date);if(day<period.previousFrom||day>period.to)return;const totals=indexed.get(day)??makeTotals();indexed.set(day,totals);return totals;};
 for(const e of events){const d=daily(e.date);if(d){d.amount+=e.amount;d.revenue+=e.revenue;d.profit+=e.profit;if(e.key.startsWith('sale-'))d.saleCount++;}}
 for(const p of purchases){const d=daily(p.date);if(d){d.purchases+=p.total;d.purchaseCount++;}}
 for(const e of expenses){const d=daily(e.date);if(d)d.expenses+=e.amount;}
 const normalized=(t:Totals)=>{const revenue=roundMoney(t.revenue),profit=roundMoney(t.profit);return {...t,amount:roundMoney(t.amount),revenue,profit,purchases:roundMoney(t.purchases),expenses:roundMoney(t.expenses),net:roundMoney(profit-t.expenses),margin:revenue>0?profit/revenue:null};};
 const aggregate=(from:string,to:string)=>{const totals=makeTotals();for(const [day,d] of indexed)if(day>=from&&day<=to)for(const key of Object.keys(totals) as (keyof Totals)[])totals[key]+=d[key];return normalized(totals);};
 const days=Array.from({length:period.length},(_,i)=>{const day=shift(period.from,i),d=normalized(indexed.get(day)??makeTotals());return {day,end:day,revenue:d.revenue,purchases:d.purchases,profit:d.profit,net:d.net};});
 const selectedSales=sales.filter(s=>contains(s.date,period.from,period.to));
 const originalById=new Map(sales.map(s=>[s.id,s]));
 const recent:DashboardMovement[]=[...selectedSales.map(s=>({id:'sale-'+s.id,date:s.date,kind:'Venta',party:s.customer||'Venta general',document:s.invoiceNumber||'—',method:(s.payments?.length??0)>1?'Mixto':s.payments?.[0]?.method||s.payment,amount:s.total,profit:s.profit,detail:s.type})),...purchases.filter(p=>contains(p.date,period.from,period.to)).map(p=>({id:'purchase-'+p.id,date:p.date,kind:'Compra',party:p.supplier,document:p.invoiceNumber||'—',method:p.paymentMethod,amount:p.total})),...adjustments.filter(a=>originalById.has(a.saleId)&&contains(a.date,period.from,period.to)).map(a=>({id:'adjustment-'+a.id,date:a.date,kind:a.type,party:originalById.get(a.saleId)?.customer||'Venta general',document:a.invoiceNumber||'—',method:a.paymentMethod,amount:-a.amount}))];
 recent.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
 return {current:aggregate(period.from,period.to),previous:aggregate(period.previousFrom,period.previousTo),days,selectedSales,recent};
}
export function groupDashboardSeries(days:DashboardPoint[],step:number):DashboardPoint[]{
 const grouped:DashboardPoint[]=[];
 for(let i=0;i<days.length;i+=step){const rows=days.slice(i,i+step),sum=(key:'revenue'|'purchases'|'profit'|'net')=>roundMoney(rows.reduce((n,r)=>n+r[key],0));grouped.push({day:rows[0].day,end:rows[rows.length-1].end,revenue:sum('revenue'),purchases:sum('purchases'),profit:sum('profit'),net:sum('net')});}
 return grouped;
}
/** Distribution of issued invoice amounts, not cash receipts: credit remains a
 * distinct agreed method and returns remain in the separate net-sales ledger. */
export function documentPaymentDistribution(sales:SaleRecord[]){
 const amounts=new Map<string,number>(),add=(method:string,cents:number)=>amounts.set(method,(amounts.get(method)??0)+cents);
 let total=0,count=0;
 for(const s of sales){if(!Number.isFinite(s.total)||s.total<0)continue;count++;const cents=Math.round(s.total*100);total+=cents;if(!cents)continue;
  const lines=s.payments??[];const valid=lines.length>0&&lines.every(p=>typeof p.method==='string'&&p.method.trim()&&Number.isFinite(p.amount)&&p.amount>0)&&lines.reduce((n,p)=>n+Math.round(p.amount*100),0)===cents;
  if(valid)for(const line of lines)add(line.method,Math.round(line.amount*100));else add(lines.length||!s.payment||/mixt/i.test(s.payment)?'Sin desglose':s.payment,cents);
 }
 return {total:total/100,count,methods:[...amounts].map(([method,cents])=>({method,amount:cents/100,percent:total?cents*100/total:0}))};
}
