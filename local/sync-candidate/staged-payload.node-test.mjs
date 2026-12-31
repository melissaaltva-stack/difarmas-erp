import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {randomUUID,createHash} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';import {seedIdentities,seedOperations,q,claims,ADMIN,SELLER} from './restore-fixture.mjs';import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const read=n=>readFile(new URL(n,import.meta.url),'utf8'),device='00000000-0000-4000-8000-000000000001';
const sha=b=>createHash('sha256').update(b).digest('hex');
function staged(payload){const data=Buffer.from(JSON.stringify(payload)),chunks=[];for(let i=0;i<data.length;i+=196608)chunks.push(data.subarray(i,i+196608).toString('base64'));return {manifest:{sha256:sha(data),bytes:data.length,chunks:chunks.length},chunks};}
test('large catalog import stages exact bounded chunks, never partially commits and mirrors one operation',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));const snapshot=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,snapshot,snapshot.checksum);
  for(const db of [cloud,local]){for(const f of ['protocol.sql','write-gate.sql','transport.sql','mirror.sql'])await db.exec(await read('./'+f));await db.query("UPDATE sync_gate_candidate.control SET enabled=true,node_kind=$1,online_journal=true,mirror_device=$2 WHERE singleton",[db===cloud?'cloud':'local',device]);}
  const first=(await q(cloud,'SELECT public.farmi_shared_inventory_read() result')).state.products[0];
  const added=Array.from({length:251},(_,i)=>({...first,id:840000+i,code:'BIG-'+i,name:'Synthetic imported '+i,stock:0,imageUrl:'data:image/png;base64,'+'A'.repeat(5000)}));
  const {manifest,chunks}=staged({mode:'import',patch:{},changedProducts:[],addedProducts:added}),op=randomUUID(),p={staged:manifest};assert(manifest.bytes>1_100_000);
  const stage=(db,i,content=chunks[i])=>q(db,'SELECT sync_transport_candidate.store_payload_chunk($1,$2,$3,$4::jsonb,$5,$6) result',[ADMIN,op,'catalog.batch',JSON.stringify(manifest),i,content]);
  const send=()=>q(cloud,"SELECT sync_mirror_candidate.enqueue_cloud($1,0,$2,'catalog.batch',$3::jsonb) result",[device,op,JSON.stringify(p)]);
  const before=await q(cloud,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]);
  await stage(cloud,0);await assert.rejects(send(),/incomplete/i);assert.equal(await q(cloud,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]),before);
  await assert.rejects(stage(cloud,0,'A'.repeat(chunks[0].length)),/conflict/i);
  for(let i=1;i<chunks.length;i++)await stage(cloud,i);
  const packet=await send();assert.deepEqual(packet.payload,p);assert.deepEqual(await send(),packet);
  assert.equal((await q(cloud,'SELECT public.farmi_shared_inventory_read() result')).state.products.length,252);
  await claims(local,ADMIN);await assert.rejects(q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(packet)]),/incomplete/i);
  for(let i=0;i<chunks.length;i++)await stage(local,i);
  const receipt=await q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(packet)]);
  assert.deepEqual(await q(local,'SELECT sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(packet)]),receipt);
  assert.equal(await q(local,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]),await q(cloud,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]));
  assert.equal((await q(local,'SELECT public.farmi_shared_inventory_read() result')).state.products.length,252);
  assert.equal(Number(await q(cloud,'SELECT count(*) result FROM sync_transport_candidate.outbox')),1);
 }finally{await cloud.close();await local.close()}
});
