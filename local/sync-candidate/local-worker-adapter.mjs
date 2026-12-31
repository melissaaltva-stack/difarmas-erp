// Candidate local-only adapter. Never put the local service role in browser
// code. The worker is a trusted OS process; the public UI uses user auth.
import {createClient} from '@supabase/supabase-js';
export function createLocalWorkerAdapter(rpc){
 if(typeof rpc!=='function')throw Error('Local worker RPC required');
 return {
  status:()=>rpc('farmi_sync_local_status_candidate',{}),
  binding:()=>rpc('farmi_sync_local_binding_candidate',{}),
  pendingMirrorAcks:limit=>rpc('farmi_sync_local_pending_mirror_acks_candidate',{p_limit:limit}),
  receiveCloud:packet=>rpc('farmi_sync_local_receive_cloud_candidate',{p_packet:packet}),
  confirmMirrorAck:receipt=>rpc('farmi_sync_local_confirm_mirror_ack_candidate',{p_receipt:receipt}),
  pendingOffline:limit=>rpc('farmi_sync_local_pending_offline_candidate',{p_limit:limit}),
  confirmOffline:receipt=>rpc('farmi_sync_local_confirm_offline_receipt_candidate',{p_receipt:receipt}),
  pendingHandoff:()=>rpc('farmi_sync_local_pending_handoff_candidate',{}),
  acceptHandoff:grant=>rpc('farmi_sync_local_accept_grant_candidate',{p_grant:grant}),
  readSeal:epoch=>rpc('farmi_sync_local_read_seal_candidate',{p_epoch:epoch}),
  completeReturn:receipt=>rpc('farmi_sync_local_complete_return_candidate',{p_receipt:receipt}),
  getGrant:packet=>rpc('farmi_sync_local_grant_candidate',{p_actor:packet.actor,p_epoch:packet.epoch,p_kind:packet.kind}),
  saveGrant:(envelope,cloudFingerprint)=>rpc('farmi_sync_local_save_grant_candidate',{p_envelope:envelope,p_cloud_fingerprint:cloudFingerprint})
 };
}
export function openLocalWorkerAdapter(apiUrl,serviceKey){
 const u=new URL(apiUrl);
 if(u.origin!=='http://127.0.0.1:15421'||u.pathname!=='/'||u.username||u.password||u.search||u.hash||typeof serviceKey!=='string'||serviceKey.length<20)throw Error('Expected dedicated local sync API');
 const client=createClient(u.origin,serviceKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 return createLocalWorkerAdapter(async(name,args)=>{
  const r=await client.rpc(name,args);if(r.error)throw Error('Local synchronization transaction not confirmed');return r.data;
 });
}

// Only a trusted server handles the service key and derives the actor
// from a verified local Auth token, not from the browser request body.
import {createPublicKey} from 'node:crypto';
import {canonical,publicFingerprint} from './signed-frame.mjs';
import {verifyActorGrantSignature} from './actor-grant.mjs';
import {validRevision,revisionOf,settlementResultOf} from './revision-contract.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const fields=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===ks.slice().sort().join('\0');
const localError={400:'Solicitud inválida.',403:'Cuenta o permiso de sincronización no válido.',405:'Método no permitido.',409:'Operación no disponible. Conserva el borrador y revisa la autoridad de conexión.',503:'No se confirmó la operación local.'};
const reject=status=>({status,body:{error:localError[status]}});
export function createLocalMutationGateway({device,cloudPublicKey,cloudFingerprint,clock=Date.now,verifyUser,rpc}){
 const pinned=cloudPublicKey?.type==='public'?cloudPublicKey:createPublicKey(cloudPublicKey);
 if(!uuid(device)||pinned.asymmetricKeyType!=='ed25519'||publicFingerprint(pinned)!==cloudFingerprint||typeof verifyUser!=='function'||typeof rpc!=='function')throw Error('Invalid local mutation configuration');
 return async function handle({method,authorization,body}){
  if(method!=='POST')return reject(405);
  if(body?.action==='operation.status'){
   if(!fields(body,['action','operationId'])||!uuid(body.operationId))return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    const status=await rpc('farmi_sync_local_operation_status_candidate',{p_actor:principal.id,p_operation:body.operationId});
    if(status?.operationId!==body.operationId||!['unknown','committed'].includes(status.status))return reject(503);
    return {status:200,body:status.status==='unknown'?{status:'unknown',operationId:body.operationId}:{status:'committed',operationId:body.operationId,...revisionOf(status)}};
   }catch{return reject(503)}
  }
  if(!fields(body,['action','operationId','kind','payload','revision'])||!validRevision(body.revision)||body.action!=='operation.enqueue'||!uuid(body.operationId)||typeof body.kind!=='string'||!/^([a-z]+\.)+[a-z]+$/.test(body.kind)||!body.payload||typeof body.payload!=='object'||Array.isArray(body.payload))return reject(400);
  try{if(Buffer.byteLength(canonical(body))>1100000)return reject(400);}catch{return reject(400)}
  if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
  try{
   const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
   const status=await rpc('farmi_sync_local_status_candidate',{});
   if(status?.device!==device||!Number.isSafeInteger(status.epoch)||status.authorityHolder!==device||status.sealed!==null)return reject(409);
   const actor=principal.id,epoch=status.epoch,kind=body.kind;
   const envelope=await rpc('farmi_sync_local_grant_candidate',{p_actor:actor,p_epoch:epoch,p_kind:kind});
   let grant;
   try{grant=verifyActorGrantSignature({actor,device,epoch,kind},envelope,{publicKey:pinned,fingerprint:cloudFingerprint,now:clock(),expectedDevice:device,expectedEpoch:epoch});}
   catch{return reject(403)}
   const result=await rpc('farmi_sync_local_enqueue_revision_candidate',{p_actor:actor,p_operation:body.operationId,p_kind:kind,p_payload:body.payload,p_inventory:body.revision.inventory_revision,p_personal:body.revision.personal_revision,p_grant:grant});
   const packet=result?.operation,revision=revisionOf(result);
   if(packet?.device!==device||packet.epoch!==epoch||packet.operationId!==body.operationId||packet.actor!==actor||packet.kind!==kind||canonical(packet.payload)!==canonical(body.payload)||!Number.isSafeInteger(packet.sequence)||packet.sequence<1)return reject(503);
   const detail=settlementResultOf(body,actor,result?.result);
   return {status:200,body:{operationId:packet.operationId,epoch,sequence:packet.sequence,...revision,...(detail?{result:detail}:{})}};
  }catch(e){return reject([403,409].includes(e?.status)?e.status:503)}
 };
}
export function createLocalSupabaseMutationGateway({apiUrl,serviceKey,...trust}){
 const u=new URL(apiUrl);
 if(u.origin!=='http://127.0.0.1:15421'||u.pathname!=='/'||u.username||u.password||u.search||u.hash||typeof serviceKey!=='string'||serviceKey.length<20)throw Error('Expected dedicated local sync API');
 const client=createClient(u.origin,serviceKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 return createLocalMutationGateway({...trust,
  verifyUser:async token=>{const r=await client.auth.getUser(token);return r.error||!r.data.user?null:{id:r.data.user.id}},
  rpc:async(name,args)=>{
   const r=await client.rpc(name,args);
   if(r.error){const status=r.error.code==='42501'?403:['40001','55000','P0001','23505','22023'].includes(r.error.code)?409:503;throw Object.assign(Error('Local transaction not confirmed'),{status})}
   return r.data;
  }
 });
}
