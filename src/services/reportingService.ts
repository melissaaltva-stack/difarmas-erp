import type { SaleRecord, SaleAdjustmentRecord, Receivable } from '../domain/types';

const businessDateFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'});
export function businessDateKey(value:string|Date):string {
  if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return '';
  const parts=businessDateFormatter.formatToParts(date);
  return ['year','month','day'].map(type=>parts.find(p=>p.type===type)?.value??'').join('-');
}
export const roundMoney=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export const receivableBalance=(r:Pick<Receivable,'total'|'paid'|'creditNotes'|'debitNotes'>)=>Math.max(0,roundMoney(r.total+(r.debitNotes??0)-r.paid-(r.creditNotes??0)));
export type SalesEvent={key:string;date:string;customer:string;type:string;payment:string;amount:number;revenue:number;profit:number};
export function salesEvents(sales:SaleRecord[],adjustments:SaleAdjustmentRecord[]=[]):SalesEvent[]{
 const byId=new Map(sales.map(s=>[s.id,s]));
 const result:SalesEvent[]=sales.map(s=>({key:'sale-'+s.id,date:s.date,customer:s.customer||'Venta general',type:s.type,payment:s.payment,amount:s.total,revenue:s.total-(s.taxTotal??0),profit:s.profit}));
 for(const a of adjustments){
  const original=byId.get(a.saleId);
  if(!original)continue;
  // The current adjustment ledger records the actual adjustment amount (net line price).
  // Restore cost only for merchandise actually returned to inventory.
  const restoredCost=a.items.filter(i=>i.returnToStock).reduce((sum,i)=>sum+i.quantity*i.unitCost,0);
  result.push({key:'adjustment-'+a.id,date:a.date,customer:original.customer||'Venta general',type:a.type,payment:a.paymentMethod,amount:-a.amount,revenue:-a.amount,profit:-a.amount+restoredCost});
 }
 return result;
}
export function summarizeSales(events:SalesEvent[]){
 const totals=events.reduce((sum,e)=>({amount:sum.amount+e.amount,revenue:sum.revenue+e.revenue,profit:sum.profit+e.profit}),{amount:0,revenue:0,profit:0});
 const amount=roundMoney(totals.amount),revenue=roundMoney(totals.revenue),profit=roundMoney(totals.profit);
 return {amount,revenue,profit,margin:revenue>0?profit/revenue:null};
}
export function safeSpreadsheetText(value:unknown):string{
 const text=String(value??'');
 // Preserve actual signed numeric values, but neutralize spreadsheet expressions.
 if(/^[+-]?\d+(?:\.\d+)?$/.test(text))return text;
 return /^[\s\u0000-\u001f\ufeff]*[=+@-]/.test(text)||/^[\t\r\n]/.test(text)?"'"+text:text;
}
export const csvCell=(value:unknown)=>'"'+safeSpreadsheetText(value).replace(/"/g,'""')+'"';
