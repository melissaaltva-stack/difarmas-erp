import {requireSupabase} from './supabaseClient';
import {syncCandidateRequested,syncCandidateRpc} from './syncCandidateRpc';
import type {CashDenominationCount} from '../domain/types';
import {parseCashAmount,type CashCorrectionScope} from './cashMovementEditing';

export type CashShift={
 id:string;ownerId:string;ownerName:string;openedAt:string;opening:number;closedAt:string|null;
 counted:number|null;difference:number|null;expected:number;incoming:number;outgoing:number;posSales:number;cashSales:number;entries:number;note:string;countDetails?:CashDenominationCount|null;
};
export type CashShiftStatus={enabled:boolean;canOpen:boolean;canReview:boolean;current:CashShift|null;history:CashShift[]};
export const cashShiftsConfigured=()=>import.meta.env.VITE_FARMI_CASH_SHIFTS==='true'||import.meta.env.VITE_SUPABASE_URL?.trim()==='https://euqvcpoicbyzdhemzlwu.supabase.co';
export function parseShiftAmount(text:string):number|null{
 const parsed=parseCashAmount(text);
 if(parsed!==null&&parsed<=99999999999.99)return parsed;
 return /^(?:HNL\s*|L\.?\s*)?0+(?:[.,]0{1,2})?$/i.test(text.trim())?0:null;
}
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const money=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=999999999999.99;
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const timestamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
function readShift(v:unknown):CashShift{
 if(!object(v)||!uuid(v.id)||!uuid(v.ownerId)||typeof v.ownerName!=='string'||!timestamp(v.openedAt)||
 ![v.opening,v.expected,v.incoming,v.outgoing,v.cashSales].every(money)||!Number.isSafeInteger(v.posSales)||!Number.isSafeInteger(v.entries)||
 typeof v.note!=='string'||(v.closedAt!==null&&!timestamp(v.closedAt))||
 (v.closedAt===null?(v.counted!==null||v.difference!==null):!money(v.counted)||!money(v.difference)))throw new Error('No se pudo verificar el turno de caja.');
 return v as CashShift;
}
export function validateCashShiftStatus(v:unknown):CashShiftStatus{
 if(!object(v)||typeof v.enabled!=='boolean'||typeof v.canOpen!=='boolean'||typeof v.canReview!=='boolean'||!Array.isArray(v.history)||v.history.length>60)throw new Error('No se pudo verificar la caja.');
 const current=v.current===null?null:readShift(v.current);
 if(current?.closedAt)throw new Error('El turno ya está cerrado.');
 return {enabled:v.enabled,canOpen:v.canOpen,canReview:v.canReview,current,history:v.history.map(readShift)};
}
export function canChargeWithShift(configured:boolean,status:CashShiftStatus|null,owner:string):boolean{
 return !configured||!!status&&(!status.enabled||status.canOpen&&status.current?.ownerId===owner&&status.current.closedAt===null);
}
async function request(name:string,args:Record<string,unknown>):Promise<CashShiftStatus>{
 if(syncCandidateRequested()&&name!=='farmi_cash_shift_status'){const saved=await syncCandidateRpc(name,args);if(saved.error)throw saved.error;return request('farmi_cash_shift_status',{p_company:false});}
 const {data,error}=await requireSupabase().rpc(name,args);
 if(error)throw error;
 return validateCashShiftStatus(data);
}
export const getCashShiftStatus=(company=false)=>request('farmi_cash_shift_status',{p_company:company});
export const openCashShift=(id:string,opening:number)=>request('farmi_open_cash_shift',{p_id:id,p_opening:opening});
export const closeCashShift=(id:string,counted:number,note:string,denominations?:CashDenominationCount)=>request('farmi_close_cash_shift',{p_id:id,p_counted:counted,p_note:note,p_denominations:denominations??null});

export async function getCashMovementCorrectionScope():Promise<CashCorrectionScope>{
 const {data,error}=await requireSupabase().rpc('farmi_cash_movement_correction_scope');
 if(error)throw error;
 if(!object(data)||typeof data.enabled!=='boolean'||!Array.isArray(data.eligibleIds)||!data.eligibleIds.every(id=>Number.isSafeInteger(id)&&id>0))throw new Error('No se pudo verificar el turno original.');
 return {enabled:data.enabled,eligibleIds:data.eligibleIds};
}
