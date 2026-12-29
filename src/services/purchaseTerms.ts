import {isValidDateOnly,localDateKey} from '../utils/dates';
export const supplierPaymentTermsOptions = ['Contado', ...[7,15,30,45,60].map(days=>'Crédito a '+days+' días')];
const purchaseTermsOptions = ['Contado - Efectivo','Contado - Transferencia', ...supplierPaymentTermsOptions.slice(1)];
export function supplierPaymentTerm(value?:string):string {
  const normalized=normalizePurchaseTerms(value);
  return normalized.startsWith('Crédito')?normalized:'Contado';
}
export function normalizePurchaseTerms(value?:string):string {
  const text=(value??'').trim();
  if(/transferencia/i.test(text))return purchaseTermsOptions[1];
  const days=text.match(/^(?:cr[eé]dito(?:\s+a)?\s*)?(7|15|30|45|60)\s*d[ií]as?$/i)?.[1];
  if(days)return 'Crédito a '+days+' días';
  if(/^cr[eé]dito$/i.test(text))return 'Crédito a 30 días';
  return purchaseTermsOptions[0];
}
export function purchasePaymentMethod(value:string):'Efectivo'|'Transferencia'|'Crédito' {
  return value.includes('Transferencia')?'Transferencia':value.startsWith('Crédito')?'Crédito':'Efectivo';
}
export function purchaseDueDate(terms:string,invoiceDate:string):string {
  if(purchasePaymentMethod(terms)!=='Crédito'||!isValidDateOnly(invoiceDate))return '';
  const days=Number(normalizePurchaseTerms(terms).match(/(7|15|30|45|60)\s*días?/i)?.[1]??30);
  const date=new Date(invoiceDate+'T12:00:00');
  date.setDate(date.getDate()+days);
  return localDateKey(date);
}
