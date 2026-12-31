import type {CashDenominationCount} from '../domain/types';
import {useCallback,useEffect,useRef,useState} from 'react';
import {canChargeWithShift,cashShiftsConfigured,closeCashShift,getCashShiftStatus,openCashShift,type CashShiftStatus} from '../services/cashShifts';

export function useCashShifts(userId:string,demoMode:boolean,remoteReady:boolean){
 const configured=!demoMode&&cashShiftsConfigured();
 const [status,setStatus]=useState<CashShiftStatus|null>(null);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const generation=useRef(0),operation=useRef(false),companyRef=useRef(false);
 const refresh=useCallback(async(company=companyRef.current):Promise<CashShiftStatus|null>=>{
  if(!configured||!remoteReady)return null;
  if(operation.current)return null;
  companyRef.current=company;const sequence=++generation.current;
  try{
   const next=await getCashShiftStatus(company);
   if(sequence!==generation.current)return null;
   setStatus(next);setError('');return next;
  }catch{
   if(sequence===generation.current){setStatus(null);setError('No se pudo verificar la caja con el servidor. Reintenta antes de facturar.');}
   return null;
  }
 },[configured,remoteReady,userId]);
 useEffect(()=>{
  if(!configured||!remoteReady){setStatus(null);return;}
  void refresh();
  const update=()=>{if(document.visibilityState==='visible')void refresh();};
  const timer=window.setInterval(update,20000);
  window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);
  return()=>{++generation.current;window.clearInterval(timer);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);};
 },[refresh,configured,remoteReady]);
 async function mutate(fn:()=>Promise<CashShiftStatus>){
  if(operation.current||!configured||!remoteReady)return false;
  operation.current=true;++generation.current;companyRef.current=false;setBusy(true);setError('');
  try{const next=await fn();setStatus(next);return true;}
  catch{setError('No se confirmó el cambio de caja. Comprueba el turno antes de repetir.');setStatus(null);return false;}
  finally{operation.current=false;setBusy(false);}
 }
 const verify=async(expected:string|undefined)=>{
  if(!configured)return {ok:true,shiftId:undefined};
  const next=await refresh();
  const id=next?.enabled?next.current?.id:undefined;
  return {ok:canChargeWithShift(configured,next,userId)&&id===expected,shiftId:id};
 };
 return {configured,status,error,busy,refresh,verify,canCharge:canChargeWithShift(configured,status,userId)&&(!configured||remoteReady&&!busy),open:(id:string,amount:number)=>mutate(()=>openCashShift(id,amount)),close:(id:string,amount:number,note:string,denominations?:CashDenominationCount)=>mutate(()=>closeCashShift(id,amount,note,denominations))};
}
export type CashShiftController=ReturnType<typeof useCashShifts>;
