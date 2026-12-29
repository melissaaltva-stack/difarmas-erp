import {describe,it,expect} from 'vitest';
import {purchaseLineAmounts,purchaseNetItem,purchaseInputAmountFromNet} from './purchaseTax';
import type {PurchaseItem} from '../domain/types';
const item=(unitCost:number,rate:number,qty=1)=>({id:1,unitCost,qty,purchaseTaxRate:rate,baseUnitsPerPurchase:5} as PurchaseItem);
describe('purchase price tax inclusion',()=>{
 it('extracts rather than adds ISV on gross input while retaining net unit cost',()=>{
  const line=item(115,15,2);
  expect(purchaseLineAmounts(line,true)).toEqual({subtotal:200,tax:30,total:230});
  expect(purchaseLineAmounts(item(100,15,2),false)).toEqual({subtotal:200,tax:30,total:230});
  expect(purchaseNetItem(line,true)).toMatchObject({unitCost:100,qty:2,baseUnitsPerPurchase:5,purchaseTaxRate:15});
  expect(line.unitCost).toBe(115);
 });
 it('does not change exempt prices; supports 18% and fractional net prices',()=>{
  expect(purchaseLineAmounts(item(20,0,3),true)).toEqual({subtotal:60,tax:0,total:60});
  expect(purchaseLineAmounts(item(118,18,3),true)).toEqual({subtotal:300,tax:54,total:354});
  const amount=purchaseLineAmounts(item(10,15,3),true);
  expect(amount.total).toBe(30);
  expect(amount.subtotal).toBeCloseTo(26.08695652,8);
  expect(amount.tax).toBeCloseTo(3.91304348,8);
  expect(purchaseInputAmountFromNet(100,15,true)).toBe(115);
  expect(purchaseInputAmountFromNet(100,15,false)).toBe(100);
 });
});
