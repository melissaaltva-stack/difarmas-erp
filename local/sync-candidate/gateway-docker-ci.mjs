// Disposable hosted CI only: actual Supabase Auth + PostgREST + PostgreSQL
// on the cloud-side fixture, a second isolated PGlite replica, and real HTTPS
// requests from the machine client. No actual user records or keys.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:https';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {generateKeyPairSync,randomUUID,randomBytes,createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {prepareIsolatedRestoreTarget} from './restore-orchestrator.mjs';
import {prepareRestoreProfile,localChildEnv,publicKey} from '../local-lib.mjs';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,ADMIN,SELLER,q} from './restore-fixture.mjs';
import {planLocalIdentities} from './identity-plan.mjs';
import {restoreSnapshotPsqlInput} from './restore-input.mjs';
import {createSupabaseSyncGateway} from './gateway-supabase.mjs';
import {createGatewayClient} from './gateway-client.mjs';
import {createLocalWorkerAdapter} from './local-worker-adapter.mjs';
import {createSyncWorker} from './sync-worker.mjs';
import {publicFingerprint} from './signed-frame.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REF,'refs/heads/candidate/farmi-bidirectional-sync-20261231');
const root=process.cwd(),device='00000000-0000-4000-8000-000000000001',issuer='farmi-testing-sync',api='http://127.0.0.1:15421',container='supabase_db_farmi-testing-restore-isolated-v1';
const env=localChildEnv(),read=n=>readFile(new URL(n,import.meta.url),'utf8');
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
function db(input){
 const r=spawnSync('docker',['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-U','postgres','-d','postgres','-f','-'],{input,env,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,'Synthetic PostgreSQL transaction failed: '+(r.stderr??'').split('\n').find(x=>x.includes('ERROR')));
 return r.stdout.trim();
}
async function localService(replica,query,args){
 await replica.exec("SET ROLE service_role; SELECT set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); SELECT set_config('request.jwt.claim.sub','',false);");
 try{return await q(replica,query,args)}finally{await replica.exec('RESET ROLE')}
}
function localAdapter(replica){
 return createLocalWorkerAdapter((name,args)=>{
  const map={
   farmi_sync_local_status_candidate:['',[]],
    farmi_sync_local_pending_handoff_candidate:['',[]],
    farmi_sync_local_accept_grant_candidate:['$1::jsonb',[JSON.stringify(args.p_grant)]],
    farmi_sync_local_read_seal_candidate:['$1',[args.p_epoch]],
    farmi_sync_local_complete_return_candidate:['$1::jsonb',[JSON.stringify(args.p_receipt)]],farmi_sync_local_pending_mirror_acks_candidate:['$1',[args.p_limit]],
   farmi_sync_local_receive_cloud_candidate:['$1::jsonb',[JSON.stringify(args.p_packet)]],
   farmi_sync_local_confirm_mirror_ack_candidate:['$1::jsonb',[JSON.stringify(args.p_receipt)]],
   farmi_sync_local_outbox_chunk_candidate:['$1,$2',[args.p_operation,args.p_index]],
   farmi_sync_local_mirror_missing_candidate:['$1::jsonb',[JSON.stringify(args.p_packet)]],
   farmi_sync_local_mirror_stage_candidate:['$1::jsonb,$2,$3',[JSON.stringify(args.p_packet),args.p_index,args.p_chunk]],
   farmi_sync_local_pending_offline_candidate:['$1',[args.p_limit]],
   farmi_sync_local_confirm_offline_receipt_candidate:['$1::jsonb',[JSON.stringify(args.p_receipt)]],
   farmi_sync_local_grant_candidate:['$1,$2,$3',[args.p_actor,args.p_epoch,args.p_kind]],
   farmi_sync_local_save_grant_candidate:['$1::jsonb,$2',[JSON.stringify(args.p_envelope),args.p_cloud_fingerprint]]
  };assert.ok(map[name]);return localService(replica,'SELECT public.'+name+'('+map[name][0]+') result',map[name][1]);
 },async(id,plan)=>{
  await replica.query("INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,encrypted_password) VALUES($1,$2,$3::jsonb,$4::jsonb,$5) ON CONFLICT(id) DO NOTHING",[id,plan.email,JSON.stringify({full_name:plan.name,username:plan.username}),JSON.stringify({farmi_sync_provision_id:id}),'independent-local-ci-credential']);return true;
 },async(id,email)=>{await replica.query("INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,encrypted_password) VALUES($1,$2,'{}',$3::jsonb,'independent-local-portal-ci-credential') ON CONFLICT(id) DO NOTHING",[id,email,JSON.stringify({farmi_sync_portal_shadow:id})]);return true;});
}
const customer=i=>({customer:{id:990000+i,code:'TLS-CI-'+i,name:'Synthetic TLS customer '+i,active:true,phone:''}});
const stagePayload=payload=>{const bytes=Buffer.from(JSON.stringify(payload));return {manifest:{sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,chunks:1},chunk:bytes.toString('base64')};};
const replica=await replaySchema();let httpsServer;
try{
 await seedIdentities(replica);await seedOperations(replica);await replica.exec(await read('./bootstrap-export.sql'));
 const envelope=await q(replica,'SELECT sync_bootstrap_candidate.export_snapshot() result');
 const source=JSON.parse(envelope.payloadText),identities=planLocalIdentities(JSON.parse(source.accounts.rowsText));
 assert.equal((await prepareIsolatedRestoreTarget(root)).ready,true);
 const cwd=prepareRestoreProfile(root),s=spawnSync('supabase',['status','-o','json'],{cwd,env,encoding:'utf8',timeout:60000});
 assert.equal(s.status,0);const info=JSON.parse(s.stdout),key=publicKey(info.PUBLISHABLE_KEY??info.ANON_KEY??info.anon_key),secret=info.SECRET_KEY??info.SERVICE_ROLE_KEY??info.service_role_key;
 assert.equal(new URL(info.API_URL).port,'15421');
 const adminClient=createClient(api,secret,options),logins=new Map();
 for(const a of identities){
  const password='Fl!'+randomBytes(20).toString('base64url')+'9';
  const result=await adminClient.auth.admin.createUser({...a,password});assert.equal(result.error,null,'Synthetic account provisioning failed');assert.equal(result.data.user.id,a.id);
  const client=createClient(api,key,options);const auth=await client.auth.signInWithPassword({email:a.email,password});assert.equal(auth.error,null);logins.set(a.id,{client,token:auth.data.session.access_token});
 }
 db(['BEGIN;',await read('./bootstrap-restore-marker.sql'),await read('./bootstrap-export.sql'),await read('./bootstrap-restore.sql'),'COMMIT;'].join('\n'));
 assert.equal(JSON.parse(db(restoreSnapshotPsqlInput(envelope.payloadText,envelope.checksum,ADMIN))).restored,true);
 const common=['protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql','external-intake.sql'];
 for(const file of common){const sql=await read('./'+file);db(sql);await replica.exec(sql);}
 db("NOTIFY pgrst, 'reload schema';");
 let ready=false;
 for(let i=0;i<30;i++){const r=await adminClient.rpc('farmi_sync_service_device_candidate',{p_device:device});if(!r.error){ready=true;break;}await delay(500);}
 assert.equal(ready,true,'PostgREST did not reload candidate wrappers');
 assert.ok((await logins.get(ADMIN).client.rpc('farmi_sync_service_device_candidate',{p_device:device})).error,'Authenticated browser invoked trusted server RPC');
 const cloudKey=generateKeyPairSync('ed25519'),machine=generateKeyPairSync('ed25519');
 const gateway=createSupabaseSyncGateway({apiUrl:api,serviceKey:secret,cloudPrivateKey:cloudKey.privateKey,issuer});
 let failMirror=true,failOffline=true,failOnline=true,failIdentity=true;
 const cert=await readFile(process.env.FARMI_SYNC_CI_TLS_CERT),tlsKey=await readFile(process.env.FARMI_SYNC_CI_TLS_KEY);
 httpsServer=createServer({cert,key:tlsKey},async(req,res)=>{
  try{
   const chunks=[];let size=0;
   for await(const c of req){size+=c.length;if(size>2*1024*1024){res.writeHead(413);res.end();return;}chunks.push(c);}
   const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   const result=await gateway({method:req.method,authorization:req.headers.authorization,body});
   if(body.action==='identity.create'&&result.status===200&&failIdentity){failIdentity=false;req.socket.destroy();return;}
   if(body.action==='mirror.ack'&&result.status===200&&failMirror){failMirror=false;req.socket.destroy();return;}
   if(body.action==='operation.receive'&&result.status===200&&failOffline){failOffline=false;req.socket.destroy();return;}
   if(body.action==='online.enqueue'&&result.status===200&&failOnline){failOnline=false;req.socket.destroy();return;}
   res.writeHead(result.status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(result.body));
  }catch{res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Invalid request'}))}
 });
 await new Promise((resolve,reject)=>{httpsServer.once('error',reject);httpsServer.listen(0,'127.0.0.1',resolve)});
 const origin='https://127.0.0.1:'+httpsServer.address().port;
 const machineClient=createGatewayClient({origin,issuer,device,devicePrivateKey:machine.privateKey,cloudPublicKey:cloudKey.publicKey,cloudFingerprint:publicFingerprint(cloudKey.publicKey)});
 // The valid seller has an actual JWT but no administrator pairing rights.
 await assert.rejects(machineClient.pairDevice(SELLER,logins.get(SELLER).token));
 await assert.rejects(machineClient.pairDevice(ADMIN,'invalid-token'));
 assert.equal((await machineClient.pairDevice(ADMIN,logins.get(ADMIN).token)).device,device);
 // In this disposable CI topology the real source is the newly restored
 // Docker instance. Use its observed source policy exactly in the synthetic
 // replica; the dedicated SQL restore tests validate real local initialization.
 db("SELECT sync_external_candidate.initialize_policy_shadow();");
 const actualPolicy=JSON.parse(db("SELECT to_jsonb(s)::text FROM sync_transport_candidate.store_policy_shadow s"));
 await replica.query("INSERT INTO sync_transport_candidate.store_policy_shadow(singleton,settings,payment_methods) VALUES(true,$1::jsonb,$2::jsonb)",[JSON.stringify(actualPolicy.settings),JSON.stringify(actualPolicy.payment_methods)]);
 db("UPDATE sync_gate_candidate.control SET enabled=true,online_journal=true,mirror_device='"+device+"'::uuid WHERE singleton;");
 await replica.query("UPDATE sync_gate_candidate.control SET enabled=true,node_kind='local',online_journal=true,mirror_device=$1 WHERE singleton",[device]);
 assert.equal(await localService(replica,'SELECT public.farmi_sync_local_bind_device_candidate($1,$2,$3,$4,$5) result',[ADMIN,device,machine.publicKey.export({format:'der',type:'spki'}).toString('hex'),publicFingerprint(cloudKey.publicKey),origin]),publicFingerprint(machine.publicKey));
 const initial=(await logins.get(ADMIN).client.rpc('farmi_shared_inventory_read')).data;assert.ok(initial?.inventory_revision);
 const cloudStagedId=randomUUID(),cloudStage=stagePayload(customer(1));
 assert.equal(await machineClient.stageBrowser(cloudStagedId,'customer.create',cloudStage.manifest,0,cloudStage.chunk,logins.get(ADMIN).token),true);
 const response=await fetch(origin+'/api/farmi-sync-candidate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+logins.get(ADMIN).token},body:JSON.stringify({action:'mirror.enqueue',operationId:cloudStagedId,kind:'customer.create',payload:{staged:cloudStage.manifest},revision:{inventory_revision:initial.inventory_revision,personal_revision:initial.personal_revision}})});
 assert.equal(response.status,200,'Actual authenticated cloud command failed');
 const local=localAdapter(replica);
 const worker=createSyncWorker({local,cloud:machineClient,device,getGrant:p=>local.getGrant(p)});
 await assert.rejects(worker.runOnce(),/unavailable/i);assert.equal((await local.pendingMirrorAcks(10)).length,1);
 assert.equal((await worker.runOnce()).confirmed,1);assert.equal((await local.pendingMirrorAcks(10)).length,0);
 // Exercise a later-added command through the actual signed HTTPS path,
 // not just the SQL dispatcher: catches vocabulary drift before an install.
 const locationRead=(await logins.get(ADMIN).client.rpc('farmi_shared_inventory_read')).data;
 const oldProduct=locationRead.state.products[0],location={container:'Synthetic shelf',level:'1',compartment:''};
 const locationResponse=await fetch(origin+'/api/farmi-sync-candidate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+logins.get(ADMIN).token},body:JSON.stringify({action:'mirror.enqueue',operationId:randomUUID(),kind:'inventory.maintenance',payload:{mode:'location',patch:{},changedProducts:[{...oldProduct,physicalLocations:[location]}]},revision:{inventory_revision:locationRead.inventory_revision,personal_revision:locationRead.personal_revision}})});
 assert.equal(locationResponse.status,200,'Actual new command transport failed');
 assert.equal((await worker.runOnce()).applied,1);
 const canceledId=randomUUID(),canceledStage=stagePayload(customer(90));
 assert.equal(await machineClient.stageBrowser(canceledId,'customer.create',canceledStage.manifest,0,canceledStage.chunk,logins.get(ADMIN).token),true);
 assert.deepEqual(await machineClient.cancelBrowser(canceledId,logins.get(ADMIN).token),{status:'cancelled',operationId:canceledId});
 assert.equal(db("SELECT count(*) FROM sync_transport_candidate.payload_manifests WHERE operation_id='"+canceledId+"';"),'0');
 assert.equal((await machineClient.cancelBrowser(cloudStagedId,logins.get(ADMIN).token)).status,'committed');
 // Real signed handoff over HTTPS. Request persisted before cloud acquisition.
 const baseline=await localService(replica,'SELECT public.farmi_sync_local_baseline_candidate() result');
 const pending=machineClient.prepareHandoff(ADMIN,baseline);
 await localService(replica,'SELECT public.farmi_sync_local_store_handoff_request_candidate($1::jsonb) result',[JSON.stringify(pending)]);
 const authority=await machineClient.acquireHandoff(pending,logins.get(ADMIN).token);
 assert.deepEqual(await machineClient.recoverHandoff(pending.body.requestId),authority);
 assert.equal(await localService(replica,'SELECT public.farmi_sync_local_accept_grant_candidate($1::jsonb) result',[JSON.stringify(authority)]),1);
 const grant=await machineClient.createGrant(ADMIN,1,['customer.create'],logins.get(ADMIN).token);
 assert.equal(await local.saveGrant(grant,publicFingerprint(cloudKey.publicKey)),grant.body.grantId);
 const offlineId=randomUUID(),offlineStage=stagePayload(customer(2));
 assert.equal(await localService(replica,'SELECT public.farmi_sync_stage_browser_candidate($1,$2,$3,$4::jsonb,$5,$6,$7::jsonb) result',[ADMIN,offlineId,'customer.create',JSON.stringify(offlineStage.manifest),0,offlineStage.chunk,JSON.stringify(grant.body)]),true);
 const offline=await localService(replica,'SELECT public.farmi_sync_local_enqueue_candidate($1,$2,$3,$4::jsonb,$5::jsonb) result',[ADMIN,offlineId,'customer.create',JSON.stringify({staged:offlineStage.manifest}),JSON.stringify(grant.body)]);
 await assert.rejects(worker.runOnce(),/unavailable/i);assert.equal((await local.pendingOffline(10)).length,1);
 assert.equal((await worker.runOnce()).confirmed,1);assert.equal((await local.pendingOffline(10)).length,0);
 assert.equal(db("SELECT count(*) FROM sync_transport_candidate.inbox WHERE operation_id='"+offline.operationId+"';"),'1');
 await claims(replica,ADMIN);const localState=await q(replica,'SELECT public.farmi_shared_inventory_read() result');
 const remote=await logins.get(ADMIN).client.rpc('farmi_shared_inventory_read');assert.equal(remote.error,null);
 assert.equal(remote.data.state.customers.length,2);assert.deepEqual(remote.data.state,localState.state);
 const seal=await localService(replica,'SELECT public.farmi_sync_local_seal_candidate() result');
 const release=await machineClient.releaseHandoff(seal);assert.deepEqual(await machineClient.releaseHandoff(seal),release);
 await localService(replica,'SELECT public.farmi_sync_local_complete_return_candidate($1::jsonb) result',[JSON.stringify(release)]);
 assert.equal((await local.status()).epoch,2);assert.equal((await local.status()).authorityHolder,null);
 await claims(replica,ADMIN);const localOnlineSnap=await q(replica,'SELECT public.farmi_shared_inventory_read() result');
 const onlineId=randomUUID(),onlineStage=stagePayload(customer(3));
 assert.equal(await localService(replica,'SELECT public.farmi_sync_stage_browser_candidate($1,$2,$3,$4::jsonb,$5,$6,NULL) result',[ADMIN,onlineId,'customer.create',JSON.stringify(onlineStage.manifest),0,onlineStage.chunk]),true);
 assert.equal(await machineClient.stageBrowser(onlineId,'customer.create',onlineStage.manifest,0,onlineStage.chunk,logins.get(ADMIN).token),true);
 const onlineIntent=await localService(replica,'SELECT public.farmi_sync_local_prepare_online_candidate($1,$2,$3,$4::jsonb,$5,$6) result',[ADMIN,onlineId,'customer.create',JSON.stringify({staged:onlineStage.manifest}),localOnlineSnap.inventory_revision,localOnlineSnap.personal_revision]);
 // A real JWT for another actor cannot authorize the signed local account.
 await assert.rejects(machineClient.enqueueOnline(onlineIntent,logins.get(SELLER).token));
 await assert.rejects(machineClient.enqueueOnline(onlineIntent,logins.get(ADMIN).token),/unavailable/i);
 assert.equal(db("SELECT count(*) FROM sync_transport_candidate.outbox WHERE operation_id='"+onlineId+"';"),'1');
 const onlineLogged=await machineClient.enqueueOnline(onlineIntent,logins.get(ADMIN).token);assert.equal(onlineLogged.operation.operationId,onlineId);
 await assert.rejects(localService(replica,'SELECT public.farmi_sync_local_finish_online_candidate($1,$2) result',[ADMIN,onlineId]),/not yet confirmed/i);
 assert.equal((await worker.runOnce()).applied,1);
 const onlineFinal=await localService(replica,'SELECT public.farmi_sync_local_finish_online_candidate($1,$2) result',[ADMIN,onlineId]);assert.equal(onlineFinal.operation.operationId,onlineId);
 await claims(replica,ADMIN);const localOnlineAfter=await q(replica,'SELECT public.farmi_shared_inventory_read() result');
 assert.equal(localOnlineAfter.personal_revision,onlineFinal.personal_revision);
 assert.equal(localOnlineAfter.inventory_revision,onlineFinal.inventory_revision);
 const remoteOnlineAfter=await logins.get(ADMIN).client.rpc('farmi_shared_inventory_read');assert.equal(remoteOnlineAfter.error,null);assert.deepEqual(remoteOnlineAfter.data.state,localOnlineAfter.state);
 assert.ok((await logins.get(ADMIN).client.rpc('farmi_sync_service_enqueue_online_candidate',{p_actor:ADMIN,p_intent:onlineIntent,p_fingerprint:publicFingerprint(machine.publicKey)})).error,'Authenticated browser invoked online service RPC');
 console.log('Online Local command with same-account cloud JWT, frozen semantic baseline and local revision, lost response recovered without duplicate; mirror ACK confirmed.');
 const pendingBase=await localService(replica,'SELECT public.farmi_sync_local_baseline_candidate() result');
 const staleAcquisition=machineClient.prepareHandoff(ADMIN,pendingBase);
 await localService(replica,'SELECT public.farmi_sync_local_store_handoff_request_candidate($1::jsonb) result',[JSON.stringify(staleAcquisition)]);
 const cloudAdvanced=await fetch(origin+'/api/farmi-sync-candidate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+logins.get(ADMIN).token},body:JSON.stringify({action:'mirror.enqueue',operationId:randomUUID(),kind:'customer.create',payload:customer(4),revision:{inventory_revision:remoteOnlineAfter.data.inventory_revision,personal_revision:remoteOnlineAfter.data.personal_revision}})});
 assert.equal(cloudAdvanced.status,200);
 await assert.rejects(machineClient.acquireHandoff(staleAcquisition,logins.get(ADMIN).token),e=>e.status===409);
 const negative=await machineClient.cancelHandoff(staleAcquisition,logins.get(ADMIN).token);assert.equal(negative.status,'cancelled');
 assert.equal(await localService(replica,'SELECT public.farmi_sync_local_cancel_handoff_candidate($1,$2::jsonb) result',[ADMIN,JSON.stringify(negative.cancellation)]),true);
 assert.equal(await local.pendingHandoff(),null);
 await assert.rejects(machineClient.acquireHandoff(staleAcquisition,logins.get(ADMIN).token),e=>e.status===409);
 assert.equal((await worker.runOnce()).applied,1);
 console.log('Actual HTTPS race: stale acquisition cancelled using signed negative confirmation; both authority and subsequent mirroring preserved.');
 const identityId=randomUUID(),identityPlan={email:'new-ci-seller@users.farmi.invalid',username:'new-ci-seller',name:'CI Seller',role:'Ventas',permissions:['ventas']},identityPassword='Fl!'+randomBytes(24).toString('base64url')+'9';
 await assert.rejects(machineClient.createIdentity(SELLER,identityId,identityPlan,identityPassword,logins.get(SELLER).token));
 try{
  await assert.rejects(machineClient.createIdentity(ADMIN,identityId,identityPlan,identityPassword,logins.get(ADMIN).token),/unavailable/i);
  assert.equal(db("SELECT count(*) FROM sync_transport_candidate.outbox WHERE operation_id='"+identityId+"';"),'1','Cloud registration did not commit before the simulated lost reply');
 }catch(e){
  // Failure diagnostics ONLY in disposable hosted CI. No real users,
  // credentials or business data appear here. Report exact DB denial.
  const stage=(await adminClient.auth.admin.getUserById(identityId)).data?.user;
  const reserve=await adminClient.rpc('farmi_sync_service_begin_identity_candidate',{p_actor:ADMIN,p_request:identityId,p_input:identityPlan});
  console.log('Synthetic identity diagnostics',JSON.stringify({stageExists:!!stage,reservation:reserve.data?.status??null,reserveError:reserve.error?{code:reserve.error.code,message:reserve.error.message}:null,authUpdatePrivilege:db("SELECT has_table_privilege(current_user,'auth.users','UPDATE');")}));
  if(!stage&&reserve.data?.status==='pending'){
   const attempt=await adminClient.auth.admin.createUser({id:identityId,email:identityPlan.email,password:identityPassword,email_confirm:true,user_metadata:{full_name:identityPlan.name,username:identityPlan.username},app_metadata:{farmi_sync_provision_id:identityId}});
   console.log('Synthetic GoTrue stage error',JSON.stringify({status:attempt.error?.status,code:attempt.error?.code,message:attempt.error?.message,created:!!attempt.data?.user}));
   const authLogs=spawnSync('docker',['logs','--tail','40','supabase_auth_farmi-testing-restore-isolated-v1'],{env,encoding:'utf8',timeout:10000,maxBuffer:1024*1024});
   const logs=(authLogs.stdout+'\n'+authLogs.stderr).split('\n').flatMap(line=>{try{const item=JSON.parse(line);return item.level==='error'?[{message:String(item.msg??'').replaceAll(identityPassword,'[redacted]'),error:String(item.error??'').replaceAll(identityPassword,'[redacted]')}]:[]}catch{return []}});
   console.log('Synthetic GoTrue error messages',JSON.stringify(logs));
  }
  if(stage&&reserve.data?.status==='pending'){
   const finish=await adminClient.rpc('farmi_sync_service_finish_identity_candidate',{p_actor:ADMIN,p_request:identityId});
   console.log('Synthetic identity finish diagnostics',JSON.stringify({code:finish.error?.code,message:finish.error?.message,committed:!!finish.data?.operation}));
  }
  throw e;
 }
 const provision=await machineClient.createIdentity(ADMIN,identityId,identityPlan,identityPassword,logins.get(ADMIN).token);
 assert.equal(provision.operationId,identityId);
 assert.equal((await worker.runOnce()).applied,1);
 const provisioned=await adminClient.auth.admin.getUserById(identityId);assert.equal(provisioned.error,null);assert.equal(provisioned.data.user.app_metadata.farmi_role,'Ventas');
 assert.equal(await q(replica,'SELECT encrypted_password result FROM auth.users WHERE id=$1',[identityId]),'independent-local-ci-credential');
 assert.equal(db("SELECT count(*) FROM sync_transport_candidate.outbox WHERE operation_id='"+identityId+"';"),'1');
 const newClient=createClient(api,key,options);const newLogin=await newClient.auth.signInWithPassword({email:identityPlan.email,password:identityPassword});assert.equal(newLogin.error,null);await newClient.auth.signOut();
 assert.equal(db("SELECT sync_transport_candidate.state_digest('"+ADMIN+"');"),await q(replica,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]));
 console.log('Actual cloud GoTrue identity provision, lost response, exact replay and independent local identity credential verified.');
 const portalUuid=randomUUID(),portalEmail='synthetic-portal-ci@example.invalid',portalPassword='Fl!'+randomBytes(24).toString('base64url')+'9';
 const policyRead=await logins.get(ADMIN).client.rpc('farmi_sync_store_policy_read_candidate');assert.equal(policyRead.error,null);
 const policyBaseline=await logins.get(ADMIN).client.rpc('farmi_shared_inventory_read');assert.equal(policyBaseline.error,null);
 const portalEnable=await fetch(origin+'/api/farmi-sync-candidate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+logins.get(ADMIN).token},body:JSON.stringify({action:'mirror.enqueue',operationId:randomUUID(),kind:'web.policy',payload:{mode:'flag',field:'customer_portal_enabled',enabled:true,expectedRevision:policyRead.data.revision,occurredAt:new Date().toISOString()},revision:{inventory_revision:policyBaseline.data.inventory_revision,personal_revision:policyBaseline.data.personal_revision}})});
 assert.equal(portalEnable.status,200);assert.equal((await worker.runOnce()).applied,1);
 assert.equal(await q(replica,'SELECT public.farmi_portal_available() result'),false);
 const portalCreated=await adminClient.auth.admin.createUser({id:portalUuid,email:portalEmail,password:portalPassword,email_confirm:true});assert.equal(portalCreated.error,null);
 const portalClient=createClient(api,key,options);const portalLogin=await portalClient.auth.signInWithPassword({email:portalEmail,password:portalPassword});assert.equal(portalLogin.error,null);
 const reg=await portalClient.rpc('farmi_portal_register',{p_name:'Synthetic portal CI',p_type:'Minorista',p_consent:true});assert.equal(reg.error,null);assert.equal(reg.data.status,'Pendiente');
 assert.equal((await worker.runOnce()).applied,1);
 assert.equal(await q(replica,'SELECT email result FROM sync_transport_candidate.portal_identity_projection WHERE user_id=$1',[portalUuid]),portalEmail);
 assert.equal(await q(replica,'SELECT encrypted_password result FROM auth.users WHERE id=$1',[portalUuid]),'independent-local-portal-ci-credential');
 assert.equal(db("SELECT sync_transport_candidate.state_digest('"+ADMIN+"');"),await q(replica,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]));
 await portalClient.auth.signOut();
 console.log('Actual GoTrue verified portal account, cloud-only policy, signed profile mirroring and independent non-ERP placeholder verified.');
 console.log('Actual HTTPS, Supabase Auth and PostgREST: paired device, signed two-way operations, durable retry after lost acknowledgments, signed authority transfer and return, exact state; ordinary user denied server RPC. Synthetic fixture only.');
 for(const a of logins.values())await a.client.auth.signOut();
}finally{
 if(httpsServer)await new Promise(r=>httpsServer.close(r));
 await replica.close();
}
