import {requireSupabase} from './supabaseClient';
import {createBrowserJournal,JournalError} from '../../local/sync-candidate/browser-journal.mjs';

export const syncCandidateRequested=()=>import.meta.env.VITE_FARMI_SYNC_CANDIDATE==='true';
type Revision={inventory_revision:string;personal_revision:string|null};
type Result={data:any;error:any};
let journal:ReturnType<typeof createBrowserJournal>|undefined;
function mode(): 'local'|'cloud' {
 const url=import.meta.env.VITE_SUPABASE_URL?.trim(),requested=import.meta.env.VITE_FARMI_SYNC_CANDIDATE_MODE;
 if(import.meta.env.VITE_FARMI_SHARED_INVENTORY!=='true')throw new Error('Se requiere inventario compartido para sincronizar.');
 if(requested==='local'&&import.meta.env.VITE_FARMI_LOCAL==='true'&&import.meta.env.VITE_FARMI_SYNC_PREVIEW!=='true'&&url==='http://127.0.0.1:15421'&&location.origin==='http://127.0.0.1:4181')return 'local';
 if(requested==='cloud'&&import.meta.env.VITE_FARMI_LOCAL!=='true'&&url==='https://euqvcpoicbyzdhemzlwu.supabase.co'&&location.protocol==='https:')return 'cloud';
 throw new Error('Perfil de sincronización no autorizado.');
}
const revision=(v:unknown):v is Revision=>!!v&&typeof v==='object'&&typeof (v as Revision).inventory_revision==='string'&&((v as Revision).personal_revision===null||typeof (v as Revision).personal_revision==='string');
/** Existing RPCs keep their old behavior by default. Active candidate
 * writes can never fall back to an unjournalled mutation. */
export async function syncCandidateRpc(name:string,args:Record<string,unknown>,baseline?:unknown):Promise<Result>{
 if(!syncCandidateRequested())return requireSupabase().rpc(name,args);
 try{
  const active=mode(),client=requireSupabase();
  const {data:sessionResult,error:sessionError}=await client.auth.getSession();
  const session=sessionResult.session;
  if(sessionError||!session?.user?.id||!session.access_token)throw new Error('Sesión local o remota no verificada.');
  let rev:unknown={inventory_revision:args.p_inventory_revision,personal_revision:args.p_personal_revision};
  if(!revision(rev)){
   const r=await client.rpc('farmi_sync_browser_revision_candidate');
   if(r.error)throw new Error('No se confirmó la revisión para sincronizar.');
   rev=r.data;
  }
  if(!revision(rev))throw new Error('Revisión de sincronización no confirmada.');
  if(!navigator.locks||!globalThis.crypto?.subtle)throw new Error('El navegador no permite proteger el registro de operaciones.');
  journal??=createBrowserJournal({mode:active,storage:localStorage,withLock:(key,fn)=>navigator.locks.request(key,()=>fn())});
  const data=await journal.submit({userId:session.user.id,token:session.access_token,name,args,revision:rev,baseline});
  return {data,error:null};
 }catch(e){return {data:null,error:{code:e instanceof JournalError?e.code:'FARMI_SYNC_BLOCKED',message:e instanceof Error?e.message:'No se confirmó la sincronización.'}}}
}

// Query a pending operation's exact durable receipt before recovering a
// second-stage draft. No request means no mutation; unknown stays pending.
export async function reconcileSyncCandidatePending():Promise<'none'|'committed'|'cancelled'|'unknown'>{
 if(!syncCandidateRequested())return 'none';
 const active=mode(),client=requireSupabase(),{data,error}=await client.auth.getSession();
 if(error||!data.session?.user.id||!data.session.access_token)throw Error('Sesión no verificada.');
 if(!navigator.locks||!globalThis.crypto?.subtle)throw Error('No se puede proteger la reconciliación.');
 journal??=createBrowserJournal({mode:active,storage:localStorage,withLock:(key,fn)=>navigator.locks.request(key,()=>fn())});
 return journal.reconcile({userId:data.session.user.id,token:data.session.access_token}) as Promise<'none'|'committed'|'cancelled'|'unknown'>;
}


export function hasSyncCandidatePending(userId:string):boolean{
 if(!syncCandidateRequested())return false;
 try{return localStorage.getItem('farmi-sync-pending-v1:'+mode()+':'+userId)!==null}catch{return false}
}
export async function discardSyncCandidatePending():Promise<'none'|'committed'|'cancelled'|'unknown'>{
 if(!syncCandidateRequested())return 'none';
 const active=mode(),client=requireSupabase(),{data,error}=await client.auth.getSession();
 if(error||!data.session?.user.id||!data.session.access_token)throw Error('Sesión no verificada.');
 if(!navigator.locks||!globalThis.crypto?.subtle)throw Error('No se puede proteger la reconciliación.');
 journal??=createBrowserJournal({mode:active,storage:localStorage,withLock:(key,fn)=>navigator.locks.request(key,()=>fn())});
 return journal.discard({userId:data.session.user.id,token:data.session.access_token});
}
