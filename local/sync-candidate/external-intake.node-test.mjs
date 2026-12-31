import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {randomUUID} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';import {seedIdentities,seedOperations,claims,q,ADMIN} from './restore-fixture.mjs';
const read=n=>readFile(new URL(n,import.meta.url),'utf8'),device='00000000-0000-4000-8000-000000000001';
test('verified external store intake stages idempotent non-reserving drafts during cloud and local authority; public tracking stays capability-scoped',async()=>{
 const db=await replaySchema();
 try{
  await seedIdentities(db);await seedOperations(db);
  await q(db,"SELECT public.farmi_store_set_product('99730239',true) result");
  await q(db,"SELECT public.farmi_store_set_enabled(true) result");
  await q(db,"SELECT public.farmi_web_intake_set(true) result");
  const zones=await q(db,"SELECT public.farmi_delivery_zone_save(NULL,'Synthetic zone',10,50,true,NULL) result"),zone=zones[0].id;
  for(const f of ['protocol.sql','write-gate.sql','transport.sql','mirror.sql','external-intake.sql'])await db.exec(await read('./'+f));
  await db.query("UPDATE sync_gate_candidate.control SET enabled=true,online_journal=true,mirror_device=$1 WHERE singleton",[device]);
  const stock=await q(db,"SELECT state->'products' result FROM private.farmi_shared_inventory WHERE singleton");
  const key=randomUUID(),items=[{id:'99730239',qty:2}],submit=(hash,request=key,name='Synthetic buyer',targetZone=zone)=>q(db,"SELECT public.farmi_web_verified_submit($1,$2,$3,'99887766','Consultar entrega a domicilio',$4::jsonb,true,$5) result",[hash,request,name,JSON.stringify(items),targetZone]);
  await db.exec("SET ROLE anon");await assert.rejects(submit('1'.repeat(64)),/permission/i);await db.exec('RESET ROLE');
  await db.exec("SET ROLE service_role");const accepted=await submit('1'.repeat(64));assert.equal(accepted.deliveryFee,10);
  assert.deepEqual(await submit('2'.repeat(64)),accepted);
  await assert.rejects(submit('2'.repeat(64)),/utilizada/i);
  await assert.rejects(submit('3'.repeat(64),key,'Different buyer'),/utilizada/i);
  await db.exec('RESET ROLE');
  const list=await q(db,"SELECT public.farmi_web_requests_list('Pendiente',0) result");assert.equal(list.rows[0].sync_pending,true);assert(!('request_key' in list.rows[0]));
  const staged=await q(db,"SELECT count(*) result FROM sync_external_candidate.pending_web_requests");assert.equal(Number(staged),1);
  assert.equal(Number(await q(db,'SELECT count(*) result FROM private.farmi_web_requests')),0);
  await db.exec("SET ROLE anon");const tracked=await q(db,'SELECT public.farmi_web_request_track($1) result',[key]);assert.equal(tracked.status,'Pendiente');assert(!JSON.stringify(tracked).includes('99887766'));assert.equal(await q(db,'SELECT public.farmi_web_request_track($1) result',[randomUUID()]),null);await db.exec('RESET ROLE');
  await q(db,'SELECT sync_candidate.grant_offline($1,0) result',[device]);
  await db.exec('SET ROLE service_role');const second=await submit('4'.repeat(64),randomUUID());assert.notEqual(second.reference,accepted.reference);
  await submit('5'.repeat(64),randomUUID());await assert.rejects(submit('6'.repeat(64),randomUUID()),/Límite temporal/i);
  await db.exec('RESET ROLE');
  assert.deepEqual(await q(db,"SELECT state->'products' result FROM private.farmi_shared_inventory WHERE singleton"),stock);
 }finally{await db.close()}
});

test('verified staged requests enter an automatic signed cloud-only journal after authority returns, without implying customer consent to a purchase',async()=>{
 const cloud=await replaySchema(),local=await replaySchema(),system='00000000-0000-4000-8000-000000000000';
 try{
  const {generateKeyPairSync}=await import('node:crypto');
  const {restoreToSyntheticTarget}=await import('./bootstrap-restore-fixture.mjs');
  await seedIdentities(cloud);await seedOperations(cloud);await q(cloud,"SELECT public.farmi_store_set_product('99730239',true) result");await q(cloud,"SELECT public.farmi_store_set_enabled(true) result");await q(cloud,"SELECT public.farmi_web_intake_set(true) result");
  await cloud.exec(await read('./bootstrap-export.sql'));const envelope=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,envelope,envelope.checksum);
  for(const db of [cloud,local]){
   for(const f of ['protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','external-intake.sql'])await db.exec(await read('./'+f));
   await db.query("UPDATE sync_gate_candidate.control SET enabled=true,online_journal=true,node_kind=$2,mirror_device=$1 WHERE singleton",[device,db===cloud?'cloud':'local']);
  }
  const spki=generateKeyPairSync('ed25519').publicKey.export({format:'der',type:'spki'});const fingerprint=await q(cloud,"SELECT encode(sha256($1),'hex') result",[spki]);
  await cloud.query("INSERT INTO sync_identity_candidate.devices(id,public_spki,fingerprint,registered_by) VALUES($1,$2,$3,$4)",[device,spki,fingerprint,ADMIN]);
  const key=randomUUID(),request=await q(cloud,"SELECT public.farmi_web_verified_submit($1,$2,'Synthetic buyer','99887766','Consultar retiro en farmacia',$3::jsonb,true,NULL) result",['1'.repeat(64),key,JSON.stringify([{id:'99730239',qty:2}])]);
  await assert.rejects(q(cloud,"SELECT sync_mirror_candidate.enqueue_cloud($1,0,$2,'web.intake','{}') result",[device,request.reference]),/system/i);
  const before=await q(cloud,'SELECT state result FROM private.farmi_shared_inventory WHERE singleton');
  const pull=async()=>q(cloud,'SELECT public.farmi_sync_service_mirror_pull_candidate($1,0,0,10,$2) result',[device,fingerprint]);
  const packets=await pull();assert.equal(packets.length,1);assert.equal(packets[0].kind,'web.intake');assert.equal(packets[0].actor,system);assert.equal(packets[0].operationId,request.reference);
  assert.deepEqual(await pull(),packets);
  const applied=await q(local,'SELECT public.farmi_sync_local_receive_cloud_candidate($1::jsonb) result',[JSON.stringify(packets[0])]);
  assert.deepEqual(await q(local,'SELECT public.farmi_sync_local_receive_cloud_candidate($1::jsonb) result',[JSON.stringify(packets[0])]),applied);
  assert.equal(Number(await q(cloud,'SELECT count(*) result FROM sync_external_candidate.pending_web_requests')),0);
  assert.equal(Number(await q(local,'SELECT count(*) result FROM private.farmi_web_requests')),1);
  assert.deepEqual(await q(local,'SELECT to_jsonb(r) result FROM private.farmi_web_requests r'),await q(cloud,'SELECT to_jsonb(r) result FROM private.farmi_web_requests r'));
  assert.deepEqual(await q(cloud,'SELECT state result FROM private.farmi_shared_inventory WHERE singleton'),before);
  assert.equal(await q(cloud,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]),await q(local,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]));
 }finally{await cloud.close();await local.close()}
});
