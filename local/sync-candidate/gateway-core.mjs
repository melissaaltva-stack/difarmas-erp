// Candidate stateless HTTPS gateway core. Adapters must provide a real
// authentication lookup and a server-only service-role RPC client.
// Database transaction authorization is mandatory, even after signatures.
import {createPublicKey,randomUUID} from 'node:crypto';
import {canonical,publicFingerprint,signFrame,verifyFrame} from './signed-frame.mjs';
import {issuePairingChallenge,verifyPairingResponse} from './device-pairing.mjs';
import {signRegisteredActorGrant,verifyActorGrantSignature} from './actor-grant.mjs';
import {verifyOnlineIntent,signOnlineCancellation} from './online-request.mjs';
import {verifyMirrorPull} from './mirror-request.mjs';
import {verifyMirrorChunk} from './mirror-chunk-request.mjs';
import {stagedKind,validChunk,manifestOf} from './staged-payload.mjs';
import {verifyHandoffRequest} from './handoff-request.mjs';
import {validCutoverManifest,sameCutoverManifest,signCutoverProof,verifyCutoverProof} from './cutover-proof.mjs';
import {validRevision,revisionOf,settlementResultOf} from './revision-contract.mjs';
import {commandKinds as knownKinds} from './command-kinds.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===keys.slice().sort().join('\0');

export class SyncGatewayError extends Error{
 constructor(status){super('Sync gateway rejected request');this.status=status;}
}
const requireThat=(ok,status=400)=>{if(!ok)throw new SyncGatewayError(status);};
function fromSpkiHex(value){
 requireThat(typeof value==='string'&&/^302a300506032b6570032100[a-f0-9]{64}$/.test(value));
 const key=createPublicKey({key:Buffer.from(value,'hex'),format:'der',type:'spki'});
 requireThat(key.asymmetricKeyType==='ed25519');return key;
}
const response=(status,body)=>({status,body});
const errorText={400:'Solicitud de sincronización inválida.',403:'Equipo, cuenta o autorización no válidos.',405:'Método no permitido.',409:'Operación no confirmada. Conserva la cola y reconcilia el estado.',503:'Servicio de sincronización temporalmente no disponible.'};
export function createSyncGateway({issuer,cloudPrivateKey,verifyUser,rpc,createIdentityStage,sendIdentityInvitation,clock=Date.now}){
 requireThat(typeof issuer==='string'&&/^[a-zA-Z0-9._-]{3,100}$/.test(issuer)&&cloudPrivateKey?.type==='private'&&cloudPrivateKey.asymmetricKeyType==='ed25519'&&typeof verifyUser==='function'&&typeof rpc==='function');
 const cloudPublicKey=createPublicKey(cloudPrivateKey),cloudFingerprint=publicFingerprint(cloudPublicKey);
 async function user(authorization){
  requireThat(typeof authorization==='string'&&/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(authorization),403);
  let u;try{u=await verifyUser(authorization.slice(7));}catch{throw new SyncGatewayError(503);}
  requireThat(uuid(u?.id),403);return u.id;
 }
 async function call(name,args){
  try{return await rpc(name,args);}catch(e){if(e instanceof SyncGatewayError)throw e;throw new SyncGatewayError(503);}
 }
 async function paired(device){
  const registered=await call('farmi_sync_service_device_candidate',{p_device:device});
  requireThat(registered?.device===device&&registered.revoked===false&&hex(registered.fingerprint),403);
  return {key:fromSpkiHex(registered.publicSpkiHex),fingerprint:registered.fingerprint};
 }
 function trust(admin,device){return {issuer,admin,device,cloudPublicKey,cloudFingerprint,now:clock()}}
 async function handle({method,authorization,body}){
  if(method!=='POST')return response(405,{error:errorText[405]});
  try{
   requireThat(body&&typeof body==='object'&&!Array.isArray(body));
   try{canonical(body);}catch{throw new SyncGatewayError(400);}
   if(body.action==='pair.start'){
    requireThat(fields(body,['action','device','publicSpkiHex'])&&uuid(body.device));
    const admin=await user(authorization);
    const issued=issuePairingChallenge({issuer,admin,device:body.device,publicKey:fromSpkiHex(body.publicSpkiHex)},cloudPrivateKey,clock());
    const id=await call('farmi_sync_service_begin_pairing_candidate',{p_admin:admin,p_challenge:issued.challenge.body.challengeId,p_device:body.device,p_spki_hex:issued.publicSpki.toString('hex'),p_nonce_hash_hex:issued.nonceHash.toString('hex')});
    requireThat(id===issued.challenge.body.challengeId,503);
    return response(200,{challenge:issued.challenge});
   }
   if(body.action==='pair.finish'){
    requireThat(fields(body,['action','challenge','response','publicSpkiHex'])&&uuid(body.challenge?.body?.device));
    const admin=await user(authorization),device=body.challenge.body.device;
    const proof=verifyPairingResponse(body.challenge,body.response,trust(admin,device),fromSpkiHex(body.publicSpkiHex));
    const fingerprint=await call('farmi_sync_service_finish_pairing_candidate',{p_admin:admin,p_challenge:proof.challengeId,p_device:device,p_nonce_hex:proof.nonce.toString('hex')});
    requireThat(fingerprint===proof.fingerprint,503);return response(200,{device,fingerprint});
   }
   if(body.action==='cutover.pair-status'){
    requireThat(fields(body,['action','device','fingerprint'])&&uuid(body.device)&&hex(body.fingerprint));
    const admin=await user(authorization),registered=await call('farmi_sync_cutover_pair_status_candidate',{p_admin:admin,p_device:body.device,p_fingerprint:body.fingerprint});
    requireThat(typeof registered==='boolean',503);
    return response(200,{device:body.device,fingerprint:body.fingerprint,registered});
   }
   if(body.action==='cutover.manifest'){
    requireThat(fields(body,['action','device','exportId'])&&uuid(body.device)&&uuid(body.exportId));
    const admin=await user(authorization),registered=await paired(body.device);
    const m=await call('farmi_sync_cutover_manifest_candidate',{p_admin:admin,p_device:body.device,p_export:body.exportId,p_cloud_fingerprint:cloudFingerprint});
    requireThat(validCutoverManifest(m)&&m.admin===admin&&m.device===body.device&&m.exportId===body.exportId&&m.deviceFingerprint===registered.fingerprint&&m.cloudFingerprint===cloudFingerprint,503);
    return response(200,{manifest:signCutoverProof('manifest',issuer,m,cloudPrivateKey)});
   }
   if(body.action==='cutover.activate'){
    requireThat(fields(body,['action','ready'])&&validCutoverManifest(body.ready?.manifest));
    const admin=await user(authorization),m=body.ready.manifest,registered=await paired(m.device);
    requireThat(m.admin===admin&&m.cloudFingerprint===cloudFingerprint&&m.deviceFingerprint===registered.fingerprint,403);
    let verified;try{verified=verifyCutoverProof(body.ready,{kind:'ready',issuer,device:m.device,cloudFingerprint,deviceFingerprint:registered.fingerprint,cloudOrigin:m.cloudOrigin,publicKey:registered.key});}catch{throw new SyncGatewayError(403);}
    const confirmed=await call('farmi_sync_cutover_activate_candidate',{p_admin:admin,p_manifest:verified,p_device_fingerprint:registered.fingerprint,p_cloud_fingerprint:cloudFingerprint});
    requireThat(sameCutoverManifest(confirmed,verified),503);
    return response(200,{active:signCutoverProof('active',issuer,confirmed,cloudPrivateKey)});
   }
   if(body.action==='identity.create'){
    requireThat(fields(body,['action','operationId','plan','password'])&&uuid(body.operationId)&&fields(body.plan,['email','username','name','role','permissions'])&&['email','username','name','role'].every(k=>typeof body.plan[k]==='string')&&Array.isArray(body.plan.permissions)&&body.plan.permissions.every(k=>typeof k==='string')&&typeof body.password==='string'&&body.password.length>=12&&body.password.length<=2048&&typeof createIdentityStage==='function');
    const actor=await user(authorization),operationId=body.operationId;
    const started=await call('farmi_sync_service_begin_identity_candidate',{p_actor:actor,p_request:operationId,p_input:body.plan});
    let packet;
    if(started?.status==='committed')packet=started.operation;
    else{
     requireThat(started?.status==='pending'&&fields(started.plan,['email','username','name','role','permissions']),503);
     let staged=false;try{staged=await createIdentityStage(operationId,started.plan,body.password)===true;}catch{}requireThat(staged,503);
     packet=(await call('farmi_sync_service_finish_identity_candidate',{p_actor:actor,p_request:operationId}))?.operation;
    }
    requireThat(packet?.actor===actor&&packet.operationId===operationId&&packet.payload?.targetId===operationId&&packet.kind==='identity.provision'&&packet.direction==='cloud-to-local'&&uuid(packet.device),503);
    return response(200,{operation:signFrame(packet,{issuer,audience:packet.device,kind:'operation',direction:'cloud-to-local'},cloudPrivateKey)});
   }
   if(body.action==='identity.invite-mail'){
    requireThat(fields(body,['action','targetId'])&&uuid(body.targetId));
    const actor=await user(authorization);requireThat(typeof sendIdentityInvitation==='function',503);
    const started=await call('farmi_sync_service_begin_invitation_candidate',{p_actor:actor,p_target:body.targetId});
    if(started?.status==='submitted'||started?.status==='unknown')return response(200,{targetId:body.targetId,status:started.status});
    requireThat(started?.status==='dispatch'&&typeof started.email==='string',503);
    let status='unknown';try{if(await sendIdentityInvitation(started.email)===true)status='submitted';}catch{}
    requireThat(await call('farmi_sync_service_finish_invitation_candidate',{p_actor:actor,p_target:body.targetId,p_status:status})===true,503);
    return response(200,{targetId:body.targetId,status});
   }
   if(body.action==='identity.pending'||body.action==='identity.cancel'){
    const pending=body.action==='identity.pending';requireThat(pending?fields(body,['action']):fields(body,['action','operationId'])&&uuid(body.operationId));
    const actor=await user(authorization);
    const result=await call(pending?'farmi_sync_service_pending_identity_candidate':'farmi_sync_service_cancel_identity_candidate',pending?{p_actor:actor}:{p_actor:actor,p_request:body.operationId});
    requireThat(pending?Array.isArray(result?.pending):result?.status==='cancelled'&&result.operationId===body.operationId,503);
    return response(200,result);
   }
   if(body.action==='identity.password-check'){
    requireThat(fields(body,['action','targetId'])&&uuid(body.targetId));
    const actor=await user(authorization);
    requireThat(await call('farmi_sync_service_password_authorize_candidate',{p_actor:actor,p_target:body.targetId})===true,403);
    return response(200,{actor,targetId:body.targetId,authorized:true});
   }
   if(body.action==='grant.create'){
    requireThat(fields(body,['action','device','epoch','allowedKinds'])&&uuid(body.device)&&Number.isSafeInteger(body.epoch)&&body.epoch>=1&&Array.isArray(body.allowedKinds)&&body.allowedKinds.length>=1&&body.allowedKinds.length<=knownKinds.length&&new Set(body.allowedKinds).size===body.allowedKinds.length&&body.allowedKinds.every(k=>knownKinds.includes(k)));
    const actor=await user(authorization),grantId=randomUUID();
    const registered=await call('farmi_sync_service_grant_candidate',{p_actor:actor,p_grant:grantId,p_device:body.device,p_epoch:body.epoch,p_kinds:body.allowedKinds});
    requireThat(registered?.grantId===grantId&&registered.actor===actor&&registered.device===body.device&&registered.epoch===body.epoch&&Array.isArray(registered.allowedKinds)&&canonical([...body.allowedKinds].sort())===canonical(registered.allowedKinds),503);
    return response(200,{grant:signRegisteredActorGrant(registered,cloudPrivateKey)});
   }
   if(body.action==='operation.stage'){
    requireThat(fields(body,['action','operationId','kind','manifest','index','chunk'])&&uuid(body.operationId)&&stagedKind(body.kind)&&validChunk(body.manifest,body.index,body.chunk));
    const actor=await user(authorization);
    requireThat(await call('farmi_sync_stage_browser_candidate',{p_actor:actor,p_operation:body.operationId,p_kind:body.kind,p_manifest:body.manifest,p_index:body.index,p_chunk:body.chunk,p_grant:null})===true,503);
    return response(200,{operationId:body.operationId,index:body.index,stored:true});
   }
   if(body.action==='operation.stage-device'){
    requireThat(fields(body,['action','frame','grant','index','chunk'])&&uuid(body.frame?.body?.device));
    const device=body.frame.body.device,registered=await paired(device);
    const packet=verifyFrame(body.frame,{issuer:device,audience:issuer,kind:'operation',direction:'local-to-cloud',publicKey:registered.key,fingerprint:registered.fingerprint});
    const manifest=manifestOf(packet);requireThat(manifest&&validChunk(manifest,body.index,body.chunk));
    const grant=verifyActorGrantSignature(packet,body.grant,{publicKey:cloudPublicKey,fingerprint:cloudFingerprint,now:clock(),expectedDevice:device,expectedEpoch:packet.epoch});
    requireThat(await call('farmi_sync_service_stage_device_candidate',{p_packet:packet,p_grant:grant,p_fingerprint:registered.fingerprint,p_index:body.index,p_chunk:body.chunk})===true,503);
    return response(200,{operationId:packet.operationId,index:body.index,stored:true});
   }
   if(body.action==='mirror.chunk'){
    requireThat(fields(body,['action','request'])&&uuid(body.request?.body?.device));
    const device=body.request.body.device,registered=await paired(device),request=verifyMirrorChunk(body.request,{device,audience:issuer,publicKey:registered.key,fingerprint:registered.fingerprint,now:clock()});
    const result=await call('farmi_sync_service_mirror_chunk_candidate',{p_device:device,p_epoch:request.epoch,p_operation:request.operationId,p_index:request.index,p_fingerprint:registered.fingerprint});
    requireThat(result?.operationId===request.operationId&&result.index===request.index&&validChunk(result.manifest,result.index,result.chunk),503);
    return response(200,result);
   }
   if(body.action==='operation.receive'){
    requireThat(fields(body,['action','frame','grant'])&&uuid(body.frame?.body?.device));
    const device=body.frame.body.device,registered=await paired(device);
    const packet=verifyFrame(body.frame,{issuer:device,audience:issuer,kind:'operation',direction:'local-to-cloud',publicKey:registered.key,fingerprint:registered.fingerprint});
    const grant=verifyActorGrantSignature(packet,body.grant,{publicKey:cloudPublicKey,fingerprint:cloudFingerprint,now:clock(),expectedDevice:device,expectedEpoch:packet.epoch});
    const receipt=await call('farmi_sync_service_receive_candidate',{p_packet:packet,p_grant:grant,p_fingerprint:registered.fingerprint});
    requireThat(receipt?.operationId===packet.operationId&&receipt.device===device&&receipt.epoch===packet.epoch&&receipt.sequence===packet.sequence&&receipt.postDigest===packet.postDigest,503);
    return response(200,{receipt:signFrame(receipt,{issuer,audience:device,kind:'receipt',direction:'local-to-cloud'},cloudPrivateKey)});
   }
   if(body.action==='operation.status'||body.action==='operation.cancel'){
    requireThat(fields(body,['action','operationId'])&&uuid(body.operationId));
    const actor=await user(authorization),cancel=body.action==='operation.cancel',status=await call(cancel?'farmi_sync_cancel_pending_candidate':'farmi_sync_service_operation_status_candidate',{p_actor:actor,p_operation:body.operationId,...(cancel?{p_mode:'cloud'}:{})});
    requireThat(status?.operationId===body.operationId&&['unknown','committed','cancelled'].includes(status.status),503);
    return response(200,status.status!=='committed'?{status:status.status,operationId:body.operationId}:{status:'committed',operationId:body.operationId,...revisionOf(status)});
   }
   if(body.action==='online.enqueue'||body.action==='online.cancel'){
    requireThat(fields(body,['action','request'])&&uuid(body.request?.body?.intent?.device));
    const actor=await user(authorization),device=body.request.body.intent.device,registered=await paired(device);
    const intent=verifyOnlineIntent(body.request,{device,actor,audience:issuer,publicKey:registered.key,fingerprint:registered.fingerprint,now:clock(),purpose:body.action==='online.cancel'?'cancel':'enqueue'});
    const result=await call(body.action==='online.cancel'?'farmi_sync_service_cancel_online_candidate':'farmi_sync_service_enqueue_online_candidate',{p_actor:actor,p_intent:intent,p_fingerprint:registered.fingerprint});
    if(body.action==='online.cancel'&&result?.status==='cancelled'){
     requireThat(canonical(result.intent)===canonical(intent),503);
     return response(200,{cancellation:signOnlineCancellation(intent,issuer,cloudPrivateKey)});
    }
    const packet=result?.operation;
    requireThat(packet?.actor===actor&&packet.operationId===intent.operationId&&packet.kind===intent.kind&&canonical(packet.payload)===canonical(intent.payload)&&packet.device===device&&packet.epoch===intent.epoch&&packet.sequence===intent.lastSequence+1&&packet.preDigest===intent.baselineDigest&&packet.direction==='cloud-to-local',503);
    return response(200,{operation:signFrame(packet,{issuer,audience:device,kind:'operation',direction:'cloud-to-local'},cloudPrivateKey)});
   }
   if(body.action==='mirror.enqueue'){
    requireThat(fields(body,['action','operationId','kind','payload','revision'])&&validRevision(body.revision)&&uuid(body.operationId)&&knownKinds.includes(body.kind)&&body.payload&&typeof body.payload==='object'&&!Array.isArray(body.payload));
    const actor=await user(authorization);
    const result=await call('farmi_sync_service_enqueue_cloud_revision_candidate',{p_actor:actor,p_operation:body.operationId,p_kind:body.kind,p_payload:body.payload,p_inventory:body.revision.inventory_revision,p_personal:body.revision.personal_revision});
    const packet=result?.operation,revision=revisionOf(result);
    requireThat(packet?.actor===actor&&packet.operationId===body.operationId&&packet.kind===body.kind&&canonical(packet.payload)===canonical(body.payload)&&uuid(packet.device)&&packet.direction==='cloud-to-local',503);
    const detail=settlementResultOf(body,actor,result?.result);
    return response(200,{operation:signFrame(packet,{issuer,audience:packet.device,kind:'operation',direction:'cloud-to-local'},cloudPrivateKey),...revision,...(detail?{result:detail}:{})});
   }
   if(body.action==='mirror.pull'){
    requireThat(fields(body,['action','request'])&&uuid(body.request?.body?.device));
    const device=body.request.body.device,registered=await paired(device);
    const request=verifyMirrorPull(body.request,{device,audience:issuer,publicKey:registered.key,fingerprint:registered.fingerprint,now:clock()});
    const packets=await call('farmi_sync_service_mirror_pull_candidate',{p_device:device,p_epoch:request.epoch,p_after:request.after,p_limit:request.limit,p_fingerprint:registered.fingerprint});
    requireThat(Array.isArray(packets)&&packets.length<=request.limit,503);
    let next=request.after+1;
    const frames=packets.map(packet=>{
     requireThat(packet.device===device&&packet.epoch===request.epoch&&packet.sequence===next++&&packet.direction==='cloud-to-local',503);
     return signFrame(packet,{issuer,audience:device,kind:'operation',direction:'cloud-to-local'},cloudPrivateKey);
    });
    return response(200,{operations:frames});
   }
   if(body.action==='mirror.ack'){
    requireThat(fields(body,['action','receipt'])&&uuid(body.receipt?.body?.device));
    const device=body.receipt.body.device,registered=await paired(device);
    const receipt=verifyFrame(body.receipt,{issuer:device,audience:issuer,kind:'receipt',direction:'cloud-to-local',publicKey:registered.key,fingerprint:registered.fingerprint});
    await call('farmi_sync_service_mirror_ack_candidate',{p_receipt:receipt,p_fingerprint:registered.fingerprint});
    return response(200,{acknowledged:true,operationId:receipt.operationId});
   }
   if(body.action==='handoff.cancel'){
    requireThat(fields(body,['action','request'])&&uuid(body.request?.body?.device));
    const device=body.request.body.device,admin=await user(authorization),registered=await paired(device);
    const request=verifyHandoffRequest(body.request,{device,audience:issuer,publicKey:registered.key,fingerprint:registered.fingerprint,now:clock()});
    requireThat(request.action==='cancel'&&request.admin===admin,403);
    const result=await call('farmi_sync_service_cancel_handoff_candidate',{p_admin:admin,p_request:request,p_fingerprint:registered.fingerprint});
    const b=result.status==='granted'?result.grant:result.cancellation;
    requireThat(['granted','cancelled'].includes(result.status)&&b?.device===device&&b.requestId===request.requestId&&b.admin===admin&&b.epoch===request.epoch+(result.status==='granted'?1:0)&&b.lastSequence===request.lastSequence&&b.baselineDigest===request.baselineDigest,503);
    return response(200,result.status==='granted'?{grant:signFrame(b,{issuer,audience:device,kind:'grant',direction:'local-to-cloud'},cloudPrivateKey)}:{cancellation:signFrame(b,{issuer,audience:device,kind:'handoff-cancel',direction:'local-to-cloud'},cloudPrivateKey)});
   }
   if(body.action==='handoff.acquire'||body.action==='handoff.recover'){
    requireThat(fields(body,['action','request'])&&uuid(body.request?.body?.device));
    const device=body.request.body.device,registered=await paired(device);
    const request=verifyHandoffRequest(body.request,{device,audience:issuer,publicKey:registered.key,fingerprint:registered.fingerprint,now:clock()});
    let grant;
    if(body.action==='handoff.acquire'){
     requireThat(request.action==='acquire',403);const admin=await user(authorization);requireThat(request.admin===admin,403);
     grant=await call('farmi_sync_service_acquire_offline_candidate',{p_admin:admin,p_request:request,p_fingerprint:registered.fingerprint});
     requireThat(grant?.admin===admin&&grant.epoch===request.epoch+1&&grant.lastSequence===request.lastSequence&&grant.baselineDigest===request.baselineDigest,503);
    }else{
     requireThat(request.action==='recover',403);
     grant=await call('farmi_sync_service_recover_grant_candidate',{p_device:device,p_request:request.requestId,p_fingerprint:registered.fingerprint});
    }
    requireThat(grant?.device===device&&grant.requestId===request.requestId,503);
    return response(200,{grant:signFrame(grant,{issuer,audience:device,kind:'grant',direction:'local-to-cloud'},cloudPrivateKey)});
   }
   if(body.action==='handoff.release'){
    requireThat(fields(body,['action','seal'])&&uuid(body.seal?.body?.device));
    const device=body.seal.body.device,registered=await paired(device);
    const seal=verifyFrame(body.seal,{issuer:device,audience:issuer,kind:'seal',direction:'local-to-cloud',publicKey:registered.key,fingerprint:registered.fingerprint});
    const receipt=await call('farmi_sync_service_release_candidate',{p_seal:seal,p_fingerprint:registered.fingerprint});
    requireThat(receipt?.device===device&&receipt.epoch===seal.epoch&&receipt.releasedEpoch===seal.epoch+1,503);
    return response(200,{release:signFrame(receipt,{issuer,audience:device,kind:'release',direction:'local-to-cloud'},cloudPrivateKey)});
   }
   throw new SyncGatewayError(400);
  }catch(e){
   const status=e instanceof SyncGatewayError&&Object.hasOwn(errorText,e.status)?e.status:403;
   return response(status,{error:errorText[status]});
  }
 }
 return handle;
}
