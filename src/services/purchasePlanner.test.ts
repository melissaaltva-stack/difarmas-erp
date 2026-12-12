import {describe,it,expect} from 'vitest';
import {allocatePurchaseBudget,latestSupplierCosts,pendingPurchaseQuantities,priorityRestockRows,estimatedSupplierLeadTimes} from './purchasePlanner';
import {buildPurchaseRecommendations} from './purchaseRecommendationService';
import type {Product,PurchaseItem,Supplier,PurchaseCostHistoryEntry,PurchaseLogisticsRecord} from '../domain/types';
const p={id:1,name:'A',stock:0,minStock:5,cost:10,taxEnabled:true,taxRate:15} as Product;
const rows=buildPurchaseRecommendations([p],[]);
describe('purchase planner',()=>{
 it('limits the plan to the remaining budget including tax',()=>{const r=allocatePurchaseBudget(rows,[],25);expect(r.rows[0].planned).toBe(2);expect(r.estimated).toBe(23);});
 it('deducts existing base units and draft spending',()=>{const cart=[{...p,qty:2,unitCost:20,baseUnitsPerPurchase:2}] as PurchaseItem[];const r=allocatePurchaseBudget(rows,cart,69);expect(r.cartTotal).toBe(46);expect(r.rows[0].needed).toBe(6);expect(r.rows[0].planned).toBe(2);});
 it('never plans unpriced items or archived and service products',()=>{expect(allocatePurchaseBudget(buildPurchaseRecommendations([{...p,cost:0}],[]),[],null).rows[0].planned).toBe(0);expect(buildPurchaseRecommendations([{...p,archivedAt:'2026-01-01'},{...p,itemType:'Servicio'}],[])).toHaveLength(0);});
 it('uses the latest cost per active supplier, not an outdated minimum',()=>{const vendors=[{name:'A',active:true},{name:'B',active:true}] as Supplier[];const history=[{id:1,productId:1,supplier:'A',date:'2026-10-01',unitCost:1},{id:2,productId:1,supplier:'A',date:'2026-11-01',unitCost:10},{id:3,productId:1,supplier:'B',date:'2026-11-01',unitCost:8}] as PurchaseCostHistoryEntry[];expect(latestSupplierCosts(history,vendors,'2026-12-06').get(1)?.map(r=>r.unitCost)).toEqual([8,10]);});
});

describe('priority restock',()=>{
 it('subtracts pending base units and partial receipts without counting received orders',()=>{
 const line={...p,qty:4,baseUnitsPerPurchase:2,unitCost:20} as PurchaseItem;
 const order={id:'a',status:'Recepción parcial',items:[line],receivedItems:[{...line,qty:1}]} as PurchaseLogisticsRecord;
 const pending=pendingPurchaseQuantities([order,{...order,id:'b',status:'Recibida'}]);expect(pending.get(1)).toBe(6);
 expect(allocatePurchaseBudget(rows,[{...line,qty:1}],null,pending).rows[0].planned).toBe(2);
 });
 it('ranks actual sales, excludes no demand and already covered, and blocks mismatched lots',()=>{
 const rec=rows[0];const candidates=[{...rec,product:{...p,id:1},soldUnits:10},{...rec,product:{...p,id:2},soldUnits:30},{...rec,product:{...p,id:3},soldUnits:0},{...rec,product:{...p,id:4,stock:1},soldUnits:100}];
 expect(priorityRestockRows(candidates,[],new Map(),[],[]).map(r=>r.product.id)).toEqual([2,1]);
 expect(priorityRestockRows(candidates,[],new Map([[2,10]]),[],[]).map(r=>r.product.id)).toEqual([1]);
 expect(priorityRestockRows(candidates,[],new Map(),[{productId:2,quantityRemaining:1}] as any,[2]).map(r=>r.product.id)).toEqual([1]);
 });
});

describe('supplier lead times',()=>{
 const asOf=new Date('2026-12-01T12:00:00Z');
 const product={...p,supplier:'Proveedor A'};
 const order=(id:string,receivedAt:string,status:PurchaseLogisticsRecord['status']='Recibida')=>({id,supplier:'Proveedor A',createdAt:'2026-11-01T12:00:00Z',receivedAt,status}) as PurchaseLogisticsRecord;
 it('requires three recent complete receipts and uses their median',()=>{
  const orders=[order('a','2026-11-03T12:00:00Z'),order('b','2026-11-05T12:00:00Z'),order('c','2026-11-11T12:00:00Z'),order('d','2026-11-02T12:00:00Z','Recepción parcial')];
  expect(estimatedSupplierLeadTimes([product],orders.slice(0,2),asOf).has(1)).toBe(false);
  expect(estimatedSupplierLeadTimes([product],orders,asOf).get(1)).toBe(4);
  expect(estimatedSupplierLeadTimes([product],orders.map(o=>({...o,supplier:'Otro'})),asOf).has(1)).toBe(false);
 });
});
