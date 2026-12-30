import type {SaleRecord,SaleAdjustmentRecord,Receivable,Product,InventoryLot} from '../domain/types';
import {prepareReturn} from './returnIntegrityService';
import {invoiceTaxBreakdown} from './invoiceTaxBreakdown';
import {isValidDateOnly,localDateKey} from '../utils/dates';
export type CreditSelection=Record<number,{quantity:number;returnToStock:boolean}>;
const cents=(n:number)=>Math.round(n*100);
const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&Number.isSafeInteger(cents(n));
export const internalCreditAttemptKey=(userId:string,saleId:number)=>'farmi-internal-credit-attempt:'+userId+':'+saleId;
export function pendingInternalCreditAttempt(storage:Pick<Storage,'getItem'>,userId:string,saleId:number,history:readonly SaleAdjustmentRecord[]):number|null{
 const raw=storage.getItem(internalCreditAttemptKey(userId,saleId));if(raw===null)return null;
 const id=Number(raw);if(!Number.isSafeInteger(id)||id<1)return -1;
 return history.some(a=>a.id===id&&a.saleId===saleId)?null:id;
}
export function creditRemaining(sale:SaleRecord,history:readonly SaleAdjustmentRecord[],productId:number){
 const line=sale.items?.find(i=>i.productId===productId);
 if(!line||history.some(a=>a.saleId===sale.id&&a.type==='Anulación'))return 0;
 return Math.max(0,line.qty-history.filter(a=>a.saleId===sale.id).flatMap(a=>a.items).filter(i=>i.productId===productId).reduce((sum,i)=>sum+i.quantity,0));
}
export function creditCanRestock(sale:SaleRecord,productId:number,products:Product[],lots:InventoryLot[],managed:number[],today=localDateKey()){
 const product=products.find(p=>p.id===productId&&!p.archivedAt);if(!product)return false;
 const safeExpiry=(date:string)=>isValidDateOnly(date)&&date>=today;
 if(managed.includes(productId)){
  const allocations=sale.lotAllocations??[];
  if(!allocations.length||allocations.some(a=>!lots.some(l=>l.id===a.lotId)))return false;
  const original=allocations.map(a=>lots.find(l=>l.id===a.lotId)!).filter(l=>l.productId===productId);
  return original.length>0&&original.every(l=>safeExpiry(l.expiry));
 }
 return !product.expiry||safeExpiry(product.expiry);
}
/** Only the existing return transaction may post this credit. No second
 * account note, journal, inventory patch or fiscal number is created. */
export function prepareInternalCredit(sale:SaleRecord,history:SaleAdjustmentRecord[],selection:CreditSelection,receivable?:Receivable){
 if(!sale.invoiceNumber?.trim()||!invoiceTaxBreakdown(sale))throw new Error('La factura original no tiene un desglose de ISV conciliado; requiere revisión manual.');
 if(history.some(a=>a.saleId===sale.id&&a.type==='Anulación'))throw new Error('Esta factura ya está anulada.');
 if(new Set(sale.items!.map(i=>i.productId)).size!==sale.items!.length)throw new Error('Las líneas de la factura no se identifican de forma inequívoca.');
 for(const [key,value] of Object.entries(selection)){
  const id=Number(key);if(!sale.items!.some(i=>i.productId===id)||!Number.isSafeInteger(value.quantity)||value.quantity<0||value.quantity>creditRemaining(sale,history,id))throw new Error('La cantidad supera lo facturado pendiente de devolución.');
 }
 const items=sale.items!.filter(i=>(selection[i.productId]?.quantity??0)>0).map(i=>({productId:i.productId,productName:i.productName,quantity:selection[i.productId].quantity,unitPrice:i.unitPrice,unitCost:i.unitCost,baseUnitsPerSale:i.baseUnitsPerSale??1,returnToStock:selection[i.productId].returnToStock===true}));
 if(!items.length)throw new Error('Selecciona al menos un producto y su cantidad.');
 const prepared=prepareReturn(sale,items,history,receivable);if(prepared.error)throw new Error(prepared.error);
 const type:SaleAdjustmentRecord['type']=!history.some(a=>a.saleId===sale.id)&&items.length===sale.items!.length&&items.every(i=>i.quantity===creditRemaining(sale,history,i.productId))?'Devolución total':'Devolución parcial';
 return {...prepared,type,items:items.map(i=>({...i,netAmount:prepared.lines.find(l=>l.productId===i.productId)!.netAmount,taxAmount:prepared.lines.find(l=>l.productId===i.productId)!.taxAmount}))};
}
export function internalCreditRecord(sale:SaleRecord,history:SaleAdjustmentRecord[],selection:CreditSelection,reason:string,id:number,date:string,receivable?:Receivable):SaleAdjustmentRecord{
 const prepared=prepareInternalCredit(sale,history,selection,receivable);
 if(!reason.trim()||reason.trim().length>500||!Number.isSafeInteger(id)||id<1||history.some(a=>a.id===id)||!Number.isFinite(Date.parse(date)))throw new Error('Indica un motivo y una referencia de operación válidos.');
 return {id,saleId:sale.id,invoiceNumber:sale.invoiceNumber!,date,type:prepared.type,reason:reason.trim(),items:prepared.items,amount:prepared.amount,netAmount:prepared.netAmount,taxAmount:prepared.taxAmount,debtReduction:prepared.debtReduction,cashRefund:prepared.cashRefund,refundPending:prepared.refundPending,paymentMethod:sale.payment,notes:'Nota de crédito interna vinculada a devolución; no fiscal.'};
}
export function confirmedInternalCredit(sale:SaleRecord,adjustment:SaleAdjustmentRecord,history:readonly SaleAdjustmentRecord[]){
 if(!sale.invoiceNumber||!invoiceTaxBreakdown(sale)||adjustment.saleId!==sale.id||adjustment.invoiceNumber!==sale.invoiceNumber||history.filter(a=>a.id===adjustment.id).length!==1||!history.includes(adjustment)||!adjustment.reason.trim()||!adjustment.items.length)return false;
 const amounts=[adjustment.amount,adjustment.netAmount,adjustment.taxAmount,adjustment.debtReduction,adjustment.cashRefund,adjustment.refundPending];
 if(!amounts.every(valid)||adjustment.amount<=0||cents(adjustment.netAmount!)+cents(adjustment.taxAmount!)!==cents(adjustment.amount)||cents(adjustment.debtReduction!)+cents(adjustment.cashRefund!)+cents(adjustment.refundPending!)!==cents(adjustment.amount))return false;
 if(adjustment.items.some(i=>!valid(i.netAmount)||!valid(i.taxAmount)||!Number.isSafeInteger(i.quantity)||i.quantity<=0||!sale.items!.some(l=>l.productId===i.productId)))return false;
 if(adjustment.items.reduce((sum,i)=>sum+cents(i.netAmount!),0)!==cents(adjustment.netAmount!)||adjustment.items.reduce((sum,i)=>sum+cents(i.taxAmount!),0)!==cents(adjustment.taxAmount!))return false;
 const linked=history.filter(a=>a.saleId===sale.id);
 if(linked.some(a=>a.invoiceNumber!==sale.invoiceNumber||!valid(a.amount)||!valid(a.taxAmount))||linked.reduce((sum,a)=>sum+cents(a.amount),0)>cents(sale.total)||linked.reduce((sum,a)=>sum+cents(a.taxAmount!),0)>cents(sale.taxTotal!))return false;
 return true;
}
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
export function internalCreditHtml(sale:SaleRecord,a:SaleAdjustmentRecord,history:readonly SaleAdjustmentRecord[],business:string){
 if(!confirmedInternalCredit(sale,a,history))throw new Error('No se puede imprimir un ajuste sin conciliación o confirmación.');
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Nota de crédito interna</title><style>@page{size:letter;margin:15mm}body{font:13px Arial;color:#17252a}h1{font-size:20px;margin-bottom:4px}small{color:#444}table{width:100%;border-collapse:collapse;margin:18px 0}th,td{border-bottom:1px solid #ccc;padding:8px;text-align:left}th{background:#edf5f1}td.num{text-align:right}.amounts{display:grid;grid-template-columns:1fr auto;gap:8px;margin-left:auto;max-width:330px}.notice{border:2px solid #555;padding:8px;font-weight:bold;margin:10px 0}</style></head><body><h2>'+esc(business)+'</h2><h1>NOTA DE CRÉDITO INTERNA</h1><p class="notice">Documento interno, no fiscal. No es una nota de crédito autorizada por el SAR. No registra otro movimiento ni autoriza reembolsos adicionales.</p><p><strong>Referencia interna:</strong> NC-INT-'+esc(a.id)+'<br><strong>Factura vinculada:</strong> '+esc(a.invoiceNumber)+'<br><strong>Fecha de ajuste:</strong> '+esc(new Date(a.date).toLocaleString('es-HN'))+'<br><strong>Cliente:</strong> '+esc(sale.customer||'Consumidor final')+'<br><strong>Motivo:</strong> '+esc(a.reason)+'</p><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Tasa registrada</th><th>Base</th><th>ISV</th><th>Inventario</th></tr></thead><tbody>'+a.items.map(i=>'<tr><td>'+esc(i.productName)+'</td><td>'+esc(i.quantity)+'</td><td>'+esc(sale.items!.find(l=>l.productId===i.productId)!.taxPercent)+'%</td><td class="num">'+esc(money(i.netAmount!))+'</td><td class="num">'+esc(money(i.taxAmount!))+'</td><td>'+ (i.returnToStock?'Reingreso':'Sin reingreso')+'</td></tr>').join('')+'</tbody></table><div class="amounts"><span>Subtotal</span><strong>'+esc(money(a.netAmount!))+'</strong><span>ISV</span><strong>'+esc(money(a.taxAmount!))+'</strong><b>Total nota</b><strong>'+esc(money(a.amount))+'</strong><span>Reducción de deuda</span><strong>'+esc(money(a.debtReduction!))+'</strong><span>Reembolso efectivo registrado</span><strong>'+esc(money(a.cashRefund!))+'</strong><span>Obligación original de reembolso</span><strong>'+esc(money(a.refundPending!))+'</strong></div></body></html>';
}
