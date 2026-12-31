import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,q,ADMIN,SELLER} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
import {issueActorGrant} from './actor-grant.mjs';
const device='00000000-0000-4000-8000-000000000001',read=n=>readFile(new URL(n,import.meta.url),'utf8');
test('identity access is a cloud-only, optimistic, atomic command; passwords never enter the replica journal',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud,'CLOUD-SECRET-SYNTHETIC');await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));
  const envelope=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');await seedIdentities(local,'LOCAL-SECRET-SYNTHETIC');await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,envelope,envelope.checksum);
  for(const db of [cloud,local])for(const f of ['protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql'])await db.exec(await read('./'+f));
  for(const db of [cloud,local]){
   await claims(db,ADMIN);const prior=await q(db,'SELECT state result FROM public.erp_state WHERE user_id=$1',[ADMIN]);
   await db.query('DELETE FROM public.erp_state WHERE user_id=$1',[SELLER]);
   assert.equal(await q(db,'SELECT sync_transport_candidate.prepare_existing_workspaces() result'),1);
   assert.deepEqual(await q(db,'SELECT state result FROM public.erp_state WHERE user_id=$1',[SELLER]),{});
   assert.deepEqual(await q(db,'SELECT state result FROM public.erp_state WHERE user_id=$1',[ADMIN]),prior);
   assert.equal(await q(db,'SELECT sync_transport_candidate.prepare_existing_workspaces() result'),0);
  }
  await cloud.query("UPDATE sync_gate_candidate.control SET enabled=true,online_journal=true,mirror_device=$1 WHERE singleton",[device]);await local.query("UPDATE sync_gate_candidate.control SET enabled=true,node_kind='local',online_journal=true,mirror_device=$1 WHERE singleton",[device]);
  const rev=db=>q(db,'SELECT sync_transport_candidate.identity_revision($1) result',[SELLER]);
  const listed=await q(cloud,"SELECT public.farmi_sync_identity_read_candidate('list') result");
  assert.equal(listed.users.length,2);
  assert.equal(listed.users.find(u=>u.id===SELLER).accessRevision,await rev(cloud));
  assert(!JSON.stringify(listed).includes('SECRET-SYNTHETIC'));
  await claims(cloud,SELLER);await assert.rejects(q(cloud,"SELECT public.farmi_sync_identity_read_candidate('list') result"),/admin/i);
  await assert.rejects(q(cloud,"SELECT public.farmi_sync_identity_read_candidate('list-sellers') result"),/permission/i);await claims(cloud,ADMIN);
  assert.deepEqual((await q(cloud,"SELECT public.farmi_sync_identity_read_candidate('list-sellers') result")).sellers,[{id:SELLER,name:'Synthetic account'}]);
  const expected=await rev(cloud);
  assert.equal(expected,await rev(local));
  await assert.rejects(cloud.query("UPDATE auth.users SET raw_app_meta_data=jsonb_set(raw_app_meta_data,'{farmi_role}','\"Administrador\"') WHERE id=$1",[SELLER]),/identity|journal|authority/i);
  // Provider/password bookkeeping stays local to each Supabase Auth instance.
  await local.query("UPDATE auth.users SET encrypted_password='LOCAL-CHANGED-SYNTHETIC' WHERE id=$1",[SELLER]);
  assert.equal(await rev(local),expected);
  const journal=(payload,id=randomUUID())=>q(cloud,"SELECT sync_mirror_candidate.enqueue_cloud($1,0,$2,'identity.access',$3::jsonb) result",[device,id,JSON.stringify(payload)]);
  const first={targetId:SELLER,expectedRevision:expected,changes:{posEditProduct:true}},id=randomUUID();
  await claims(cloud,SELLER);await assert.rejects(journal(first,id),/admin|forbidden/i);await claims(cloud,ADMIN);
  await assert.rejects(journal({...first,changes:{posEditProduct:true,password:'NO'}}),/invalid|scope/i);
  const packet=await journal(first,id);
  assert.equal(packet.payload.targetId,SELLER);
  assert(!JSON.stringify(packet).includes('SECRET-SYNTHETIC'));
  assert.deepEqual(await journal(first,id),packet);
  assert.equal(await q(local,"SELECT raw_app_meta_data->'farmi_pos_edit_product' result FROM auth.users WHERE id=$1",[SELLER]),null);
  const receipt=await q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(packet)]);
  assert.deepEqual(await q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(packet)]),receipt);
  assert.equal(await rev(cloud),await rev(local));
  assert.equal(await q(local,"SELECT raw_app_meta_data->'farmi_pos_edit_product' result FROM auth.users WHERE id=$1",[SELLER]),true);
  assert.equal(await q(local,'SELECT encrypted_password result FROM auth.users WHERE id=$1',[SELLER]),'LOCAL-CHANGED-SYNTHETIC');
  assert.equal(await q(cloud,'SELECT encrypted_password result FROM auth.users WHERE id=$1',[SELLER]),'CLOUD-SECRET-SYNTHETIC');
  await assert.rejects(journal(first),/revision/i);
  await assert.rejects(journal({targetId:ADMIN,expectedRevision:await q(cloud,'SELECT sync_transport_candidate.identity_revision($1) result',[ADMIN]),changes:{role:'Ventas',permissions:['ventas'],active:true}}),/admin/i);
  const second=await journal({targetId:SELLER,expectedRevision:await rev(cloud),changes:{role:'Compras',permissions:['compras','ventas'],active:true}});
  await q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(second)]);
  assert.deepEqual(await q(local,"SELECT raw_app_meta_data->'farmi_permissions' result FROM auth.users WHERE id=$1",[SELLER]),['compras']); // checked below as JSON
  assert.equal(await q(local,"SELECT raw_app_meta_data->'farmi_pos_edit_product' result FROM auth.users WHERE id=$1",[SELLER]),false);
  assert.equal(await rev(cloud),await rev(local));
  assert.equal(await q(cloud,"SELECT sync_identity_candidate.permits(raw_app_meta_data,'identity.access') result FROM auth.users WHERE id=$1",[ADMIN]),false);
  const {privateKey}=generateKeyPairSync('ed25519');
  assert.throws(()=>issueActorGrant({id:ADMIN,active:true,role:'Administrador',permissions:[]},{actor:ADMIN,device,epoch:1,allowedKinds:['identity.access']},privateKey,Date.now()),/not permitted/i);
 }finally{await cloud.close();await local.close()}
});
