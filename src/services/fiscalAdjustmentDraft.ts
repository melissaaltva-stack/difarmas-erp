import type {SaleRecord,SaleAdjustmentRecord,FiscalBillingInfo} from '../domain/types';
import type {InternalFiscalSnapshot} from './fiscalAuthorizationRegistry';
import {createInternalFiscalSnapshot} from './fiscalAuthorizationRegistry';
import {validateFiscalAuthorization} from './fiscalService';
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

export type FiscalDebitChargeInput=Readonly<{
 concept:string;supportReference:string;netAmount:number;taxPercent:0|15|18;taxReviewReference:string;
}>;
export type FiscalDebitAuthorizationDraft=Readonly<{
 id:string;issuerRtn:string;info:FiscalBillingInfo;
}>;
export type FiscalDebitDraft=Readonly<{
 status:'internal-unverified';kind:'debit';sourceInvoice:string;sourceSaleId:number;sourceAuthorizationId:string;
 noteAuthorizationId:string;concept:string;supportReference:string;taxReviewReference:string;date:string;
 taxPercent:0|15|18;netAmount:number;taxAmount:number;total:number;
}>;
/** A proposed charge, not a financial posting. This function never converts
 * an account note to a fiscal note, validates legal eligibility, or allocates
 * a number. The separate note authorization and evidence must later be verified
 * on the server and approved by the responsible fiscal administrator.
 */
export function prepareFiscalDebitDraft(
 sale:SaleRecord,snapshot:InternalFiscalSnapshot,charge:FiscalDebitChargeInput,
 authorization:FiscalDebitAuthorizationDraft,confirmedHistory:readonly SaleAdjustmentRecord[],day:string,
):FiscalDebitDraft{
 if(!Number.isSafeInteger(sale.id)||sale.id<1||!sale.invoiceNumber||!['factura_estandar','minorista','mayorista'].includes(sale.type)||snapshot.schemaVersion!==1||snapshot.status!=='internal-unverified'||snapshot.authorization.status!=='unverified'||snapshot.authorization.documentType!=='01'||snapshot.internalInvoiceNumber!==sale.invoiceNumber)throw new Error('Falta el vínculo histórico de la factura.');
 createInternalFiscalSnapshot(snapshot.authorization,snapshot.internalInvoiceNumber,snapshot.sequence,snapshot.businessDay);
 if(!isValidDateOnly(day)||day<snapshot.businessDay)throw new Error('Fecha de cargo inválida.');
 const existing=confirmedHistory.filter(a=>a.saleId===sale.id);
 if(existing.some(a=>a.invoiceNumber!==sale.invoiceNumber||a.type==='Anulación')||new Set(existing.map(a=>a.id)).size!==existing.length)throw new Error('Factura anulada o historial no conciliado.');
 let returned=0;for(const a of existing)returned+=cents(a.amount);
 if(returned>=cents(sale.total))throw new Error('La factura fue devuelta íntegramente o requiere conciliación.');
 if(!authorization.id.trim()||authorization.id===snapshot.authorization.id||authorization.issuerRtn.trim()!==snapshot.authorization.issuerRtn||!/^\d{3}-\d{3}-07$/.test(authorization.info.invoiceSeries.trim())||!authorization.info.cai.trim()||!/^\d{8}$/.test(authorization.info.authorizedRangeStart)||!/^\d{8}$/.test(authorization.info.authorizedRangeEnd))throw new Error('Se requiere una autorización independiente de nota de débito (07) del mismo emisor.');
 const error=validateFiscalAuthorization(authorization.info,Number(authorization.info.authorizedRangeStart),authorization.issuerRtn,day);
 if(error)throw new Error(error);
 const concept=charge.concept.trim(),supportReference=charge.supportReference.trim(),taxReviewReference=charge.taxReviewReference.trim();
 if(!concept||concept.length>500||!supportReference||supportReference.length>200||!taxReviewReference||taxReviewReference.length>200)throw new Error('Indica concepto, soporte del cargo y referencia de revisión tributaria.');
 if(![0,15,18].includes(charge.taxPercent))throw new Error('Tasa de ISV no admitida para la simulación.');
 const net=cents(charge.netAmount);
 if(net<=0||!Number.isSafeInteger(net*charge.taxPercent))throw new Error('Importe de cargo inválido.');
 const tax=Math.round(net*charge.taxPercent/100),total=net+tax;
 if(!Number.isSafeInteger(total))throw new Error('Importe de cargo inválido.');
 return Object.freeze({status:'internal-unverified',kind:'debit',sourceInvoice:sale.invoiceNumber,sourceSaleId:sale.id,sourceAuthorizationId:snapshot.authorization.id,noteAuthorizationId:authorization.id,concept,supportReference,taxReviewReference,date:day,taxPercent:charge.taxPercent,netAmount:net/100,taxAmount:tax/100,total:total/100});
}
