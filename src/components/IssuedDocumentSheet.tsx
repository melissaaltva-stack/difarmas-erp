import type {ReactNode} from 'react';
import type {ErpSettings,SaleRecord} from '../domain/types';
import type {DocumentHistoryRow} from '../services/documentHistory';
import {orderAmounts} from '../services/printLayout';

const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const known=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const cents=(value:number)=>Math.round(value*100);
function amount(label:string,value:number,key:string){
 return <div className="issued-document-pair" data-total={key}><span>{label}</span><strong>{money(value)}</strong></div>;
}
function saleBreakdown(s:SaleRecord){
 // Older documents may not contain the original tax/discount values. Do not
 // reconstruct them from today's catalog, nor announce a missing ISV as zero.
 const discount=known(s.discountTotal)?s.discountTotal:undefined;
 const tax=known(s.taxTotal)?s.taxTotal:undefined;
 const subtotal=discount!==undefined&&tax!==undefined&&known(s.total)?(cents(s.total)+cents(discount)-cents(tax))/100:undefined;
 return {subtotal,discount,tax};
}

export function IssuedDocumentSheet({row,settings,associatedInvoice}:{row:DocumentHistoryRow;settings:ErpSettings;associatedInvoice?:string}){
 const invoice=row.kind==='invoice'?row.sale:undefined,order=row.kind==='order'?row.order:undefined;
 const receipt=invoice?.posReceipt,details=order?.printDetails;
 const seller=invoice?.seller??details?.seller,phone=receipt?.customerPhone??invoice?.customerPhone??details?.customerPhone,address=receipt?.customerAddress??invoice?.customerAddress??details?.customerAddress;
 const date=new Date(row.date),dateLabel=Number.isNaN(date.getTime())?row.date:date.toLocaleString('es-HN');
 const lines=invoice?(invoice.items??[]).map(i=>({name:i.productName,qty:i.qty,unit:i.unit||'Unidad',price:i.baseUnitPrice??i.unitPrice,discount:i.discountPercent,tax:i.taxPercent,amount:i.lineTotal??i.revenue})):
 (order?.items??[]).map(i=>({name:i.name,qty:i.qty,unit:i.saleUnit||i.baseUnitName||i.presentation||'Unidad',price:i.price,discount:i.effectiveDiscountPercent,tax:i.taxEnabled?Number(i.taxRate??15):undefined,amount:i.price*i.qty}));
 const orderTotals=order?orderAmounts(order.items):undefined;
 const breakdown=invoice?saleBreakdown(invoice):orderTotals&&known(order?.total)&&cents(orderTotals.total)===cents(order.total)?{subtotal:orderTotals.subtotal,tax:orderTotals.taxTotal,discount:undefined}:null;
 const notes=invoice?.notes??(details?.includeNotes?details.notes:undefined);
 const showBreakdown=breakdown&&(breakdown.subtotal!==undefined||breakdown.tax!==undefined||breakdown.discount!==undefined);
 const savedPayments=invoice?.payments?.filter(p=>known(p.amount))??[];
 const pair=(label:string,value:ReactNode,key?:string)=><div className="issued-document-pair" key={key}><span>{label}</span><strong>{value}</strong></div>;
 return <article className="issued-document-sheet" aria-label="Vista del documento emitido">
  <div className="issued-document-business">
   <strong>{settings.businessName||'DIFARMÁS'}</strong>
   <small>{row.source} · <strong>{row.number}</strong></small>
   <small>{dateLabel}{seller?' · '+seller:''}</small>
   <span>{row.customer}</span>
   {row.rtn&&<small>RTN: {row.rtn}</small>}
   {phone&&<small>Teléfono: {phone}</small>}
   {address&&<small>Dirección: {address}</small>}
   <small className="issued-document-status">{row.status}</small>
  </div>
  {associatedInvoice&&<p className="issued-document-note">Factura asociada: {associatedInvoice}</p>}
  <div className="issued-document-lines" role="list" aria-label="Productos del documento">
   {lines.map((item,i)=><div className="issued-document-line" role="listitem" key={i}>
    <strong>{item.name}</strong><small> · {item.unit}</small>
    <div className="issued-document-pair"><span>{item.qty} × {known(item.price)?money(item.price):'—'}</span><strong>{known(item.amount)?money(item.amount):'—'}</strong></div>
    {((known(item.discount)&&item.discount>0)||known(item.tax))&&<small>{[known(item.discount)&&item.discount>0?'Descuento '+item.discount+'%':'',known(item.tax)?'ISV '+item.tax+'%':''].filter(Boolean).join(' · ')}</small>}
   </div>)}
   {!lines.length&&<p className="issued-document-note">No hay detalle de artículos guardado para este documento.</p>}
  </div>
  <div className="issued-document-totals">
   {known(breakdown?.subtotal)&&amount('Subtotal',breakdown.subtotal,'subtotal')}
   {known(breakdown?.discount)&&amount('Descuento',breakdown.discount,'discount')}
   {known(breakdown?.tax)&&amount('ISV',breakdown.tax,'tax')}
   {amount(order?'Total del pedido':'Total original',row.total,'total')}
   {!showBreakdown&&<small className="issued-document-note">Desglose de impuestos y descuentos no disponible en el registro.</small>}
   {savedPayments.length?savedPayments.map((p,i)=>pair(p.method,money(p.amount),p.method+i)):row.payment&&row.payment!=='—'?pair('Forma de pago',row.payment):null}
   {known(receipt?.received)&&amount('Recibido',receipt.received,'received')}
   {known(receipt?.change)&&amount('Cambio',receipt.change,'change')}
   {invoice?.dueDate&&pair('Vencimiento',invoice.dueDate)}
   {details?.due&&pair('Vencimiento',details.due)}
  </div>
  {notes&&<p className="issued-document-note"><strong>Observaciones</strong><br/>{notes}</p>}
  <small className="issued-document-note">Vista de consulta del documento original; no representa el saldo actual ni modifica su formato de impresión.</small>
 </article>;
}
