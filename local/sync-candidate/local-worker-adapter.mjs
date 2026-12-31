// Candidate local-only adapter. Never put the local service role in browser
// code. The worker is a trusted OS process; the public UI uses user auth.
import {randomBytes} from 'node:crypto';
import {stagedKind,validChunk} from './staged-payload.mjs';
import {ensureProviderStage,ensurePortalShadow} from './identity-provider.mjs';
import {createClient} from '@supabase/supabase-js';
export function createLocalWorkerAdapter(rpc,prepareProviderIdentity,preparePortalIdentity){
 if(typeof rpc!=='function')throw Error('Local worker RPC required');
 return {
  status:()=>rpc('farmi_sync_local_status_candidate',{}),
  cutoverState:()=>rpc('farmi_sync_cutover_local_state_candidate',{}),
  prepareOnline:(actor,body)=>rpc('farmi_sync_local_prepare_online_candidate',{p_actor:actor,p_operation:body.operationId,p_kind:body.kind,p_payload:body.payload,p_inventory:body.revision.inventory_revision,p_personal:body.revision.personal_revision}),
  finishOnline:(actor,id)=>rpc('farmi_sync_local_finish_online_candidate',{p_actor:actor,p_operation:id}),
  cancelOnline:(actor,intent)=>rpc('farmi_sync_local_cancel_online_candidate',{p_actor:actor,p_intent:intent}),
  binding:()=>rpc('farmi_sync_local_binding_candidate',{}),
  pendingMirrorAcks:limit=>rpc('farmi_sync_local_pending_mirror_acks_candidate',{p_limit:limit}),
  receiveCloud:async packet=>{
   if(packet.kind==='identity.provision'){
    if(typeof prepareProviderIdentity!=='function'||packet.operationId!==packet.payload?.targetId||await prepareProviderIdentity(packet.operationId,packet.payload.plan)!==true)throw Error('Local provider stage unconfirmed');
   }
   if(packet.kind==='portal.register'){
    if(typeof preparePortalIdentity!=='function'||packet.actor!=='00000000-0000-4000-8000-000000000000'||packet.direction!=='cloud-to-local'||await preparePortalIdentity(packet.payload?.userId,packet.payload?.email)!==true)throw Error('Local portal placeholder unconfirmed');
   }
   return rpc('farmi_sync_local_receive_cloud_candidate',{p_packet:packet});
  },
  identityProvisionStatus:(actor,id)=>rpc('farmi_sync_local_identity_provision_status_candidate',{p_actor:actor,p_request:id}),
  confirmMirrorAck:receipt=>rpc('farmi_sync_local_confirm_mirror_ack_candidate',{p_receipt:receipt}),
  outboxChunk:(packet,index)=>rpc('farmi_sync_local_outbox_chunk_candidate',{p_operation:packet.operationId,p_index:index}),
  mirrorMissing:packet=>rpc('farmi_sync_local_mirror_missing_candidate',{p_packet:packet}),
  mirrorStage:(packet,index,chunk)=>rpc('farmi_sync_local_mirror_stage_candidate',{p_packet:packet,p_index:index,p_chunk:chunk}),
  pendingOffline:limit=>rpc('farmi_sync_local_pending_offline_candidate',{p_limit:limit}),
  confirmOffline:receipt=>rpc('farmi_sync_local_confirm_offline_receipt_candidate',{p_receipt:receipt}),
  pendingHandoff:()=>rpc('farmi_sync_local_pending_handoff_candidate',{}),
  baseline:()=>rpc('farmi_sync_local_baseline_candidate',{}),
  storeHandoff:frame=>rpc('farmi_sync_local_store_handoff_request_candidate',{p_frame:frame}),
  cancelHandoff:(actor,cancellation)=>rpc('farmi_sync_local_cancel_handoff_candidate',{p_admin:actor,p_cancellation:cancellation}),
  allowedKinds:actor=>rpc('farmi_sync_local_allowed_kinds_candidate',{p_actor:actor}),
  requireAdmin:actor=>rpc('farmi_sync_local_require_admin_candidate',{p_actor:actor}),
  sealForActor:actor=>rpc('farmi_sync_local_seal_actor_candidate',{p_actor:actor}),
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
 },(id,plan)=>ensureProviderStage(client.auth.admin,id,plan,'Fl!'+randomBytes(32).toString('base64url')+'9',{allowFinalized:true}),(id,email)=>ensurePortalShadow(client.auth.admin,id,email,'Fl!'+randomBytes(32).toString('base64url')+'9'));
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
// Call under the same runtime mutex as the background mirror worker. A
// successful cloud response alone is insufficient; a durable local receipt
// with the actual local revision must exist before returning success.
export async function submitOnlineCommand({local,cloud,worker,getCloudAccessToken},actor,body){
 const token=await getCloudAccessToken(actor);
 if(typeof token!=='string'||!/^([A-Za-z0-9._~-]){1,8192}$/.test(token))throw Object.assign(Error('Cloud authentication required'),{status:403});
 const intent=await local.prepareOnline(actor,body);
 if(intent?.actor!==actor||intent.operationId!==body.operationId||intent.kind!==body.kind||canonical(intent.payload)!==canonical(body.payload))throw Error('Online intent mismatch');
 let outcome;
 try{outcome=await local.finishOnline(actor,body.operationId);}catch{}
 if(!outcome){
  let operation;
  try{({operation}=await cloud.enqueueOnline(intent,token))}
  catch(e){
   // Only a definitive cloud conflict starts negative reconciliation.
   // A timeout or authorization failure keeps the exact pending intent.
   if(e?.status!==409||typeof cloud.cancelOnline!=='function')throw e;
   const decision=await cloud.cancelOnline(intent,token);
   if(decision?.status==='cancelled'){
    if(canonical(decision.intent)!==canonical(intent)||await local.cancelOnline(actor,decision.intent)!==true)throw Error('Cancellation not confirmed locally');
    return {status:409,body:{status:'cancelled',operationId:body.operationId,error:'La operación no se registró. Actualiza los datos y revisa el borrador.'}};
   }
   if(decision?.status!=='committed')throw Error('Unknown online disposition');
   operation=decision.operation;
  }
  // Pull via the normal verification and ACK path, never directly apply a
  // packet that has not gone through the worker's durable sequence checks.
  await worker.runOnce();
  outcome=await local.finishOnline(actor,body.operationId);
  if(canonical(outcome.operation)!==canonical(operation))throw Error('Mirrored online receipt mismatch');
 }
 const packet=outcome.operation,revision=revisionOf(outcome);
 if(packet?.device!==intent.device||packet.epoch!==intent.epoch||packet.sequence!==intent.lastSequence+1||packet.operationId!==body.operationId||packet.actor!==actor||packet.kind!==body.kind||canonical(packet.payload)!==canonical(body.payload))throw Error('Online receipt mismatch');
 const detail=settlementResultOf(body,actor,outcome.result);
 return {status:200,body:{operationId:packet.operationId,epoch:packet.epoch,sequence:packet.sequence,...revision,...(detail?{result:detail}:{})}};
}
async function offlineControl(runtime,actor,action,device){
 const {local,cloud,worker,getCloudAccessToken,cloudFingerprint}=runtime;
 if(action!=='offline.authorize'&&await local.requireAdmin(actor)!==true)throw Object.assign(Error('Administrator required'),{status:403});
 let status=await local.status();
 if(status?.device!==device)throw Error('Unexpected local authority');
 if(action==='offline.return'){
  if(status.authorityHolder===null)return {authority:'cloud',authorized:false};
  if(status.authorityHolder!==device)throw Error('Unexpected authority');
  if(status.sealed===null){
   // Drain a bounded number of batches; the SQL seal independently checks
   // all acknowledgments. Never release if any actor grant is missing.
   for(let i=0;i<20;i++){const work=await worker.runOnce();if(work.blocked||work.busy)throw Object.assign(Error('Pending reconciliation'),{status:409});if(work.confirmed===0)break;}
   const seal=await local.sealForActor(actor),released=await cloud.releaseHandoff(seal);await local.completeReturn(released);
  }else await worker.runOnce();
  status=await local.status();if(status.authorityHolder!==null)throw Error('Return not confirmed');
  return {authority:'cloud',authorized:false};
 }
 const token=await getCloudAccessToken(actor);
 if(!token)throw Object.assign(Error('Cloud account required'),{status:403});
 if(action==='offline.acquire'&&status.authorityHolder===null){
  let request=await local.pendingHandoff(),grant;
  async function cancelOrRecover(proof){
   const decision=await cloud.cancelHandoff(proof,token);
   if(decision?.status==='granted')return decision.grant;
   if(decision?.status!=='cancelled'||await local.cancelHandoff(actor,decision.cancellation)!==true)throw Error('Handoff cancellation not confirmed');
   throw Object.assign(Error('Acquisition cancelled; catch up before retrying'),{status:409});
  }
  async function acquire(proof){
   try{return await cloud.acquireHandoff(proof,token)}
   catch(e){if(e?.status!==409)throw e;return cancelOrRecover(proof)}
  }
  if(request){
   if(request.body?.admin!==actor)throw Object.assign(Error('Other administrator handoff pending'),{status:409});
   try{grant=await cloud.recoverHandoff(request.body.requestId)}
   catch(e){
    if(e?.status!==409)throw e;
    const renewed=cloud.refreshHandoff(request);
    try{if(await local.storeHandoff(renewed)!==renewed.body.requestId)throw Error('Handoff request not stored');}
    catch{grant=await cancelOrRecover(request)}
    if(!grant){request=renewed;grant=await acquire(request)}
   }
  }else{
   for(let i=0;i<20;i++){const work=await worker.runOnce();if(work.blocked||work.busy)throw Object.assign(Error('Pending reconciliation'),{status:409});if(work.applied===0&&work.confirmed===0)break;}
   request=cloud.prepareHandoff(actor,await local.baseline());
   if(await local.storeHandoff(request)!==request.body.requestId)throw Error('Handoff request not durable');
   grant=await acquire(request);
  }
  if(await local.acceptHandoff(grant)!==grant.epoch)throw Error('Local grant not confirmed');
  status=await local.status();
 }
 if(status.authorityHolder!==device||status.sealed!==null)throw Object.assign(Error('Local authority unavailable'),{status:409});
 const kinds=await local.allowedKinds(actor);
 if(!Array.isArray(kinds)||kinds.length===0)throw Object.assign(Error('No offline permission'),{status:403});
 const grant=await cloud.createGrant(actor,status.epoch,kinds,token);
 if(await local.saveGrant(grant,cloudFingerprint)!==grant?.body?.grantId)throw Error('Actor authorization not saved');
 return {authority:'local',authorized:true};
}
export function createLocalMutationGateway({device,cloudPublicKey,cloudFingerprint,clock=Date.now,verifyUser,rpc,online,resetLocalPassword}){
 const pinned=cloudPublicKey?.type==='public'?cloudPublicKey:createPublicKey(cloudPublicKey);
 if(!uuid(device)||pinned.asymmetricKeyType!=='ed25519'||publicFingerprint(pinned)!==cloudFingerprint||typeof verifyUser!=='function'||typeof rpc!=='function')throw Error('Invalid local mutation configuration');
 return async function handle({method,authorization,body},runtimeOnline=online,runtimeHealth){
  if(method!=='POST')return reject(405);
  if(body?.action==='identity.pending'||body?.action==='identity.cancel'||body?.action==='identity.invite-mail'){
   const pending=body.action==='identity.pending',invite=body.action==='identity.invite-mail';
   if(!(pending?fields(body,['action']):invite?fields(body,['action','targetId'])&&uuid(body.targetId):fields(body,['action','operationId'])&&uuid(body.operationId)))return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id)||!runtimeOnline||await runtimeOnline.local.requireAdmin(principal.id)!==true)return reject(403);
    const status=await runtimeOnline.local.status();if(status?.device!==device||status.authorityHolder!==null||status.sealed!==null)return reject(409);
    const token=await runtimeOnline.getCloudAccessToken(principal.id);if(!token)return reject(403);
    const result=pending?await runtimeOnline.cloud.pendingIdentities(token):invite?await runtimeOnline.cloud.sendIdentityInvitation(body.targetId,token):await runtimeOnline.cloud.cancelIdentity(body.operationId,token);
    if(!(pending?Array.isArray(result?.pending):invite?result?.targetId===body.targetId&&['submitted','unknown'].includes(result.status):result?.status==='cancelled'&&result.operationId===body.operationId))return reject(503);
    return {status:200,body:result};
   }catch(e){return reject([403,409].includes(e?.status)?e.status:503)}
  }
  if(body?.action==='identity.create'){
   if(!fields(body,['action','operationId','plan','password'])||!uuid(body.operationId)||!fields(body.plan,['email','username','name','role','permissions'])||typeof body.password!=='string'||body.password.length<12||body.password.length>2048)return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    if(!runtimeOnline||await runtimeOnline.local.requireAdmin(principal.id)!==true)return reject(403);
    const status=await runtimeOnline.local.status();if(status?.device!==device||status.authorityHolder!==null||status.sealed!==null)return reject(409);
    const token=await runtimeOnline.getCloudAccessToken(principal.id);if(!token)return reject(403);
    const packet=await runtimeOnline.cloud.createIdentity(principal.id,body.operationId,body.plan,body.password,token);
    if(packet?.operationId!==body.operationId||packet.actor!==principal.id||packet.device!==device||packet.kind!=='identity.provision')return reject(503);
    for(let i=0;i<50;i++){
     if(await runtimeOnline.local.identityProvisionStatus(principal.id,body.operationId)===true)return {status:200,body:{userId:body.operationId}};
     const work=await runtimeOnline.worker.runOnce();if(work.blocked||work.busy||work.applied===0&&work.confirmed===0)break;
    }
    if(await runtimeOnline.local.identityProvisionStatus(principal.id,body.operationId)===true)return {status:200,body:{userId:body.operationId}};
    return reject(503);
   }catch(e){return reject([403,409].includes(e?.status)?e.status:503)}
  }
  if(body?.action==='identity.local-password'){
   if(!fields(body,['action','targetId','password'])||!uuid(body.targetId)||typeof body.password!=='string'||body.password.length<12||body.password.length>2048)return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    if(typeof resetLocalPassword!=='function')return reject(503);
    const status=await rpc('farmi_sync_local_status_candidate',{});
    if(status?.device!==device||status.sealed!==null||status.authorityHolder!==null&&status.authorityHolder!==device)return reject(409);
    if(await rpc('farmi_sync_local_password_authorize_candidate',{p_actor:principal.id,p_target:body.targetId})!==true)return reject(403);
    if(status.authorityHolder===null){
     const token=await runtimeOnline?.getCloudAccessToken?.(principal.id);
     if(!token||await runtimeOnline?.cloud?.authorizePassword?.(principal.id,body.targetId,token)!==true)return reject(403);
    }
    if(await resetLocalPassword(body.targetId,body.password)!==true)return reject(503);
    return {status:200,body:{message:'Contraseña local actualizada.'}};
   }catch(e){return reject([403,409].includes(e?.status)?e.status:503)}
  }
  if(body?.action==='sync.health'){
   if(!fields(body,['action']))return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    const counts=await rpc('farmi_sync_local_queue_health_candidate',{p_actor:principal.id});
    if(!fields(counts,['pendingWrites','pendingAcks','handoffPending'])||![counts.pendingWrites,counts.pendingAcks].every(x=>Number.isSafeInteger(x)&&x>=0)||typeof counts.handoffPending!=='boolean')return reject(503);
    const workerState=['connected','retrying','blocked','busy'].includes(runtimeHealth?.state)?runtimeHealth.state:'checking',lastChecked=typeof runtimeHealth?.lastChecked==='string'&&Number.isFinite(Date.parse(runtimeHealth.lastChecked))?runtimeHealth.lastChecked:null;
    return {status:200,body:{...counts,workerState,lastChecked}};
   }catch(e){return reject(e?.status===403?403:503)}
  }
  if(['offline.acquire','offline.authorize','offline.return'].includes(body?.action)){
   if(!fields(body,['action','confirmation'])||body.confirmation!==true)return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    if(!runtimeOnline)return reject(409);
    const result=await offlineControl(runtimeOnline,principal.id,body.action,device);return {status:200,body:result};
   }catch(e){return reject([403,409].includes(e?.status)?e.status:503)}
  }
  if(['online.authenticate','online.disconnect','online.status'].includes(body?.action)){
   const login=body.action==='online.authenticate';
   if(!fields(body,login?['action','email','password']:['action'])||login&&(typeof body.email!=='string'||body.email.length>320||typeof body.password!=='string'||body.password.length>2048))return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    const configured=!!runtimeOnline?.vault&&typeof runtimeOnline.getCloudAccessToken==='function';
    if(body.action==='online.status'){
     const status=await rpc('farmi_sync_local_status_candidate',{});
     if(status?.device!==device||status.authorityHolder!==null&&status.authorityHolder!==device)return reject(503);
     let connected=false;if(configured){try{connected=typeof runtimeOnline.vault.hasSession==='function'?await runtimeOnline.vault.hasSession(principal.id):!!await runtimeOnline.getCloudAccessToken(principal.id)}catch{}}
     return {status:200,body:{configured,connected,authority:status.authorityHolder===null?'cloud':status.sealed===null?'local':'returning'}};
    }
    if(!configured)return reject(409);
    if(login){await runtimeOnline.vault.authenticate(principal.id,body.email,body.password);return {status:200,body:{connected:true}}}
    await runtimeOnline.vault.disconnect(principal.id);return {status:200,body:{connected:false}};
   }catch{return reject(login?403:503)}
  }
  if(body?.action==='operation.stage'){
   if(!fields(body,['action','operationId','kind','manifest','index','chunk'])||!uuid(body.operationId)||!stagedKind(body.kind)||!validChunk(body.manifest,body.index,body.chunk))return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    const status=await rpc('farmi_sync_local_status_candidate',{});
    if(status?.device!==device||!Number.isSafeInteger(status.epoch)||status.sealed!==null)return reject(409);
    let grant=null,token=null;
    if(status.authorityHolder===device){
     const envelope=await rpc('farmi_sync_local_grant_candidate',{p_actor:principal.id,p_epoch:status.epoch,p_kind:body.kind});
     try{grant=verifyActorGrantSignature({actor:principal.id,device,epoch:status.epoch,kind:body.kind},envelope,{publicKey:pinned,fingerprint:cloudFingerprint,now:clock(),expectedDevice:device,expectedEpoch:status.epoch});}catch{return reject(403)}
    }else if(status.authorityHolder===null){
     if(!runtimeOnline)return reject(409);
     token=await runtimeOnline.getCloudAccessToken(principal.id);if(!token)return reject(403);
    }else return reject(409);
    if(await rpc('farmi_sync_stage_browser_candidate',{p_actor:principal.id,p_operation:body.operationId,p_kind:body.kind,p_manifest:body.manifest,p_index:body.index,p_chunk:body.chunk,p_grant:grant})!==true)return reject(503);
    if(token&&await runtimeOnline.cloud.stageBrowser(body.operationId,body.kind,body.manifest,body.index,body.chunk,token)!==true)return reject(503);
    return {status:200,body:{operationId:body.operationId,index:body.index,stored:true}};
   }catch(e){return reject([403,409].includes(e?.status)?e.status:503)}
  }
  if(body?.action==='operation.cancel'){
   if(!fields(body,['action','operationId'])||!uuid(body.operationId))return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    let status=await rpc('farmi_sync_cancel_pending_candidate',{p_actor:principal.id,p_operation:body.operationId,p_mode:'local'});
    if(status?.status==='cancelled'&&runtimeOnline&&typeof runtimeOnline.cloud.cancelBrowser==='function'){
     // Local intent was resolved atomically; clean any cloud-only partial
     // stage if connected. Expired uncommitted chunks are also reclaimed.
     try{const a=await runtimeOnline.local.status();if(a.authorityHolder===null){const token=await runtimeOnline.getCloudAccessToken(principal.id);if(token){const remote=await runtimeOnline.cloud.cancelBrowser(body.operationId,token);if(remote.status==='committed')return reject(409);}}}catch{}
    }
    if(status?.status==='online-pending'){
     if(!runtimeOnline||status.operationId!==body.operationId||status.intent?.operationId!==body.operationId||status.intent.actor!==principal.id)return reject(409);
     const access=await runtimeOnline.getCloudAccessToken(principal.id);if(!access)return reject(403);
     const decision=await runtimeOnline.cloud.cancelOnline(status.intent,access);
     if(decision?.status==='cancelled'){
      if(canonical(decision.intent)!==canonical(status.intent)||await runtimeOnline.local.cancelOnline(principal.id,decision.intent)!==true)return reject(503);
     }else if(decision?.status==='committed'){
      if(decision.operation?.operationId!==body.operationId||decision.operation.actor!==principal.id)return reject(503);
      await runtimeOnline.worker.runOnce();
     }else return reject(503);
     status=await rpc('farmi_sync_local_operation_status_candidate',{p_actor:principal.id,p_operation:body.operationId});
    }
    if(status?.operationId!==body.operationId||!['committed','cancelled'].includes(status.status))return reject(503);
    return {status:200,body:status.status==='cancelled'?{status:'cancelled',operationId:body.operationId}:{status:'committed',operationId:body.operationId,...revisionOf(status)}};
   }catch(e){return reject([403,409].includes(e?.status)?e.status:503)}
  }
  if(body?.action==='operation.status'){
   if(!fields(body,['action','operationId'])||!uuid(body.operationId))return reject(400);
   if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
   try{
    const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
    const status=await rpc('farmi_sync_local_operation_status_candidate',{p_actor:principal.id,p_operation:body.operationId});
    if(status?.operationId!==body.operationId||!['unknown','committed','cancelled'].includes(status.status))return reject(503);
    return {status:200,body:status.status!=='committed'?{status:status.status,operationId:body.operationId}:{status:'committed',operationId:body.operationId,...revisionOf(status)}};
   }catch{return reject(503)}
  }
  if(!fields(body,['action','operationId','kind','payload','revision'])||!validRevision(body.revision)||body.action!=='operation.enqueue'||!uuid(body.operationId)||typeof body.kind!=='string'||!/^([a-z]+\.)+[a-z]+$/.test(body.kind)||!body.payload||typeof body.payload!=='object'||Array.isArray(body.payload))return reject(400);
  try{if(Buffer.byteLength(canonical(body))>1100000)return reject(400);}catch{return reject(400)}
  if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization))return reject(403);
  try{
   const principal=await verifyUser(authorization.slice(7));if(!uuid(principal?.id))return reject(403);
   const status=await rpc('farmi_sync_local_status_candidate',{});
   if(status?.device!==device||!Number.isSafeInteger(status.epoch)||status.sealed!==null)return reject(409);
   if(status.authorityHolder===null){
    if(!runtimeOnline)return reject(409);
    return await submitOnlineCommand(runtimeOnline,principal.id,body);
   }
   if(status.authorityHolder!==device)return reject(409);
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
  resetLocalPassword:async(id,password)=>{const r=await client.auth.admin.updateUserById(id,{password});return !r.error&&r.data?.user?.id===id;},

  rpc:async(name,args)=>{
   const r=await client.rpc(name,args);
   if(r.error){const status=r.error.code==='42501'?403:['40001','55000','P0001','23505','22023'].includes(r.error.code)?409:503;throw Object.assign(Error('Local transaction not confirmed'),{status})}
   return r.data;
  }
 });
}
