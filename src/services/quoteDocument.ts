import type {QuoteLine,QuoteRecord,ErpSettings,Product,Customer} from '../domain/types';
import {layoutFor,businessValues,printDate,type LayoutData} from './printLayout';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const lineDiscountAmount=(line:QuoteLine)=>line.qty*line.price*Math.max(0,Math.min(100,Number(line.discountPercent)||0))/100;
export const discountedLineTotal=(line:QuoteLine)=>Math.max(0,line.qty*line.price-lineDiscountAmount(line));
export const quoteFinancials=(lines:QuoteLine[],overallDiscount:number,products:Product[],defaultTaxRate:number)=>{
 const subtotal=lines.reduce((sum,line)=>sum+line.qty*line.price,0);
 const lineDiscountTotal=lines.reduce((sum,line)=>sum+lineDiscountAmount(line),0);
 const netSubtotal=Math.max(0,subtotal-lineDiscountTotal);
 const quoteDiscount=Math.min(netSubtotal,Math.max(0,Number(overallDiscount)||0));
 let taxTotal=0,additionalTax=0;
 for(const line of lines){
  const product=products.find(item=>item.id===line.id);
  if(!product?.taxEnabled)continue;
  const lineNet=discountedLineTotal(line);
  const allocatedDiscount=netSubtotal>0?quoteDiscount*(lineNet/netSubtotal):0;
  const taxableBase=Math.max(0,lineNet-allocatedDiscount);
  const rate=Math.max(0,Number(product.taxRate??defaultTaxRate));
  const tax=product.priceIncludesTax?taxableBase*rate/(100+rate):taxableBase*rate/100;
  taxTotal+=tax;
  if(!product.priceIncludesTax)additionalTax+=tax;
 }
 return {subtotal,lineDiscountTotal,quoteDiscount,discountTotal:lineDiscountTotal+quoteDiscount,taxTotal,total:Math.max(0,netSubtotal-quoteDiscount+additionalTax)};
};
export const quoteLineTotal=(line:QuoteLine,products:Product[],defaultTaxRate:number)=>{const base=discountedLineTotal(line);const product=products.find(item=>item.id===line.id);if(!product?.taxEnabled||product.priceIncludesTax)return base;const rate=Math.max(0,Number(product.taxRate??defaultTaxRate));return base*(1+rate/100);};

export const quoteDocumentData=(quote:QuoteRecord,settings:ErpSettings,products:Product[],customers:Customer[]):LayoutData=>{
 const defaultTaxRate=settings.billingInfo?.isvRate??15;
 const finance=quoteFinancials(quote.lines,quote.discount,products,defaultTaxRate);
 const clientData=customers.find(customer=>customer.name===quote.client);
 const ticket=layoutFor(settings,'quote').paper==='ticket';
 const rows=quote.lines.map(line=>{
  const product=products.find(item=>item.id===line.id);
  return {
   name:line.name,qty:String(line.qty),code:line.code,unit:product?.baseUnitName??'Unidad',lab:line.laboratory??product?.laboratory??'',
   price:money(line.price),discount:(line.discountPercent??0)+'%',
   tax:(product?.taxEnabled?product.taxRate??defaultTaxRate:0)+'%',
   total:money(ticket?quoteLineTotal(line,products,defaultTaxRate):discountedLineTotal(line)),
  };
 });
 return {
  title:'Cotización '+quote.number,fiscal:false,logo:settings.logoDataUrl,rows,
  values:{
   ...businessValues(settings),legend:'',number:quote.number,date:printDate(quote.date),customer:quote.client,
   customerRtn:clientData?.rtn??'',customerAddress:clientData?.address??'',customerPhone:clientData?.phone??'',
   seller:quote.seller??'General',due:printDate(quote.valid),payment:quote.payment??'Efectivo',
   subtotal:money(finance.subtotal),discount:money(finance.discountTotal),tax:money(finance.taxTotal),
   total:money(finance.total),notes:quote.notes,
  },
 };
};
