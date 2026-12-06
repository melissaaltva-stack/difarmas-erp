import {describe,it,expect} from 'vitest';
import {allocatePurchaseBudget,latestSupplierCosts} from './purchasePlanner';
import {buildPurchaseRecommendations} from './purchaseRecommendationService';
import type {Product,PurchaseItem,Supplier,PurchaseCostHistoryEntry} from '../domain/types';
const p={id:1,name:'A',stock:0,minStock:5,cost:10,taxEnabled:true,taxRate:15} as Product;
const rows=buildPurchaseRecommendations([p],[]);
describe('purchase planner',()=>{
 it('limits the plan to the remaining budget including tax',()=>{const r=allocatePurchaseBudget(rows,[],25);expect(r.rows[0].planned).toBe(2);expect(r.estimated).toBe(23);});
 it('deducts existing base units and draft spending',()=>{const cart=[{...p,qty:2,unitCost:20,baseUnitsPerPurchase:2}] as PurchaseItem[];const r=allocatePurchaseBudget(rows,cart,69);expect(r.cartTotal).toBe(46);expect(r.rows[0].needed).toBe(6);expect(r.rows[0].planned).toBe(2);});
 it('never plans unpriced items or archived and service products',()=>{expect(allocatePurchaseBudget(buildPurchaseRecommendations([{...p,cost:0}],[]),[],null).rows[0].planned).toBe(0);expect(buildPurchaseRecommendations([{...p,archivedAt:'2026-01-01'},{...p,itemType:'Servicio'}],[])).toHaveLength(0);});
 it('uses the latest cost per active supplier, not an outdated minimum',()=>{const vendors=[{name:'A',active:true},{name:'B',active:true}] as Supplier[];const history=[{id:1,productId:1,supplier:'A',date:'2026-10-01',unitCost:1},{id:2,productId:1,supplier:'A',date:'2026-11-01',unitCost:10},{id:3,productId:1,supplier:'B',date:'2026-11-01',unitCost:8}] as PurchaseCostHistoryEntry[];expect(latestSupplierCosts(history,vendors,'2026-12-06').get(1)?.map(r=>r.unitCost)).toEqual([8,10]);});
});
