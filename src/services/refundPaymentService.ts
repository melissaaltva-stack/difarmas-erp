import type {CashMovement,SaleAdjustmentRecord} from '../domain/types';
import {businessDateKey,roundMoney} from './reportingService';
export const refundPayments=(adjustmentId:number,movements:CashMovement[])=>movements.filter(m=>m.refundAdjustmentId===adjustmentId&&m.type==='Salida'&&((m.refundPaymentMethod==='Efectivo'&&m.category==='Reembolsos a clientes')||(m.refundPaymentMethod==='Transferencia'&&m.category==='Banco')));
export const refundPaid=(id:number,movements:CashMovement[])=>roundMoney(refundPayments(id,movements).reduce((sum,m)=>sum+m.amount,0));
export const refundBalance=(a:SaleAdjustmentRecord,movements:CashMovement[])=>Math.max(0,roundMoney((a.refundPending??0)-refundPaid(a.id,movements)));
export function buildRefundPayment(a:SaleAdjustmentRecord,movements:CashMovement[],amount:number,method:'Efectivo'|'Transferencia',reference:string,id:number,now=new Date(),closedDays:string[]=[]):CashMovement|null{
 const ref=reference.trim();
 if(!Number.isSafeInteger(id)||id<=0||movements.some(m=>m.id===id)||!Number.isFinite(amount)||amount<=0||!Number.isSafeInteger(Math.round(amount*100))||Math.abs(amount*100-Math.round(amount*100))>0.000001||amount>refundBalance(a,movements)||!ref||ref.length>120||movements.some(m=>m.refundReference?.trim().toLowerCase()===ref.toLowerCase())||!['Efectivo','Transferencia'].includes(method))return null;
 const today=businessDateKey(now);
 if(!today||today<businessDateKey(a.date)||(method==='Efectivo'&&closedDays.includes(today)))return null;
 return {id,type:'Salida',description:'Pago de reembolso factura '+a.invoiceNumber,amount:roundMoney(amount),category:method==='Efectivo'?'Reembolsos a clientes':'Banco',date:now.toISOString(),refundAdjustmentId:a.id,refundPaymentMethod:method,refundReference:ref};
}
