import {describe,it,expect} from 'vitest';
import {buildComparableProfitability} from './comparableProfitability';
import type {Product,SaleRecord,SaleAdjustmentRecord} from '../domain/types';
const line={productId:1,productName:'Producto histórico',category:'Analgesia',laboratory:'Lab',qty:2,baseUnitsPerSale:3,unitCost:30,unitPrice:50,revenue:100,cost:60,profit:40};
const sale=(id:number,date:string,overrides:Partial<SaleRecord>={}):SaleRecord=>({id,date,total:115,taxTotal:15,cost:60,profit:40,payment:'Efectivo',type:'factura_estandar',items:[line],...overrides});
const adjustment=(saleId:number,date:string,overrides:Partial<SaleAdjustmentRecord>={}):SaleAdjustmentRecord=>({id:saleId+100,saleId,date,invoiceNumber:'F-'+saleId,type:'Devolución parcial',reason:'Prueba',items:[{productId:1,productName:'Producto histórico',quantity:1,unitPrice:50,unitCost:30,netAmount:50,taxAmount:7.5,returnToStock:true}],amount:57.5,netAmount:50,taxAmount:7.5,paymentMethod:'Efectivo',notes:'',...overrides});
const base={sales:[] as SaleRecord[],adjustments:[] as SaleAdjustmentRecord[],products:[] as Product[],today:'2026-12-26',month:'2026-12',span:3 as const};
describe('comparative profitability',()=>{
 it('compares equivalent days in the previous month, keeping the complete monthly trend separate',()=>{
  const model=buildComparableProfitability({...base,sales:[sale(1,'2026-11-26T05:59:00Z'),sale(2,'2026-11-27'),sale(3,'2026-12-26'),sale(4,'2026-12-27')]});
  expect(model.current).toMatchObject({from:'2026-12-01',to:'2026-12-26',summary:{revenue:100,cost:60,profit:40,margin:.4}});
  expect(model.previous).toMatchObject({from:'2026-11-01',to:'2026-11-26',summary:{revenue:100,cost:60,profit:40,margin:.4}});
  expect(model.timeline.map(p=>p.month)).toEqual(['2026-10','2026-11','2026-12']);
  expect(model.timeline[1].summary?.revenue).toBe(200);
  expect(model.timeline[0].summary).toBeNull();
  expect(model.revenueChange).toBe(0);
 });
 it('selects 3, 6 or 12 real calendar months and caps previous partial month in leap years',()=>{
  const r=buildComparableProfitability({...base,today:'2024-03-30',month:'2024-03',span:12});
  expect(r.timeline).toHaveLength(12);
  expect(r.timeline[0].month).toBe('2023-04');
  expect(r.previous.to).toBe('2024-02-29');
  const historic=buildComparableProfitability({...base,today:'2026-12-26',month:'2026-02',span:6});
  expect(historic.current.to).toBe('2026-02-28');
  expect(historic.previous.to).toBe('2026-01-31');
  expect(historic.timeline).toHaveLength(6);
 });
 it('posts returns on the actual Honduras business date, without counting an original invoice outside the period',()=>{
  const original=sale(1,'2026-11-10');
  const adj=adjustment(1,'2026-12-01T06:00:00Z');
  const other=adjustment(2,'2026-12-01T05:59:00Z',{id:102});
  const r=buildComparableProfitability({...base,sales:[original,sale(2,'2026-11-15')],adjustments:[adj,other]});
  expect(r.current.summary).toMatchObject({revenue:-50,cost:-30,profit:-20,margin:null});
  expect(r.products[0]).toMatchObject({id:1,name:'Producto histórico',units:-3,revenue:-50,cost:-30,profit:-20,margin:null});
  expect(r.previous.summary?.revenue).toBe(200);
  expect(r.timeline.find(p=>p.month==='2026-11')?.summary?.revenue).toBe(150);
  expect(original.total).toBe(115);
 });
 it('does not reverse cost on discarded returns and does not read future events',()=>{
  const a=adjustment(1,'2026-12-05',{items:[{...adjustment(1,'2026-12-05').items[0],returnToStock:false}]});
  const r=buildComparableProfitability({...base,sales:[sale(1,'2026-12-03'),sale(2,'2026-12-31')],adjustments:[a]});
  expect(r.current.summary).toMatchObject({revenue:50,cost:60,profit:-10,margin:-.2});
  expect(r.products[0]).toMatchObject({units:3,revenue:50,cost:60,profit:-10});
 });
 it('reports absent history instead of inventing zero, missing product detail and orphan adjustments',()=>{
  const r=buildComparableProfitability({...base,sales:[sale(1,'2026-12-03',{items:undefined})],adjustments:[adjustment(999,'2026-12-04')]});
  expect(r.previous.summary).toBeNull();expect(r.revenueChange).toBeNull();expect(r.profitChange).toBeNull();
  expect(r.current.summary?.revenue).toBe(100);
  expect(r.products).toEqual([]);expect(r.current.missingDetail).toBe(1);expect(r.current.orphanAdjustments).toBe(1);
  expect(r.detailDifference).toMatchObject({revenue:100,profit:40});
 });
 it('preserves legacy item names and tracks tax adjustments requiring reconciliation',()=>{
  const s=sale(1,'2026-12-03',{items:[{...line,productName:'',name:'Nombre anterior'} as typeof line]});
  const a=adjustment(1,'2026-12-05',{taxAmount:undefined,netAmount:undefined,amount:50});
  const r=buildComparableProfitability({...base,sales:[s],adjustments:[a]});
  expect(r.current.taxWarnings).toBe(1);
  expect(r.products[0].name).toBe('Nombre anterior');
 });
 it('does not calculate percentage changes from a zero or negative baseline',()=>{
  const r=buildComparableProfitability({...base,sales:[sale(1,'2026-11-02',{total:0,taxTotal:0,cost:0,profit:0}),sale(2,'2026-12-02')]});
  expect(r.previous.summary?.revenue).toBe(0);expect(r.previous.summary?.margin).toBeNull();
  expect(r.revenueChange).toBeNull();expect(r.profitChange).toBeNull();
 });
});
