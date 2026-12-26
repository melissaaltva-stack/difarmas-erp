import type {Customer,SaleRecord} from '../domain/types.js';
import {billingCustomer} from './invoiceMail';

export function normalizeWhatsAppPhone(raw:string):string{
 const value=raw.trim();
 // Deliberately reject extensions, multiple numbers and arbitrary URL characters.
 if(!/^\+?[\d\s()-]+$/.test(value))return '';
 const digits=value.replace(/\D/g,'');
 if(!value.startsWith('+')&&/^[2-9]\d{7}$/.test(digits))return '504'+digits;
 if(digits.startsWith('504'))return /^504[2-9]\d{7}$/.test(digits)?digits:'';
 return value.startsWith('+')&&/^[1-9]\d{7,14}$/.test(digits)?digits:'';
}
type Recipient={phone:string;source:'factura'|'cliente'|null};
export function invoiceWhatsAppRecipient(sale:SaleRecord,customers:Customer[]):Recipient{
 const recorded=sale.customerPhone?.trim()||sale.posReceipt?.customerPhone?.trim();
 if(recorded){
  const phone=normalizeWhatsAppPhone(recorded);
  return {phone,source:phone?'factura':null};
 }
 const phone=normalizeWhatsAppPhone(billingCustomer(sale,customers)?.phone??'');
 return {phone,source:phone?'cliente':null};
}
// No name, invoice number, amounts, health information or document URL in the external link.
export const invoiceWhatsAppMessage='Hola, le compartimos una copia de su factura. Gracias por su compra.';
export function invoiceWhatsAppUrl(phone:string){
 const number=normalizeWhatsAppPhone(phone);
 return number?'https://wa.me/'+number+'?text='+encodeURIComponent(invoiceWhatsAppMessage):'';
}
