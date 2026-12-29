import {describe,it,expect} from 'vitest';
import type {SaleLine,SaleRecord} from '../domain/types';
import {invoiceTaxBreakdown,invoiceTaxRows} from './invoiceTaxBreakdown';
const line=(base:number,rate:0|15|18,tax=base*rate/100):SaleLine=>({productId:1,productName:'Prueba',category:'',laboratory:'',qty:1,unitPrice:base,unitCost:0,revenue:base,cost:0,profit:base,taxPercent:rate,taxAmount:tax,lineTotal:base+tax});
const sale=(items:SaleLine[],pos=false):SaleRecord=>({id:1,type:pos?'minorista':'factura_estandar',date:'2026-12-29',payment:'Efectivo',total:items.reduce((s,l)=>s+l.lineTotal!,0),taxTotal:items.reduce((s,l)=>s+l.taxAmount!,0),cost:0,profit:0,discountTotal:0,items,...(pos?{posPricingVersion:1}:{})});
describe('Desglose fiscal de factura guardada',()=>{
 it('separa exento, ambas bases e impuestos sin contar exoneración no registrada',()=>{
  const result=invoiceTaxBreakdown(sale([line(40,0),line(90,15),line(50,18)]));
  expect(result).toEqual({exempt:40,base15:90,isv15:13.5,base18:50,isv18:9,exonerated:0,rounding:0});
  expect(invoiceTaxRows(result).map(r=>r.label)).toEqual(['Exento','Gravado 15%','ISV 15%','Gravado 18%','ISV 18%','Importe exonerado']);
 });
 it('usa los importes de centavos guardados por POS y no recalcula su ISV global',()=>{
  expect(invoiceTaxBreakdown(sale([line(.05,15,.01),line(.05,15,.01),line(.03,18,.01)],true))).toEqual({exempt:0,base15:.1,isv15:.02,base18:.03,isv18:.01,exonerated:0,rounding:0});
 });
 it('declara por separado la diferencia de redondeo al presentar importes históricos a dos decimales',()=>{
  const s=sale([line(.04,15),line(.04,18)]);
  expect(invoiceTaxBreakdown(s)).toMatchObject({base15:.04,isv15:.01,base18:.04,isv18:.01,rounding:-.01});
 });
 it('no infiere tasas, exenciones ni importes faltantes de ventas históricas',()=>{
  const recorded=sale([line(100,15)]);
  for(const s of [{...recorded,items:[]},{...recorded,items:[{...recorded.items![0],taxPercent:undefined}]},{...recorded,taxTotal:undefined},{...recorded,total:116},{...recorded,items:[{...recorded.items![0],taxAmount:0}]}])expect(invoiceTaxBreakdown(s)).toBeNull();
  expect(invoiceTaxRows(null).every(row=>row.amount===undefined)).toBe(true);
 });
});
