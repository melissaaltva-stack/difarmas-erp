import type {SaleRecord,OrderRecord,QuoteRecord} from '../domain/types';
import {dateKey,localDateKey} from '../utils/dates';
import {salePaymentLabel} from './mixedPaymentService';
export type HistoryFilter='all'|'invoice'|'order'|'pos'|'standard'|'quote';
type Common={key:string;number:string;date:string;customer:string;rtn:string;payment:string;total:number;status:string;source:string};
export type DocumentHistoryRow=Common&({kind:'invoice';standard:boolean;sale:SaleRecord}|{kind:'order';order:OrderRecord});
export const isStandardInvoice=(s:SaleRecord)=>s.type==='factura_estandar'||(s.invoiceNumber??'').startsWith('EST-');
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().trim();
export function invoiceHistoryRow(s:SaleRecord):DocumentHistoryRow{
 const standard=isStandardInvoice(s);
 return {key:'invoice:'+s.id,kind:'invoice',standard,sale:s,number:s.invoiceNumber||'V-'+s.id,date:s.date,customer:s.customer||'Consumidor final',rtn:s.customerRtn??'',payment:salePaymentLabel(s),total:s.total,status:'Registrada',source:standard?'Factura estándar':'POS Venta'};
}
export function buildDocumentHistory(sales:readonly SaleRecord[],orders:readonly OrderRecord[],filter:HistoryFilter,from:string,to:string,search:string):DocumentHistoryRow[]{
 const query=normalize(search);
 const rows:DocumentHistoryRow[]=[];
 if(filter!=='order'&&filter!=='quote')for(const s of sales){
  const standard=isStandardInvoice(s),pos=s.type==='minorista'||s.type==='mayorista';
  if(!standard&&!pos)continue;
  if(filter==='pos'&&(!pos||standard)||filter==='standard'&&!standard)continue;
  rows.push(invoiceHistoryRow(s));
 }
 if(filter==='all'||filter==='order')for(const o of orders)rows.push({key:'order:'+o.id,kind:'order',order:o,number:o.number,date:o.date,customer:o.customer||'Consumidor final',rtn:o.customerRtn??'',payment:o.printDetails?.payment??'—',total:o.total,status:o.status,source:'Pedido'});
 return rows.filter(r=>{
  const date=dateKey(r.date);
  if((from&&date<from)||(to&&date>to))return false;
  const items=r.kind==='invoice'?(r.sale.items??[]).map(i=>i.productName):r.order.items.map(i=>i.name);
  return !query||normalize([r.number,r.customer,r.rtn,...items].join(' ')).includes(query);
 }).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||a.key.localeCompare(b.key));
}

/** Quotation totals are calculated by the same quote renderer used for printing.
 * Saved quotations are not invoices, and never enter the sales-history reader. */
export type QuoteHistoryRow=Common&{kind:'quote';quote:QuoteRecord};
export function buildQuoteHistory(quotes:readonly QuoteRecord[],totalFor:(q:QuoteRecord)=>number,from:string,to:string,search:string,today=localDateKey()):QuoteHistoryRow[]{
 const query=normalize(search);
 return quotes.filter(q=>{const date=dateKey(q.date);return (!from||date>=from)&&(!to||date<=to)&&(!query||normalize([q.number,q.client,...q.lines.flatMap(line=>[line.name,line.code])].join(' ')).includes(query));}).map(q=>({kind:'quote' as const,key:'quote:'+q.id,quote:q,number:q.number,date:q.date,customer:q.client,rtn:'',payment:q.payment??'—',total:totalFor(q),status:q.valid&&dateKey(q.valid)<today?'Vencida':'Vigente',source:'Cotización'})).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||a.key.localeCompare(b.key));
}

export type HistoryAccess={pos:boolean;standard:boolean;order:boolean;quote:boolean};
export function historyFilterOptions(access:HistoryAccess):{value:HistoryFilter;label:string}[]{
 return [{value:'all',label:'Todos'},...(access.pos||access.standard?[{value:'invoice' as const,label:'Facturas'}]:[]),...(access.order?[{value:'order' as const,label:'Pedidos'}]:[]),...(access.quote?[{value:'quote' as const,label:'Cotizaciones'}]:[]),...(access.pos?[{value:'pos' as const,label:'Facturas POS'}]:[]),...(access.standard?[{value:'standard' as const,label:'Facturas estándar'}]:[])];
}
export function filterHistorySales(sales:SaleRecord[],access:HistoryAccess):SaleRecord[]{
 return sales.filter(s=>isStandardInvoice(s)?access.standard:access.pos&&['minorista','mayorista'].includes(s.type));
}
export function buildAuthorizedHistory(sales:SaleRecord[],orders:OrderRecord[],quotes:QuoteRecord[],access:HistoryAccess,filter:HistoryFilter,from:string,to:string,search:string,quoteTotal:(q:QuoteRecord)=>number){
 if(!historyFilterOptions(access).some(o=>o.value===filter))return [];
 const rows:(DocumentHistoryRow|QuoteHistoryRow)[]=filter==='quote'?[]:buildDocumentHistory(filterHistorySales(sales,access),access.order?orders:[],filter,from,to,search);
 if(access.quote&&(filter==='all'||filter==='quote'))rows.push(...buildQuoteHistory(quotes,quoteTotal,from,to,search));
 return rows.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||a.key.localeCompare(b.key));
}
