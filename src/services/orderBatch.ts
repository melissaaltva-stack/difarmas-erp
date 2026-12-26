import {catalogPriceForLevel,isAdditionalPriceLevel,normalizePriceLevel} from './customerSelections';
import type {CartItem,OrderRecord,Product} from '../domain/types';

const norm=(s?:string)=>String(s??'').trim().toLocaleLowerCase('es-HN');
export const orderCustomerIdentity=(customer?:string,rtn?:string)=>JSON.stringify([norm(customer)==='consumidor final'?'':norm(customer),norm(rtn)]);
export type BatchLineAdjustment={unit:string;discountPercent:number;taxPercent:number};
export type OrderBatch={ids:number[];numbers:string[];customer:string;rtn:string;cart:CartItem[];adjustments:Record<number,BatchLineAdjustment>;priceList:string;total:number};
type BatchResult={ok:true;batch:OrderBatch}|{ok:false;error:string};
const fail=(error:string):BatchResult=>({ok:false,error});
const close=(a:number,b:number,tolerance=0.000001)=>Math.abs(a-b)<=tolerance;

export function prepareOrderBatch(selected:readonly OrderRecord[],products:readonly Product[]):BatchResult{
 if(selected.length<2)return fail('Selecciona al menos dos pedidos pendientes.');
 if(new Set(selected.map(o=>o.id)).size!==selected.length||selected.some(o=>o.status!=='Pendiente'||o.invoiceId!==undefined||!o.items.length))return fail('Solo se pueden unificar pedidos pendientes, sin factura asociada.');
 const orders=[...selected].sort((a,b)=>a.id-b.id);
 const first=orders[0],identity=orderCustomerIdentity(first.customer,first.customerRtn);
 if(orders.some(o=>orderCustomerIdentity(o.customer,o.customerRtn)!==identity))return fail('Selecciona pedidos del mismo cliente y RTN.');
 const declaredLevels=orders.map(order=>order.printDetails?.priceList??'');
 const additionalLevel=declaredLevels.find(level=>level&&isAdditionalPriceLevel(level));
 if(additionalLevel&&declaredLevels.some(level=>!level||normalizePriceLevel(level)!==normalizePriceLevel(additionalLevel)))return fail('Los pedidos tienen niveles de precio diferentes. Factúralos por separado.');
 const catalog=new Map(products.map(p=>[p.id,p]));
 type Group={item:CartItem;product:Product;qty:number;mult:number;unit:string;netPrice:number;tax:number;retail:number;wholesale:number};
 const groups=new Map<number,Group>();
 for(const o of orders){
  let orderTotal=0;
  for(const item of o.items){
   const p=catalog.get(item.id),mult=item.baseUnitsPerSale??1,unit=item.saleUnit||item.baseUnitName||item.presentation||'Unidad';
   if(!p||p.archivedAt||!Number.isSafeInteger(item.qty)||item.qty<1||!Number.isSafeInteger(mult)||mult<1||!Number.isFinite(item.price)||item.price<0||!Number.isFinite(p.cost)||p.cost<0)return fail('Revisa los productos, presentaciones y costos del pedido '+o.number+'.');
   if(p.priceIncludesTax===true)return fail('El precio con ISV incluido de '+p.name+' requiere revisión antes de facturar.');
   const tax=item.taxEnabled?Number(item.taxRate??15):0,currentTax=p.taxEnabled?Number(p.taxRate??15):0;
   if(![0,15,18].includes(tax)||tax!==currentTax)return fail('El ISV de '+p.name+' cambió. Revisa los pedidos antes de unificar.');
   const netPrice=item.price/(item.priceIncludesTax?1+tax/100:1);
   const options=(p.unitPresentations??[]).filter(opt=>opt.name===unit&&opt.unitsPerPresentation===mult);
   if(mult>1&&(!p.unitInventoryEnabled||options.length!==1))return fail('Presentación no disponible: '+p.name+'.');
   const retail=mult===1?p.retail:options[0].retailPrice,wholesale=mult===1?p.wholesale:options[0].wholesalePrice;
   const existing=groups.get(item.id);
   if(existing&&(!close(existing.netPrice,netPrice)||existing.mult!==mult||existing.unit!==unit||existing.tax!==tax))return fail('El producto '+p.name+' tiene precios o presentaciones distintos. Factura esos pedidos por separado o corrige sus condiciones.');
   if(existing){existing.qty+=item.qty;if(!Number.isSafeInteger(existing.qty*mult))return fail('Cantidad fuera del rango permitido.');}
   else groups.set(item.id,{item,product:p,qty:item.qty,mult,unit,netPrice,tax,retail,wholesale});
   orderTotal+=netPrice*item.qty*(1+tax/100);
  }
  if(!Number.isFinite(o.total)||!close(orderTotal,o.total,0.011))return fail('El total registrado de '+o.number+' no coincide con sus líneas. Revisa el pedido.');
 }
 const valid=(g:Group,p:number)=>Number.isFinite(p)&&p>0&&g.netPrice<=p+0.000001;
 const list=[...groups.values()];
 const wholesale=list.every(g=>valid(g,g.wholesale))&&list.every(g=>close(g.netPrice,g.wholesale));
 const selectedPrice=(g:Group)=>additionalLevel?catalogPriceForLevel(g.product,additionalLevel,g.mult,g.unit)??NaN:wholesale?g.wholesale:g.retail;
 if(!list.every(g=>valid(g,selectedPrice(g))))return fail('Algún precio acordado supera el precio vigente de la lista. Revisa las condiciones antes de facturar.');
 const cart:CartItem[]=[],adjustments:Record<number,BatchLineAdjustment>={};
 for(const g of list){
  const price=selectedPrice(g),discountPercent=Math.max(0,Math.min(100,(1-g.netPrice/price)*100));
  const {originalUnitPrice,effectiveDiscountPercent,...clean}=g.item;
  cart.push({...clean,...g.product,qty:g.qty,price,cost:g.product.cost*g.mult,baseUnitsPerSale:g.mult,saleUnit:g.unit,priceIncludesTax:false,promotionApplied:false,cartLineId:'batch:'+g.product.id});
  adjustments[g.product.id]={unit:g.unit,taxPercent:g.tax,discountPercent};
 }
 return {ok:true,batch:{ids:orders.map(o=>o.id),numbers:orders.map(o=>o.number),customer:first.customer??'',rtn:first.customerRtn??'',cart,adjustments,priceList:additionalLevel??(wholesale?'Precio de venta mayoreo':'Precio de venta 1'),total:orders.reduce((sum,o)=>sum+o.total,0)}};
}
