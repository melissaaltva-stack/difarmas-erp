import {isValidDateOnly} from '../utils/dates';
import type { Product, PurchaseItem, PurchaseLogisticsRecord, ProcurementLine, ProcurementOffer, ProcurementDetails } from '../domain/types';

const text=(value:string)=>value.trim();
export const procurementNumber=(prefix:'SC'|'OC')=>prefix+'-'+new Date().toISOString().slice(0,10).replace(/-/g,'')+'-'+crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase();
export const newProcurement=():PurchaseLogisticsRecord=>({
 id:crypto.randomUUID(),supplier:'',createdAt:new Date().toISOString(),expectedDate:'',carrier:'',trackingNumber:'',status:'Solicitada',items:[],paymentMethod:'Efectivo',dueDate:'',invoiceNumber:'',invoiceDate:'',notes:'',total:0,paymentTerms:'Contado - Efectivo',incident:'',
 procurement:{kind:'solicitud',requestNumber:procurementNumber('SC'),lines:[],offers:[]},
});
export function procurementLine(product?:Product):ProcurementLine{
 return {id:crypto.randomUUID(),productId:product?.id,name:product?.name??'',strength:'',presentation:product?.presentation??'',laboratory:product?.laboratory??'',quantity:1,unit:product?.baseUnitName||'Unidad',estimatedCost:product?.cost??null,notes:''};
}
export function lineDescription(line:ProcurementLine){return [line.name,line.strength,line.presentation,line.laboratory].filter(Boolean).join(' · ');}
export function validateProcurementDetails(details:ProcurementDetails):string{
 if(!details.requestNumber||!details.lines.length)return 'Agrega al menos un producto.';
 if(new Set(details.lines.map(l=>l.id)).size!==details.lines.length)return 'Hay líneas duplicadas.';
 const linked=details.lines.filter(l=>l.productId!==undefined);
 if(new Set(linked.map(l=>l.productId)).size!==linked.length)return 'No repitas un producto del catálogo en la misma solicitud.';
 if(details.lines.some(l=>!text(l.name)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>1000000||!text(l.unit)||(l.estimatedCost!==null&&(!Number.isFinite(l.estimatedCost)||l.estimatedCost<0))))return 'Revisa nombres, cantidades, unidades y costos.';
 if(new Set(details.offers.map(o=>o.id)).size!==details.offers.length||new Set(details.offers.map(o=>o.supplierId)).size!==details.offers.length)return 'Solo una oferta por proveedor.';
 for(const offer of details.offers){
  if(!text(offer.supplier)||!Number.isSafeInteger(offer.supplierId)||new Set(offer.lines.map(l=>l.lineId)).size!==offer.lines.length||offer.lines.some(l=>!details.lines.some(row=>row.id===l.lineId)||(l.unitCost!==null&&(!Number.isFinite(l.unitCost)||l.unitCost<0))||!Number.isSafeInteger(l.availableQty)||l.availableQty<0||l.availableQty>1000000||typeof l.quoted!=='boolean'))return 'Revisa los datos de las cotizaciones.';
 }
 return '';
}
export function offerComplete(details:ProcurementDetails,offer:ProcurementOffer){
 return details.lines.length>0&&details.lines.every(line=>{const quoted=offer.lines.find(l=>l.lineId===line.id);return quoted?.quoted===true&&quoted.unitCost!==null&&Number.isFinite(quoted.unitCost)&&quoted.unitCost>=0&&quoted.availableQty>=line.quantity;});
}
export function offerTotal(details:ProcurementDetails,offer:ProcurementOffer):number|null{
 if(!offerComplete(details,offer))return null;
 return Number(details.lines.reduce((sum,line)=>sum+line.quantity*offer.lines.find(l=>l.lineId===line.id)!.unitCost!,0).toFixed(2));
}
export function procurementItems(details:ProcurementDetails,products:Product[]):PurchaseItem[]{
 if(details.kind!=='orden')return [];
 const offer=details.offers.find(o=>o.id===details.selectedOfferId);
 if(!offer||!offerComplete(details,offer))throw Error('Selecciona una oferta completa.');
 return details.lines.flatMap(line=>{
  if(line.productId===undefined)return [];
  const product=products.find(p=>p.id===line.productId&&!p.archivedAt&&p.itemType!=='Servicio');
  if(!product)throw Error('Vincula los productos con registros activos de inventario.');
  if((product.baseUnitName||'Unidad')!==line.unit)throw Error('La unidad del producto cambió. Revisa la vinculación.');
  // Minimal commercial snapshot, never copy embedded photos, promotions or history.
  const quoted=offer.lines.find(l=>l.lineId===line.id)!;
  return [{id:product.id,name:product.name,code:product.code,category:product.category,laboratory:product.laboratory,presentation:product.presentation,cost:product.cost,retail:product.retail,wholesale:product.wholesale,stock:product.stock,minStock:product.minStock,lot:'',expiry:'',supplier:offer.supplier,purchaseLineId:line.id,qty:line.quantity,unitCost:quoted.unitCost!,purchaseUnit:line.unit,baseUnitsPerPurchase:1,purchaseTaxRate:product.taxEnabled?Number(product.taxRate??15):0}];
 });
}
export function convertProcurement(record:PurchaseLogisticsRecord,offerId:string,products:Product[]):PurchaseLogisticsRecord{
 const details=record.procurement;
 if(!details||details.kind!=='solicitud'||record.status==='Cancelada')throw Error('La solicitud no está disponible.');
 const offer=details.offers.find(o=>o.id===offerId);
 if(!offer||!offerComplete(details,offer))throw Error('La oferta debe cubrir todas las cantidades solicitadas.');
 const next:ProcurementDetails={...details,kind:'orden',orderNumber:procurementNumber('OC'),selectedOfferId:offerId};
 return {...record,procurement:next,supplier:offer.supplier,status:'Confirmada',items:procurementItems(next,products),total:offerTotal(next,offer)!};
}
export function remainingProcurementItems(record:PurchaseLogisticsRecord):PurchaseItem[]{
 const received=new Map<string,number>();
 const key=(item:PurchaseItem)=>item.purchaseLineId??String(item.id);
 for(const item of record.receivedItems??[])received.set(key(item),(received.get(key(item))??0)+item.qty);
 return record.items.flatMap(item=>{const qty=item.qty-(received.get(key(item))??0);return qty>0?[{...item,qty}]:[];});
}
export function canReceiveProcurement(record:PurchaseLogisticsRecord,products:Product[]):boolean{
 const p=record.procurement;
 return Boolean(p?.kind==='orden'&&['Confirmada','Recepción parcial','En tránsito','Incidencia'].includes(record.status)&&p.lines.length===record.items.length&&p.lines.every(l=>l.productId!==undefined&&products.some(pr=>pr.id===l.productId&&!pr.archivedAt&&pr.itemType!=='Servicio'))&&record.invoiceNumber.trim()&&isValidDateOnly(record.invoiceDate)&&(record.paymentMethod!=='Crédito'||isValidDateOnly(record.dueDate))&&Number.isFinite(record.total)&&record.total>=0&&remainingProcurementItems(record).length);
}
export function validateProcurementChange(previous:PurchaseLogisticsRecord|undefined,next:PurchaseLogisticsRecord,products:Product[]):string{
 if(!next.procurement)return 'Registro de orden inválido.';
 const issue=validateProcurementDetails(next.procurement);if(issue)return issue;
 if(previous&&(!previous.procurement||previous.status==='Recibida'||previous.status==='Cancelada'||(previous.receivedItems??[]).length||previous.purchaseRegistered))return 'No se puede editar una orden con recepción registrada o cancelada.';
 if(next.receivedItems?.length||next.purchaseId!==undefined||next.purchaseRegistered||next.receivedAt)return 'La recepción debe confirmarse por separado.';
 if(previous&&(previous.id!==next.id||previous.createdAt!==next.createdAt||previous.procurement?.requestNumber!==next.procurement.requestNumber))return 'No se puede cambiar el identificador de la solicitud.';
 if(next.status==='Cancelada'&&previous){return JSON.stringify({...previous,status:'Cancelada'})===JSON.stringify(next)?'':'No modifiques la orden al cancelarla.';}
 if(next.procurement.kind==='solicitud'){
  if(previous?.procurement?.kind==='orden'||next.items.length||!['Solicitada','Cancelada'].includes(next.status)||next.invoiceNumber||next.supplier||next.total!==0)return 'La solicitud no puede registrar una compra.';
 }else{
  if(!next.procurement.orderNumber||!['Confirmada','Cancelada'].includes(next.status))return 'Estado de orden inválido.';
  if(previous?.procurement?.kind==='orden'&&(previous.procurement.orderNumber!==next.procurement.orderNumber||previous.procurement.selectedOfferId!==next.procurement.selectedOfferId))return 'No se puede cambiar la oferta seleccionada.';
  const offer=next.procurement.offers.find(o=>o.id===next.procurement!.selectedOfferId);
  if(!offer||!offerComplete(next.procurement,offer)||offer.supplier!==next.supplier)return 'Oferta seleccionada inválida.';
  try{const expected=procurementItems(next.procurement,products);if(expected.length!==next.items.length||expected.some((item,i)=>{const actual=next.items[i];return actual.id!==item.id||actual.purchaseLineId!==item.purchaseLineId||actual.qty!==item.qty||actual.unitCost!==item.unitCost||actual.baseUnitsPerPurchase!==1;}))return 'Las líneas de la orden no coinciden con la oferta.';}catch(e){return e instanceof Error?e.message:'Productos inválidos.';}
  if(!Number.isFinite(next.total)||next.total<0)return 'Total inválido.';
  if(next.invoiceDate&&!isValidDateOnly(next.invoiceDate)||next.dueDate&&!isValidDateOnly(next.dueDate))return 'Revisa las fechas de la factura.';
  if(previous?.procurement?.kind==='orden'&&(JSON.stringify(previous.procurement.offers)!==JSON.stringify(next.procurement.offers)||JSON.stringify(previous.procurement.lines.map(({productId,...line})=>line))!==JSON.stringify(next.procurement.lines.map(({productId,...line})=>line))))return 'No se pueden cambiar los productos, cantidades ni ofertas de una orden confirmada.';
 }
 return '';
}

/** Move a planned purchase cart into a quotation, expressed in base units.
 * No invoice or stock movement is created. */
export function procurementFromCart(cart:PurchaseItem[],products:Product[]):PurchaseLogisticsRecord{
 const request=newProcurement(),lines=new Map<number,ProcurementLine>();
 for(const item of cart){
  const product=products.find(p=>p.id===item.id&&!p.archivedAt&&p.itemType!=='Servicio');
  const units=item.baseUnitsPerPurchase??1,quantity=item.qty*units;
  if(!product||!Number.isSafeInteger(units)||units<=0||!Number.isSafeInteger(quantity)||quantity<=0)throw Error('Revisa las unidades de los productos del carrito.');
  const existing=lines.get(item.id);
  if(existing)existing.quantity+=quantity;
  else lines.set(item.id,{...procurementLine(product),quantity});
 }
 const next={...request,procurement:{...request.procurement!,lines:[...lines.values()]}};
 const issue=validateProcurementDetails(next.procurement);if(issue)throw Error(issue);
 return next;
}
