import type {CartItem,Product} from '../domain/types';
export type MobilePriceList='Precio de venta 1'|'Precio de venta mayoreo';
export type MobileLine={productId:number;unitId:string;qty:number};
export function mobileOptions(p:Product,list:MobilePriceList){
 const wholesale=list==='Precio de venta mayoreo';
 return [{id:'base',name:p.baseUnitName||p.presentation||'Unidad',units:1,price:wholesale?p.wholesale:p.retail},...(p.unitInventoryEnabled?(p.unitPresentations??[]).filter(u=>Number.isSafeInteger(u.unitsPerPresentation)&&u.unitsPerPresentation>1).map(u=>({id:u.id,name:u.name,units:u.unitsPerPresentation,price:wholesale?u.wholesalePrice:u.retailPrice})):[])];
}
export function mobileOrderItems(products:Product[],lines:MobileLine[],list:MobilePriceList){
 const byId=new Map(products.map(p=>[p.id,p])),quantities=new Map<number,number>(),seen=new Set<string>();
 const items:CartItem[]=[],errors:string[]=[];
 for(const line of lines){
  const key=line.productId+':'+line.unitId,p=byId.get(line.productId);
  if(seen.has(key)||!p||p.archivedAt||p.itemType==='Servicio'||!Number.isSafeInteger(line.qty)||line.qty<=0){errors.push('Producto o cantidad no disponible.');continue;}
  seen.add(key);
  const option=mobileOptions(p,list).find(o=>o.id===line.unitId);
  if(!option||!Number.isFinite(option.price)||option.price<=0){errors.push(p.name+': precio o presentación no disponible.');continue;}
  const qty=line.qty*option.units;
  if(!Number.isSafeInteger(qty)){errors.push(p.name+': cantidad inválida.');continue;}
  quantities.set(p.id,(quantities.get(p.id)??0)+qty);
  items.push({...p,qty:line.qty,price:option.price,saleUnit:option.name,baseUnitsPerSale:option.units,cartLineId:key});
 }
 for(const [id,qty] of quantities){const p=byId.get(id)!;if(!Number.isFinite(p.stock)||p.stock<qty)errors.push(p.name+': existencia insuficiente ('+p.stock+' disponibles).');}
 return {items,errors};
}
