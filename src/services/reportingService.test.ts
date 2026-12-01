import {describe,it,expect} from 'vitest';
import {businessDateKey,salesEvents,summarizeSales,receivableBalance,csvCell} from './reportingService';
import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';
const sale:SaleRecord={id:1,date:'2026-11-30T23:00:00Z',total:115,taxTotal:15,cost:60,profit:40,payment:'Efectivo',type:'factura_estandar',customer:'Cliente'};
const adjustment:SaleAdjustmentRecord={id:2,saleId:1,invoiceNumber:'F1',date:'2026-12-01T08:00:00Z',type:'Devolución parcial',reason:'Prueba',items:[{productId:1,productName:'Producto',quantity:1,unitPrice:25,unitCost:15,returnToStock:true}],amount:25,paymentMethod:'Efectivo',notes:''};
describe('reporting integrity',()=>{
 it('separates sales tax from revenue and margin',()=>expect(summarizeSales(salesEvents([sale]))).toEqual({amount:115,revenue:100,profit:40,margin:.4}));
 it('recognizes returns on their own date and restores actual returned cost',()=>{const e=salesEvents([sale],[adjustment]);expect(businessDateKey(e[1].date)).toBe('2026-12-01');expect(summarizeSales(e)).toEqual({amount:90,revenue:75,profit:30,margin:.4});expect(summarizeSales([e[1]]).margin).toBeNull()});
 it('does not recover cost for discarded items',()=>expect(summarizeSales(salesEvents([sale],[{...adjustment,items:[{...adjustment.items[0],returnToStock:false}]}])).profit).toBe(15));
 it('keeps source invoices unchanged',()=>{salesEvents([sale],[adjustment]);expect(sale.total).toBe(115);expect(sale.profit).toBe(40)});
 it('uses the Honduras day across UTC midnight',()=>{expect(businessDateKey('2026-12-02T03:00:00Z')).toBe('2026-12-01');expect(businessDateKey('2026-12-02T06:00:00Z')).toBe('2026-12-02');expect(businessDateKey('2026-12-02')).toBe('2026-12-02')});
 it('includes debit and credit notes in receivables',()=>expect(receivableBalance({total:100,paid:20,creditNotes:15,debitNotes:5})).toBe(70));
 it('neutralizes spreadsheet formulas without converting negative numbers',()=>{expect(csvCell('=1+1')).toBe('"\'=1+1"');expect(csvCell('  @SUM(A1)')).toBe('"\'  @SUM(A1)"');expect(csvCell('-25.50')).toBe('"-25.50"')});
});
