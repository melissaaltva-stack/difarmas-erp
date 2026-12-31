import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';import {seedIdentities,seedOperations,claims,q,ADMIN,SELLER} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const device='00000000-0000-4000-8000-000000000001',read=n=>readFile(new URL(n,import.meta.url),'utf8');
test('two-phase identity provisioning fences handoff, finalizes one account only, and seeds an empty local ERP workspace without copying credentials',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));const envelope=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,envelope,envelope.checksum);
  for(const db of [cloud,local])for(const f of ['protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql'])await db.exec(await read('./'+f));
  for(const db of [cloud,local])await db.query("UPDATE sync_gate_candidate.control SET enabled=true,online_journal=true,node_kind=$2,mirror_device=$1 WHERE singleton",[device,db===cloud?'cloud':'local']);
  const spki=generateKeyPairSync('ed25519').publicKey.export({format:'der',type:'spki'});await cloud.query("INSERT INTO sync_identity_candidate.devices(id,public_spki,fingerprint,registered_by) VALUES($1,$2,encode(sha256($2),'hex'),$3)",[device,spki,ADMIN]);
  const input={email:'synthetic-new@users.farmi.invalid',username:'synthetic-new',name:'Synthetic New',role:'Ventas',permissions:['ventas','inventario']},id=randomUUID();
  const begin=(plan=input,actor=ADMIN)=>q(cloud,'SELECT public.farmi_sync_service_begin_identity_candidate($1,$2,$3::jsonb) result',[actor,id,JSON.stringify(plan)]);
  await assert.rejects(begin(input,SELLER),/admin/i);
  const pending=await begin();assert.equal(pending.status,'pending');assert.deepEqual(pending.plan.permissions,['ventas']);
  assert.deepEqual(await begin(),pending);
  await assert.rejects(begin({...input,name:'Other'}),/mismatch|conflict/i);
  await assert.rejects(q(cloud,'SELECT sync_candidate.grant_offline($1,0) result',[device]),/identity|provision/i);
  const stage=async(db,secret)=>db.query("INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,encrypted_password) VALUES($1,$2,$3::jsonb,$4::jsonb,$5)",[id,input.email,JSON.stringify({full_name:input.name,username:input.username}),JSON.stringify({farmi_sync_provision_id:id}),secret]);
  await stage(cloud,'CLOUD-NEW-SYNTHETIC');
  await assert.rejects(cloud.query("UPDATE auth.users SET raw_user_meta_data=raw_user_meta_data||$2::jsonb WHERE id=$1",[id,JSON.stringify({full_name:"Changed"})]),/identity/i);
  await assert.rejects(cloud.query("DELETE FROM auth.users WHERE id=$1",[id]),/identity/i);
  assert.equal(await q(cloud,'SELECT sync_transport_candidate.identity_revision($1) result',[id]),null);
  const first=await q(cloud,'SELECT public.farmi_sync_service_finish_identity_candidate($1,$2) result',[ADMIN,id]);
  assert.equal(first.operation.kind,'identity.provision');assert.equal(first.operation.operationId,id);
  assert.deepEqual(await q(cloud,'SELECT public.farmi_sync_service_finish_identity_candidate($1,$2) result',[ADMIN,id]),first);
  assert(!JSON.stringify(first).includes('SYNTHETIC'));
  await assert.rejects(q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(first.operation)]),/stage|provider/i);
  await stage(local,'LOCAL-NEW-SYNTHETIC');
  const receipt=await q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(first.operation)]);
  assert.deepEqual(await q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(first.operation)]),receipt);
  assert.equal(await q(local,"SELECT raw_app_meta_data->>'farmi_role' result FROM auth.users WHERE id=$1",[id]),'Ventas');
  assert.equal(await q(local,'SELECT encrypted_password result FROM auth.users WHERE id=$1',[id]),'LOCAL-NEW-SYNTHETIC');
  assert.deepEqual(await q(local,'SELECT state result FROM public.erp_state WHERE user_id=$1',[id]),{});
  assert.equal(await q(cloud,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]),await q(local,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]));
 }finally{await cloud.close();await local.close()}
});
