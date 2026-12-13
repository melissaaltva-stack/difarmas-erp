import {describe,it,expect} from 'vitest';
import {buildIntelligence360,shiftDay} from './intelligence360';
import type {Product,SaleRecord,SaleAdjustmentRecord,InventoryLot} from '../domain/types';
const product={id:1,name:'Producto',stock:10,cost:5,retail:8,wholesale:6,expiry:'2027-01-01'} as Product;
const base={products:[product],sales:[],adjustments:[],customers:[],lots:[],fefoIds:[],today:'2026-12-06',monthlyGoal:1000};
describe('Intelligence 360',()=>{
 it('preserves historical profitability with legacy or missing product names',()=>{const sale={id:1,date:'2026-12-02',total:90,cost:30,profit:60,payment:'Efectivo',type:'minorista',items:[{productId:1,name:'Nombre histórico',qty:1,revenue:30,cost:10},{productId:1,qty:1,revenue:30,cost:10},{productId:99,qty:1,revenue:30,cost:10}]} as unknown as SaleRecord;const r=buildIntelligence360({...base,sales:[sale]});expect(r.topProducts).toEqual(expect.arrayContaining([expect.objectContaining({id:1,name:'Nombre histórico',profit:40}),expect.objectContaining({id:99,name:'Producto #99',profit:20})]));expect(r.monthTotals.revenue).toBe(90);});
 it('handles calendar boundaries',()=>{expect(shiftDay('2026-12-01',-1)).toBe('2026-11-30');});
 it('values stock at cost and identifies margin gaps',()=>{const r=buildIntelligence360(base);expect(r.capital).toBe(50);expect(r.expiryValue).toBe(50);expect(r.margins).toHaveLength(1);expect(r.hasRotationData).toBe(false);});
 it('counts FEFO lots once instead of catalog expiry',()=>{const lot={id:'a',productId:1,expiry:'2027-01-01',quantityRemaining:10,unitCost:4,lotCode:'L'} as InventoryLot;const r=buildIntelligence360({...base,lots:[lot],fefoIds:[1]});expect(r.expiryValue).toBe(40);expect(r.capital).toBe(40);});
 it('includes returns on their actual date',()=>{const sale={id:1,date:'2026-11-30',total:100,cost:60,profit:40,payment:'Efectivo',type:'minorista',items:[{productId:1,productName:'Producto',qty:1,revenue:100,cost:60}]} as SaleRecord;const adj={id:2,saleId:1,date:'2026-12-02',amount:100,netAmount:100,items:[{productId:1,quantity:1,unitPrice:100,unitCost:60,returnToStock:true}]} as SaleAdjustmentRecord;const r=buildIntelligence360({...base,sales:[sale],adjustments:[adj]});expect(r.monthTotals.revenue).toBe(-100);expect(r.topProducts[0].profit).toBe(-40);});
});
