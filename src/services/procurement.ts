import {isValidDateOnly} from '../utils/dates';
import type { Product, PurchaseItem, PurchaseLogisticsRecord, ProcurementLine, ProcurementOffer, ProcurementDetails, Supplier } from '../domain/types';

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
 if(details.lines.some(l=>!text(l.name)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>1000000||!text(l.unit)||(l.purchaseTaxRate!==undefined&&![0,15,18].includes(l.purchaseTaxRate))||(l.estimatedCost!==null&&(!Number.isFinite(l.estimatedCost)||l.estimatedCost<0))))return 'Revisa nombres, cantidades, unidades y costos.';
 if(new Set(details.offers.map(o=>o.id)).size!==details.offers.length||new Set(details.offers.map(o=>o.supplierId)).size!==details.offers.length)return 'Solo una oferta por proveedor.';
 for(const offer of details.offers){
  if(!text(offer.supplier)||!Number.isSafeInteger(offer.supplierId)||(offer.expectedDate&&!isValidDateOnly(offer.expectedDate))||(offer.paymentMethod!==undefined&&!['Efectivo','Transferencia','Crédito'].includes(offer.paymentMethod))||new Set(offer.lines.map(l=>l.lineId)).size!==offer.lines.length||offer.lines.some(l=>!details.lines.some(row=>row.id===l.lineId)||(l.unitCost!==null&&(!Number.isFinite(l.unitCost)||l.unitCost<0))||!Number.isSafeInteger(l.availableQty)||l.availableQty<0||l.availableQty>1000000||typeof l.quoted!=='boolean'||(l.expiry&&!isValidDateOnly(l.expiry))))return 'Revisa los datos de las cotizaciones.';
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
  return [{id:product.id,name:product.name,code:product.code,category:product.category,laboratory:product.laboratory,presentation:product.presentation,cost:product.cost,retail:product.retail,wholesale:product.wholesale,stock:product.stock,minStock:product.minStock,lot:'',expiry:'',supplier:offer.supplier,purchaseLineId:line.id,qty:line.quantity,unitCost:quoted.unitCost!,purchaseUnit:line.unit,baseUnitsPerPurchase:1,purchaseTaxRate:line.purchaseTaxRate??(product.taxEnabled?Number(product.taxRate??15):0)}];
 });
}
export function convertProcurement(record:PurchaseLogisticsRecord,offerId:string,products:Product[]):PurchaseLogisticsRecord{
 const details=record.procurement;
 if(!details||details.kind!=='solicitud'||record.status==='Cancelada'||details.generatedOrderIds?.length)throw Error('La solicitud no está disponible.');
 const offer=details.offers.find(o=>o.id===offerId);
 if(!offer||!offerComplete(details,offer))throw Error('La oferta debe cubrir todas las cantidades solicitadas.');
 const next:ProcurementDetails={...details,kind:'orden',orderNumber:procurementNumber('OC'),selectedOfferId:offerId};
 const tax=details.lines.reduce((sum,l)=>sum+l.quantity*(offer.lines.find(q=>q.lineId===l.id)?.unitCost??0)*(l.purchaseTaxRate??0)/100,0);
 return {...record,procurement:next,supplier:offer.supplier,status:'Confirmada',expectedDate:offer.expectedDate||record.expectedDate,paymentMethod:offer.paymentMethod??record.paymentMethod,paymentTerms:offer.paymentTerms||(offer.paymentMethod?offer.paymentMethod==='Crédito'?'Crédito':'Contado - '+offer.paymentMethod:record.paymentTerms),items:procurementItems(next,products),total:Number((offerTotal(next,offer)!+tax).toFixed(2))};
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
 if(previous?.procurement?.generatedOrderIds?.length||next.procurement.generatedOrderIds?.length)return 'La solicitud ya generó órdenes y no se puede editar.';
 if(next.procurement.sourceRequestId!==previous?.procurement?.sourceRequestId)return 'No se puede cambiar la solicitud de origen.';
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
  try{const expected=procurementItems(next.procurement,products);if(expected.length!==next.items.length||expected.some((item,i)=>{const actual=next.items[i];return actual.id!==item.id||actual.purchaseLineId!==item.purchaseLineId||actual.qty!==item.qty||actual.unitCost!==item.unitCost||actual.baseUnitsPerPurchase!==1||(next.procurement!.lines.find(l=>l.id===item.purchaseLineId)?.purchaseTaxRate!==undefined&&actual.purchaseTaxRate!==item.purchaseTaxRate);}))return 'Las líneas de la orden no coinciden con la oferta.';}catch(e){return e instanceof Error?e.message:'Productos inválidos.';}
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

/** Confirm an internal purchase order from the existing purchase cart. No receipt,
 * payable, invoice or inventory mutation is performed by this constructor. */
export function purchaseOrderFromCart(cart:PurchaseItem[],products:Product[],supplier:Supplier,expectedDate:string,notes:string,paymentMethod:PurchaseLogisticsRecord['paymentMethod'],paymentTerms:string):PurchaseLogisticsRecord{
 if(!supplier.active||!supplier.name.trim()||!Number.isSafeInteger(supplier.id))throw Error('Selecciona un proveedor activo del catálogo.');
 if(expectedDate&&!isValidDateOnly(expectedDate))throw Error('Revisa la fecha prevista de entrega.');
 const request=newProcurement(),lines=new Map<number,ProcurementLine>();
 let total=0;
 for(const item of cart){
  const product=products.find(p=>p.id===item.id&&!p.archivedAt&&p.itemType!=='Servicio');
  const units=item.baseUnitsPerPurchase??1,quantity=item.qty*units;
  const rate=item.purchaseTaxRate??(item.taxEnabled?Number(item.taxRate??15):0);
  if(!product||!Number.isSafeInteger(item.qty)||item.qty<=0||!Number.isSafeInteger(units)||units<=0||!Number.isSafeInteger(quantity)||quantity>1000000||!Number.isFinite(item.unitCost)||item.unitCost<0||![0,15,18].includes(rate))throw Error('Revisa productos, cantidades, costos e ISV.');
  const validUnit=units===1||Boolean(product.unitInventoryEnabled&&product.unitPresentations?.some(p=>p.name===item.purchaseUnit&&p.unitsPerPresentation===units));
  if(!validUnit)throw Error('La presentación del producto cambió. Revisa el carrito.');
  const unitCost=item.unitCost/units,prior=lines.get(item.id);
  if(prior){
   if(Math.abs(prior.estimatedCost!-unitCost)>1e-8||prior.purchaseTaxRate!==rate)throw Error('Unifica el costo por unidad y el ISV de las líneas repetidas del mismo producto.');
   prior.quantity+=quantity;
  }else lines.set(item.id,{...procurementLine(product),quantity,estimatedCost:unitCost,purchaseTaxRate:rate});
  total+=item.qty*item.unitCost*(1+rate/100);
 }
 const requested=[...lines.values()];
 const offer:ProcurementOffer={id:crypto.randomUUID(),supplierId:supplier.id,supplier:supplier.name,date:request.createdAt.slice(0,10),notes:'Precios y cantidades indicados en la orden de compra',lines:requested.map(l=>({lineId:l.id,quoted:true,availableQty:l.quantity,unitCost:l.estimatedCost}))};
 const prepared={...request,expectedDate,notes:notes.trim(),paymentMethod,paymentTerms,procurement:{...request.procurement!,lines:requested,offers:[offer]}};
 const order={...convertProcurement(prepared,offer.id,products),total:Number(total.toFixed(2))};
 const issue=validateProcurementChange(undefined,order,products);if(issue)throw Error(issue);
 return order;
}

/** Unknown products remain quotation lines, not catalog products or receipts. */
export function purchaseQuotationFromCart(cart:PurchaseItem[],products:Product[],manual:ProcurementLine[],supplier:Supplier|undefined,expectedDate:string,notes:string,paymentMethod:PurchaseLogisticsRecord['paymentMethod'],paymentTerms:string):PurchaseLogisticsRecord{
 if((!cart.length&&!manual.length)||manual.some(l=>l.productId!==undefined))throw Error('Agrega productos válidos para cotizar.');
 if(expectedDate&&!isValidDateOnly(expectedDate))throw Error('Revisa la fecha prevista de entrega.');
 if(supplier&&(!supplier.active||!supplier.name.trim()||!Number.isSafeInteger(supplier.id)))throw Error('Selecciona un proveedor activo.');
 const request=cart.length?procurementFromCart(cart,products):newProcurement();
 const lines=request.procurement!.lines.map(line=>{
  const rows=cart.filter(i=>i.id===line.productId);
  if(rows.some(i=>!Number.isFinite(i.unitCost)||i.unitCost<0||!Number.isSafeInteger(i.qty)||i.qty<=0))throw Error('Revisa los costos y cantidades.');
  const rates=rows.map(i=>i.purchaseTaxRate??(i.taxEnabled?Number(i.taxRate??15):0));
  if(rates.some(rate=>![0,15,18].includes(rate)||rate!==rates[0]))throw Error('Unifica el ISV por producto en la solicitud.');
  return {...line,estimatedCost:rows.reduce((sum,i)=>sum+i.qty*i.unitCost,0)/line.quantity,purchaseTaxRate:rates[0]};
 });
 const allLines=[...lines,...manual.map(l=>({...l,name:l.name.trim(),unit:l.unit.trim()}))];
 const offers:ProcurementOffer[]=supplier?[{id:crypto.randomUUID(),supplierId:supplier.id,supplier:supplier.name,date:request.createdAt.slice(0,10),notes:'Pendiente de cotización',lines:allLines.map(l=>({lineId:l.id,quoted:false,unitCost:null,availableQty:0}))}]:[];
 const next={...request,expectedDate,notes:notes.trim(),paymentMethod,paymentTerms,procurement:{...request.procurement!,lines:allLines,offers}};
 const issue=validateProcurementChange(undefined,next,products);if(issue)throw Error(issue);
 return next;
}

/** Import pending POS requests as quotation lines; do not create or mark inventory. */
export function procurementLinesFromRequests(requests:readonly import('../domain/types').MissingProductRequest[],existing:readonly ProcurementLine[]):ProcurementLine[]{
 const next=[...existing],ids=new Set(existing.map(l=>l.id));
 for(const request of requests){
  const id='requested-'+request.id;
  if(ids.has(id)||request.status!=='Pendiente'||!Number.isSafeInteger(request.id)||!request.name.trim()||!Number.isSafeInteger(request.quantity)||request.quantity<=0||request.quantity>1000000)continue;
  next.push({...procurementLine(),id,name:request.name.trim(),presentation:request.presentation.trim(),quantity:request.quantity,notes:request.notes.trim(),estimatedCost:null});
  ids.add(id);
 }
 return next;
}

export type ProcurementSelection={lineId:string;offerId:string};
export function comparisonForProcurement(details:ProcurementDetails,suppliers:readonly Supplier[]){
 return details.lines.map(line=>{
  const options=details.offers.map(offer=>{
   const quote=offer.lines.find(q=>q.lineId===line.id);
   const supplier=suppliers.find(s=>s.id===offer.supplierId&&s.active);
   const eligible=Boolean(supplier&&quote?.quoted&&quote.unitCost!==null&&Number.isFinite(quote.unitCost)&&quote.unitCost>=0&&Number.isSafeInteger(quote.availableQty)&&quote.availableQty>=line.quantity);
   return {offer,quote,eligible};
  });
  const best=options.filter(o=>o.eligible).sort((a,b)=>a.quote!.unitCost!-b.quote!.unitCost!||a.offer.supplier.localeCompare(b.offer.supplier,'es-HN')||a.offer.id.localeCompare(b.offer.id))[0];
  return {line,options,bestOfferId:best?.offer.id};
 });
}

/** Pure plan. Every requested line must belong to exactly one eligible offer.
 * No stock, purchase, or payable changes. The caller persists all records and
 * the locked source request together, under the existing revision guard. */
export function allocateProcurement(record:PurchaseLogisticsRecord,selections:readonly ProcurementSelection[],products:Product[],suppliers:readonly Supplier[]):{request:PurchaseLogisticsRecord;orders:PurchaseLogisticsRecord[]}{
 const details=record.procurement;
 if(!details||details.kind!=='solicitud'||record.status!=='Solicitada'||details.generatedOrderIds?.length||details.sourceRequestId)throw Error('La solicitud ya fue convertida o no está disponible.');
 const issue=validateProcurementChange(undefined,record,products);if(issue)throw Error(issue);
 if(selections.length!==details.lines.length||new Set(selections.map(s=>s.lineId)).size!==selections.length)throw Error('Selecciona un proveedor por cada producto solicitado.');
 const rows=comparisonForProcurement(details,suppliers),groups=new Map<string,ProcurementLine[]>();
 for(const row of rows){
  const selection=selections.find(s=>s.lineId===row.line.id);
  const option=row.options.find(o=>o.offer.id===selection?.offerId&&o.eligible);
  if(!option)throw Error('Revisa la cotización y disponibilidad de '+row.line.name+'.');
  const lines=groups.get(option.offer.id)??[];lines.push(row.line);groups.set(option.offer.id,lines);
 }
 const now=new Date().toISOString();
 const orders=[...groups].map(([offerId,lines])=>{
  const selected=details.offers.find(o=>o.id===offerId)!;
  const offer={...selected,lines:selected.lines.filter(q=>lines.some(l=>l.id===q.lineId))};
  const orderDetails:ProcurementDetails={kind:'orden',requestNumber:details.requestNumber,orderNumber:procurementNumber('OC'),selectedOfferId:offerId,lines:structuredClone(lines),offers:[structuredClone(offer)]};
  const subtotal=offerTotal(orderDetails,offer)!;
  const tax=lines.reduce((sum,l)=>sum+l.quantity*(offer.lines.find(q=>q.lineId===l.id)?.unitCost??0)*(l.purchaseTaxRate??0)/100,0);
  const order:PurchaseLogisticsRecord={...newProcurement(),createdAt:now,status:'Confirmada',supplier:offer.supplier,expectedDate:offer.expectedDate||record.expectedDate,notes:record.notes,paymentMethod:offer.paymentMethod??record.paymentMethod,paymentTerms:offer.paymentTerms||(offer.paymentMethod?offer.paymentMethod==='Crédito'?'Crédito':'Contado - '+offer.paymentMethod:record.paymentTerms),procurement:orderDetails,items:procurementItems(orderDetails,products),total:Number((subtotal+tax).toFixed(2))};
  const error=validateProcurementChange(undefined,order,products);if(error)throw Error(error);
  return {...order,procurement:{...orderDetails,sourceRequestId:record.id}};
 });
 return {request:{...record,procurement:{...details,generatedOrderIds:orders.map(o=>o.id)}},orders};
}
