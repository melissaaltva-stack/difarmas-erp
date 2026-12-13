import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import type {InternalFiscalSnapshot} from './fiscalAuthorizationRegistry';
import {createInternalFiscalSnapshot} from './fiscalAuthorizationRegistry';
import {isValidDateOnly} from '../utils/dates';

export type FiscalAdjustmentDraft=Readonly<{
 status:'internal-unverified';kind:'credit';sourceInvoice:string;sourceAuthorizationId:string;
 sourceSaleId:number;sourceAdjustmentId:number;reason:string;date:string;netAmount:number;taxAmount:number;total:number;
}>;
const cents=(n:unknown):number=>{
 if(typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100))||Math.abs(n*100-Math.round(n*100))>0.000001)throw new Error('Importe de ajuste no conciliado.');
 return Math.round(n*100);
};
/** Diagnostic only, using a confirmed return read from the server. Does not
 * post a note, allocate its own number, refund money, or authorize a tax change.
 * Cumulative and per-product bounds remain the responsibility of the existing
 * authoritative return transaction; arbitrary client records are not trusted.
 */
export function prepareFiscalCreditDraft(sale:SaleRecord,adjustment:SaleAdjustmentRecord,snapshot:InternalFiscalSnapshot,confirmedHistory:readonly SaleAdjustmentRecord[],day:string):FiscalAdjustmentDraft{
 if(!sale.invoiceNumber||snapshot.status!=='internal-unverified'||snapshot.schemaVersion!==1||snapshot.authorization.status!=='unverified'||snapshot.internalInvoiceNumber!==sale.invoiceNumber)throw new Error('Falta el vínculo histórico de la factura.');
 createInternalFiscalSnapshot(snapshot.authorization,snapshot.internalInvoiceNumber,snapshot.sequence,snapshot.businessDay);
 if(!isValidDateOnly(day)||day<snapshot.businessDay)throw new Error('Fecha de ajuste inválida.');
 const matches=confirmedHistory.filter(a=>a.id===adjustment.id);
 if(matches.length!==1||matches[0]!==adjustment||adjustment.saleId!==sale.id||adjustment.invoiceNumber!==sale.invoiceNumber||!Number.isSafeInteger(adjustment.id)||adjustment.id<1||!['Devolución parcial','Devolución total','Anulación'].includes(adjustment.type)||!adjustment.reason.trim())throw new Error('El ajuste confirmado no corresponde a la factura.');
 const net=cents(adjustment.netAmount),tax=cents(adjustment.taxAmount),total=cents(adjustment.amount);
 if(total<=0||net+tax!==total||!adjustment.items.length||adjustment.items.reduce((sum,i)=>sum+cents(i.netAmount),0)!==net||adjustment.items.reduce((sum,i)=>sum+cents(i.taxAmount),0)!==tax)throw new Error('El desglose del ajuste no concilia.');
 const seen=new Set<number>();let cumulative=0,cumulativeTax=0;
 for(const a of confirmedHistory.filter(a=>a.saleId===sale.id)){
  if(seen.has(a.id)||a.invoiceNumber!==sale.invoiceNumber)throw new Error('Historial de ajustes ambiguo.');
  seen.add(a.id);const n=cents(a.netAmount),t=cents(a.taxAmount),g=cents(a.amount);
  if(n+t!==g)throw new Error('Historial de importes no conciliado.');
  cumulative+=g;cumulativeTax+=t;
 }
 if(cumulative>cents(sale.total)||cumulativeTax>cents(sale.taxTotal??0))throw new Error('Los ajustes superan los importes originales.');
 return Object.freeze({status:'internal-unverified',kind:'credit',sourceInvoice:sale.invoiceNumber,sourceAuthorizationId:snapshot.authorization.id,sourceSaleId:sale.id,sourceAdjustmentId:adjustment.id,reason:adjustment.reason.trim(),date:day,netAmount:net/100,taxAmount:tax/100,total:total/100});
}
