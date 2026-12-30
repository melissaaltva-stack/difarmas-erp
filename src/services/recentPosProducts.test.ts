import {describe,it,expect} from 'vitest';
import type {Product,SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import {recentPosProducts} from './recentPosProducts';
const products=Array.from({length:32},(_,i)=>({id:i+1,code:'P'+(i+1),name:'Actual '+(i+1),stock:10} as Product));
const sale=(id:number,day:number,ids:number[]):SaleRecord=>({id,date:new Date(Date.UTC(2026,11,day)).toISOString(),type:'minorista',payment:'Efectivo',total:20,cost:10,profit:10,items:ids.map(productId=>({productId,productName:'Histórico',qty:1,unitPrice:20,unitCost:10} as NonNullable<SaleRecord['items']>[number]))});
const adj=(saleId:number,type:SaleAdjustmentRecord['type'],productId:number,quantity=1,baseUnitsPerSale=1)=>({saleId,type,items:[{productId,quantity,baseUnitsPerSale}]} as SaleAdjustmentRecord);
describe('recent POS products',()=>{
 it('returns at most 25 distinct current catalog products, most recent first regardless of input order',()=>{
  const sales=Array.from({length:30},(_,i)=>sale(i+1,i+1,[i+1]));
  sales.push(sale(31,30,[30,29,30]));
  expect(recentPosProducts(products,sales.reverse(),[]).map(p=>p.id)).toEqual(Array.from({length:25},(_,i)=>30-i));
  expect(recentPosProducts(products,sales,[])[0]).toBe(products[29]);
 });
 it('does not invent recent products for empty or missing history',()=>{
  expect(recentPosProducts(products,[],[])).toEqual([]);
  expect(recentPosProducts(products,[{...sale(1,1,[1]),items:undefined},sale(2,2,[999]),{...sale(3,3,[1]),date:'invalid'}],[])).toEqual([]);
 });
 it('ignores archived and fully returned or annulled sales and includes earlier still-valid sales',()=>{
  const archived=products.map(p=>p.id===4?{...p,archivedAt:'2026-12-01'}:p);
  const sales=[sale(1,1,[1,2]),sale(2,2,[3,1]),sale(3,3,[4,5]),sale(4,4,[6])];
  expect(recentPosProducts(archived,sales,[adj(2,'Devolución parcial',1),adj(3,'Devolución total',5),adj(4,'Anulación',6)]).map(p=>p.id)).toEqual([3,1,2]);
 });
 it('counts returned base quantities for different presentations but keeps a partially sold product',()=>{
  const base=sale(1,1,[1,2]);base.items![0].baseUnitsPerSale=5;base.items![1].baseUnitsPerSale=5;
  expect(recentPosProducts(products,[base],[adj(1,'Devolución parcial',1,5),adj(1,'Devolución parcial',2,2)]).map(p=>p.id)).toEqual([2]);
 });
});
