import {describe,it,expect} from 'vitest';
import type {Product,ProcurementOffer,PurchaseLogisticsRecord} from '../domain/types';
import {newProcurement,procurementLine,convertProcurement,offerComplete,offerTotal,validateProcurementChange,remainingProcurementItems,canReceiveProcurement,procurementItems} from './procurement';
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
