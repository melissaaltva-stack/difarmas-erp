import type { SaleRecord, SaleAdjustmentRecord, Receivable, Product, InventoryLot } from '../domain/types';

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
  const net=a.netAmount??a.amount;
  result.push({key:'adjustment-'+a.id,date:a.date,customer:original.customer||'Venta general',type:a.type,payment:a.paymentMethod,amount:-a.amount,revenue:-net,profit:-net+restoredCost});
 }
 return result;
}
/** Restrict event construction to the requested business period while retaining
 * original invoices needed by adjustments posted in that period. */
export function salesEventsForPeriod(sales:SaleRecord[],adjustments:SaleAdjustmentRecord[],from:string,to:string){
 const contains=(date:string)=>{const day=businessDateKey(date);return !!day&&(!from||day>=from)&&(!to||day<=to);};
 const selectedAdjustments=adjustments.filter(a=>contains(a.date));
 const required=new Set(selectedAdjustments.map(a=>a.saleId));
 const selectedSales:SaleRecord[]=[];
 const originals:SaleRecord[]=[];
 for(const sale of sales){
  if(contains(sale.date))selectedSales.push(sale);
  if(required.has(sale.id))originals.push(sale);
 }
 // Construct selected sales and adjustment events independently so original
 // invoices outside the period never inflate the period's revenue.
 const saleEvents=salesEvents(selectedSales);
 const adjustmentEvents=salesEvents(originals,selectedAdjustments).slice(originals.length);
 return {events:[...saleEvents,...adjustmentEvents],warnings:taxAdjustmentWarnings(originals,selectedAdjustments)};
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

export type ProductResult={productId:number;name:string;category:string;laboratory:string;units:number;revenue:number;cost:number;profit:number};
export function productProfitability(sales:SaleRecord[],adjustments:SaleAdjustmentRecord[]):ProductResult[]{
 const rows=new Map<number,ProductResult>();
 const bySale=new Map(sales.map(s=>[s.id,s]));
 function add(id:number,name:string,category:string,laboratory:string,units:number,revenue:number,cost:number){
  const row=rows.get(id)??{productId:id,name,category,laboratory,units:0,revenue:0,cost:0,profit:0};
  row.units+=units;row.revenue+=revenue;row.cost+=cost;rows.set(id,row);
 }
 for(const s of sales)for(const i of s.items??[])add(i.productId,i.productName,i.category,i.laboratory,i.qty*(i.baseUnitsPerSale??1),i.revenue,i.cost);
 for(const a of adjustments){
  const original=bySale.get(a.saleId);
  if(!original)continue;
  for(const i of a.items){
   const line=original.items?.find(l=>l.productId===i.productId);
   if(!line)continue;
   add(i.productId,line.productName,line.category,line.laboratory,-i.quantity*(i.baseUnitsPerSale??1),-(i.netAmount??i.quantity*i.unitPrice),i.returnToStock?-i.quantity*i.unitCost:0);
  }
 }
 return [...rows.values()].map(r=>({...r,revenue:roundMoney(r.revenue),cost:roundMoney(r.cost),profit:roundMoney(r.revenue-r.cost)}));
}
export function inventoryValuation(products:Product[],lots:InventoryLot[],fefoIds:number[]){
 const active=new Set(fefoIds),byProduct=new Map<number,InventoryLot[]>();
 for(const lot of lots){if(!active.has(lot.productId))continue;const rows=byProduct.get(lot.productId)??[];rows.push(lot);byProduct.set(lot.productId,rows);}
 return products.map(p=>{
  if(p.itemType==='Servicio')return {productId:p.id,value:0,method:'Servicio',reconciled:true};
  if(!active.has(p.id))return {productId:p.id,value:roundMoney(p.stock*p.cost),method:'Costo de catálogo',reconciled:true};
  const rows=byProduct.get(p.id)??[];
  const valid=rows.every(l=>Number.isFinite(l.quantityRemaining)&&l.quantityRemaining>=0&&Number.isFinite(l.unitCost)&&l.unitCost>=0);
  const total=rows.reduce((n,l)=>n+l.quantityRemaining,0);
  if(!valid||Math.abs(total-p.stock)>1e-9)return {productId:p.id,value:null,method:'Lotes sin conciliar',reconciled:false};
  return {productId:p.id,value:roundMoney(rows.reduce((n,l)=>n+l.quantityRemaining*l.unitCost,0)),method:'Costo por lote FEFO',reconciled:true};
 });
}
export function taxAdjustmentWarnings(sales:SaleRecord[],adjustments:SaleAdjustmentRecord[]){
 const byId=new Map(sales.map(s=>[s.id,s]));
 return adjustments.filter(a=>{const original=byId.get(a.saleId);return a.taxAmount===undefined&&!!original&&((original.taxTotal??0)>0||(original.items??[]).some(i=>(i.taxAmount??0)>0));});
}
