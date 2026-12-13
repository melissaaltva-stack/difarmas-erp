import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import {businessDateKey} from './reportingService';
import {isValidDateOnly} from '../utils/dates';

type Amounts={base0:number;base15:number;base18:number;tax15:number;tax18:number;total:number};
export type FiscalReportRow={key:string;day:string;invoice:string;customer:string;kind:string;recordedTotal:number|null;amounts:Amounts|null;issue:string};
const zero=():Amounts=>({base0:0,base15:0,base18:0,tax15:0,tax18:0,total:0});
const money=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=999999999999.99;
const near=(a:number,b:number)=>Math.abs(a-b)<=0.0100001;
const rates=[0,15,18];
const round=(n:number)=>Math.round(n*100)/100;
function add(a:Amounts,rate:number,net:number,tax:number){if(rate===0)a.base0+=net;else if(rate===15){a.base15+=net;a.tax15+=tax;}else{a.base18+=net;a.tax18+=tax;}a.total+=net+tax;}
function invoiceAmounts(s:SaleRecord):Amounts|null{
 if(!money(s.total)||!money(s.taxTotal)||!s.items?.length)return null;
 const a=zero();
 for(const l of s.items){
  if(typeof l.taxPercent!=='number'||!rates.includes(l.taxPercent)||!money(l.revenue)||!money(l.taxAmount)||!money(l.lineTotal)||!near(l.lineTotal,l.revenue+l.taxAmount)||!near(l.taxAmount,l.revenue*l.taxPercent/100)||(l.taxPercent===0&&l.taxAmount!==0))return null;
  add(a,l.taxPercent,l.revenue,l.taxAmount);
 }
 return near(a.total,s.total)&&near(a.tax15+a.tax18,s.taxTotal)?a:null;
}
function adjustmentAmounts(s:SaleRecord,a:SaleAdjustmentRecord):Amounts|null{
 if(!invoiceAmounts(s)||!money(a.amount)||!money(a.netAmount)||!money(a.taxAmount)||!a.items?.length||!near(a.amount,a.netAmount+a.taxAmount)||a.invoiceNumber!==s.invoiceNumber)return null;
 const result=zero(),seen=new Set<number>();
 for(const i of a.items){
  const original=s.items!.filter(l=>l.productId===i.productId&&(l.baseUnitsPerSale??1)===(i.baseUnitsPerSale??1));
  if(original.length!==1||seen.has(i.productId)||!money(i.netAmount)||!money(i.taxAmount)||!Number.isSafeInteger(i.quantity)||i.quantity<1||i.quantity>original[0].qty)return null;
  const l=original[0],rate=l.taxPercent!;
  if(!near(i.netAmount,l.revenue*i.quantity/l.qty)||!near(i.taxAmount,l.taxAmount!*i.quantity/l.qty)||(rate===0&&i.taxAmount!==0))return null;
  seen.add(i.productId);add(result,rate,i.netAmount,i.taxAmount);
 }
 return near(result.total,a.amount)&&near(result.tax15+result.tax18,a.taxAmount)&&near(result.base0+result.base15+result.base18,a.netAmount)?result:null;
}
/** Diagnostic for the loaded account only. No official tax return or legal
 * exemption is inferred; SIM notes and CxC movements are not inputs. */
export function buildFiscalPeriodReport(sales:readonly SaleRecord[],adjustments:readonly SaleAdjustmentRecord[],from:string,to:string,query=''){
 const rows:FiscalReportRow[]=[];
 const invalidPeriod=Boolean((from&&!isValidDateOnly(from))||(to&&!isValidDateOnly(to))||(from&&to&&from>to));
 const scope=(day:string)=>!invalidPeriod&&isValidDateOnly(day)&&(!from||day>=from)&&(!to||day<=to);
 const search=query.trim().toLocaleLowerCase('es-HN');
 const byId=new Map<number,SaleRecord[]>(),byAdjustment=new Map<number,number>(),history=new Map<number,SaleAdjustmentRecord[]>();
 for(const s of sales){const list=byId.get(s.id)??[];list.push(s);byId.set(s.id,list);}
 for(const a of adjustments){byAdjustment.set(a.id,(byAdjustment.get(a.id)??0)+1);const list=history.get(a.saleId)??[];list.push(a);history.set(a.saleId,list);}
 const matches=(invoice:string,customer:string)=>!search||(invoice+' '+customer).toLocaleLowerCase('es-HN').includes(search);
 let invalidDates=0;
 for(const s of sales){
  const day=businessDateKey(s.date);if(!isValidDateOnly(day)){invalidDates++;continue;}
  const invoice=s.invoiceNumber??'',customer=s.customer||'Consumidor final';
  if(!scope(day)||!matches(invoice,customer))continue;
  const amounts=invoice&&byId.get(s.id)?.length===1&&['factura_estandar','minorista','mayorista'].includes(s.type)?invoiceAmounts(s):null;
  rows.push({key:'sale-'+s.id,day,invoice,customer,kind:'Venta',recordedTotal:money(s.total)?s.total:null,amounts,issue:amounts?'':'Factura o desglose de ISV sin conciliar'});
 }
 for(const a of adjustments){
  const day=businessDateKey(a.date);if(!isValidDateOnly(day)){invalidDates++;continue;}
  const originals=byId.get(a.saleId)??[],s=originals.length===1?originals[0]:undefined;
  const invoice=a.invoiceNumber??'',customer=s?.customer||'Consumidor final';
  if(!scope(day)||!matches(invoice,customer))continue;
  const all=history.get(a.saleId)??[];
  const validHistory=!!s&&all.every(x=>money(x.amount)&&money(x.taxAmount)&&x.invoiceNumber===s.invoiceNumber&&byAdjustment.get(x.id)===1)&&all.reduce((n,x)=>n+x.amount,0)<=s.total+0.0100001&&all.reduce((n,x)=>n+(x.taxAmount??0),0)<=(s.taxTotal??0)+0.0100001;
  const amounts=s&&validHistory&&invoice&&['Devolución parcial','Devolución total','Anulación'].includes(a.type)?adjustmentAmounts(s,a):null;
  rows.push({key:'adjustment-'+a.id,day,invoice,customer,kind:a.type,recordedTotal:money(a.amount)?-a.amount:null,amounts:amounts?Object.fromEntries(Object.entries(amounts).map(([k,v])=>[k,-v])) as Amounts:null,issue:amounts?'':'Ajuste u origen sin conciliar'});
 }
 rows.sort((a,b)=>a.day.localeCompare(b.day)||a.key.localeCompare(b.key));
 const sum=zero();
 for(const r of rows)if(r.amounts)for(const k of Object.keys(sum) as (keyof Amounts)[])sum[k]+=r.amounts[k];
 for(const k of Object.keys(sum) as (keyof Amounts)[])sum[k]=round(sum[k]);
 return {rows,totals:sum,unreconciled:rows.filter(r=>!r.amounts).length,invalidDates,invalidPeriod};
}
