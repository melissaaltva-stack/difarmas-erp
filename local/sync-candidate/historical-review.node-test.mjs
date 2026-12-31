import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {randomUUID} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';import {seedIdentities,seedOperations,q,claims,ADMIN,SELLER} from './restore-fixture.mjs';import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const read=n=>readFile(new URL(n,import.meta.url),'utf8'),device='00000000-0000-4000-8000-000000000001';
test('historical review preserves original validators, optimistic audit timestamp, stock and mirrored demand link',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await claims(cloud,ADMIN);
  await cloud.exec("UPDATE private.farmi_shared_inventory SET state=jsonb_set(state,'{products,0,presentation}','\"Unidad\"'::jsonb) WHERE singleton");
  const before=(await q(cloud,'SELECT public.farmi_shared_inventory_read() result')).state.products[0];
  await cloud.query("INSERT INTO private.farmi_historical_product_links(source_code,product_name,unit,match_status) VALUES('SYN-HIST',$1,$2,'Sin coincidencia')",[before.name,before.presentation]);
  await cloud.exec(await read('./bootstrap-export.sql'));const e=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,e,e.checksum);
  for(const db of [cloud,local]){for(const f of ['protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql'])await db.exec(await read('./'+f));await q(db,'SELECT sync_candidate.grant_offline($1,0) result',[device]);}
  await cloud.query("UPDATE sync_gate_candidate.control SET enabled=true WHERE singleton");await local.query("UPDATE sync_gate_candidate.control SET enabled=true,node_kind='local' WHERE singleton");
  const command={source:'SYN-HIST',candidate:String(before.id),name:before.name,unit:before.presentation,note:'Synthetic exact match',confirm:false,expectedReviewedAt:null,occurredAt:new Date().toISOString()};
  const enqueue=(p,id=randomUUID())=>q(local,"SELECT sync_transport_candidate.enqueue($1,1,$2,'historical.review',$3::jsonb) result",[device,id,JSON.stringify(p)]);
  const send=async p=>{const op=await enqueue(p),ack=await q(cloud,'SELECT sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(op)]);await q(local,'SELECT sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(ack)]);return op;};
  await claims(local,SELLER);await assert.rejects(enqueue(command),/admin/i);await claims(local,ADMIN);
  await assert.rejects(enqueue({...command,name:'Wrong'}),/producto cambió/i);
  await send(command);await assert.rejects(enqueue({...command,confirm:true}),/revision/i);
  assert.equal(await q(cloud,"SELECT disposition result FROM private.farmi_historical_link_reviews WHERE source_code='SYN-HIST'"),'Propuesta');
  await send({...command,confirm:true,expectedReviewedAt:command.occurredAt,occurredAt:new Date().toISOString()});
  assert.equal(await q(cloud,"SELECT inventory_product_id result FROM private.farmi_historical_product_links WHERE source_code='SYN-HIST'"),String(before.id));
  assert.deepEqual(await q(cloud,"SELECT to_jsonb(r) result FROM private.farmi_historical_link_reviews r WHERE source_code='SYN-HIST'"),await q(local,"SELECT to_jsonb(r) result FROM private.farmi_historical_link_reviews r WHERE source_code='SYN-HIST'"));
  assert.deepEqual((await q(cloud,'SELECT public.farmi_shared_inventory_read() result')).state.products[0],before);
  assert.equal(await q(cloud,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]),await q(local,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]));
 }finally{await cloud.close();await local.close()}
});
