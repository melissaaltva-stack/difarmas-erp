import { describe,it,expect } from 'vitest';
import {prepareMixedPayment,validateStoredMixedPayment,cashAmountForSale} from './mixedPaymentService';
import type {PaymentMethodConfig,SaleRecord} from '../domain/types';
const methods:PaymentMethodConfig[]=[{id:'c',name:'Efectivo',kind:'cash',active:true,requiresReference:false},{id:'t',name:'Tarjeta',kind:'other',active:true,requiresReference:true},{id:'d',name:'Crédito',kind:'credit',active:true,requiresReference:false}];
const draft=(cash:string,card:string,reference='123')=>[{method:'Efectivo',amount:cash,reference:''},{method:'Tarjeta',amount:card,reference}];
describe('mixed checkout',()=>{
 it('validates single cash tender for standard invoices',()=>{const r=prepareMixedPayment([{method:'Efectivo',amount:'120',reference:''}],methods,100,1);expect(r.change).toBe(20);expect(r.payments[0].amount).toBe(100);expect(validateStoredMixedPayment(r.payments,methods,100)).toEqual(r.payments);});
 it('rejects overpayment on single card tender',()=>{expect(prepareMixedPayment([{method:'Tarjeta',amount:'120',reference:'123'}],methods,100,1).error).toBeTruthy();});
 it('splits one sale and counts only net cash',()=>{const r=prepareMixedPayment(draft('400','700'),methods,1000);expect(r.error).toBeNull();expect(r.change).toBe(100);expect(r.payments.map(p=>p.amount)).toEqual([300,700]);expect(cashAmountForSale({payment:'Mixto',total:1000,payments:r.payments} as SaleRecord)).toBe(300);expect(validateStoredMixedPayment(r.payments,methods,1000)).toEqual(r.payments);});
 it('rejects underpayment, noncash overpayment and missing reference',()=>{expect(prepareMixedPayment(draft('100','700'),methods,1000).error).toBeTruthy();expect(prepareMixedPayment(draft('100','1100'),methods,1000).error).toBeTruthy();expect(prepareMixedPayment(draft('300','700',''),methods,1000).error).toBeTruthy();});
 it('rejects duplicate methods, invalid decimals and credit',()=>{expect(prepareMixedPayment([draft('300','700')[0],draft('700','300')[0]],methods,1000).error).toBeTruthy();expect(prepareMixedPayment(draft('300.001','700'),methods,1000).error).toBeTruthy();expect(prepareMixedPayment([{method:'Crédito',amount:'300',reference:''},draft('300','700')[1]],methods,1000).error).toBeTruthy();});
 it('rejects tampered allocation',()=>{const r=prepareMixedPayment(draft('300','700'),methods,1000);expect(validateStoredMixedPayment(r.payments.map(p=>({...p,amount:500})),methods,1000)).toBeNull();});
});
