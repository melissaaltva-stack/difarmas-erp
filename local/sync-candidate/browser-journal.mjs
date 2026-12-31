// Browser-only candidate writer. Never imports service keys or signs device
// frames. Only the same-origin authenticated journal route can mutate data.
import {chunkBytes,maxStagedBytes,stagedKind} from './staged-payload.mjs';
import {planRpcSyncCommand} from './command-routing.mjs';
import {validRevision,revisionOf,settlementResultOf} from './revision-contract.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
const json=x=>JSON.parse(JSON.stringify(x));
function requiresStage(command,bytes){
 return bytes.length>750000||command.kind==='catalog.batch'&&['import','archive'].includes(command.payload.mode)&&command.payload.addedProducts.length+command.payload.changedProducts.length>250;
}
function encodeBytes(bytes){
 let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);
}
function canonical(value){
 function walk(v,depth){
  if(depth>40)throw Error('Operación demasiado compleja.');
  if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);
  if(typeof v==='number'){ensure(Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER,'Número inválido.');return JSON.stringify(v)}
  if(Array.isArray(v))return '['+v.map(x=>walk(x,depth+1)).join(',')+']';
  ensure(v&&typeof v==='object','Campo inválido.');
  const keys=Object.keys(v).sort();ensure(!keys.some(k=>['__proto__','constructor','prototype'].includes(k)),'Campo inválido.');
  return '{'+keys.map(k=>JSON.stringify(k)+':'+walk(v[k],depth+1)).join(',')+'}';
 }
 return walk(value,0);
}
async function fingerprint(value){
 const bytes=new TextEncoder().encode(canonical(value));
 ensure(bytes.length<=maxStagedBytes,'Operación demasiado grande; no se guardó ninguna parte.');
 return Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export class JournalError extends Error{
 constructor(code,message){super(message);this.code=code;}
}
const uncertain=()=>new JournalError('FARMI_SYNC_UNCONFIRMED','No se confirmó la operación. Reintenta exactamente la misma acción antes de registrar otra.');
export function createBrowserJournal({mode,storage,withLock,fetchImpl=fetch,clock=Date.now}){
 ensure(['local','cloud'].includes(mode)&&storage&&typeof withLock==='function'&&typeof fetchImpl==='function','Configuración de sincronización inválida.');
 const endpoint=mode==='local'?'/api/farmi-sync-local-candidate':'/api/farmi-sync-candidate';
 return {
  async reconcile({userId,token}){
   ensure(uuid(userId)&&typeof token==='string'&&/^[A-Za-z0-9._~-]{1,8192}$/.test(token),'Sesión inválida.');
   const key='farmi-sync-pending-v1:'+mode+':'+userId;
   return withLock(key,async()=>{
    let p;try{const raw=storage.getItem(key);if(raw===null)return 'none';p=JSON.parse(raw);}catch{throw new JournalError('FARMI_SYNC_STORAGE','No se puede verificar el registro pendiente de sincronización.')}
    ensure(p?.version===1&&uuid(p.operationId)&&hex(p.digest)&&typeof p.occurredAt==='string'&&Number.isFinite(Date.parse(p.occurredAt)),'Registro pendiente inválido.');
    try{
     const response=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action:'operation.status',operationId:p.operationId}),redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
     if(response.ok){const status=await response.json();if(status?.operationId===p.operationId&&status.status==='committed'){revisionOf(status);storage.removeItem(key);return 'committed';}if(status?.operationId===p.operationId&&status.status==='cancelled'){storage.removeItem(key);return 'cancelled';}}
    }catch{}
    return 'unknown';
   });
  },
  async discard({userId,token}){
   ensure(uuid(userId)&&typeof token==='string'&&/^[A-Za-z0-9._~-]{1,8192}$/.test(token),'Sesión inválida.');
   const key='farmi-sync-pending-v1:'+mode+':'+userId;
   return withLock(key,async()=>{
    let p;try{const raw=storage.getItem(key);if(raw===null)return 'none';p=JSON.parse(raw);}catch{throw new JournalError('FARMI_SYNC_STORAGE','No se puede verificar el registro pendiente.')}
    ensure(p?.version===1&&uuid(p.operationId)&&hex(p.digest)&&typeof p.occurredAt==='string'&&Number.isFinite(Date.parse(p.occurredAt)),'Registro pendiente inválido.');
    try{
     const response=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action:'operation.cancel',operationId:p.operationId}),redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(30000)});
     if(response.ok){const r=await response.json();if(r.operationId===p.operationId&&['committed','cancelled'].includes(r.status)){if(r.status==='committed')revisionOf(r);storage.removeItem(key);return r.status;}}
    }catch{}
    return 'unknown';
   });
  },
  async submit({userId,token,name,args,revision,baseline}){
   ensure(uuid(userId)&&typeof token==='string'&&/^[A-Za-z0-9._~-]{1,8192}$/.test(token)&&validRevision(revision),'Sesión o revisión inválida.');
   const key='farmi-sync-pending-v1:'+mode+':'+userId;
   return withLock(key,async()=>{
    let normalized,command;
    const now=new Date(clock()).toISOString();
    try{normalized=json(args);command=json(planRpcSyncCommand(name,normalized,now,baseline));}
    catch{throw new JournalError('FARMI_SYNC_UNSUPPORTED','Esta operación todavía no es compatible con la sincronización. No se modificaron datos.')}
    const initialBytes=new TextEncoder().encode(canonical(command.payload));
    if(initialBytes.length>maxStagedBytes||requiresStage(command,initialBytes)&&!stagedKind(command.kind))throw new JournalError('FARMI_SYNC_INVALID','Operación demasiado grande; no se guardó ninguna parte.');
    const intentPayload={...command.payload};delete intentPayload.occurredAt;
    const digest=await fingerprint({kind:command.kind,payload:intentPayload,revision});
    let pending;
    try{const raw=storage.getItem(key);pending=raw===null?null:JSON.parse(raw);}catch{throw new JournalError('FARMI_SYNC_STORAGE','No se puede verificar el registro pendiente de sincronización.')}
    if(pending!==null){
     ensure(pending?.version===1&&uuid(pending.operationId)&&hex(pending.digest)&&typeof pending.occurredAt==='string'&&Number.isFinite(Date.parse(pending.occurredAt)),'Registro de sincronización pendiente inválido.');
     if(pending.digest!==digest){
      // Do not send new commercial work after a lost response. A scoped
      // receipt lookup may establish the prior commit; ask the UI to reload
      // before attempting another operation, rather than replaying blindly.
      let confirmed=false,cancelled=false;
      try{
       const response=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action:'operation.status',operationId:pending.operationId}),redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
       if(response.ok){const status=await response.json();if(status?.status==='committed'&&status.operationId===pending.operationId){revisionOf(status);storage.removeItem(key);confirmed=true;}else if(status?.status==='cancelled'&&status.operationId===pending.operationId){storage.removeItem(key);cancelled=true;}}
      }catch{}
      if(cancelled)throw new JournalError('40001','La operación anterior no se registró. Recarga los datos y revisa el borrador antes de continuar.');
      if(confirmed)throw new JournalError('FARMI_SYNC_RECONCILED','La operación anterior fue confirmada. Recarga y verifica su resultado antes de registrar otra.');
      throw new JournalError('FARMI_SYNC_PENDING','Hay otra operación pendiente de confirmar. Revisa o reintenta esa operación antes de continuar.');
     }
    }
    const retry=pending!==null;
    if(!retry){
     pending={version:1,operationId:command.kind==='company.settlement'?command.payload.requestId:globalThis.crypto.randomUUID(),digest,occurredAt:now};
     ensure(uuid(pending.operationId),'Identificador de operación inválido.');
     const data=JSON.stringify(pending);
     try{storage.setItem(key,data);ensure(storage.getItem(key)===data,'No se pudo conservar registro pendiente.')}catch{throw new JournalError('FARMI_SYNC_STORAGE','No se pudo conservar el registro de sincronización; no se envió la operación.')}
    }
    command=json(planRpcSyncCommand(name,normalized,pending.occurredAt,baseline));
    if(command.kind==='workspace.personal')command.payload.newRevision=pending.operationId;
    const bytes=new TextEncoder().encode(canonical(command.payload));
    if(requiresStage(command,bytes)){
     ensure(stagedKind(command.kind)&&bytes.length<=maxStagedBytes,'Operación demasiado grande.');
     const manifest={sha256:Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''),bytes:bytes.length,chunks:Math.ceil(bytes.length/chunkBytes)};
     for(let i=0;i<manifest.chunks;i++){
      const chunk=encodeBytes(bytes.subarray(i*chunkBytes,(i+1)*chunkBytes));
      try{
       const res=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action:'operation.stage',operationId:pending.operationId,kind:command.kind,manifest,index:i,chunk}),redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(30000)});
       if(!res.ok)throw Error('Staging rejected');
       const ack=await res.json();ensure(ack?.operationId===pending.operationId&&ack.index===i&&ack.stored===true,'Staging not confirmed');
      }catch{throw uncertain()}
     }
     command={...command,payload:{staged:manifest}};
    }
    const body={action:mode==='cloud'?'mirror.enqueue':'operation.enqueue',operationId:pending.operationId,kind:command.kind,payload:command.payload,revision};
    let response;
    try{response=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body),redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(30000)});}catch{throw uncertain()}
    if(!response.ok){
     // A gateway can fail after the DB committed. Until a receipt lookup
     // or explicit reconciliation proves otherwise, preserve the operation on
     // every rejection, even across authority changes.
     if(response.status===409){
      if(mode==='local'){
       let cancelled=false;
       try{const status=await response.json();if(status?.status==='cancelled'&&status.operationId===pending.operationId){storage.removeItem(key);cancelled=true}}catch{}
       if(cancelled)throw new JournalError('40001','La operación no se registró. Recarga los datos y revisa el borrador.');
      }
      throw new JournalError('40001','No se confirmó el cambio: revisa la revisión y la autoridad de sincronización.');
     }
     if(response.status===403)throw new JournalError('42501','No tienes permiso vigente de sincronización para esta operación.');
     if(response.status===400)throw new JournalError('FARMI_SYNC_INVALID','Solicitud de sincronización rechazada.');
     throw uncertain();
    }
    let confirmed;
    try{
     const length=Number(response.headers.get('content-length')??0);ensure(Number.isFinite(length)&&length>=0&&length<=2*1024*1024,'Respuesta inválida.');
     const text=await response.text();ensure(new TextEncoder().encode(text).length<=2*1024*1024,'Respuesta inválida.');
     confirmed=JSON.parse(text);
     if(mode==='local')ensure(confirmed.operationId===pending.operationId&&Number.isSafeInteger(confirmed.epoch)&&Number.isSafeInteger(confirmed.sequence)&&confirmed.sequence>0,'Confirmación distinta.');
     else{const packet=confirmed.operation?.body;ensure(packet?.operationId===pending.operationId&&packet.actor===userId&&packet.kind===command.kind&&packet.direction==='cloud-to-local'&&canonical(packet.payload)===canonical(command.payload),'Confirmación distinta.')}
     const rev=revisionOf(confirmed),receipt=settlementResultOf(body,userId,confirmed.result);
     storage.removeItem(key);
     return {...rev,...(receipt??{}),...(command.kind==='workspace.personal'?{workspace_revision:pending.operationId}:{}),...(command.kind==='branch.save'?{branch_id:command.payload.id??pending.operationId}:{}),...(command.kind==='historical.review'?{confirmed:command.payload.confirm,source_code:command.payload.source,candidate_id:command.payload.candidate}:{})};
    }catch{throw uncertain()}
   });
  }
 };
}
