import type { SaleRecord, SaleLine, SaleAdjustmentItem, SaleAdjustmentRecord, Receivable } from '../domain/types';
const cents=(n:number)=>Math.round((n+Number.EPSILON)*100);
const money=(n:number)=>Number.isFinite(n)&&n>=0&&Number.isSafeInteger(cents(n));
const prorate=(amount:number,q:number,total:number)=>Math.round(cents(amount)*q/total);
type Request=Pick<SaleAdjustmentItem,'productId'|'baseUnitsPerSale'|'unitPrice'|'unitCost'|'quantity'>;
type Result={error:string|null;lines:Array<{productId:number;netAmount:number;taxAmount:number}>;netAmount:number;taxAmount:number;amount:number;debtReduction:number;cashRefund:number;refundPending:number};
const invalid=(error:string):Result=>({error,lines:[],netAmount:0,taxAmount:0,amount:0,debtReduction:0,cashRefund:0,refundPending:0});
export function returnLineRequiresTaxReview(sale:SaleRecord,line:SaleLine):boolean{
 const tax=sale.taxTotal??0;
 if(!money(tax))return true;
 const lines=sale.items??[];
 const taxed=tax>0||lines.some(l=>(l.taxAmount??0)>0||(l.taxPercent??0)>0);
 if(!taxed)return false;
 return !lines.length||lines.some(l=>typeof l.taxAmount!=='number'||!money(l.taxAmount)||!money(l.revenue)||!money(l.lineTotal??NaN)||cents(l.lineTotal!)!==cents(l.revenue)+cents(l.taxAmount))
 ||lines.reduce((sum,l)=>sum+cents(l.taxAmount??0),0)!==cents(tax)
 ||lines.reduce((sum,l)=>sum+cents(l.lineTotal??0),0)!==cents(sale.total)
 ||typeof line.taxAmount!=='number';
}
export function prepareReturn(sale:SaleRecord,items:Request[],history:SaleAdjustmentRecord[]=[],receivable?:Receivable):Result{
 const lines:Result['lines']=[];const seen=new Set<number>();let net=0,tax=0;
 for(const item of items){
  const matches=(sale.items??[]).filter(l=>l.productId===item.productId&&(l.baseUnitsPerSale??1)===(item.baseUnitsPerSale??1));
  if(matches.length!==1||seen.has(item.productId))return invalid('La línea original no se puede identificar de forma inequívoca.');
  seen.add(item.productId);const line=matches[0];
  if(returnLineRequiresTaxReview(sale,line))return invalid('El desglose de ISV de la factura original no concilia.');
  if(!money(item.unitPrice)||!money(item.unitCost)||!money(line.unitPrice)||!money(line.unitCost)||Math.abs(item.unitPrice-line.unitPrice)>0.000001||Math.abs(item.unitCost-line.unitCost)>0.000001)return invalid('El precio o costo de devolución no coincide con la factura original.');
  if(!Number.isSafeInteger(item.quantity)||item.quantity<=0||!Number.isSafeInteger(line.qty)||line.qty<=0)return invalid('Cantidad de devolución inválida.');
  const prior=history.filter(a=>a.saleId===sale.id).flatMap(a=>a.items).filter(i=>i.productId===item.productId);
  if(prior.some(i=>(i.baseUnitsPerSale??1)!==(item.baseUnitsPerSale??1)))return invalid('El historial usa una presentación diferente.');
  const before=prior.reduce((sum,i)=>sum+i.quantity,0),after=before+item.quantity;
  if(!Number.isSafeInteger(before)||before<0||after>line.qty)return invalid('La devolución supera la cantidad facturada.');
  const lineNet=line.revenue??line.unitPrice*line.qty,lineTax=line.taxAmount??0;
  if(!money(lineNet)||!money(lineTax)||Math.abs(lineNet-line.unitPrice*line.qty)>0.011)return invalid('El importe neto de la factura no concilia.');
  if(lineTax>0&&prior.some(i=>typeof i.netAmount!=='number'||typeof i.taxAmount!=='number'))return invalid('Hay devoluciones gravadas históricas sin desglose; requieren conciliación manual.');
  const priorNet=prior.reduce((sum,i)=>sum+cents(i.netAmount??i.quantity*i.unitPrice),0),priorTax=prior.reduce((sum,i)=>sum+cents(i.taxAmount??0),0);
  if(priorNet!==prorate(lineNet,before,line.qty)||priorTax!==prorate(lineTax,before,line.qty))return invalid('Los importes devueltos anteriormente no concilian.');
  const n=prorate(lineNet,after,line.qty)-priorNet,t=prorate(lineTax,after,line.qty)-priorTax;
  if(n<0||t<0)return invalid('Importe de devolución inválido.');
  lines.push({productId:item.productId,netAmount:n/100,taxAmount:t/100});net+=n;tax+=t;
 }
 if(!Number.isSafeInteger(net+tax)||net+tax<=0)return invalid('Importe de devolución inválido.');
 const gross=net+tax;let debtReduction=0,cashRefund=0,refundPending=0;
 if(sale.payment==='Crédito'){
  if(!receivable||receivable.saleId!==sale.id||!money(receivable.total)||!money(receivable.paid)||receivable.paid>receivable.total||(receivable.creditNotes??0)!==0||(receivable.debitNotes??0)!==0)return invalid('La cuenta por cobrar requiere conciliación manual antes de devolver.');
  debtReduction=Math.min(gross,cents(receivable.total)-cents(receivable.paid));refundPending=gross-debtReduction;
 }else if(sale.payment==='Efectivo'&&!receivable){cashRefund=gross;}
 else if((sale.payment==='Transferencia'||(sale.payment==='Mixto'&&sale.payments?.length)||sale.payments?.some(p=>p.kind==='other'))&&!receivable){refundPending=gross;}
 else if(sale.payments?.length===1&&sale.payments[0].kind==='cash'&&!receivable){cashRefund=gross;}
 else return invalid('El método de pago requiere conciliación manual.');
 return {error:null,lines,netAmount:net/100,taxAmount:tax/100,amount:gross/100,debtReduction:debtReduction/100,cashRefund:cashRefund/100,refundPending:refundPending/100};
}
export function checkReturnLines(sale:SaleRecord,items:Request[],history:SaleAdjustmentRecord[]=[],receivable?:Receivable):string|null{return prepareReturn(sale,items,history,receivable).error;}
export function matchesPreparedReturn(record:SaleAdjustmentRecord,prepared:Result):boolean{
 return !prepared.error&&record.amount===prepared.amount&&record.netAmount===prepared.netAmount&&record.taxAmount===prepared.taxAmount&&record.debtReduction===prepared.debtReduction&&record.cashRefund===prepared.cashRefund&&record.refundPending===prepared.refundPending&&record.items.every(i=>{const p=prepared.lines.find(l=>l.productId===i.productId);return p&&i.netAmount===p.netAmount&&i.taxAmount===p.taxAmount;});
}
