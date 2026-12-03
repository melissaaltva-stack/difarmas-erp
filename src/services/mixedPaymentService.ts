import type { PaymentMethodConfig, SalePayment, SaleRecord } from '../domain/types';
export type PaymentDraft={method:string;amount:string;reference:string};
export const toCents=(value:number)=>Math.round((value+Number.EPSILON)*100);
const validCents=(value:number)=>Number.isFinite(value)&&value>0&&Number.isSafeInteger(toCents(value))&&Math.abs(value*100-toCents(value))<0.000001;
export const defaultPosPaymentMethods:PaymentMethodConfig[]=[
 {id:'cash',name:'Efectivo',kind:'cash',active:true,requiresReference:false},
 {id:'transfer',name:'Transferencia',kind:'other',active:true,requiresReference:true},
 {id:'credit',name:'Crédito',kind:'credit',active:true,requiresReference:false},
];
export function prepareMixedPayment(drafts:readonly PaymentDraft[],methods:readonly PaymentMethodConfig[],total:number,minMethods=2):{payments:SalePayment[];received:number;change:number;error:string|null}{
 const fail=(error:string)=>({payments:[],received:0,change:0,error});
 if(!Number.isFinite(total)||!Number.isSafeInteger(toCents(total))||toCents(total)<=0)return fail('Total inválido.');
 const target=toCents(total),used=new Set<string>();
 if(drafts.length<minMethods)return fail(minMethods===1?'Selecciona una forma de pago.':'Selecciona al menos dos formas de pago.');
 const rows:SalePayment[]=[];
 for(const draft of drafts){
  const method=methods.find(m=>m.active&&m.name===draft.method&&m.kind!=='credit');
  const amount=Number(draft.amount);
  if(!method||method.kind==='credit'||used.has(method.name))return fail('Selecciona formas de pago diferentes y activas.');
  if(!validCents(amount))return fail('Ingresa un monto mayor que cero con hasta dos decimales por cada pago.');
  const reference=draft.reference.trim();
  if(method.requiresReference&&!reference)return fail('Ingresa la referencia de '+method.name+'.');
  if(reference.length>150)return fail('La referencia no puede superar 150 caracteres.');
  used.add(method.name);
  rows.push({method:method.name,kind:method.kind,amount:toCents(amount)/100,received:toCents(amount)/100,...(reference?{reference}:{})});
 }
 const received=rows.reduce((n,p)=>n+toCents(p.received),0);
 if(!Number.isSafeInteger(received))return fail('Monto recibido inválido.');
 if(received<target)return fail('Falta completar el pago.');
 const change=received-target;
 const cash=rows.filter(p=>p.kind==='cash').reduce((n,p)=>n+toCents(p.amount),0);
 if(change>0&&change>=cash)return fail('El excedente debe poder devolverse únicamente del efectivo recibido.');
 let remainingChange=change;
 for(const row of rows){if(row.kind==='cash'&&remainingChange){const deduction=Math.min(toCents(row.amount)-1,remainingChange);row.amount=(toCents(row.amount)-deduction)/100;remainingChange-=deduction;}}
 if(remainingChange)return fail('Reduce el monto en efectivo o ajusta la distribución de pagos.');
 return {payments:rows,received:received/100,change:change/100,error:null};
}
export function validateStoredMixedPayment(rows:readonly SalePayment[],methods:readonly PaymentMethodConfig[],total:number):SalePayment[]|null{
 const result=prepareMixedPayment(rows.map(p=>({method:p.method,amount:String(p.received),reference:p.reference??''})),methods,total,1);
 if(result.error||result.payments.length!==rows.length||result.payments.some((p,i)=>p.kind!==rows[i].kind||p.amount!==rows[i].amount))return null;
 return result.payments;
}
export function cashAmountForSale(sale:SaleRecord):number{
 return sale.payments?.length?sale.payments.filter(p=>p.kind==='cash').reduce((n,p)=>n+toCents(p.amount),0)/100:sale.payment==='Efectivo'?sale.total:0;
}
export function salePaymentLabel(sale:SaleRecord):string{
 return sale.payments?.length?sale.payments.map(p=>p.method+': L '+p.amount.toFixed(2)).join(' · '):sale.payment;
}
