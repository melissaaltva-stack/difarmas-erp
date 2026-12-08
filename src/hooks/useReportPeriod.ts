import {useEffect,useState} from 'react';
import {readReportPeriod,type ReportPeriodScope} from '../services/reportPeriod';
import {requireSupabase} from '../services/supabaseClient';
import {recoveryRevision,sharedInventoryEnabled} from '../services/remoteErpState';

export function useReportPeriod(userId:string,enabled:boolean,scope:ReportPeriodScope|undefined,from:string,to:string){
 const revision=enabled&&scope&&(from||to)&&sharedInventoryEnabled()?recoveryRevision(userId):null;
 const [result,setResult]=useState<{key:string;rows:Record<string,unknown>[]|null}|null>(null);
 const [failure,setFailure]=useState<{key:string;message:string}|null>(null);
 const [attempt,setAttempt]=useState(0);
 const key=JSON.stringify([userId,revision,scope,from,to,attempt]);
 useEffect(()=>{
  if(!revision||!scope)return;
  let cancelled=false;
  const timer=window.setTimeout(()=>{void (async()=>{
   try{
    const client=requireSupabase();
    const rows=await readReportPeriod((name,args)=>client.rpc(name,args),revision,scope,from,to);
    if(!cancelled)setResult({key,rows});
   }catch(error){if(!cancelled)setFailure({key,message:error instanceof Error?error.message:'No se pudo consultar el reporte.'});}
  })();},150);
  return()=>{cancelled=true;window.clearTimeout(timer);};
 },[revision,scope,from,to,key]);
 const ready=!!revision&&result?.key===key;
 const error=revision&&failure?.key===key?failure.message:'';
 return {rows:ready?result.rows:null,loading:!!revision&&!ready&&!error,error,retry:()=>setAttempt(n=>n+1)};
}
