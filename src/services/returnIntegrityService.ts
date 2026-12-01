import type { SaleRecord, SaleLine, SaleAdjustmentItem } from '../domain/types';

// Adjustments currently record net prices and do not carry an ISV credit.
// Fail closed on taxable or ambiguous lines until gross refunds are implemented.
export function returnLineRequiresTaxReview(sale:SaleRecord,line:SaleLine):boolean{
 if((line.taxAmount??0)>0||(line.taxPercent??0)>0)return true;
 if((sale.taxTotal??0)>0){
  const lines=sale.items??[];
  if(!lines.length||lines.some(l=>typeof l.taxAmount!=='number'||!Number.isFinite(l.taxAmount)||l.taxAmount<0))return true;
  if(Math.abs(lines.reduce((sum,l)=>sum+(l.taxAmount??0),0)-(sale.taxTotal??0))>0.011)return true;
 }
 return false;
}
type ReturnLine=Pick<SaleAdjustmentItem,'productId'|'baseUnitsPerSale'|'unitPrice'|'unitCost'>;
export function checkReturnLines(sale:SaleRecord,items:ReturnLine[]):string|null{
 for(const item of items){
  const matches=(sale.items??[]).filter(l=>l.productId===item.productId&&(l.baseUnitsPerSale??1)===(item.baseUnitsPerSale??1));
  if(matches.length!==1)return 'La línea original no se puede identificar de forma inequívoca.';
  const line=matches[0];
  if(returnLineRequiresTaxReview(sale,line))return 'Esta devolución incluye ISV sin conciliación de reembolso. No se registrará hasta completar el cálculo fiscal.';
  if(!Number.isFinite(item.unitPrice)||!Number.isFinite(item.unitCost)||!Number.isFinite(line.unitPrice)||!Number.isFinite(line.unitCost)||Math.abs(item.unitPrice-line.unitPrice)>0.000001||Math.abs(item.unitCost-line.unitCost)>0.000001)return 'El precio o costo de devolución no coincide con la factura original.';
 }
 return null;
}
