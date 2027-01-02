import type {CashMovement,CashClosure} from '../domain/types';
import {businessDateKey} from './reportingService';
import {validMoney} from './financeService';
export const cashMovementCategories=['Otros','Aporte','Retiro','Préstamo','Devolución','Banco'] as const;
export type CashMovementDraft=Pick<CashMovement,'type'|'description'|'amount'|'category'>;
// HNL: plain decimal or either conventional grouped decimal notation.
// Reject exponent, negative amounts, unsupported currencies and ambiguous
// 3 fractional digits. Never silently round money.
export function parseCashAmount(text:string):number|null{
 const value=text.trim().replace(/^(?:HNL|L\.?)[\s\u00a0]*/i,'').trim();
 let normalized:string;
 if(/^\d+(?:[.,]\d{1,2})?$/.test(value))normalized=value.replace(',','.');
 else if(/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(value))normalized=value.replace(/,/g,'');
 else if(/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(value))normalized=value.replace(/\./g,'').replace(',','.');
 else return null;
 const amount=Number(normalized);
 return validMoney(amount)&&amount>0?amount:null;
}
const manual=(m:CashMovement)=>cashMovementCategories.some(category=>category===m.category)&&
 !['refundAdjustmentId','refundPaymentMethod','refundReference','companyCashRequestId'].some(key=>Object.prototype.hasOwnProperty.call(m,key))&&
 (m.type==='Entrada'||m.type==='Salida')&&validMoney(m.amount)&&m.amount>0&&
 (m.cashCorrectionKind===undefined&&m.cashCorrectionOf===undefined||m.cashCorrectionKind==='replacement'&&Number.isSafeInteger(m.cashCorrectionOf));
export type CashCorrectionScope={enabled:boolean;eligibleIds:number[]};
export function canEditCashMovement(m:CashMovement,all:CashMovement[],closures:CashClosure[],now=new Date(),scope:CashCorrectionScope|null={enabled:false,eligibleIds:[]}):boolean{
 const today=businessDateKey(now);
 return scope!==null&&(!scope.enabled||scope.eligibleIds.includes(m.id))&&Boolean(today)&&manual(m)&&businessDateKey(m.date)===today&&
  !closures.some(c=>businessDateKey(c.date)===today)&&
  all.filter(row=>row.id===m.id).length===1&&
  !all.some(row=>row.cashCorrectionOf===m.id);
}
export function buildCashCorrection(original:CashMovement,draft:CashMovementDraft,all:CashMovement[],closures:CashClosure[],now:Date,reversalId:number,replacementId:number,scope?:CashCorrectionScope|null):[CashMovement,CashMovement]|null{
 if(!canEditCashMovement(original,all,closures,now,scope)||!manual({...draft,id:replacementId,date:now.toISOString()})||!draft.description.trim()||
  ![reversalId,replacementId].every(id=>Number.isSafeInteger(id)&&id>0)||reversalId===replacementId||all.some(row=>row.id===reversalId||row.id===replacementId))return null;
 const current=all.find(row=>row.id===original.id)!;
 if(current.amount!==original.amount||current.type!==original.type||current.category!==original.category||current.description!==original.description||current.date!==original.date)return null;
 if(draft.amount===original.amount&&draft.type===original.type&&draft.category===original.category&&draft.description.trim()===original.description)return null;
 const common={date:now.toISOString(),cashCorrectionOf:original.id};
 return [
  {...common,id:reversalId,type:original.type==='Entrada'?'Salida':'Entrada',amount:original.amount,category:original.category,description:'Reversión de movimiento #'+original.id+' · '+original.description,cashCorrectionKind:'reversal'},
  {...common,id:replacementId,type:draft.type,amount:draft.amount,category:draft.category,description:draft.description.trim(),cashCorrectionKind:'replacement'},
 ];
}
