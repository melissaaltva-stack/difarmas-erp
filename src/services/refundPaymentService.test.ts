import {describe,it,expect} from 'vitest';
import {buildRefundPayment,refundBalance,refundPaid} from './refundPaymentService';
import type {SaleAdjustmentRecord,CashMovement} from '../domain/types';
const a:SaleAdjustmentRecord={id:1,saleId:2,invoiceNumber:'F1',type:'Devolución parcial',date:'2026-12-01T12:00:00Z',reason:'Audit',items:[],amount:115,refundPending:100,paymentMethod:'Crédito',notes:''};
const now=new Date('2026-12-02T12:00:00Z');
const pay=(amount:number,method:'Efectivo'|'Transferencia'='Efectivo',reference='ABC',history:CashMovement[]=[],id=3)=>buildRefundPayment(a,history,amount,method,reference,id,now);
describe('refund settlement',()=>{
 it('links an actual cash payment without editing the obligation',()=>{const m=pay(40)!;expect(m).toMatchObject({refundAdjustmentId:1,amount:40,category:'Reembolsos a clientes',refundReference:'ABC'});expect(refundBalance(a,[m])).toBe(60);expect(a.refundPending).toBe(100)});
 it('excludes transfers from physical cash',()=>expect(pay(40,'Transferencia')).toMatchObject({category:'Banco',refundPaymentMethod:'Transferencia'}));
 it('supports partial and final payment',()=>{const m=pay(40)!;const second=pay(60,'Transferencia','DEF',[m],4)!;expect(refundPaid(1,[m,second])).toBe(100);expect(refundBalance(a,[m,second])).toBe(0);expect(pay(1,'Efectivo','GHI',[m,second],5)).toBeNull()});
 it('rejects excess, zero and subcent payments',()=>{expect(pay(101)).toBeNull();expect(pay(0)).toBeNull();expect(pay(1.001)).toBeNull()});
 it('rejects duplicate receipt references and IDs',()=>{const m=pay(40)!;expect(pay(20,'Efectivo',' abc ',[m],4)).toBeNull();expect(pay(20,'Efectivo','DEF',[m],3)).toBeNull()});
 it('requires receipt reference',()=>expect(pay(20,'Efectivo',' ')).toBeNull());
 it('does not pay historical adjustments without an obligation',()=>expect(buildRefundPayment({...a,refundPending:undefined},[],10,'Efectivo','X',3,now)).toBeNull());
 it('blocks cash payment after day closure',()=>expect(buildRefundPayment(a,[],10,'Efectivo','X',3,now,['2026-12-02'])).toBeNull());
});
