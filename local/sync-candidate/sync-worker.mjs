// Candidate durable synchronization loop. Database inbox/outbox and receipt
// confirmations persist across restarts; no business payload is logged.
// Cloud/local adapters MUST authenticate frames and use the service RPCs.
import {createPublicKey} from 'node:crypto';
import {canonical} from './signed-frame.mjs';
import {manifestOf,validChunk} from './staged-payload.mjs';
import {publicFingerprint} from './signed-frame.mjs';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const int=(x,min=0)=>Number.isSafeInteger(x)&&x>=min;
const ensure=(ok,message)=>{if(!ok)throw Error(message)};
function checkReceipt(r,p){
 ensure(r?.operationId===p.operationId&&r.device===p.device&&r.epoch===p.epoch&&r.sequence===p.sequence&&r.postDigest===p.postDigest,'Worker receipt mismatch');
}
export function createSyncWorker({local,cloud,device,getGrant,batchLimit=20}){
 ensure(uuid(device)&&int(batchLimit,1)&&batchLimit<=50&&typeof getGrant==='function','Invalid worker configuration');
 let running=false;
 async function runOnce(){
  if(running)return {busy:true};
  running=true;
  try{
   let status=await local.status();
   ensure(status?.device===device&&int(status.epoch)&&int(status.applied)&&(status.authorityHolder===null||status.authorityHolder===device),'Local authority invalid');
   let confirmed=0,applied=0;
   // CRITICAL: the local inbox may already contain an operation even if
   // the cloud never got its ACK, or its confirmation reply was lost.
   // Drain durable receipts BEFORE pulling from the applied cursor.
   const pending=await local.pendingMirrorAcks(batchLimit);
   ensure(Array.isArray(pending)&&pending.length<=batchLimit,'Invalid local mirror acknowledgements');
   for(const receipt of pending){
    ensure(receipt?.device===device&&int(receipt.epoch)&&receipt.epoch<=status.epoch&&int(receipt.sequence,1)&&uuid(receipt.operationId),'Unexpected pending mirror receipt');
    const confirmation=await cloud.ackMirror(receipt);
    ensure(confirmation?.acknowledged===true&&confirmation.operationId===receipt.operationId,'Cloud mirror confirmation mismatch');
    await local.confirmMirrorAck(receipt);confirmed++;
   }
   if(pending.length===batchLimit)return {mode:'mirror-ack',confirmed,applied};
   if(status.authorityHolder===null&&typeof local.pendingHandoff==='function'){
    const request=await local.pendingHandoff();
    if(request!==null){
     ensure(request?.body?.device===device&&request.body.epoch===status.epoch&&uuid(request.body.requestId),'Unexpected pending handoff');
     const grant=await cloud.recoverHandoff(request.body.requestId);
     ensure(grant?.device===device&&grant.epoch===status.epoch+1&&grant.requestId===request.body.requestId,'Recovered authority mismatch');
     const epoch=await local.acceptHandoff(grant);
     ensure(epoch===grant.epoch,'Local grant confirmation mismatch');
     status=await local.status();
     ensure(status?.device===device&&status.epoch===epoch&&status.authorityHolder===device,'Recovered local authority mismatch');
    }
   }
   if(status.authorityHolder===device&&status.sealed!==null&&status.sealed!==undefined){
    ensure(int(status.sealed),'Invalid sealed sequence');
    // Only retry a return already sealed by an authorized explicit action.
    // The database read checks the same epoch and refuses to create a seal.
    const seal=await local.readSeal(status.epoch);
    ensure(seal?.device===device&&seal.epoch===status.epoch,'Unexpected sealed authority');
    const release=await cloud.releaseHandoff(seal);
    ensure(release?.device===device&&release.epoch===status.epoch&&release.releasedEpoch===status.epoch+1,'Return receipt mismatch');
    await local.completeReturn(release);
    status=await local.status();
    ensure(status?.device===device&&status.epoch===release.releasedEpoch&&status.authorityHolder===null&&int(status.applied),'Returned local authority mismatch');
   }
   if(status.authorityHolder===null){
    const packets=await cloud.pull(status.epoch,status.applied,batchLimit);
    ensure(Array.isArray(packets)&&packets.length<=batchLimit,'Invalid mirror batch');
    let next=status.applied+1;
    for(const p of packets){
     ensure(p?.device===device&&p.epoch===status.epoch&&p.sequence===next++&&p.direction==='cloud-to-local'&&uuid(p.operationId),'Unexpected cloud mirror sequence');
     const manifest=manifestOf(p);
     if(manifest){
      const missing=await local.mirrorMissing(p);
      ensure(Array.isArray(missing)&&missing.length<=manifest.chunks&&missing.every((i,j)=>Number.isSafeInteger(i)&&i>=0&&i<manifest.chunks&&(j===0||i>missing[j-1])),'Invalid missing staged chunks');
      for(const i of missing){const chunk=await cloud.mirrorChunk(p,i);ensure(validChunk(manifest,i,chunk)&&await local.mirrorStage(p,i,chunk)===true,'Local staged mirror not confirmed');}
     }
     const receipt=await local.receiveCloud(p);checkReceipt(receipt,p);applied++;
     const confirmation=await cloud.ackMirror(receipt);
     ensure(confirmation?.acknowledged===true&&confirmation.operationId===p.operationId,'Cloud mirror confirmation mismatch');
     await local.confirmMirrorAck(receipt);confirmed++;
    }
    return {mode:'mirror',confirmed,applied};
   }
   const packets=await local.pendingOffline(batchLimit);
   ensure(Array.isArray(packets)&&packets.length<=batchLimit,'Invalid local outbox batch');
   let previous=null;
   for(const p of packets){
    ensure(p?.device===device&&p.epoch===status.epoch&&int(p.sequence,1)&&(previous===null||p.sequence===previous+1)&&p.direction===undefined&&uuid(p.operationId),'Unexpected offline sequence');
    previous=p.sequence;
    const grant=await getGrant(p);
    if(!grant)return {mode:'offline',blocked:'actor-grant',confirmed,applied};
    const manifest=manifestOf(p);
    if(manifest)for(let i=0;i<manifest.chunks;i++){
     const r=await local.outboxChunk(p,i);
     ensure(r?.operationId===p.operationId&&r.index===i&&canonical(r.manifest)===canonical(manifest)&&validChunk(manifest,i,r.chunk),'Invalid local staged chunk');
     ensure(await cloud.stageOffline(p,grant,i,r.chunk)===true,'Cloud staged replay not confirmed');
    }
    const receipt=await cloud.receiveOffline(p,grant);
    checkReceipt(receipt,p);
    await local.confirmOffline(receipt);confirmed++;
   }
   return {mode:'offline',confirmed,applied};
  }finally{running=false}
 }
 return {runOnce};
}

// Automatic serial retry. All published state is an allowlisted summary;
// never include errors, credentials, operation IDs, or records.
async function waitForRetry(ms,signal){
 if(signal.aborted)return;
 await new Promise(resolve=>{
  const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);resolve()};
  const timer=setTimeout(stop,ms);
  signal.addEventListener('abort',stop,{once:true});
  if(signal.aborted)stop();
 });
}
export async function runSyncWorkerLoop({worker,signal,intervalMs=2000,maxBackoffMs=60000,report=()=>{},sleep=waitForRetry}){
 ensure(worker&&typeof worker.runOnce==='function'&&signal&&typeof signal.addEventListener==='function'&&int(intervalMs,1000)&&int(maxBackoffMs,intervalMs)&&maxBackoffMs<=300000&&typeof report==='function'&&typeof sleep==='function','Invalid automatic worker configuration');
 let delay=intervalMs;
 while(!signal.aborted){
  let summary,failed=false;
  try{
   const result=await worker.runOnce();
   if(result?.blocked==='actor-grant'){summary={state:'blocked',reason:'actor-grant'};failed=true;}
   else if(result?.busy){summary={state:'busy'};}
   else{
    ensure(['mirror','mirror-ack','offline'].includes(result?.mode)&&int(result.confirmed)&&int(result.applied),'Invalid worker result');
    summary={state:'connected',mode:result.mode,confirmed:result.confirmed,applied:result.applied};
   }
  }catch(e){
   failed=true;
   summary=e?.status===409?{state:'blocked',reason:'reconciliation'}:e?.status===403?{state:'blocked',reason:'authorization'}:{state:'retrying',reason:'unavailable'};
  }
  if(!failed)delay=intervalMs;
  await report(Object.freeze(summary));
  if(signal.aborted)break;
  await sleep(delay,signal);
  if(failed)delay=Math.min(maxBackoffMs,delay*2);
 }
}

// Renewal does not bypass revocation: an existing grant is used normally,
// and only a missing/expired local grant can be reissued under a newly
// verified cloud session and the cloud's current live command policy.
export function createReplayGrantResolver({local,cloud,cloudFingerprint,getCloudAccessToken}){
 return async packet=>{
  const existing=await local.getGrant(packet);if(existing)return existing;
  if(typeof getCloudAccessToken!=='function')return null;
  const token=await getCloudAccessToken(packet.actor);if(!token)return null;
  const renewed=await cloud.createGrant(packet.actor,packet.epoch,[packet.kind],token);
  ensure(await local.saveGrant(renewed,cloudFingerprint)===renewed?.body?.grantId,'Renewed actor grant not stored');
  return renewed;
 }
}

// Trusted machine runtime. The DPAPI-protected identity, cloud fingerprint,
// and registered local database binding must agree before any write or pull.
export async function createBoundLocalRuntime({identity,cloudOrigin,cloudFingerprint,local,cloud,mutation,audit,getCloudAccessToken,vault}){
 ensure(uuid(identity?.device)&&/^[a-f0-9]{64}$/.test(identity?.fingerprint??'')&&/^[a-f0-9]{64}$/.test(cloudFingerprint??'')&&typeof local?.binding==='function'&&typeof local?.getGrant==='function'&&typeof mutation==='function'&&typeof audit==='function','Invalid bound runtime configuration');
 const url=new URL(cloudOrigin);
 ensure(url.protocol==='https:'&&url.origin===cloudOrigin&&identity.privateKey?.type==='private'&&publicFingerprint(createPublicKey(identity.privateKey))===identity.fingerprint,'Invalid protected device or pinned origin');
 async function checkBinding(){
  ensure(await audit()===true,'Dedicated local network not verified');
  const b=await local.binding();
  ensure(b?.device===identity.device&&b.deviceFingerprint===identity.fingerprint&&b.cloudFingerprint===cloudFingerprint&&b.cloudOrigin===cloudOrigin,'Local device binding differs from protected identity');
 }
 await checkBinding();
 const worker=createSyncWorker({local,cloud,device:identity.device,getGrant:createReplayGrantResolver({local,cloud,cloudFingerprint,getCloudAccessToken})});
 const online=typeof getCloudAccessToken==='function'?{local,cloud,worker,getCloudAccessToken,vault,cloudFingerprint}:undefined;
 // The online bridge, handoff, and normal pulls share a single trusted
 // process queue. SQL still fences cross-process races independently.
 let tail=Promise.resolve(),health={state:'checking',lastChecked:null};
 async function exclusive(fn){
  const before=tail;let release;tail=new Promise(resolve=>{release=resolve});
  await before;try{return await fn()}finally{release()}
 }
 let running=false;
 return {
  async run(options){
   ensure(!running,'Local sync runtime already running');
   running=true;
   try{
    await checkBinding();
    return await runSyncWorkerLoop({...options,worker:{runOnce:()=>exclusive(async()=>{await checkBinding();return worker.runOnce()})},report:async summary=>{health={state:summary.state,lastChecked:new Date().toISOString()};await options.report?.(summary)}});
   }finally{running=false;}
  },
  async mutate(request){
   try{
    // Once the machine genuinely holds exclusive authority, the durable DB
    // transaction is the mutex. Do not make a checkout wait behind an
    // Internet pull/retry. Pass null to prevent a race from falling through
    // to a cloud-authoritative write outside the process queue.
    if(['operation.enqueue','operation.stage','operation.cancel'].includes(request?.body?.action)){
     await checkBinding();const status=await local.status();
     if(status?.device===identity.device&&status.authorityHolder===identity.device&&status.sealed===null)return await mutation(request,null);
    }
    if(request?.body?.action==='operation.status'){await checkBinding();return await mutation(request,null);}
    if(['online.status','sync.health'].includes(request?.body?.action)){await checkBinding();return await mutation(request,online,health);}
    return await exclusive(async()=>{await checkBinding();return mutation(request,online)});
   }
   catch{return {status:503,body:{error:'No se confirmó la protección del equipo local.'}}}
  }
 };
}
