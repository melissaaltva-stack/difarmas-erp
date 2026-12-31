import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateKeyPairSync,randomUUID,createHash} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,ADMIN,q} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
import {createSyncGateway} from './gateway-core.mjs';
import {answerPairingChallenge} from './device-pairing.mjs';
import {signMirrorPull} from './mirror-request.mjs';
import {publicFingerprint,signFrame,verifyFrame} from './signed-frame.mjs';
import {createGatewayClient} from './gateway-client.mjs';
import {createLocalWorkerAdapter,createLocalMutationGateway} from './local-worker-adapter.mjs';
import {createSyncWorker} from './sync-worker.mjs';
const device='00000000-0000-4000-8000-000000000001',issuer='farmi-testing-sync';
const read=n=>readFile(new URL(n,import.meta.url),'utf8');
async function service(db,query,args){
 await db.exec("SET ROLE service_role; SELECT set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); SELECT set_config('request.jwt.claim.sub','',false);");
 try{return await q(db,query,args)}finally{await db.exec('RESET ROLE')}
}
function adapter(db){
 const map={
  farmi_sync_service_begin_pairing_candidate:['$1,$2,$3,$4,$5',a=>[a.p_admin,a.p_challenge,a.p_device,a.p_spki_hex,a.p_nonce_hash_hex]],
  farmi_sync_service_finish_pairing_candidate:['$1,$2,$3,$4',a=>[a.p_admin,a.p_challenge,a.p_device,a.p_nonce_hex]],
  farmi_sync_service_device_candidate:['$1',a=>[a.p_device]],
  farmi_sync_service_grant_candidate:['$1,$2,$3,$4,$5',a=>[a.p_actor,a.p_grant,a.p_device,a.p_epoch,a.p_kinds]],
  farmi_sync_cancel_pending_candidate:['$1,$2,$3',a=>[a.p_actor,a.p_operation,a.p_mode]],
  farmi_sync_service_operation_status_candidate:['$1,$2',a=>[a.p_actor,a.p_operation]],
  farmi_sync_service_cancel_online_candidate:['$1,$2::jsonb,$3',a=>[a.p_actor,JSON.stringify(a.p_intent),a.p_fingerprint]],
  farmi_sync_service_enqueue_online_candidate:['$1,$2::jsonb,$3',a=>[a.p_actor,JSON.stringify(a.p_intent),a.p_fingerprint]],
  farmi_sync_service_enqueue_cloud_revision_candidate:['$1,$2,$3,$4::jsonb,$5,$6',a=>[a.p_actor,a.p_operation,a.p_kind,JSON.stringify(a.p_payload),a.p_inventory,a.p_personal]],
  farmi_sync_service_mirror_pull_candidate:['$1,$2,$3,$4,$5',a=>[a.p_device,a.p_epoch,a.p_after,a.p_limit,a.p_fingerprint]],
  farmi_sync_service_mirror_ack_candidate:['$1::jsonb,$2',a=>[JSON.stringify(a.p_receipt),a.p_fingerprint]],
  farmi_sync_stage_browser_candidate:['$1,$2,$3,$4::jsonb,$5,$6,$7::jsonb',a=>[a.p_actor,a.p_operation,a.p_kind,JSON.stringify(a.p_manifest),a.p_index,a.p_chunk,a.p_grant===null?null:JSON.stringify(a.p_grant)]],
  farmi_sync_service_stage_device_candidate:['$1::jsonb,$2::jsonb,$3,$4,$5',a=>[JSON.stringify(a.p_packet),JSON.stringify(a.p_grant),a.p_fingerprint,a.p_index,a.p_chunk]],
  farmi_sync_service_mirror_chunk_candidate:['$1,$2,$3,$4,$5',a=>[a.p_device,a.p_epoch,a.p_operation,a.p_index,a.p_fingerprint]],
  farmi_sync_service_receive_candidate:['$1::jsonb,$2::jsonb,$3',a=>[JSON.stringify(a.p_packet),JSON.stringify(a.p_grant),a.p_fingerprint]],
  farmi_sync_service_cancel_handoff_candidate:['$1,$2::jsonb,$3',a=>[a.p_admin,JSON.stringify(a.p_request),a.p_fingerprint]],
  farmi_sync_service_acquire_offline_candidate:['$1,$2::jsonb,$3',a=>[a.p_admin,JSON.stringify(a.p_request),a.p_fingerprint]],
  farmi_sync_service_recover_grant_candidate:['$1,$2,$3',a=>[a.p_device,a.p_request,a.p_fingerprint]],
  farmi_sync_service_release_candidate:['$1::jsonb,$2',a=>[JSON.stringify(a.p_seal),a.p_fingerprint]]
 };
 return (name,args)=>{const spec=map[name];assert.ok(spec,'Unknown candidate RPC');return service(db,'SELECT public.'+name+'('+spec[0]+') result',spec[1](args))};
}
const customer=i=>({customer:{id:7788000+i,code:'NETWORK-'+i,name:'Synthetic network customer '+i,active:true,phone:''}});
const stagePayload=p=>{const bytes=Buffer.from(JSON.stringify(p));return {manifest:{sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,chunks:1},chunk:bytes.toString('base64')};};
test('one gateway mirrors cloud sales-side commands, catches up, then receives offline commands with durable acknowledgements',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));
  const e=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,e,e.checksum);
  for(const db of [cloud,local])for(const f of ['protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql'])await db.exec(await read('./'+f));
  const server=generateKeyPairSync('ed25519'),client=generateKeyPairSync('ed25519'),spki=client.publicKey.export({format:'der',type:'spki'}).toString('hex');
  const gateway=createSyncGateway({issuer,cloudPrivateKey:server.privateKey,verifyUser:async token=>token==='synthetic-session'?{id:ADMIN}:null,rpc:adapter(cloud)});
  const request=(action,fields={},auth=false)=>gateway({method:'POST',authorization:auth?'Bearer synthetic-session':undefined,body:{action,...fields}});
  const started=await request('pair.start',{device,publicSpkiHex:spki},true);assert.equal(started.status,200);
  const challenge=started.body.challenge;
  const cloudTrust={issuer,admin:ADMIN,device,cloudPublicKey:server.publicKey,cloudFingerprint:publicFingerprint(server.publicKey),now:Date.now()};
  assert.equal((await request('pair.finish',{challenge,response:answerPairingChallenge(challenge,cloudTrust,client.privateKey),publicSpkiHex:spki},true)).status,200);
  await cloud.query("UPDATE sync_gate_candidate.control SET enabled=true,online_journal=true,mirror_device=$1 WHERE singleton",[device]);
  await local.query("UPDATE sync_gate_candidate.control SET enabled=true,node_kind='local',online_journal=true,mirror_device=$1 WHERE singleton",[device]);
  assert.equal(await service(local,'SELECT public.farmi_sync_local_bind_device_candidate($1,$2,$3,$4,$5) result',[ADMIN,device,spki,publicFingerprint(server.publicKey),'https://farmi-testing.example.invalid']),publicFingerprint(client.publicKey));
  assert.deepEqual(await service(local,'SELECT public.farmi_sync_local_binding_candidate() result'),{device,deviceFingerprint:publicFingerprint(client.publicKey),cloudFingerprint:publicFingerprint(server.publicKey),cloudOrigin:'https://farmi-testing.example.invalid'});
  await claims(cloud,ADMIN);
  const initial=await q(cloud,'SELECT public.farmi_shared_inventory_read() result');
  const writeId=randomUUID(),cloudStage=stagePayload(customer(1));
  const stageBody={operationId:writeId,kind:'customer.create',manifest:cloudStage.manifest,index:0,chunk:cloudStage.chunk};
  assert.equal((await request('operation.stage',stageBody,false)).status,403);
  assert.equal((await request('operation.stage',stageBody,true)).status,200);
  const writeArgs=[ADMIN,writeId,'customer.create',JSON.stringify({staged:cloudStage.manifest}),initial.inventory_revision,initial.personal_revision];
  const revisionCall='SELECT public.farmi_sync_service_enqueue_cloud_revision_candidate($1,$2,$3,$4::jsonb,$5,$6) result';
  const firstWrite=await service(cloud,revisionCall,writeArgs);
  assert.equal(firstWrite.operation.operationId,writeId);
  assert.deepEqual(await service(cloud,revisionCall,writeArgs),firstWrite);
  await assert.rejects(service(cloud,revisionCall,[ADMIN,randomUUID(),'customer.create',JSON.stringify(customer(90)),initial.inventory_revision,initial.personal_revision]),/revision conflict/i);
  await claims(cloud,ADMIN);const afterWrite=await q(cloud,'SELECT public.farmi_shared_inventory_read() result');
  assert.equal(afterWrite.inventory_revision,firstWrite.inventory_revision);
  assert.equal(afterWrite.personal_revision,firstWrite.personal_revision);
  const checked=await request('operation.status',{operationId:writeId},true);assert.deepEqual(checked.body,{status:'committed',operationId:writeId,inventory_revision:firstWrite.inventory_revision,personal_revision:firstWrite.personal_revision});
  await claims(cloud,ADMIN);await assert.rejects(q(cloud,'SELECT sync_candidate.grant_offline($1,0) result',[device]),/mirror not caught up/i);
  // The machine client signs wire requests and validates replies; mimic a
  // lost network response AFTER the cloud transaction, not a failed write.
  let failMirror=true,failOffline=true,failOnline=false;
  const gatewayClient=createGatewayClient({origin:'https://farmi-testing.example.invalid',issuer,device,devicePrivateKey:client.privateKey,cloudPublicKey:server.publicKey,cloudFingerprint:publicFingerprint(server.publicKey),fetchImpl:async(url,init)=>{
   const body=JSON.parse(init.body),response=await gateway({method:init.method,authorization:init.headers.Authorization,body});
   if(body.action==='mirror.ack'&&response.status===200&&failMirror){failMirror=false;throw Error('lost ACK confirmation')}
   if(body.action==='operation.receive'&&response.status===200&&failOffline){failOffline=false;throw Error('lost receipt')}
   if(body.action==='online.enqueue'&&response.status===200&&failOnline){failOnline=false;throw Error('lost online response')}
   return Response.json(response.body,{status:response.status});
  }});
  const localRpc=(name,args)=>{
   const map={
    farmi_sync_local_status_candidate:['',[]],
    farmi_sync_local_pending_handoff_candidate:['',[]],
    farmi_sync_local_accept_grant_candidate:['$1::jsonb',[JSON.stringify(args.p_grant)]],
    farmi_sync_local_read_seal_candidate:['$1',[args.p_epoch]],
    farmi_sync_local_complete_return_candidate:['$1::jsonb',[JSON.stringify(args.p_receipt)]],
    farmi_sync_local_pending_mirror_acks_candidate:['$1',[args.p_limit]],
    farmi_sync_local_receive_cloud_candidate:['$1::jsonb',[JSON.stringify(args.p_packet)]],
    farmi_sync_local_confirm_mirror_ack_candidate:['$1::jsonb',[JSON.stringify(args.p_receipt)]],
    farmi_sync_stage_browser_candidate:['$1,$2,$3,$4::jsonb,$5,$6,$7::jsonb',[args.p_actor,args.p_operation,args.p_kind,JSON.stringify(args.p_manifest),args.p_index,args.p_chunk,args.p_grant===null?null:JSON.stringify(args.p_grant)]],
    farmi_sync_local_outbox_chunk_candidate:['$1,$2',[args.p_operation,args.p_index]],
    farmi_sync_local_mirror_missing_candidate:['$1::jsonb',[JSON.stringify(args.p_packet)]],
    farmi_sync_local_mirror_stage_candidate:['$1::jsonb,$2,$3',[JSON.stringify(args.p_packet),args.p_index,args.p_chunk]],
    farmi_sync_local_pending_offline_candidate:['$1',[args.p_limit]],
    farmi_sync_local_confirm_offline_receipt_candidate:['$1::jsonb',[JSON.stringify(args.p_receipt)]],
    farmi_sync_local_grant_candidate:['$1,$2,$3',[args.p_actor,args.p_epoch,args.p_kind]],
    farmi_sync_local_enqueue_revision_candidate:['$1,$2,$3,$4::jsonb,$5,$6,$7::jsonb',[args.p_actor,args.p_operation,args.p_kind,JSON.stringify(args.p_payload),args.p_inventory,args.p_personal,JSON.stringify(args.p_grant)]],
    farmi_sync_local_baseline_candidate:['',[]],
    farmi_sync_local_store_handoff_request_candidate:['$1::jsonb',[JSON.stringify(args.p_frame)]],
    farmi_sync_local_allowed_kinds_candidate:['$1',[args.p_actor]],
    farmi_sync_local_require_admin_candidate:['$1',[args.p_actor]],
    farmi_sync_local_seal_actor_candidate:['$1',[args.p_actor]],
    farmi_sync_local_prepare_online_candidate:['$1,$2,$3,$4::jsonb,$5,$6',[args.p_actor,args.p_operation,args.p_kind,JSON.stringify(args.p_payload),args.p_inventory,args.p_personal]],
    farmi_sync_local_cancel_online_candidate:['$1,$2::jsonb',[args.p_actor,JSON.stringify(args.p_intent)]],
    farmi_sync_local_finish_online_candidate:['$1,$2',[args.p_actor,args.p_operation]],
    farmi_sync_cancel_pending_candidate:['$1,$2,$3',[args.p_actor,args.p_operation,args.p_mode]],
    farmi_sync_local_operation_status_candidate:['$1,$2',[args.p_actor,args.p_operation]],
    farmi_sync_local_save_grant_candidate:['$1::jsonb,$2',[JSON.stringify(args.p_envelope),args.p_cloud_fingerprint]]
   };
   assert.ok(map[name]);return service(local,'SELECT public.'+name+'('+map[name][0]+') result',map[name][1]);
  };
  const localAdapter=createLocalWorkerAdapter(localRpc);
  const localMutation=createLocalMutationGateway({device,cloudPublicKey:server.publicKey,cloudFingerprint:publicFingerprint(server.publicKey),verifyUser:async token=>token==='synthetic-local-session'?{id:ADMIN}:null,rpc:localRpc});
  const worker=createSyncWorker({local:localAdapter,cloud:gatewayClient,device,getGrant:p=>localAdapter.getGrant(p)});
  await assert.rejects(worker.runOnce(),/unavailable/i);
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM sync_transport_candidate.outbox WHERE acknowledged_at IS NOT NULL'),1);
  assert.equal((await localAdapter.status()).applied,1);
  const delayedAck=(await localAdapter.pendingMirrorAcks(10))[0];assert.ok(delayedAck);
  assert.deepEqual(await service(local,'SELECT public.farmi_sync_local_queue_health_candidate($1) result',[ADMIN]),{pendingWrites:0,pendingAcks:1,handoffPending:false});
  // Transfer is already legal on the cloud: the previous ACK committed.
  // We still drain the device's durable confirmation before new work.
  const second=await worker.runOnce();assert.equal(second.confirmed,1);assert.equal(second.applied,0);
  assert.equal((await localAdapter.pendingMirrorAcks(10)).length,0);
  assert.equal(await q(local,'SELECT count(*)::int result FROM sync_worker_candidate.mirror_ack_confirmations'),1);
  await claims(cloud,ADMIN);await claims(local,ADMIN);
  assert.deepEqual((await q(cloud,'SELECT public.farmi_shared_inventory_read() result')).state,(await q(local,'SELECT public.farmi_shared_inventory_read() result')).state);
  const baseline=await service(local,'SELECT public.farmi_sync_local_baseline_candidate() result');
  const wrongRequest=gatewayClient.prepareHandoff(ADMIN,{...baseline,baselineDigest:'0'.repeat(64)});
  await assert.rejects(gatewayClient.acquireHandoff(wrongRequest,'synthetic-session'),/unavailable|reconciliation/i);
  const requestGrant=gatewayClient.prepareHandoff(ADMIN,baseline);
  assert.equal(await service(local,'SELECT public.farmi_sync_local_store_handoff_request_candidate($1::jsonb) result',[JSON.stringify(requestGrant)]),requestGrant.body.requestId);
  assert.deepEqual(await service(local,'SELECT public.farmi_sync_local_pending_handoff_candidate() result'),requestGrant);
  const offlineGrant=await gatewayClient.acquireHandoff(requestGrant,'synthetic-session');
  assert.deepEqual(await gatewayClient.acquireHandoff(requestGrant,'synthetic-session'),offlineGrant);
  assert.deepEqual(await gatewayClient.recoverHandoff(requestGrant.body.requestId),offlineGrant);
  assert.equal((await worker.runOnce()).mode,'offline');assert.equal((await localAdapter.status()).epoch,1);
  assert.equal(await service(local,'SELECT public.farmi_sync_local_accept_grant_candidate($1::jsonb) result',[JSON.stringify(offlineGrant)]),1);
  assert.equal((await gatewayClient.ackMirror(delayedAck)).acknowledged,true);
  const granted=await gatewayClient.createGrant(ADMIN,1,['customer.create'],'synthetic-session');
  assert.equal(await localAdapter.saveGrant(granted,publicFingerprint(server.publicKey)),granted.body.grantId);
  assert.equal(await localAdapter.saveGrant(granted,publicFingerprint(server.publicKey)),granted.body.grantId);
  assert.notEqual((await request('mirror.enqueue',{operationId:randomUUID(),kind:'customer.create',payload:customer(99),revision:{inventory_revision:afterWrite.inventory_revision,personal_revision:afterWrite.personal_revision}},true)).status,200);
  await claims(local,ADMIN);
  await assert.rejects(service(local,'SELECT public.farmi_sync_local_enqueue_candidate($1,$2,$3,$4::jsonb,$5::jsonb) result',[ADMIN,randomUUID(),'customer.create',JSON.stringify(customer(2)),JSON.stringify({...granted.body,expiresAt:granted.body.expiresAt+1})]),/grant body/i);
  await claims(local,ADMIN);const snap=await q(local,'SELECT public.farmi_shared_inventory_read() result');
  const operationId=randomUUID(),offlineStage=stagePayload(customer(2));
  const stageRequest={action:'operation.stage',operationId,kind:'customer.create',manifest:offlineStage.manifest,index:0,chunk:offlineStage.chunk};
  assert.equal((await localMutation({method:'POST',authorization:'Bearer synthetic-local-session',body:stageRequest})).status,200);
  const mutationBody={action:'operation.enqueue',operationId,kind:'customer.create',payload:{staged:offlineStage.manifest},revision:{inventory_revision:snap.inventory_revision,personal_revision:snap.personal_revision}};
  assert.equal((await localMutation({method:'POST',authorization:'Bearer forged',body:mutationBody})).status,403);
  const appliedByLocalGateway=await localMutation({method:'POST',authorization:'Bearer synthetic-local-session',body:mutationBody});
  assert.equal(appliedByLocalGateway.status,200);
  const offline=(await localAdapter.pendingOffline(10))[0];assert.equal(offline.operationId,operationId);
  assert.deepEqual(await service(local,'SELECT public.farmi_sync_local_queue_health_candidate($1) result',[ADMIN]),{pendingWrites:1,pendingAcks:0,handoffPending:false});
  assert.deepEqual((await localMutation({method:'POST',authorization:'Bearer synthetic-local-session',body:mutationBody})).body,appliedByLocalGateway.body);
  assert.notEqual((await localMutation({method:'POST',authorization:'Bearer synthetic-local-session',body:{...mutationBody,operationId:randomUUID(),payload:customer(98)}})).status,200);
  assert.equal((await localAdapter.pendingOffline(10)).length,1);
  await assert.rejects(worker.runOnce(),/unavailable/i);
  assert.equal((await localAdapter.pendingOffline(10))[0].operationId,offline.operationId);
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM sync_transport_candidate.inbox WHERE operation_id=$1',[offline.operationId]),1);
  const retried=await worker.runOnce();assert.equal(retried.confirmed,1);assert.equal((await localAdapter.pendingOffline(10)).length,0);
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM sync_transport_candidate.inbox WHERE operation_id=$1',[offline.operationId]),1);
  await claims(cloud,ADMIN);await claims(local,ADMIN);
  const c=await q(cloud,'SELECT public.farmi_shared_inventory_read() result'),l=await q(local,'SELECT public.farmi_shared_inventory_read() result');
  assert.equal(c.state.customers.length,2);assert.deepEqual(c.state,l.state);
  await assert.rejects(localAdapter.readSeal(1),/previously sealed authority/i);
  const seal=await service(local,'SELECT public.farmi_sync_local_seal_candidate() result');
  await assert.rejects(gatewayClient.releaseHandoff({...seal,globalDigest:'0'.repeat(64)}),/unavailable|reconciliation/i);
  const release=await gatewayClient.releaseHandoff(seal);
  assert.deepEqual(await gatewayClient.releaseHandoff(seal),release);
  assert.equal((await worker.runOnce()).mode,'mirror');
  await service(local,'SELECT public.farmi_sync_local_complete_return_candidate($1::jsonb) result',[JSON.stringify(release)]);
  assert.equal((await localAdapter.status()).epoch,2);
  assert.equal((await localAdapter.status()).authorityHolder,null);
  await claims(cloud,ADMIN);const returned=await q(cloud,'SELECT public.farmi_shared_inventory_read() result');
  const afterReturn=await request('mirror.enqueue',{operationId:randomUUID(),kind:'customer.create',payload:customer(3),revision:{inventory_revision:returned.inventory_revision,personal_revision:returned.personal_revision}},true);assert.equal(afterReturn.status,200);
  assert.equal((await worker.runOnce()).applied,1);
  // Zero-operation handoff must still verify full snapshot digest.
  const zeroBaseline=await service(local,'SELECT public.farmi_sync_local_baseline_candidate() result');
  const zeroRequest=gatewayClient.prepareHandoff(ADMIN,zeroBaseline);
  await service(local,'SELECT public.farmi_sync_local_store_handoff_request_candidate($1::jsonb) result',[JSON.stringify(zeroRequest)]);
  const zeroGrant=await gatewayClient.acquireHandoff(zeroRequest,'synthetic-session');
  assert.equal(await service(local,'SELECT public.farmi_sync_local_accept_grant_candidate($1::jsonb) result',[JSON.stringify(zeroGrant)]),3);
  const zeroSeal=await service(local,'SELECT public.farmi_sync_local_seal_candidate() result');
  assert.equal(zeroSeal.lastSequence,0);assert.deepEqual(zeroSeal.stateDigests,{});
  await assert.rejects(gatewayClient.releaseHandoff({...zeroSeal,globalDigest:'0'.repeat(64)}));
  const zeroRelease=await gatewayClient.releaseHandoff(zeroSeal);await service(local,'SELECT public.farmi_sync_local_complete_return_candidate($1::jsonb) result',[JSON.stringify(zeroRelease)]);
  assert.equal((await localAdapter.status()).epoch,4);
  const authorityGateway=createLocalMutationGateway({device,cloudPublicKey:server.publicKey,cloudFingerprint:publicFingerprint(server.publicKey),verifyUser:async token=>token==='synthetic-local-session'?{id:ADMIN}:null,rpc:localRpc,online:{local:localAdapter,cloud:gatewayClient,worker,getCloudAccessToken:async a=>a===ADMIN?'synthetic-session':null,cloudFingerprint:publicFingerprint(server.publicKey)}});
  const authorityRequest=(action,confirmation=true)=>authorityGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:{action,confirmation}});
  assert.equal((await authorityRequest('offline.acquire',false)).status,400);
  assert.equal((await authorityRequest('offline.acquire')).status,200);
  assert.equal((await localAdapter.status()).authorityHolder,device);
  assert.ok(await localAdapter.getGrant({actor:ADMIN,epoch:5,kind:'customer.create'}));
  assert.equal((await authorityRequest('offline.authorize')).status,200);
  assert.equal((await authorityRequest('offline.return')).status,200);
  assert.equal((await localAdapter.status()).epoch,6);assert.equal((await localAdapter.status()).authorityHolder,null);
  // Cloud-authoritative command from a local browser: validate the LOCAL
  // revision and freeze its exact semantic cursor; verify the same actor's
  // CLOUD Auth token, commit once in cloud, and confirm only after mirror ACK.
  await claims(local,ADMIN);const onlineSnap=await q(local,'SELECT public.farmi_shared_inventory_read() result');
  const onlineId=randomUUID(),onlinePayload=customer(4),prepare='SELECT public.farmi_sync_local_prepare_online_candidate($1,$2,$3,$4::jsonb,$5,$6) result';
  const prepArgs=[ADMIN,onlineId,'customer.create',JSON.stringify(onlinePayload),onlineSnap.inventory_revision,onlineSnap.personal_revision];
  const intent=await service(local,prepare,prepArgs);assert.equal(intent.operationId,onlineId);
  assert.deepEqual(await service(local,prepare,prepArgs),intent);
  await assert.rejects(service(local,prepare,[...prepArgs.slice(0,3),JSON.stringify(customer(44)),...prepArgs.slice(4)]),/intent mismatch/i);
  await assert.rejects(service(local,prepare,[ADMIN,randomUUID(),...prepArgs.slice(2)]),/another online/i);
  await assert.rejects(gatewayClient.enqueueOnline(intent,'forged-session'));
  await assert.rejects(gatewayClient.enqueueOnline({...intent,baselineDigest:'0'.repeat(64)},'synthetic-session'));
  await service(local,'SELECT public.farmi_sync_local_finish_online_candidate($1,$2) result',[ADMIN,onlineId]).then(()=>assert.fail('Premature success'),()=>{});
  const logged=await gatewayClient.enqueueOnline(intent,'synthetic-session');
  assert.equal(logged.operation.operationId,onlineId);
  assert.deepEqual(await gatewayClient.enqueueOnline(intent,'synthetic-session'),logged);
  await service(local,'SELECT public.farmi_sync_local_finish_online_candidate($1,$2) result',[ADMIN,onlineId]).then(()=>assert.fail('Premature success'),()=>{});
  assert.equal((await worker.runOnce()).applied,1);
  const finalized=await service(local,'SELECT public.farmi_sync_local_finish_online_candidate($1,$2) result',[ADMIN,onlineId]);
  assert.equal(finalized.operation.operationId,onlineId);
  await claims(local,ADMIN);const afterOnline=await q(local,'SELECT public.farmi_shared_inventory_read() result');
  assert.equal(finalized.personal_revision,afterOnline.personal_revision);
  assert.equal(finalized.inventory_revision,afterOnline.inventory_revision);
  await claims(cloud,ADMIN);assert.deepEqual(afterOnline.state,(await q(cloud,'SELECT public.farmi_shared_inventory_read() result')).state);
  const checkedLocal=await service(local,'SELECT public.farmi_sync_local_operation_status_candidate($1,$2) result',[ADMIN,onlineId]);assert.equal(checkedLocal.status,'committed');
  const stageOnline=stagePayload(customer(7)),onlineBody={action:'operation.enqueue',operationId:randomUUID(),kind:'customer.create',payload:{staged:stageOnline.manifest},revision:{inventory_revision:afterOnline.inventory_revision,personal_revision:afterOnline.personal_revision}};
  const getCloudAccessToken=async actor=>actor===ADMIN?'synthetic-session':null;
  const onlineGateway=createLocalMutationGateway({device,cloudPublicKey:server.publicKey,cloudFingerprint:publicFingerprint(server.publicKey),verifyUser:async token=>token==='synthetic-local-session'?{id:ADMIN}:null,rpc:localRpc,online:{local:localAdapter,cloud:gatewayClient,worker,getCloudAccessToken}});
  assert.equal((await onlineGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:{action:'operation.stage',operationId:onlineBody.operationId,kind:onlineBody.kind,manifest:stageOnline.manifest,index:0,chunk:stageOnline.chunk}})).status,200);
  // Negative confirmation and cleanup are bound to the exact browser ID.
  const uncommittedId=randomUUID(),uncommitted=stagePayload(customer(80));
  assert.equal((await request('operation.stage',{operationId:uncommittedId,kind:'customer.create',manifest:uncommitted.manifest,index:0,chunk:uncommitted.chunk},true)).status,200);
  assert.deepEqual((await request('operation.cancel',{operationId:uncommittedId},true)).body,{status:'cancelled',operationId:uncommittedId});
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM sync_transport_candidate.payload_manifests WHERE operation_id=$1',[uncommittedId]),0);
  assert.deepEqual((await request('operation.status',{operationId:uncommittedId},true)).body,{status:'cancelled',operationId:uncommittedId});
  assert.notEqual((await request('mirror.enqueue',{operationId:uncommittedId,kind:'customer.create',payload:customer(80),revision:{inventory_revision:afterOnline.inventory_revision,personal_revision:afterOnline.personal_revision}},true)).status,200);
  assert.equal((await request('operation.cancel',{operationId:writeId},true)).body.status,'committed');
  const localAbandoned=randomUUID();
  assert.equal((await onlineGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:{action:'operation.stage',operationId:localAbandoned,kind:'customer.create',manifest:uncommitted.manifest,index:0,chunk:uncommitted.chunk}})).status,200);
  assert.deepEqual((await onlineGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:{action:'operation.cancel',operationId:localAbandoned}})).body,{status:'cancelled',operationId:localAbandoned});
  for(const db of [cloud,local])assert.equal(await q(db,'SELECT count(*)::int result FROM sync_transport_candidate.payload_manifests WHERE operation_id=$1',[localAbandoned]),0);
  assert.notEqual((await onlineGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:{...onlineBody,operationId:localAbandoned,payload:customer(80)}})).status,200);
  failOnline=true;
  const firstAttempt=await onlineGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:onlineBody});
  assert.notEqual(firstAttempt.status,200);
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM sync_transport_candidate.outbox WHERE operation_id=$1',[onlineBody.operationId]),1);
  const retryOnline=await onlineGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:onlineBody});
  assert.equal(retryOnline.status,200);assert.equal(retryOnline.body.operationId,onlineBody.operationId);
  assert.deepEqual((await onlineGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:onlineBody})).body,retryOnline.body);
  await claims(local,ADMIN);const nowLocal=await q(local,'SELECT public.farmi_shared_inventory_read() result');
  const staleIntent=await service(local,prepare,[ADMIN,randomUUID(),'customer.create',JSON.stringify(customer(5)),nowLocal.inventory_revision,nowLocal.personal_revision]);
  await claims(cloud,ADMIN);const cloudSnap=await q(cloud,'SELECT public.farmi_shared_inventory_read() result');
  assert.equal((await request('mirror.enqueue',{operationId:randomUUID(),kind:'customer.create',payload:customer(6),revision:{inventory_revision:cloudSnap.inventory_revision,personal_revision:cloudSnap.personal_revision}},true)).status,200);
  await assert.rejects(gatewayClient.enqueueOnline(staleIntent,'synthetic-session'));
  const cancelled=await gatewayClient.cancelOnline(staleIntent,'synthetic-session');
  assert.equal(cancelled.status,'cancelled');
  assert.deepEqual(await gatewayClient.cancelOnline(staleIntent,'synthetic-session'),cancelled);
  assert.equal((await gatewayClient.cancelOnline(intent,'synthetic-session')).status,'committed');
  await service(local,'SELECT public.farmi_sync_local_cancel_online_candidate($1,$2::jsonb) result',[ADMIN,JSON.stringify(cancelled.intent)]);
  const cancellationStatus=await service(local,'SELECT public.farmi_sync_local_operation_status_candidate($1,$2) result',[ADMIN,staleIntent.operationId]);assert.equal(cancellationStatus.status,'cancelled');
  await assert.rejects(gatewayClient.enqueueOnline(staleIntent,'synthetic-session'));
  assert.equal((await worker.runOnce()).applied,1);
  await claims(local,ADMIN);const refreshed=await q(local,'SELECT public.farmi_shared_inventory_read() result');
  const nextIntent=await service(local,prepare,[ADMIN,randomUUID(),'customer.create',JSON.stringify(customer(8)),refreshed.inventory_revision,refreshed.personal_revision]);
  assert.equal(nextIntent.lastSequence,staleIntent.lastSequence+1);
  const explicit=await onlineGateway({method:'POST',authorization:'Bearer synthetic-local-session',body:{action:'operation.cancel',operationId:nextIntent.operationId}});assert.deepEqual(explicit.body,{status:'cancelled',operationId:nextIntent.operationId});
  const handoffBaseline=await localAdapter.baseline(),staleHandoff=gatewayClient.prepareHandoff(ADMIN,handoffBaseline);
  await localAdapter.storeHandoff(staleHandoff);
  await claims(cloud,ADMIN);const advanceSnap=await q(cloud,'SELECT public.farmi_shared_inventory_read() result');
  assert.equal((await request('mirror.enqueue',{operationId:randomUUID(),kind:'customer.create',payload:customer(9),revision:{inventory_revision:advanceSnap.inventory_revision,personal_revision:advanceSnap.personal_revision}},true)).status,200);
  await assert.rejects(gatewayClient.acquireHandoff(staleHandoff,'synthetic-session'));
  const handoffDecision=await gatewayClient.cancelHandoff(staleHandoff,'synthetic-session');
  assert.equal(handoffDecision.status,'cancelled');
  assert.deepEqual(await gatewayClient.cancelHandoff(staleHandoff,'synthetic-session'),handoffDecision);
  assert.equal(await service(local,'SELECT public.farmi_sync_local_cancel_handoff_candidate($1,$2::jsonb) result',[ADMIN,JSON.stringify(handoffDecision.cancellation)]),true);
  assert.equal(await localAdapter.pendingHandoff(),null);
  await assert.rejects(gatewayClient.acquireHandoff(staleHandoff,'synthetic-session'));
  assert.equal((await worker.runOnce()).applied,1);
  const newBaseline=await localAdapter.baseline(),newHandoff=gatewayClient.prepareHandoff(ADMIN,newBaseline);
  assert.equal(await localAdapter.storeHandoff(newHandoff),newHandoff.body.requestId);
  const newGrant=await gatewayClient.acquireHandoff(newHandoff,'synthetic-session');
  const cannotCancel=await gatewayClient.cancelHandoff(newHandoff,'synthetic-session');
  assert.deepEqual(cannotCancel,{status:'granted',grant:newGrant});
  assert.equal(await localAdapter.acceptHandoff(newGrant),newGrant.epoch);
  await claims(cloud,ADMIN);assert.equal((await q(cloud,'SELECT public.farmi_shared_inventory_read() result')).state.customers.length,7);

 }finally{await cloud.close();await local.close()}
});
