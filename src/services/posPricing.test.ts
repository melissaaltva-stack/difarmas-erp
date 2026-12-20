import {describe,it,expect} from 'vitest';
import type {CartItem} from '../domain/types';
import {catalogPosTaxes,posLineAmounts,resolvePosTax,summarizePosPricing} from './posPricing';
import {buildSaleRecord} from './salesService';
import {prepareReturn} from './returnIntegrityService';
const product=(override:Partial<CartItem>={}):CartItem=>({id:1,code:'X',name:'Prueba',category:'Prueba',laboratory:'Prueba',presentation:'Unidad',cost:10,retail:20,wholesale:15,stock:5,minStock:0,lot:'A',expiry:'2099-01-01',supplier:'',qty:1,price:20,originalUnitPrice:20,effectiveDiscountPercent:0,priceIncludesTax:false,...override});
describe('POS tax pricing',()=>{
 it('uses the catalog rate, not the stale draft or a default',()=>{
  const old=product({taxEnabled:false});
  expect(catalogPosTaxes([old],[product({taxEnabled:true,taxRate:18})])).toEqual([{rate:18}]);
  expect(resolvePosTax(old)).toEqual({rate:0});
  expect(resolvePosTax(product({taxEnabled:true,taxRate:15}))).toEqual({rate:15});
  expect(resolvePosTax(product({taxEnabled:true,taxRate:0})).error).toBeTruthy();
  expect(resolvePosTax(product({taxEnabled:true})).error).toBeTruthy();
  expect(resolvePosTax(product({priceIncludesTax:true,taxEnabled:true,taxRate:15})).error).toBeTruthy();
  expect(catalogPosTaxes([old],[])[0].error).toBeTruthy();
 });
 it('calculates 15% and 18% after discounts, with untaxed items and net profit',()=>{
  const sold=[product({qty:2,price:18,taxEnabled:true,taxRate:15,effectiveDiscountPercent:10}),product({id:2,taxEnabled:true,taxRate:18}),product({id:3,taxEnabled:false})];
  expect(summarizePosPricing(sold)).toMatchObject({subtotal:80,discountTotal:4,netTotal:76,taxTotal:9,isv15:5.4,isv18:3.6,total:85});
  const sale=buildSaleRecord(sold,'Efectivo','minorista');
  expect(sale).toMatchObject({type:'minorista',posPricingVersion:1,total:85,taxTotal:9,discountTotal:4,profit:36,cost:40});
  expect(sale.items?.[0]).toMatchObject({qty:2,baseUnitPrice:20,unitPrice:18,taxPercent:15,taxAmount:5.4,lineTotal:41.4,revenue:36,profit:16});
 });
 it('rounds per line so cent totals and return amounts reconcile',()=>{
  const a=posLineAmounts(0.05,1,0,15);
  expect(a).toMatchObject({netTotal:.05,taxAmount:.01,lineTotal:.06});
  const sold=[product({price:.05,originalUnitPrice:.05,cost:0,taxEnabled:true,taxRate:15}),product({id:2,price:.05,originalUnitPrice:.05,cost:0,taxEnabled:true,taxRate:15})];
  const sale=buildSaleRecord(sold,'Efectivo','minorista');
  expect(sale).toMatchObject({total:.12,taxTotal:.02,profit:.1});
  const result=prepareReturn(sale,sale.items!.map(l=>({productId:l.productId,quantity:l.qty,unitPrice:l.unitPrice,unitCost:l.unitCost,baseUnitsPerSale:l.baseUnitsPerSale})));
  expect(result).toMatchObject({error:null,amount:.12,netAmount:.1,taxAmount:.02});
 });
 it('rounds discount and tax without double charging or floating-cent drift',()=>{
  expect(posLineAmounts(19.99,3,13.5,18)).toMatchObject({subtotal:59.97,discountAmount:8.1,netTotal:51.87,taxAmount:9.34,lineTotal:61.21});
  expect(posLineAmounts(20,1,100,15)).toMatchObject({netTotal:0,taxAmount:0,lineTotal:0});
  expect(()=>summarizePosPricing([product({priceIncludesTax:true})])).toThrow();
 });
});
