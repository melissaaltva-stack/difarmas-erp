import {describe,it,expect} from 'vitest';
import {dashboardPeriod,buildDashboardSeries,documentPaymentDistribution,compareDashboardValue} from './dashboardPeriod';
import type {SaleRecord, PurchaseRecord, SaleAdjustmentRecord} from '../domain/types';
const sale=(id:number,date:string,total:number,profit:number,payment='Efectivo',payments?:SaleRecord['payments']):SaleRecord=>({id,date,total,profit,payment,payments,cost:total-profit,type:'minorista'});
const buy=(id:number,date:string,total:number):PurchaseRecord=>({id,date,total,supplier:'Proveedor de prueba',paymentMethod:'Efectivo'});
describe('Modular-style Dashboard scope',()=>{
 it('uses equal business-calendar periods, subtracts returns, includes purchase receipts only in scope',()=>{
  const s=[sale(1,'2026-12-26',115,50),sale(2,'2026-12-19',80,30),sale(3,'2026-12-20',40,20)];s[0].taxTotal=15;
  const a:SaleAdjustmentRecord={id:21,saleId:2,date:'2026-12-26',invoiceNumber:'F2',type:'Devolución parcial',reason:'Test',items:[],amount:23,netAmount:20,paymentMethod:'Efectivo',notes:''};
  const p=dashboardPeriod('2026-12-26','7');expect(p).toMatchObject({from:'2026-12-20',to:'2026-12-26',previousFrom:'2026-12-13',previousTo:'2026-12-19'});
  const result=buildDashboardSeries(p,s,[a],[buy(1,'2026-12-26',60),buy(2,'2026-12-19',40)],[{id:1,date:'2026-12-26',description:'Test',category:'Otro',amount:9}]);
  expect(result.current).toMatchObject({revenue:120,profit:50,purchases:60,net:41});expect(result.previous).toMatchObject({revenue:80,purchases:40});expect(result.days[result.days.length-1]).toMatchObject({revenue:80,purchases:60});
  expect(result.recent.map(row=>row.kind)).toContain('Devolución parcial');expect(result.recent.map(row=>row.kind)).toContain('Compra');
 });
 it('keeps zero comparisons honest and never treats an emitted credit sale or refunds as cash received',()=>{
  const rows=[sale(1,'2026-12-26',100,40,'Mixto',[{method:'Efectivo',kind:'cash',amount:40,received:50},{method:'Transferencia',kind:'other',amount:60,received:60}]),sale(2,'2026-12-26',50,20,'Crédito'),sale(3,'2026-12-26',10,3,'Mixto')];
  const result=documentPaymentDistribution(rows);expect(result.total).toBe(160);expect(result.count).toBe(3);expect(result.methods.map(({method,amount})=>[method,amount])).toEqual([['Efectivo',40],['Transferencia',60],['Crédito',50],['Sin desglose',10]]);
  expect(compareDashboardValue(5,0)).toBeNull();expect(compareDashboardValue(120,80)).toBe(50);expect(compareDashboardValue(0,80)).toBe(-100);
 });
 it('handles calendar month boundaries without a timezone shift',()=>{
  expect(dashboardPeriod('2026-01-02','month')).toMatchObject({from:'2026-01-01',previousFrom:'2025-12-30',previousTo:'2025-12-31'});
 });
});
