import {useEffect,useState} from 'react';
import {loadOperationalHistoryPage,loadOperationalHistoryExport,type HistoryFilters,type HistoryScope,type HistoryPage} from '../services/operationalHistoryPage';
import {recoveryRevision,sharedInventoryEnabled} from '../services/remoteErpState';
export function useOperationalHistory<T>(scope:HistoryScope,userId:string,enabled:boolean,filters:HistoryFilters,requested:number,localRows:T[]){
 const revision=enabled&&sharedInventoryEnabled()?recoveryRevision(userId):null;
 const [legacy,setLegacy]=useState(false),[result,setResult]=useState<{key:string;data:HistoryPage<T>}|null>(null),[failure,setFailure]=useState<{key:string;message:string}|null>(null),[retry,setRetry]=useState(0);
 const server=Boolean(revision)&&!legacy;
 const filterKey=JSON.stringify(filters);
 const key=JSON.stringify([scope,revision,filterKey,requested,retry]);
 useEffect(()=>{
  if(!server||!revision)return;
  let cancelled=false;
  const timer=window.setTimeout(()=>{void loadOperationalHistoryPage<T>(scope,revision,JSON.parse(filterKey) as HistoryFilters,requested).then(data=>{
   if(cancelled)return;if(data===null){setLegacy(true);return;}setResult({key,data});
  }).catch(cause=>{if(!cancelled)setFailure({key,message:cause instanceof Error?cause.message:'No se pudo consultar el historial.'});});},150);
  return()=>{cancelled=true;window.clearTimeout(timer);};
 },[server,scope,revision,filterKey,requested,key]);
 const ready=result?.key===key?result.data:null;
 const error=server&&failure?.key===key?failure.message:'';
 const loading=server&&!ready&&!error;
 const total=server?(ready?.total??0):localRows.length;
 const pages=Math.max(1,Math.ceil(total/25)),page=server?(ready?.page??requested):Math.min(requested,pages);
 const rows=server?(ready?.rows??[]):localRows.slice((page-1)*25,page*25);
 const loadRows=async()=>{if(!server)return localRows;if(!revision||!ready||error)throw new Error('Consulta el historial antes de exportar.');return loadOperationalHistoryExport<T>(scope,revision,JSON.parse(filterKey) as HistoryFilters,ready.total);};
 return {rows,page,pages,total,loading,error,loadRows,retry:()=>setRetry(n=>n+1)};
}
