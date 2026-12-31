import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateKeyPairSync,createHash,randomUUID} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,ADMIN,SELLER,q} from './restore-fixture.mjs';
const read=n=>readFile(new URL(n,import.meta.url),'utf8');
const files=['bootstrap-export.sql','bootstrap-admin-api.sql','protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql','external-intake.sql','cutover.sql'];
const fp=k=>createHash('sha256').update(k).digest('hex');
const device=randomUUID(),ticket=randomUUID(),origin='https://farmi-test.example.invalid',spki=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}),deviceFp=fp(spki),cloudFp=fp(generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}));
async function setup(db){for(const f of files)await db.exec(await read('./'+f));}
const phase=db=>q(db,'select phase result from sync_cutover_candidate.activation where singleton');
const freeze=db=>q(db,'select sync_cutover_candidate.freeze_source($1,$2,$3,$4,$5) result',[ticket,ADMIN,device,cloudFp,origin]);
const activate=(db,m)=>q(db,'select public.farmi_sync_cutover_activate_candidate($1,$2,$3,$4) result',[ADMIN,m,deviceFp,cloudFp]);
const localPrepare=(db,m,key=spki.toString('hex'))=>q(db,'select public.farmi_sync_cutover_local_prepare_candidate($1,$2) result',[m,key]);
const complete=(db,m)=>q(db,'select public.farmi_sync_cutover_local_complete_candidate($1) result',[m]);
const held=db=>q(db,'select farmi_restore_target_v1.snapshot_is_held() result');
const oldWrite=db=>db.exec('update private.farmi_shared_inventory set state=state where singleton');
const register=db=>db.query('insert into sync_identity_candidate.devices(id,public_spki,fingerprint,registered_by) values($1,$2,$3,$4)',[device,new Uint8Array(spki),deviceFp,ADMIN]);
test('initial cutover is frozen, bound to exact export and paired local restore; lost confirmations retry, no unguarded window',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await setup(cloud);await claims(cloud,ADMIN);
  await oldWrite(cloud);
  await assert.rejects(q(cloud,'select public.farmi_sync_bootstrap_export_candidate() result'),/freeze/i);
  await register(cloud);
  await claims(cloud,SELLER);await assert.rejects(freeze(cloud),/administrador|invalid/i);await claims(cloud,ADMIN);
  const f=await freeze(cloud);assert.equal(f.phase,'frozen');assert.deepEqual(await freeze(cloud),f);
  assert.equal((await q(cloud,'select public.farmi_sync_browser_cutover_state_candidate() result')).authority,'frozen');
  await assert.rejects(oldWrite(cloud),/journal required/i);
  await assert.rejects(q(cloud,'select sync_candidate.grant_offline($1,0) result',[device]),/activation pending/i);
  const exportResult=await q(cloud,'select public.farmi_sync_bootstrap_export_candidate() result');
  const manifest=await q(cloud,'select public.farmi_sync_cutover_manifest_candidate($1,$2,$3,$4) result',[ADMIN,device,exportResult.exportId,cloudFp]);
  assert.equal(manifest.checksum,exportResult.envelope.checksum);
  assert.equal(manifest.digest,f.digest);
  await assert.rejects(q(cloud,'select public.farmi_sync_cutover_manifest_candidate($1,$2,$3,$4) result',[ADMIN,device,randomUUID(),cloudFp]),/matching export/i);
  // Real restore SQL with the additional held-profile triggers.
  await seedIdentities(local,'LOCAL_ONLY');
  for(const name of ['bootstrap-export.sql','bootstrap-restore-marker.sql','bootstrap-restore.sql','bootstrap-restore-hold.sql'])await local.exec(await read('./'+name));
  await claims(local,ADMIN);
  assert.equal((await q(local,'select sync_bootstrap_candidate.restore_snapshot($1,$2) result',[exportResult.envelope.payloadText,exportResult.envelope.checksum])).restored,true);
  for(const name of files.filter(n=>n!=='bootstrap-export.sql'))await local.exec(await read('./'+name));
  assert.equal(await held(local),true);
  await assert.rejects(localPrepare(local,{...manifest,checksum:'0'.repeat(64)}),/checksum|hold/i);
  await assert.rejects(localPrepare(local,{...manifest,digest:'0'.repeat(64)}),/digest mismatch/i);
  await assert.rejects(localPrepare(local,manifest,generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).toString('hex')),/paired device/i);
  assert.equal(await held(local),true);
  assert.equal(await q(local,'select enabled result from sync_gate_candidate.control where singleton'),false);
  assert.deepEqual(await localPrepare(local,manifest),manifest);assert.deepEqual(await localPrepare(local,manifest),manifest);
  assert.equal(await phase(local),'prepared');assert.equal(await held(local),true);
  await assert.rejects(oldWrite(local),/solo lectura|authority|activation/i);
  await assert.rejects(q(local,'select sync_candidate.grant_offline($1,0) result',[device]),/activation pending/i);
  assert.equal(await q(local,'select enabled result from private.farmi_store_settings where singleton'),false);
  await assert.rejects(activate(cloud,{...manifest,checksum:'f'.repeat(64)}),/readiness proof/i);
  assert.equal(await phase(cloud),'frozen');
  // This private RPC simulates the trusted gateway AFTER cryptographic verification;
  // signature mutations and identities are independently covered in wire tests.
  assert.deepEqual(await activate(cloud,manifest),manifest);
  assert.deepEqual(await activate(cloud,manifest),manifest); // lost receipt recovery
  assert.equal(await phase(cloud),'active');
  assert.equal(await held(local),true); // response still not received
  await assert.rejects(complete(local,{...manifest,exportId:randomUUID()}),/confirmed activation/i);
  assert.deepEqual(await complete(local,manifest),manifest);
  assert.deepEqual(await complete(local,manifest),manifest);
  assert.equal(await phase(local),'active');assert.equal(await held(local),false);
  assert.equal((await q(local,'select public.farmi_sync_browser_cutover_state_candidate() result')).authority,'cloud');
  await assert.rejects(oldWrite(local),/confirmed authority/i);
  await assert.rejects(oldWrite(cloud),/journal required/i);
  // Same global digest and original passwords retained. Candidate journal only.
  assert.equal(await q(cloud,'select sync_handoff_candidate.global_digest() result'),await q(local,'select sync_handoff_candidate.global_digest() result'));
  assert.equal(await q(local,"select count(*)::int result from auth.users where encrypted_password='LOCAL_ONLY'"),2);
  await assert.rejects(q(cloud,'select sync_cutover_candidate.cancel_source($1) result',[ticket]),/reconciliation/i);
  for(const db of [cloud,local])for(const role of ['anon','authenticated']){
   assert.equal(await q(db,"select has_function_privilege($1,'public.farmi_sync_cutover_activate_candidate(uuid,jsonb,text,text)','EXECUTE') result",[role]),false);
   assert.equal(await q(db,"select has_function_privilege($1,'sync_cutover_candidate.freeze_source(uuid,uuid,uuid,text,text)','EXECUTE') result",[role]),false);
  }
 }finally{await cloud.close();await local.close();}
});
