import type {CartItem,Product} from '../domain/types';

type Rate=0|15|18;
export type PosTax={rate:Rate;error?:string};

// Catalog-specific tax rules. Do not infer tax for legacy items and do not
// reinterpret prices explicitly marked tax-inclusive (same policy as standard).
export function resolvePosTax(product:Pick<Product,'taxEnabled'|'taxRate'|'priceIncludesTax'|'name'>|undefined):PosTax{
 if(!product)return {rate:0,error:'Producto no disponible en el catálogo.'};
 if(product.priceIncludesTax===true)return {rate:0,error:product.name+': el precio contiene ISV y requiere revisión antes de facturar.'};
 if(product.taxEnabled!==true)return {rate:0};
 if(product.taxRate!==15&&product.taxRate!==18)return {rate:0,error:product.name+': configura una tasa válida de ISV (15% o 18%).'};
 return {rate:product.taxRate};
}
const cents=(n:number)=>Math.round((n+1e-10)*100);

// Round the discount and the ISV individually to cents. The net, tax,
// payment, receipt and return totals then reconcile even across many lines.
// The SQL validator implements this same versioned arithmetic.
export function posLineAmounts(basePrice:number,quantity:number,discountPercent:number,rate:Rate){
 const subtotalCents=cents(basePrice*quantity);
 const discountCents=Math.min(subtotalCents,cents(basePrice*quantity*discountPercent/100));
 const netCents=subtotalCents-discountCents;
 const taxCents=cents(netCents/100*rate/100);
 return {subtotal:subtotalCents/100,discountAmount:discountCents/100,netTotal:netCents/100,taxAmount:taxCents/100,lineTotal:(netCents+taxCents)/100,taxPercent:rate,unitPrice:quantity?netCents/100/quantity:0};
}
export function summarizePosPricing(items:readonly CartItem[]){
 const lines=items.map(item=>{
  const tax=resolvePosTax(item);
  if(tax.error)throw new Error(tax.error);
  return posLineAmounts(item.originalUnitPrice??item.price,item.qty,item.effectiveDiscountPercent??0,tax.rate);
 });
 const sum=(key:'subtotal'|'discountAmount'|'netTotal'|'taxAmount'|'lineTotal')=>lines.reduce((total,line)=>total+cents(line[key]),0)/100;
 return {lines,subtotal:sum('subtotal'),discountTotal:sum('discountAmount'),netTotal:sum('netTotal'),taxTotal:sum('taxAmount'),total:sum('lineTotal'),isv15:lines.filter(l=>l.taxPercent===15).reduce((s,l)=>s+cents(l.taxAmount),0)/100,isv18:lines.filter(l=>l.taxPercent===18).reduce((s,l)=>s+cents(l.taxAmount),0)/100};
}
export function catalogPosTaxes(cart:readonly CartItem[],products:readonly Product[]){
 const wanted=new Set(cart.map(item=>item.id)),byId=new Map<number,PosTax>();
 if(wanted.size)for(const product of products){
  if(wanted.delete(product.id))byId.set(product.id,resolvePosTax(product));
  if(!wanted.size)break;
 }
 return cart.map(item=>byId.get(item.id)??resolvePosTax(undefined));
}
