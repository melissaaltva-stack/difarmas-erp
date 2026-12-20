import {describe,it,expect} from 'vitest';
import type {Product,ProcurementOffer,PurchaseLogisticsRecord} from '../domain/types';
import {newProcurement,procurementLine,convertProcurement,offerComplete,offerTotal,validateProcurementChange,remainingProcurementItems,canReceiveProcurement,procurementItems,purchaseOrderFromCart,purchaseQuotationFromCart ,procurementLinesFromRequests,allocateProcurement,comparisonForProcurement} from './procurement';
import {pendingPurchaseQuantities} from './purchasePlanner';

const product:Product={id:1,code:'P001',name:'Producto existente',category:'Medicamentos',laboratory:'Prueba',presentation:'Caja',cost:10,retail:20,wholesale:15,stock:5,minStock:1,lot:'',expiry:'',supplier:'',imageUrl:'data:image/png;base64,AAAA'};
const unknownProduct:Product={...product,id:2,name:'Producto nuevo',stock:0};
function fixture(){
 const request=newProcurement(),registered={...procurementLine(product),quantity:3},unknown={...procurementLine(),name:'Producto nuevo',strength:'500 mg',presentation:'Caja',quantity:2};
 const lines=[registered,unknown];
 const offer:ProcurementOffer={id:'vendor-1',supplierId:1,supplier:'Proveedor A',date:'2026-12-08',notes:'',lines:lines.map(l=>({lineId:l.id,quoted:true,availableQty:l.quantity,unitCost:8}))};
 return {...request,procurement:{...request.procurement!,lines,offers:[offer]}};
}
describe('purchase request to order workflow',()=>{
 it('keeps an unknown product as a quotation line without an inventory identifier',()=>{
  const request=fixture();
  expect(request.procurement.lines[1].productId).toBeUndefined();
  expect(request.items).toEqual([]);
  expect(validateProcurementChange(undefined,request,[product])).toBe('');
  expect(pendingPurchaseQuantities([request]).size).toBe(0);
 });
 it('requires actual supplier quotes and enough availability',()=>{
  const request=fixture(),offer=request.procurement.offers[0];
  expect(offerComplete(request.procurement,offer)).toBe(true);
  expect(offerTotal(request.procurement,offer)).toBe(40);
  offer.lines[1].availableQty=1;
  expect(offerTotal(request.procurement,offer)).toBeNull();
  expect(()=>convertProcurement(request,offer.id,[product])).toThrow(/oferta/);
  offer.lines[1].availableQty=2;offer.lines[1].unitCost=null;
  expect(offerComplete(request.procurement,offer)).toBe(false);
 });
 it('converts only the chosen offer and leaves catalog and stock unchanged',()=>{
  const request=fixture(),order=convertProcurement(request,'vendor-1',[product]);
  expect(order.procurement?.kind).toBe('orden');
  expect(order.procurement?.requestNumber).toBe(request.procurement.requestNumber);
  expect(order.procurement?.orderNumber).toMatch(/^OC-/);
  expect(order.supplier).toBe('Proveedor A');
  expect(order.items).toHaveLength(1);
  expect(order.items[0]).toMatchObject({id:1,qty:3,unitCost:8});
  expect(order.items[0].imageUrl).toBeUndefined();
  expect(product.stock).toBe(5);
  expect(validateProcurementChange(request,order,[product])).toBe('');
  expect(pendingPurchaseQuantities([request,order]).get(1)).toBe(3);
  expect(canReceiveProcurement({...order,invoiceNumber:'F1',invoiceDate:'2026-12-08'},[product])).toBe(false);
 });
 it('links unknown lines only after a real product exists and requires invoice details',()=>{
  const order=convertProcurement(fixture(),'vendor-1',[product]);
  const details={...order.procurement!,lines:order.procurement!.lines.map((l,i)=>i===1?{...l,productId:2}:l)};
  const linked={...order,procurement:details,items:procurementItems(details,[product,unknownProduct]),invoiceNumber:'F1',invoiceDate:'2026-12-08'};
  expect(validateProcurementChange(order,linked,[product,unknownProduct])).toBe('');
  expect(canReceiveProcurement(linked,[product,unknownProduct])).toBe(true);
  expect(canReceiveProcurement({...linked,paymentMethod:'Crédito'},[product,unknownProduct])).toBe(false);
  expect(canReceiveProcurement({...linked,paymentMethod:'Crédito',dueDate:'2027-01-08'},[product,unknownProduct])).toBe(true);
  expect(canReceiveProcurement(linked,[product,{...unknownProduct,archivedAt:'2026-12-08'}])).toBe(false);
 });
 it('prevents accepted quantities, chosen offers and receipt history from being edited',()=>{
  const order=convertProcurement(fixture(),'vendor-1',[product]);
  const changed={...order,procurement:{...order.procurement!,lines:order.procurement!.lines.map(l=>({...l,quantity:1}))}};
  expect(validateProcurementChange(order,changed,[product])).not.toBe('');
  expect(validateProcurementChange(order,{...order,purchaseId:1},[product])).not.toBe('');
  const received={...order,status:'Recepción parcial',receivedItems:[{...order.items[0],qty:1}]} as PurchaseLogisticsRecord;
  expect(validateProcurementChange(received,received,[product])).not.toBe('');
  expect(remainingProcurementItems(received)[0].qty).toBe(2);
 });
 it('cancels without deleting the request or including canceled stock in replenishment',()=>{
  const order=convertProcurement(fixture(),'vendor-1',[product]);
  const canceled={...order,status:'Cancelada'} as PurchaseLogisticsRecord;
  expect(validateProcurementChange(order,canceled,[{...product,archivedAt:'2026-12-08'}])).toBe('');
  expect(pendingPurchaseQuantities([canceled]).size).toBe(0);
  expect(canReceiveProcurement(canceled,[product])).toBe(false);
 });
 it('rejects duplicate linked products, invalid quantities and service items',()=>{
  const request=fixture();
  expect(validateProcurementChange(undefined,{...request,procurement:{...request.procurement,lines:request.procurement.lines.map(l=>({...l,productId:1}))}},[product])).not.toBe('');
  expect(validateProcurementChange(undefined,{...request,procurement:{...request.procurement,lines:request.procurement.lines.map(l=>({...l,quantity:0}))}},[product])).not.toBe('');
  expect(()=>convertProcurement(request,'vendor-1',[{...product,itemType:'Servicio'}])).toThrow();
 });
});

describe('purchase orders created in Nueva compra',()=>{
 const supplier={id:2,name:'Proveedor directo',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Crédito',notes:'',active:true};
 it('creates a confirmed internal order with selected supplier, tax and no invoice or receipt',()=>{
  const item={...product,qty:3,unitCost:12,purchaseTaxRate:15};
  const order=purchaseOrderFromCart([item],[product],supplier,'2026-12-15','Entrega','Crédito','Crédito a 30 días');
  expect(order.procurement?.orderNumber).toMatch(/^OC-/);
  expect(order).toMatchObject({supplier:supplier.name,status:'Confirmada',total:41.4,invoiceNumber:'',invoiceDate:'',dueDate:'',expectedDate:'2026-12-15'});
  expect(order.items[0]).toMatchObject({qty:3,unitCost:12,purchaseTaxRate:15,baseUnitsPerPurchase:1});
  expect(order.items[0].imageUrl).toBeUndefined();expect(product.stock).toBe(5);
  expect(validateProcurementChange(undefined,order,[product])).toBe('');
  expect(pendingPurchaseQuantities([order]).get(product.id)).toBe(3);
  expect(canReceiveProcurement(order,[product])).toBe(false);
  expect(canReceiveProcurement({...order,invoiceNumber:'F1',invoiceDate:'2026-12-15',dueDate:'2027-01-15'},[product])).toBe(true);
 });
 it('merges equal base prices, preserves presentation totals and rejects inconsistent lines',()=>{
  const p={...product,unitInventoryEnabled:true,baseUnitName:'Unidad',unitPresentations:[{id:'p',name:'Caja',unitsPerPresentation:10,retailPrice:200,wholesalePrice:150}]};
  const a={...p,qty:2,unitCost:120,purchaseUnit:'Caja',baseUnitsPerPurchase:10,purchaseTaxRate:0};
  const b={...p,qty:1,unitCost:12,purchaseUnit:'Unidad',baseUnitsPerPurchase:1,purchaseTaxRate:0};
  const build=(items:typeof a[])=>purchaseOrderFromCart(items,[p],supplier,'','','Efectivo','Contado - Efectivo');
  expect(build([a,b]).items[0]).toMatchObject({qty:21,unitCost:12});
  expect(build([a,b]).total).toBe(252);
  expect(()=>build([a,{...b,purchaseTaxRate:15}])).toThrow(/Unifica/);
  expect(()=>build([])).toThrow();
  expect(()=>purchaseOrderFromCart([a],[p],{...supplier,active:false},'','','Efectivo','Contado - Efectivo')).toThrow(/proveedor/);
 });
});

describe('quotation with unregistered products in Nueva compra',()=>{
 const supplier={id:3,name:'Proveedor A',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const manual={...procurementLine(),name:'Medicamento sin registrar',quantity:2,estimatedCost:null};
 it('keeps catalog and manual lines together without creating stock, invoices or debt',()=>{
  const request=purchaseQuotationFromCart([{...product,qty:3,unitCost:12}],[product],[manual],supplier,'2026-12-15','Cotizar','Efectivo','Contado - Efectivo');
  expect(request.procurement?.kind).toBe('solicitud');expect(request.items).toEqual([]);expect(request.supplier).toBe('');expect(request.total).toBe(0);
  expect(request.procurement?.lines[1]).toMatchObject({name:manual.name,quantity:2,estimatedCost:null});expect(request.procurement?.lines[1].productId).toBeUndefined();
  expect(request.procurement?.offers[0].lines.every(l=>!l.quoted&&l.unitCost===null)).toBe(true);
  expect(validateProcurementChange(undefined,request,[product])).toBe('');expect(pendingPurchaseQuantities([request]).size).toBe(0);expect(canReceiveProcurement(request,[product])).toBe(false);expect(product.stock).toBe(5);
 });
 it('supports a request with only manual products and no selected supplier',()=>{
  const request=purchaseQuotationFromCart([],[],[manual],undefined,'','','Efectivo','Contado - Efectivo');
  expect(request.procurement?.lines).toHaveLength(1);expect(request.procurement?.offers).toEqual([]);
  expect(()=>purchaseQuotationFromCart([],[],[{...manual,quantity:0}],undefined,'','','Efectivo','Contado - Efectivo')).toThrow();
 });
});

it('imports only pending POS requests once, keeping the requested details and no catalog link',()=>{
 const request={id:123,name:'Producto solicitado',presentation:'Caja x 20',quantity:3,notes:'Marca indicada',requestedAt:'2026-12-09',status:'Pendiente' as const};
 const lines=procurementLinesFromRequests([request,request,{...request,id:124,status:'Comprado'},{...request,id:125,quantity:0}],[]);
 expect(lines).toHaveLength(1);
 expect(lines[0]).toMatchObject({id:'requested-123',name:request.name,presentation:request.presentation,quantity:3,notes:request.notes,estimatedCost:null});
 expect(lines[0].productId).toBeUndefined();
 expect(procurementLinesFromRequests([request],lines)).toEqual(lines);
 expect(request.status).toBe('Pendiente');
});

describe('allocation by quoted product',()=>{
 const suppliers=[{id:1,name:'Proveedor A',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Crédito',notes:'',active:true},{id:2,name:'Proveedor B',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true}];
 const scenario=()=>{
  const request=fixture(),a=request.procurement.offers[0];
  a.lines[1].unitCost=25;
  a.expectedDate='2027-01-05';a.paymentTerms='Crédito a 30 días';a.paymentMethod='Crédito';
  request.procurement.lines[0].purchaseTaxRate=15;
  const b:ProcurementOffer={...a,id:'vendor-2',supplierId:2,supplier:'Proveedor B',paymentMethod:'Efectivo',paymentTerms:'Contado',lines:a.lines.map((l,i)=>({...l,unitCost:i===0?12:5}))};
  request.procurement.offers.push(b);return request;
 };
 it('chooses the best eligible price per product and creates separately linked orders without stock or debt',()=>{
  const request=scenario();
  const rows=comparisonForProcurement(request.procurement,suppliers);
  expect(rows.map(r=>r.bestOfferId)).toEqual(['vendor-1','vendor-2']);
  const plan=allocateProcurement(request,rows.map(r=>({lineId:r.line.id,offerId:r.bestOfferId!})),[product],suppliers);
  expect(plan.orders).toHaveLength(2);
  expect(new Set(plan.orders.map(o=>o.id)).size).toBe(2);
  expect(new Set(plan.orders.map(o=>o.procurement?.orderNumber)).size).toBe(2);
  expect(plan.request.procurement?.generatedOrderIds).toEqual(plan.orders.map(o=>o.id));
  expect(plan.request.procurement?.offers).toEqual(request.procurement.offers);
  expect(plan.request.status).toBe('Solicitada');
  expect(plan.orders.every(o=>o.procurement?.sourceRequestId===request.id&&o.procurement?.lines.length===1&&!o.invoiceNumber&&!o.purchaseRegistered&&!o.receivedItems?.length)).toBe(true);
  expect(plan.orders[0]).toMatchObject({supplier:'Proveedor A',status:'Confirmada',total:27.6,paymentMethod:'Crédito',paymentTerms:'Crédito a 30 días',expectedDate:'2027-01-05'});
  expect(plan.orders[0].items[0]).toMatchObject({id:1,qty:3,unitCost:8,purchaseTaxRate:15});
  expect(plan.orders[1].items).toEqual([]);
  expect(product.stock).toBe(5);
  expect(pendingPurchaseQuantities([plan.request,...plan.orders]).get(1)).toBe(3);
  expect(()=>allocateProcurement(plan.request,rows.map(r=>({lineId:r.line.id,offerId:r.bestOfferId!})),[product],suppliers)).toThrow(/convertida/);
  expect(()=>convertProcurement(plan.request,'vendor-1',[product])).toThrow();
  expect(validateProcurementChange(plan.request,plan.request,[product])).not.toBe('');
  expect(validateProcurementChange(plan.orders[0],{...plan.orders[0],invoiceNumber:'F1',invoiceDate:'2026-12-20',dueDate:'2027-01-20'},[product])).toBe('');
 });
 it('rejects incomplete, repeated, inactive or insufficient allocations',()=>{
  const request=scenario(),[a,b]=request.procurement.lines;
  const chosen=[{lineId:a.id,offerId:'vendor-1'},{lineId:b.id,offerId:'vendor-2'}];
  expect(()=>allocateProcurement(request,chosen.slice(0,1),[product],suppliers)).toThrow();
  expect(()=>allocateProcurement(request,[chosen[0],chosen[0]],[product],suppliers)).toThrow();
  expect(()=>allocateProcurement(request,chosen,[product],[suppliers[0],{...suppliers[1],active:false}])).toThrow();
  request.procurement.offers[1].lines[1].availableQty=1;
  expect(comparisonForProcurement(request.procurement,suppliers)[1].bestOfferId).toBe('vendor-1');
  expect(()=>allocateProcurement(request,chosen,[product],suppliers)).toThrow();
 });
 it('accepts requests using only catalog products and preserves the tax rate in base units',()=>{
  const request=purchaseQuotationFromCart([{...product,qty:2,unitCost:12,purchaseTaxRate:15}],[product],[],undefined,'','','Efectivo','Contado');
  expect(request.procurement?.lines[0]).toMatchObject({productId:1,quantity:2,estimatedCost:12,purchaseTaxRate:15});
  expect(request.procurement?.offers).toEqual([]);
  expect(request.items).toEqual([]);
  expect(request.total).toBe(0);
 });
});
