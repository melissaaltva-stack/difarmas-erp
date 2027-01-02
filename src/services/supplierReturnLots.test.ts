import { describe, expect, it } from 'vitest';
import { eligibleSupplierReturnLots, prepareSupplierLotDispatch, prepareSupplierLotReplacement } from './supplierReturnLots';
import type { InventoryLot, Product, PurchaseRecord, PurchaseCostHistoryEntry, SupplierReturnRecord } from '../domain/types';
const date='2026-12-01T12:00:00.000Z';
const product={id:1,name:'Medicamento sintético',stock:10,cost:11} as Product;
const purchase=(id:number,supplier:string,invoiceNumber:string):PurchaseRecord=>({id,supplier,invoiceNumber,date,total:50,paymentMethod:'Crédito'});
const purchases=[purchase(11,'Proveedor A','A-001'),purchase(12,'Proveedor B','B-001'),purchase(13,'Proveedor A','A-002')];
const line=(id:number,purchaseId:number,supplier:string,unitCost:number,lotCode:string,expiry:string):PurchaseCostHistoryEntry=>({id,purchaseId,supplier,unitCost,lotCode,expiry,quantity:5,date,productId:1,productCode:'M',productName:product.name});
const a=line(111,11,'Proveedor A',10,'LOTE-A','2028-01-01');
const b=line(112,12,'Proveedor B',12,'LOTE-B','2026-10-01');
const c=line(113,13,'Proveedor A',13,'LOTE-C','2027-10-01');
const lot=(id:string,h:PurchaseCostHistoryEntry,sourceReference:string):InventoryLot=>({id,productId:1,lotCode:h.lotCode!,expiry:h.expiry!,receivedAt:h.date,supplier:h.supplier,unitCost:h.unitCost,quantityReceived:h.quantity,quantityRemaining:h.quantity,sourceReference,opening:false});
const lots=[lot('b',b,'B-001'),lot('a',a,'A-001'),{...lot('c',c,'A-002'),quantityRemaining:0}];
const record=(overrides:Partial<SupplierReturnRecord['items'][0]>={}):SupplierReturnRecord=>({id:100,supplier:'Proveedor A',purchaseReference:'11',status:'Pendiente',date,reason:'Vencimiento próximo',notes:'',totalCost:20,items:[{productId:1,productName:product.name,code:'M',quantity:2,unitCost:10,reason:'Vencimiento próximo',purchaseCostHistoryId:111,lotId:'a',...overrides}]});
const ctx={products:[product],lots,fefoProductIds:[1],purchases,costHistory:[a,b,c],records:[] as SupplierReturnRecord[],now:new Date('2027-01-02T12:00:00Z'),nextId:()=> 'movement-id'};
describe('exact purchased lot for supplier return',()=>{
 it('does not subtract the earlier expired lot from another supplier',()=>{
  const plan=prepareSupplierLotDispatch(record(),{...ctx,records:[record()]});
  expect(plan.ok).toBe(true);
  if(!plan.ok)return;
  expect(plan.lots.map(l=>[l.id,l.quantityRemaining])).toEqual([['b',5],['a',3],['c',0]]);
  expect(plan.movements[0]).toMatchObject({lotId:'a',unitCost:10,quantity:2,reference:'DEV-PROV-100'});
 });
 it('rejects another supplier or another invoice of the same supplier',()=>{
  for(const overrides of [{lotId:'b'},{lotId:'c'},{purchaseCostHistoryId:112,lotId:'b',unitCost:12}]){
   const r=record(overrides);expect(prepareSupplierLotDispatch(r,{...ctx,records:[r]}).ok).toBe(false);
  }
 });
 it('does not infer opening, missing, duplicate or ambiguous origin',()=>{
  for(const change of [{opening:true},{sourceReference:'COMPRA'},{receivedAt:'2026-12-02T12:00:00Z'}]){
   expect(eligibleSupplierReturnLots(purchases[0],ctx.costHistory,lots.map(l=>l.id==='a'?{...l,...change}:l))).toEqual([]);
  }
  expect(eligibleSupplierReturnLots(purchases[0],ctx.costHistory,[...lots,{...lots[1],id:'ambiguous'}])).toEqual([]);
  expect(eligibleSupplierReturnLots(purchases[0],[...ctx.costHistory,{...a,id:114}],lots)).toEqual([]);
 });
 it('allows exact expired lot only when acquired from that exact invoice',()=>{
  expect(eligibleSupplierReturnLots(purchases[1],ctx.costHistory,lots).map(x=>x.lot.id)).toEqual(['b']);
 });
 it('rejects oversubscription and already sent records without mutating inputs',()=>{
  const r=record();
  const history={...record({quantity:4}),id:99,status:'Enviado al proveedor' as const,totalCost:40};
  expect(prepareSupplierLotDispatch(r,{...ctx,records:[history,r]}).ok).toBe(false);
  expect(prepareSupplierLotDispatch(r,{...ctx,records:[{...r,status:'Enviado al proveedor'}]}).ok).toBe(false);
  expect(ctx.lots[1].quantityRemaining).toBe(5);
 });
 it('rejects records missing an explicit lot before claiming success',()=>{
  const r=record({lotId:undefined});expect(prepareSupplierLotDispatch(r,{...ctx,records:[r]}).ok).toBe(false);
 });
});

describe('replacement FEFO receipt',()=>{
 const sent={...record(),status:'Enviado al proveedor' as const};
 const dispatch=prepareSupplierLotDispatch(record(),{...ctx,records:[record()]});
 const after=dispatch.ok?{...ctx,products:[{...product,stock:8}],lots:dispatch.lots,records:[sent],kardex:dispatch.movements,nextId:()=>'replacement-id'}:null!;
 const receipt={lotCode:'REEMPLAZO-A',expiry:'2028-06-01',document:'NC-CAMBIO-01'};
 it('creates a new documented lot at the original cost without mutating input',()=>{
  const plan=prepareSupplierLotReplacement(sent,receipt,after);
  expect(plan.ok).toBe(true);
  if(!plan.ok)return;
  expect(plan.lot).toMatchObject({lotCode:receipt.lotCode,quantityReceived:2,quantityRemaining:2,unitCost:10,supplier:'Proveedor A',sourceReference:'DEV-PROV-100',opening:false});
  expect(plan.replacement.document).toBe(receipt.document);
  expect(plan.product.stock).toBe(10);
  expect(after.products[0].stock).toBe(8);
 });
 it('rejects expired, unknown document, or missing dispatch and duplicate resolution',()=>{
  for(const invalid of [{...receipt,expiry:'2026-12-01'},{...receipt,document:''}])expect(prepareSupplierLotReplacement(sent,invalid,after).ok).toBe(false);
  expect(prepareSupplierLotReplacement(sent,receipt,{...after,kardex:[]}).ok).toBe(false);
  expect(prepareSupplierLotReplacement(sent,receipt,{...after,records:[{...sent,status:'Cambio recibido'}]}).ok).toBe(false);
 });
});
