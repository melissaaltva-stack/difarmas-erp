import type {CartItem,Product} from '../domain/types';

/** User-safe validation failure before any order write is attempted. */
export class OrderSaveValidationError extends Error {}

/** Availability for a new draft or an existing reservation. A saved order
 * may reuse its own reserved units, never another order's reservation. */
export function orderAvailability(products:readonly Product[],items:readonly CartItem[],reserved:readonly CartItem[]=[]){
 const byProduct=new Map(products.map(product=>[product.id,product]));
 const reservedQty=new Map<number,number>(),requestedQty=new Map<number,number>();
 const baseQty=(item:CartItem)=>item.qty*(item.baseUnitsPerSale??1);
 for(const item of reserved)reservedQty.set(item.id,(reservedQty.get(item.id)??0)+baseQty(item));
 for(const item of items)requestedQty.set(item.id,(requestedQty.get(item.id)??0)+baseQty(item));
 return new Map([...requestedQty].map(([id,requested])=>{
  const product=byProduct.get(id),own=reservedQty.get(id)??0;
  const available=product?(product.archivedAt?own:Math.max(0,product.stock)+own):0;
  const issue=!product?'Producto no encontrado en inventario.':!Number.isFinite(requested)||!Number.isInteger(requested)||requested<=0?'Cantidad inválida.':requested>available?'Solicitas '+requested+'; disponibles '+available+'.':undefined;
  return [id,{available,requested,issue,name:product?.name??items.find(item=>item.id===id)?.name??'Producto'}] as const;
 }));
}
