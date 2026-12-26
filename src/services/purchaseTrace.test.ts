import {describe,it,expect} from 'vitest';
import {purchaseReceiptTrace} from './purchaseTrace';
import {createInventoryMovementsForPurchase} from './inventoryMovementService';
import type {Product} from '../domain/types';
const product:Product={id:1,code:'P1',name:'Prueba',category:'Medicamentos',laboratory:'',presentation:'Caja',cost:10,retail:20,wholesale:15,stock:5,minStock:0,lot:'ANTERIOR',expiry:'2099-01-01',supplier:'Prueba'};
describe('purchase receipt trace without FEFO activation',()=>{
 it('preserves distinct lot receipt quantities and aggregates stock once',()=>{
   const items=[{id:1,qty:2,unitCost:10,lot:' A ',expiry:'2099-12-31'},{id:1,qty:3,unitCost:10,lot:'B',expiry:'2099-12-30'}];
   expect(items.map(purchaseReceiptTrace)).toEqual([{lotCode:'A',expiry:'2099-12-31'},{lotCode:'B',expiry:'2099-12-30'}]);
   const movements=createInventoryMovementsForPurchase([product],items,123,()=>1);
   expect(movements).toHaveLength(1);
   expect(movements[0]).toMatchObject({quantity:5,stockBefore:5,stockAfter:10,referenceId:123});
   expect(movements[0].note).toContain('A (2 unidades');
   expect(movements[0].note).toContain('B (3 unidades');
   expect(product.stock).toBe(5);
 });
 it('permits optional trace and rejects invalid supplied data',()=>{
   expect(purchaseReceiptTrace({lot:'',expiry:''})).toEqual({});
   expect(purchaseReceiptTrace({lot:'L1'})).toEqual({lotCode:'L1'});
   expect(()=>purchaseReceiptTrace({lot:'x'.repeat(81)})).toThrow();
   expect(()=>purchaseReceiptTrace({lot:'L1',expiry:'2026-02-30'})).toThrow();
 });
});
