import {useEffect,useRef,useState,type Dispatch,type SetStateAction} from 'react';
import {readWorkspace,writeWorkspace,type WorkspaceScope} from '../services/accountWorkspace';
export const cloudWorkspacesEnabled=(userId:string)=>userId!=='farmi-demo-local' && import.meta.env.VITE_FARMI_CLOUD_WORKSPACES==='true';
export function useAccountWorkspace<T extends object>(userId:string,scope:WorkspaceScope,initial:()=>T,valid:(value:T)=>boolean){
 const cloud=cloudWorkspacesEnabled(userId);
 const [value,setValue]=useState<T>(initial);
 const [loaded,setLoaded]=useState(!cloud);
 const [status,setStatus]=useState<'loading'|'ready'|'saving'|'error'>(cloud?'loading':'ready');
 const [error,setError]=useState('');
 const revision=useRef<string|null>(null),previous=useRef(''),queue=useRef(Promise.resolve()),blocked=useRef(false),mounted=useRef(false),pending=useRef(0);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  if(!cloud)return;
  let alive=true;
  void readWorkspace<T>(userId,scope).then(row=>{
   if(!alive)return;
   if(row&&!valid(row.payload))throw new Error('Los datos guardados no tienen el formato esperado. No se sobrescribieron.');
   revision.current=row?.revision??null;
   previous.current=row?JSON.stringify(row.payload):'';
   if(row)setValue(row.payload);
   setLoaded(true);setStatus('ready');
  }).catch(e=>{if(alive){blocked.current=true;setStatus('error');setError(e instanceof Error?e.message:'Error de sincronización.');}});
  return()=>{alive=false;};
 },[cloud,userId,scope]);
 useEffect(()=>{
  if(!cloud||!loaded||blocked.current)return;
  const serialized=JSON.stringify(value);
  if(serialized===previous.current)return;
  previous.current=serialized;pending.current++;setStatus('saving');
  queue.current=queue.current.then(async()=>{
   if(blocked.current)return;
   revision.current=await writeWorkspace(userId,scope,value,revision.current);
  }).catch(e=>{
   blocked.current=true;
   if(mounted.current){setError(e instanceof Error?e.message:'Error de guardado.');setStatus('error');}
  }).finally(()=>{
   pending.current--;
   if(mounted.current&&!blocked.current&&!pending.current)setStatus('ready');
  });
 },[cloud,loaded,value,userId,scope]);
 useEffect(()=>{
  if(!cloud||!loaded||(status!=='saving'&&status!=='error'))return;
  const guard=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);
 },[cloud,loaded,status]);
 return {value,setValue:setValue as Dispatch<SetStateAction<T>>,cloud,loaded,status,error};
}
