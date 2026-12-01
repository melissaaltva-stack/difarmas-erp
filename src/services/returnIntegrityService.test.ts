import {describe,it,expect} from 'vitest';
import {checkReturnLines,returnLineRequiresTaxReview} from './returnIntegrityService';
import type {SaleRecord,SaleLine} from '../domain/types';
const exempt:SaleLine={productId:1,productName:'A',category:'A',laboratory:'B',qty:2,unitPrice:100,unitCost:60,revenue:200,cost:120,profit:80,taxAmount:0,taxPercent:0,baseUnitsPerSale:1};
const taxed:SaleLine={...exempt,productId:2,taxAmount:30,taxPercent:15};
const sale:SaleRecord={id:1,total:430,cost:240,profit:160,payment:'Efectivo',type:'factura_estandar',date:'2026-12-01',taxTotal:30,items:[exempt,taxed]};
describe('return source line integrity',()=>{
 it('accepts an exempt line of a mixed invoice',()=>expect(checkReturnLines(sale,[exempt])).toBeNull());
 it('rejects a taxable line until gross tax refund is supported',()=>expect(checkReturnLines(sale,[taxed])).toContain('ISV'));
 it('blocks an ambiguous historical tax allocation',()=>expect(returnLineRequiresTaxReview({...sale,items:[{...exempt,taxAmount:undefined},taxed]},exempt)).toBe(true));
 it('blocks tax detail inconsistent with invoice total',()=>expect(returnLineRequiresTaxReview({...sale,taxTotal:50},exempt)).toBe(true));
 it('rejects forged return price and cost',()=>{expect(checkReturnLines(sale,[{...exempt,unitPrice:110}])).toContain('precio');expect(checkReturnLines(sale,[{...exempt,unitCost:61}])).toContain('costo')});
 it('rejects mismatched presentations and ambiguous original lines',()=>{expect(checkReturnLines(sale,[{...exempt,baseUnitsPerSale:10}])).toContain('identificar');expect(checkReturnLines({...sale,items:[exempt,exempt,taxed]},[exempt])).toContain('identificar')});
 it('supports historical exempt invoices without tax fields',()=>expect(checkReturnLines({...sale,taxTotal:undefined,items:[{...exempt,taxAmount:undefined,taxPercent:undefined}]},[exempt])).toBeNull());
});
