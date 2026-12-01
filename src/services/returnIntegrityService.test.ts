import {describe,it,expect} from 'vitest';
import {checkReturnLines,returnLineRequiresTaxReview,prepareReturn,matchesPreparedReturn} from './returnIntegrityService';
import type {SaleRecord,SaleLine,SaleAdjustmentRecord,Receivable} from '../domain/types';
const exempt:SaleLine={productId:1,productName:'A',category:'A',laboratory:'B',qty:2,unitPrice:100,unitCost:60,revenue:200,cost:120,profit:80,taxAmount:0,taxPercent:0,lineTotal:200,baseUnitsPerSale:1};
const taxed:SaleLine={...exempt,productId:2,taxAmount:30,taxPercent:15,lineTotal:230};
const sale:SaleRecord={id:1,total:430,cost:240,profit:160,payment:'Efectivo',type:'factura_estandar',date:'2026-12-01',taxTotal:30,items:[exempt,taxed]};
const req=(line:SaleLine,quantity=1)=>({...line,quantity});
const debt:Receivable={id:1,saleId:1,total:430,paid:0,customer:'Audit',date:'2026-12-01',dueDate:'2026-12-31'};
describe('return source line integrity',()=>{
 it('accepts an exempt line of a mixed invoice',()=>expect(checkReturnLines(sale,[req(exempt)])).toBeNull());
 it('calculates partial taxable refund',()=>expect(prepareReturn(sale,[req(taxed)])).toMatchObject({netAmount:100,taxAmount:15,amount:115,error:null}));
 it('calculates mixed full refund',()=>expect(prepareReturn(sale,[req(exempt,2),req(taxed,2)])).toMatchObject({netAmount:400,taxAmount:30,amount:430,error:null}));
 it('blocks an ambiguous historical tax allocation',()=>expect(returnLineRequiresTaxReview({...sale,items:[{...exempt,taxAmount:undefined},taxed]},exempt)).toBe(true));
 it('blocks tax detail inconsistent with invoice total',()=>expect(returnLineRequiresTaxReview({...sale,taxTotal:50},exempt)).toBe(true));
 it('rejects forged return price and cost',()=>{expect(checkReturnLines(sale,[req({...exempt,unitPrice:110})])).toContain('precio');expect(checkReturnLines(sale,[req({...exempt,unitCost:61})])).toContain('costo')});
 it('rejects mismatched presentations and ambiguous original lines',()=>{expect(checkReturnLines(sale,[req({...exempt,baseUnitsPerSale:10})])).toContain('identificar');expect(checkReturnLines({...sale,items:[exempt,exempt,taxed]},[req(exempt)])).toContain('identificar')});
 it('supports historical exempt invoices without tax fields',()=>expect(checkReturnLines({...sale,taxTotal:undefined,items:[{...exempt,taxAmount:undefined,taxPercent:undefined}]},[req(exempt)])).toBeNull());
 it('reconciles cumulative rounding across three returns',()=>{
  const line={...taxed,qty:3,unitPrice:100/3,revenue:100,taxAmount:15,lineTotal:115};const original={...sale,total:115,taxTotal:15,items:[line]};const history:SaleAdjustmentRecord[]=[];
  const results=[];
  for(let i=0;i<3;i++){const r=prepareReturn(original,[req(line)],history);expect(r.error).toBeNull();results.push(r.amount);history.push({id:i,saleId:1,invoiceNumber:'F1',type:'Devolución parcial',date:'2026-12-01',reason:'Audit',paymentMethod:'Efectivo',notes:'',items:[{...req(line),...r.lines[0],returnToStock:true}],amount:r.amount,netAmount:r.netAmount,taxAmount:r.taxAmount})}
  expect(results).toEqual([38.33,38.34,38.33]);expect(prepareReturn(original,[req(line)],history).error).toContain('supera');
 });
 it('rejects previously unreconciled taxable returns',()=>expect(prepareReturn(sale,[req(taxed)],[{id:1,saleId:1,invoiceNumber:'F1',type:'Devolución parcial',date:'2026-12-01',reason:'Audit',paymentMethod:'Efectivo',notes:'',amount:100,items:[{...req(taxed),returnToStock:false,netAmount:undefined,taxAmount:undefined}]}]).error).toContain('históricas'));
 it('allows credit covered by an unchanged outstanding balance',()=>expect(prepareReturn({...sale,payment:'Crédito'},[req(taxed)],[],debt).amount).toBe(115));
 it('splits paid credit into debt reduction and unpaid refund',()=>expect(prepareReturn({...sale,payment:'Crédito'},[req(taxed)],[],{...debt,paid:400})).toMatchObject({debtReduction:30,cashRefund:0,refundPending:85,error:null}));
 it('recognizes a fully paid credit as an unpaid refund',()=>expect(prepareReturn({...sale,payment:'Crédito'},[req(taxed)],[],{...debt,paid:430})).toMatchObject({debtReduction:0,cashRefund:0,refundPending:115,error:null}));
 it('records bank refund as an obligation, not a transfer',()=>expect(prepareReturn({...sale,payment:'Transferencia'},[req(taxed)])).toMatchObject({debtReduction:0,cashRefund:0,refundPending:115,error:null}));
 it('blocks notes, missing credit accounts and unknown methods',()=>{expect(prepareReturn({...sale,payment:'Crédito'},[req(taxed)],[],{...debt,creditNotes:1}).error).toBeTruthy();expect(prepareReturn({...sale,payment:'Crédito'},[req(taxed)]).error).toBeTruthy();expect(prepareReturn({...sale,payment:'Otro'},[req(taxed)]).error).toBeTruthy()});
 it('rejects tampered gross and tax allocations',()=>{const r=prepareReturn(sale,[req(taxed)]);const record:SaleAdjustmentRecord={id:1,saleId:1,invoiceNumber:'F1',type:'Devolución parcial',date:'2026-12-01',reason:'Audit',paymentMethod:'Efectivo',notes:'',amount:r.amount,netAmount:r.netAmount,taxAmount:r.taxAmount,debtReduction:r.debtReduction,cashRefund:r.cashRefund,refundPending:r.refundPending,items:[{...req(taxed),...r.lines[0],returnToStock:false}]};expect(matchesPreparedReturn(record,r)).toBe(true);expect(matchesPreparedReturn({...record,amount:116},r)).toBe(false);expect(matchesPreparedReturn({...record,refundPending:1},r)).toBe(false);expect(matchesPreparedReturn({...record,items:[{...record.items[0],taxAmount:16}]},r)).toBe(false)});
});
