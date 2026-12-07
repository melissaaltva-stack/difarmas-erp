import {useEffect,useRef,useState,type Dispatch,type SetStateAction} from 'react';
import {readWorkspace,writeWorkspace,recoverWorkspaceWrite,type WorkspaceScope,type WorkspaceRow} from '../services/accountWorkspace';
export const cloudWorkspacesEnabled=(userId:string)=>userId!=='farmi-demo-local' && import.meta.env.VITE_FARMI_CLOUD_WORKSPACES==='true';
export type WorkspaceOptions={enabled?:boolean;start?:boolean;active?:boolean};

// The owner (ActiveApp) is keyed by the authenticated user, role and workspace
// permissions. Keep the read, revision, write queue and dirty state alive
// across module navigation, but never across a different authorization scope.
export function useAccountWorkspace<T extends object>(userId:string,scope:WorkspaceScope,initial:()=>T,valid:(value:T)=>boolean,{enabled=true,start=true,active=true}:WorkspaceOptions={}){
 const cloud=enabled&&cloudWorkspacesEnabled(userId);
 const [value,setValue]=useState<T>(initial);
 const [loaded,setLoaded]=useState(!cloud);
 const [status,setStatus]=useState<'loading'|'ready'|'saving'|'error'>(cloud?'loading':'ready');
 const [error,setError]=useState('');
 const [attempt,setAttempt]=useState(0),[saveAttempt,setSaveAttempt]=useState(0);
 const recovering=useRef(false);
 const revision=useRef<string|null>(null),previous=useRef(''),queue=useRef(Promise.resolve()),blocked=useRef(false),mounted=useRef(false),pending=useRef(0);
 const opened=useRef(false);
 const confirmedValue=useRef<T|null>(null);
 const readRequest=useRef<Promise<WorkspaceRow<T>|null>|null>(null);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  if(!cloud||!start||loaded)return;
  let alive=true;
  // Reuse the in-flight request during React StrictMode effect replay and
  // when the user opens a module that is already being prefetched.
  const request=readRequest.current??(readRequest.current=readWorkspace<T>(userId,scope));
  void request.then(row=>{
   if(!alive)return;
   if(row&&!valid(row.payload))throw new Error('Los datos guardados no tienen el formato esperado. No se sobrescribieron.');
   revision.current=row?.revision??null;
   previous.current=row?JSON.stringify(row.payload):'';
   if(row){confirmedValue.current=row.payload;setValue(row.payload);}
   setLoaded(true);setStatus('ready');
  }).catch(e=>{if(alive){blocked.current=true;setStatus('error');setError(e instanceof Error?e.message:'Error de sincronización.');}});
  return()=>{alive=false;};
 },[cloud,start,loaded,userId,scope,attempt]);
 const retryLoad=()=>{
  if(!cloud||loaded||status!=='error')return;
  blocked.current=false;readRequest.current=null;setError('');setStatus('loading');setAttempt(n=>n+1);
 };
 const retrySave=async()=>{
  if(!cloud||!loaded||status!=='error'||recovering.current)return;
  recovering.current=true;setStatus('saving');setError('');
  // Wait for the failed write queue to settle before comparing with the server.
  // Keep the original local payload; only retry if remote still matches the last confirmed state.
  try{
   await queue.current;
   if(!mounted.current)return;
   revision.current=await recoverWorkspaceWrite(userId,scope,confirmedValue.current,value,valid);
   if(!mounted.current)return;
   previous.current=JSON.stringify(value);confirmedValue.current=value;blocked.current=false;
   setStatus('ready');setSaveAttempt(n=>n+1);
  }catch(e){if(mounted.current){blocked.current=true;setError(e instanceof Error?e.message:'No se pudo recuperar el guardado.');setStatus('error');}}
  finally{recovering.current=false;}
 };
 useEffect(()=>{
  if(!cloud||!loaded||blocked.current)return;
  if(active)opened.current=true;
  // A prefetch is strictly read-only. Do not initialize a missing server
  // record or import local drafts until the operator actually opens it.
  if(!opened.current)return;
  const serialized=JSON.stringify(value);
  if(serialized===previous.current){if(!pending.current&&confirmedValue.current!==null)confirmedValue.current=value;return;}
  previous.current=serialized;pending.current++;setStatus('saving');
  queue.current=queue.current.then(async()=>{
   if(blocked.current)return;
   revision.current=await writeWorkspace(userId,scope,value,revision.current);
   confirmedValue.current=value;
  }).catch(e=>{
   blocked.current=true;
   if(mounted.current){setError(e instanceof Error?e.message:'Error de guardado.');setStatus('error');}
  }).finally(()=>{
   pending.current--;
   if(mounted.current&&!blocked.current&&!pending.current)setStatus('ready');
  });
 },[cloud,loaded,value,userId,scope,active,saveAttempt]);
 useEffect(()=>{
  if(!cloud||!loaded||(status!=='saving'&&status!=='error'))return;
  const guard=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
  window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);
 },[cloud,loaded,status]);
 return {value,setValue:setValue as Dispatch<SetStateAction<T>>,cloud,loaded,status,error,retryLoad,retrySave,confirmed:!cloud||(loaded&&status==='ready'&&confirmedValue.current===value)};
}
