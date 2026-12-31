import {signCutoverProof,verifyCutoverProof,validCutoverManifest} from './cutover-proof.mjs';
// Candidate machine client. The endpoint origin and cloud public-key
// fingerprint must be provisioned by the verified pairing flow. HTTPS,
// no redirects, and no business records/keys/tokens in logs.
import {createPublicKey} from 'node:crypto';
import {canonical,publicFingerprint,signFrame,verifyFrame} from './signed-frame.mjs';
import {answerPairingChallenge} from './device-pairing.mjs';
import {verifyActorGrantSignature} from './actor-grant.mjs';
import {signOnlineIntent,verifyOnlineCancellation} from './online-request.mjs';
import {signMirrorPull} from './mirror-request.mjs';
import {signMirrorChunk} from './mirror-chunk-request.mjs';
import {validChunk,manifestOf,stagedKind} from './staged-payload.mjs';
import {signHandoffAcquire,signHandoffRecovery,refreshHandoffAcquire,signHandoffCancel} from './handoff-request.mjs';
const max=2*1024*1024;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const ensure=(ok,message)=>{if(!ok)throw Error(message)};
export class SyncClientError extends Error{
 constructor(status){super(status===409?'Sync reconciliation required':status===403?'Sync authorization required':'Sync service unavailable');this.status=status;}
}
async function boundedJson(res){
 const length=Number(res.headers.get('content-length')??'0');
 ensure(Number.isFinite(length)&&length>=0&&length<=max&&/^application\/json(?:\s*;|$)/i.test(res.headers.get('content-type')??''),'Invalid sync response');
 ensure(res.body,'Empty sync response');const reader=res.body.getReader(),chunks=[];let n=0;
 try{for(;;){const r=await reader.read();if(r.done)break;n+=r.value.length;if(n>max){await reader.cancel();throw Error('Sync response exceeds size limit');}chunks.push(Buffer.from(r.value));}}
 finally{reader.releaseLock();}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,n)));
}
export function createGatewayClient({origin,issuer,device,devicePrivateKey,cloudPublicKey,cloudFingerprint,clock=Date.now,fetchImpl=fetch,timeoutMs=15000}){
 const url=new URL(origin);ensure(url.protocol==='https:'&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash,'Expected pinned HTTPS origin');
 ensure(uuid(device)&&devicePrivateKey?.type==='private'&&devicePrivateKey.asymmetricKeyType==='ed25519','Invalid device key');
 const cloud=cloudPublicKey?.type==='public'?cloudPublicKey:createPublicKey(cloudPublicKey);
 ensure(publicFingerprint(cloud)===cloudFingerprint,'Pinned cloud key mismatch');
 ensure(Number.isSafeInteger(timeoutMs)&&timeoutMs>=1000&&timeoutMs<=60000,'Invalid request timeout');
 const endpoint=url.origin+'/api/farmi-sync-candidate',devicePublicKey=createPublicKey(devicePrivateKey);
 async function post(action,fields={},accessToken){
  const headers={'Content-Type':'application/json','Accept':'application/json'};
  if(accessToken!==undefined){
   ensure(typeof accessToken==='string'&&/^[A-Za-z0-9._~-]{1,8192}$/.test(accessToken),'Invalid access token');headers.Authorization='Bearer '+accessToken;
  }
  const body=canonical({action,...fields});let res;
  try{res=await fetchImpl(endpoint,{method:'POST',headers,body,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(timeoutMs)});}
  catch{throw new SyncClientError(503);}
  if(!res.ok){await res.body?.cancel().catch(()=>{});throw new SyncClientError(res.status);}
  return boundedJson(res);
 }
 const serverTrust=(kind,direction)=>({issuer,audience:device,kind,direction,publicKey:cloud,fingerprint:cloudFingerprint});
 const grantTrust=epoch=>({publicKey:cloud,fingerprint:cloudFingerprint,now:clock(),expectedDevice:device,expectedEpoch:epoch});
 async function pairDevice(admin,accessToken){
  const publicSpkiHex=devicePublicKey.export({format:'der',type:'spki'}).toString('hex');
  const started=await post('pair.start',{device,publicSpkiHex},accessToken);
  const answer=answerPairingChallenge(started.challenge,{issuer,admin,device,cloudPublicKey:cloud,cloudFingerprint,now:clock()},devicePrivateKey);
  const result=await post('pair.finish',{challenge:started.challenge,response:answer,publicSpkiHex},accessToken);
  ensure(result.device===device&&result.fingerprint===publicFingerprint(devicePublicKey),'Pairing confirmation mismatch');return result;
 }
 async function createIdentity(actor,operationId,plan,password,accessToken){
  ensure(uuid(actor)&&uuid(operationId)&&typeof password==='string','Invalid provision request');
  const result=await post('identity.create',{operationId,plan,password},accessToken),packet=verifyFrame(result.operation,serverTrust('operation','cloud-to-local'));
  ensure(packet.operationId===operationId&&packet.actor===actor&&packet.device===device&&packet.kind==='identity.provision'&&packet.payload?.targetId===operationId,'Identity provision receipt mismatch');
  return packet;
 }
 async function sendIdentityInvitation(targetId,accessToken){
  ensure(uuid(targetId),'Invalid invitation target');
  const result=await post('identity.invite-mail',{targetId},accessToken);ensure(result?.targetId===targetId&&['submitted','unknown'].includes(result.status),'Invitation status mismatch');return result;
 }
 async function cutoverPairStatus(accessToken){
  const fingerprint=publicFingerprint(devicePublicKey),r=await post('cutover.pair-status',{device,fingerprint},accessToken);
  ensure(r?.device===device&&r.fingerprint===fingerprint&&typeof r.registered==='boolean','Pairing status mismatch');return r.registered;
 }
 async function cutoverManifest(admin,exportId,accessToken){
  ensure(uuid(admin)&&uuid(exportId),'Invalid cutover request');
  const result=await post('cutover.manifest',{device,exportId},accessToken);
  const manifest=verifyCutoverProof(result.manifest,{kind:'manifest',issuer,device,cloudFingerprint,deviceFingerprint:publicFingerprint(devicePublicKey),cloudOrigin:url.origin,publicKey:cloud});
  ensure(manifest.admin===admin&&manifest.exportId===exportId,'Cutover manifest does not match the receipt');return manifest;
 }
 async function activateCutover(manifest,accessToken){
  ensure(validCutoverManifest(manifest)&&manifest.device===device&&manifest.deviceFingerprint===publicFingerprint(devicePublicKey)&&manifest.cloudFingerprint===cloudFingerprint&&manifest.cloudOrigin===url.origin,'Cutover device or origin mismatch');
  const result=await post('cutover.activate',{ready:signCutoverProof('ready',issuer,manifest,devicePrivateKey)},accessToken);
  return verifyCutoverProof(result.active,{kind:'active',issuer,device,cloudFingerprint,deviceFingerprint:publicFingerprint(devicePublicKey),cloudOrigin:url.origin,expectedManifest:manifest,publicKey:cloud});
 }
 async function pendingIdentities(accessToken){
  const result=await post('identity.pending',{},accessToken);ensure(Array.isArray(result?.pending),'Invalid pending identity list');return result;
 }
 async function cancelIdentity(operationId,accessToken){
  ensure(uuid(operationId),'Invalid provision identity');
  const result=await post('identity.cancel',{operationId},accessToken);ensure(result?.status==='cancelled'&&result.operationId===operationId,'Cancellation mismatch');return result;
 }
 async function authorizePassword(actor,targetId,accessToken){
  ensure(uuid(actor)&&uuid(targetId),'Invalid identity');
  const result=await post('identity.password-check',{targetId},accessToken);
  ensure(result?.actor===actor&&result.targetId===targetId&&result.authorized===true,'Cloud identity authorization mismatch');return true;
 }
 async function createGrant(actor,epoch,allowedKinds,accessToken){
  const {grant}=await post('grant.create',{device,epoch,allowedKinds},accessToken);
  const body=verifyActorGrantSignature({actor,device,epoch,kind:allowedKinds[0]},grant,grantTrust(epoch));
  ensure(canonical([...allowedKinds].sort())===canonical(body.allowedKinds),'Grant scope mismatch');return grant;
 }
 async function onlineRequest(intent,accessToken,purpose){
  ensure(intent.device===device,'Online intent device mismatch');
  const request=signOnlineIntent(intent,issuer,devicePrivateKey,clock(),purpose);
  const result=await post('online.'+purpose,{request},accessToken);
  if(purpose==='cancel'&&result.cancellation)return {status:'cancelled',intent:verifyOnlineCancellation(result.cancellation,intent,{issuer,publicKey:cloud,fingerprint:cloudFingerprint})};
  const packet=verifyFrame(result.operation,serverTrust('operation','cloud-to-local'));
  ensure(packet.device===device&&packet.actor===intent.actor&&packet.operationId===intent.operationId&&packet.epoch===intent.epoch&&packet.sequence===intent.lastSequence+1&&packet.kind===intent.kind&&canonical(packet.payload)===canonical(intent.payload)&&packet.preDigest===intent.baselineDigest,'Online operation mismatch');
  return purpose==='cancel'?{status:'committed',operation:packet}:{operation:packet};
 }
 const enqueueOnline=(intent,token)=>onlineRequest(intent,token,'enqueue');
 const cancelOnline=(intent,token)=>onlineRequest(intent,token,'cancel');
 async function pull(epoch,after,limit){
  const request=signMirrorPull({device,audience:issuer,epoch,after,limit},devicePrivateKey,clock());
  const result=await post('mirror.pull',{request});ensure(Array.isArray(result.operations)&&result.operations.length<=limit,'Invalid mirror batch');
  let sequence=after+1;
  return result.operations.map(frame=>{
   const packet=verifyFrame(frame,serverTrust('operation','cloud-to-local'));
   ensure(packet.epoch===epoch&&packet.sequence===sequence++&&packet.device===device,'Mirror sequence mismatch');return packet;
  });
 }
 async function ackMirror(receipt){
  const frame=signFrame(receipt,{issuer:device,audience:issuer,kind:'receipt',direction:'cloud-to-local'},devicePrivateKey);
  const result=await post('mirror.ack',{receipt:frame});
  ensure(result.acknowledged===true&&result.operationId===receipt.operationId,'Mirror acknowledgment mismatch');return result;
 }
 async function cancelBrowser(operationId,token){
  ensure(uuid(operationId),'Invalid cancellation ID');const r=await post('operation.cancel',{operationId},token);ensure(r?.operationId===operationId&&['committed','cancelled'].includes(r.status),'Browser cancellation not confirmed');return r;
 }
 async function stageBrowser(operationId,kind,manifest,index,chunk,token){
  ensure(uuid(operationId)&&stagedKind(kind)&&validChunk(manifest,index,chunk),'Invalid browser stage');
  const r=await post('operation.stage',{operationId,kind,manifest,index,chunk},token);ensure(r?.operationId===operationId&&r.index===index&&r.stored===true,'Browser stage not confirmed');return true;
 }
 async function stageOffline(packet,grant,index,chunk){
  const manifest=manifestOf(packet);ensure(packet.device===device&&manifest&&validChunk(manifest,index,chunk),'Invalid offline stage');
  verifyActorGrantSignature(packet,grant,grantTrust(packet.epoch));const frame=signFrame(packet,{issuer:device,audience:issuer,kind:'operation',direction:'local-to-cloud'},devicePrivateKey);
  const r=await post('operation.stage-device',{frame,grant,index,chunk});ensure(r?.operationId===packet.operationId&&r.index===index&&r.stored===true,'Offline stage not confirmed');return true;
 }
 async function mirrorChunk(packet,index){
  const manifest=manifestOf(packet);ensure(packet.device===device&&manifest&&Number.isSafeInteger(index)&&index>=0&&index<manifest.chunks,'Invalid mirror chunk');
  const request=signMirrorChunk({device,audience:issuer,epoch:packet.epoch,operationId:packet.operationId,index},devicePrivateKey,clock());
  const r=await post('mirror.chunk',{request});ensure(r?.operationId===packet.operationId&&r.index===index&&canonical(r.manifest)===canonical(manifest)&&validChunk(manifest,index,r.chunk),'Mirror chunk mismatch');return r.chunk;
 }
 async function receiveOffline(packet,grant){
  ensure(packet.device===device,'Device mismatch');verifyActorGrantSignature(packet,grant,grantTrust(packet.epoch));
  const frame=signFrame(packet,{issuer:device,audience:issuer,kind:'operation',direction:'local-to-cloud'},devicePrivateKey);
  const result=await post('operation.receive',{frame,grant}),receipt=verifyFrame(result.receipt,serverTrust('receipt','local-to-cloud'));
  ensure(receipt.operationId===packet.operationId&&receipt.device===device&&receipt.epoch===packet.epoch&&receipt.sequence===packet.sequence&&receipt.postDigest===packet.postDigest,'Cloud receipt mismatch');return receipt;
 }
 function prepareHandoff(admin,baseline){
  ensure(baseline.device===device,'Handoff baseline device mismatch');
  return signHandoffAcquire({device,audience:issuer,admin,epoch:baseline.epoch,lastSequence:baseline.lastSequence,baselineDigest:baseline.baselineDigest},devicePrivateKey,clock());
 }
 function refreshHandoff(request){
  ensure(request?.body?.device===device&&request.body.audience===issuer,'Stored handoff context mismatch');
  return refreshHandoffAcquire(request,devicePrivateKey,clock());
 }
 async function acquireHandoff(request,accessToken){
  const result=await post('handoff.acquire',{request},accessToken),b=verifyFrame(result.grant,serverTrust('grant','local-to-cloud'));
  ensure(b.device===device&&b.requestId===request.body.requestId&&b.admin===request.body.admin&&b.epoch===request.body.epoch+1&&b.lastSequence===request.body.lastSequence&&b.baselineDigest===request.body.baselineDigest,'Handoff grant mismatch');return b;
 }
 async function cancelHandoff(previous,accessToken){
  ensure(previous?.body?.device===device&&previous.body.audience===issuer,'Stored handoff context mismatch');
  const request=signHandoffCancel(previous,devicePrivateKey,clock()),result=await post('handoff.cancel',{request},accessToken),granted=!!result.grant;
  const b=verifyFrame(granted?result.grant:result.cancellation,serverTrust(granted?'grant':'handoff-cancel','local-to-cloud'));
  ensure(b.device===device&&b.requestId===request.body.requestId&&b.admin===request.body.admin&&b.epoch===request.body.epoch+(granted?1:0)&&b.lastSequence===request.body.lastSequence&&b.baselineDigest===request.body.baselineDigest,'Handoff decision mismatch');
  return granted?{status:'granted',grant:b}:{status:'cancelled',cancellation:b};
 }
 async function recoverHandoff(requestId){
  const request=signHandoffRecovery({device,audience:issuer,requestId},devicePrivateKey,clock());
  const result=await post('handoff.recover',{request}),b=verifyFrame(result.grant,serverTrust('grant','local-to-cloud'));
  ensure(b.device===device&&b.requestId===requestId,'Recovered grant mismatch');return b;
 }
 async function releaseHandoff(seal){
  const signed=signFrame(seal,{issuer:device,audience:issuer,kind:'seal',direction:'local-to-cloud'},devicePrivateKey);
  const result=await post('handoff.release',{seal:signed}),receipt=verifyFrame(result.release,serverTrust('release','local-to-cloud'));
  ensure(receipt.device===device&&receipt.epoch===seal.epoch&&receipt.releasedEpoch===seal.epoch+1,'Release receipt mismatch');return receipt;
 }
 return {pairDevice,cutoverPairStatus,cutoverManifest,activateCutover,createIdentity,sendIdentityInvitation,pendingIdentities,cancelIdentity,authorizePassword,createGrant,enqueueOnline,cancelOnline,pull,ackMirror,receiveOffline,cancelBrowser,stageBrowser,stageOffline,mirrorChunk,prepareHandoff,refreshHandoff,acquireHandoff,cancelHandoff,recoverHandoff,releaseHandoff};
}
