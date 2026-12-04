import {describe,it,expect} from 'vitest';
import type {Product,InventoryLot,SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import {buildSalesPriorities,selectUrgentExpiryProducts,selectUpcomingExpiryProducts} from './salesPriorityService';
const product=(patch:Partial<Product>={}):Product=>({id:1,name:'Prueba',code:'X',category:'Medicamentos',laboratory:'',presentation:'Unidad',cost:1,retail:2,wholesale:1.5,stock:12,minStock:3,lot:'A',expiry:'2027-04-02',supplier:'',...patch});
const lot=(patch:Partial<InventoryLot>={}):InventoryLot=>({id:'a',productId:1,lotCode:'A',expiry:'2026-12-20',receivedAt:'2026-10-01',supplier:'',unitCost:1,quantityReceived:12,quantityRemaining:12,sourceReference:'',opening:true,...patch});
const now=new Date('2026-12-02T12:00:00');
const run=(p:Product,extra:Partial<Parameters<typeof buildSalesPriorities>[0]>={})=>buildSalesPriorities({products:[p],lots:[],fefoProductIds:[],sales:[],adjustments:[],movements:[],now,...extra});
describe('commercial priority safety',()=>{
 it('excludes expired, today, invalid and empty stock despite manual priority',()=>{for(const p of [product({expiry:'2026-12-01'}),product({expiry:'2026-12-02'}),product({expiry:'2026-02-30'}),product({stock:0}),product({itemType:'Servicio'})])expect(run({...p,salesPriority:{active:true,startsAt:'2026-12-01',endsAt:'2026-12-31',targetUnits:10}})).toEqual([]);});
 it('uses reconciled FEFO lots and excludes expired quantities',()=>{const r=run(product({expiry:'2020-01-01'}),{fefoProductIds:[1],lots:[lot({quantityRemaining:7}),lot({id:'b',expiry:'2026-11-01',quantityRemaining:5})]});expect(r[0].available).toBe(7);expect(r[0].expiringUnits).toBe(7);expect(r[0].rank).toBe(1);});
 it('exposes each eligible expiring lot without inventing quantities or counting expired lots',()=>{const r=run(product({stock:12}),{fefoProductIds:[1],lots:[lot({id:'one',lotCode:'L1',quantityRemaining:4}),lot({id:'two',lotCode:'L2',expiry:'2027-01-20',quantityRemaining:3}),lot({id:'old',expiry:'2026-11-01',quantityRemaining:5})]});expect(r[0].expiringLots.map(l=>[l.lotCode,l.quantity,l.daysRemaining])).toEqual([['L1',4,18],['L2',3,49]]);expect(r[0].expiringUnits).toBe(7);});
 it('shows a legacy product date as a product record, not a verified FEFO lot',()=>{const r=run(product({expiry:'2026-12-20'}));expect(r[0].expiringLots).toEqual([{key:'product:1',lotCode:'A',expiry:'2026-12-20',daysRemaining:18,quantity:12,source:'product'}]);});
 it('fails closed for unreconciled or unmanaged lots',()=>{expect(run(product(),{fefoProductIds:[1],lots:[lot({quantityRemaining:2})]})).toEqual([]);expect(run(product(),{lots:[lot()]})).toEqual([]);});
 it('does not infer no sales for products without history',()=>{expect(run(product({minStock:0}))).toEqual([]);});
 it('reports stock relative to minimum and active campaign',()=>{const r=run(product({salesPriority:{active:true,startsAt:'2026-12-01',endsAt:'2026-12-31',targetUnits:10}}));expect(r[0].reasons.map(r=>r.kind)).toContain('manual');expect(r[0].campaignUnits).toBe(0);});
 it('counts net base units in this account and campaign',()=>{const sale={id:1,date:'2026-12-01',total:10,cost:5,profit:5,payment:'Efectivo',type:'minorista',items:[{productId:1,qty:2,baseUnitsPerSale:3}]} as SaleRecord;const r=run(product({salesPriority:{active:true,startsAt:'2026-12-01',endsAt:'2026-12-31',targetUnits:10}}),{sales:[sale],adjustments:[{saleId:1,date:'2026-12-02',items:[{productId:1,quantity:1,baseUnitsPerSale:3}]} as SaleAdjustmentRecord]});expect(r[0].campaignUnits).toBe(3);});
});

describe('urgent expiry ticker',()=>{
 it('keeps only the ten closest products within 30 days, without duplicates per lot',()=>{
  const products=Array.from({length:12},(_,i)=>product({id:i+1,name:'P'+i,expiry:'2026-12-'+String(3+i).padStart(2,'0')}));
  const priorities=run(products[0],{products:[...products,product({id:99,expiry:'2027-01-10'}),product({id:100,expiry:'2026-12-02'})]});
  const selected=selectUrgentExpiryProducts(priorities.slice().reverse());
  expect(selected.map(p=>p.product.id)).toEqual([1,2,3,4,5,6,7,8,9,10]);
  expect(selected.map(p=>p.daysRemaining)).toEqual([1,2,3,4,5,6,7,8,9,10]);
 });
 it('uses closest eligible FEFO lot and ignores nonurgent stock',()=>{
  const priorities=run(product(),{fefoProductIds:[1],lots:[lot({id:'one',quantityRemaining:5}),lot({id:'two',expiry:'2027-01-20',quantityRemaining:7})]});
  expect(selectUrgentExpiryProducts(priorities).map(p=>p.daysRemaining)).toEqual([18]);
  expect(selectUrgentExpiryProducts(run(product({expiry:'2027-01-10'})))).toEqual([]);
 });
});

it('includes 120 days and excludes 121 in upcoming alerts and ticker',()=>{
 const p=product({expiry:'2027-04-01',minStock:0});
 expect(run(p)[0].expiringLots[0].daysRemaining).toBe(120);
 expect(selectUpcomingExpiryProducts(run(p))).toHaveLength(1);
 expect(run({...p,expiry:'2027-04-02'})).toEqual([]);
});
