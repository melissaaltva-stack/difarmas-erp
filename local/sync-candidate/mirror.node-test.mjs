import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,q,claims,ADMIN,SELLER} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const [bootstrap,protocol,gate,transport,mirror]=await Promise.all(['bootstrap-export.sql','protocol.sql','write-gate.sql','transport.sql','mirror.sql'].map(x=>readFile(new URL('./'+x,import.meta.url),'utf8')));
const device='00000000-0000-4000-8000-000000000001',shift='c2222222-2222-4222-8222-222222222222';
const op=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const read=db=>q(db,'select public.farmi_shared_inventory_read() result');
const send=(db,id,kind,payload,epoch=0)=>q(db,'select sync_mirror_candidate.enqueue_cloud($1,$2,$3,$4,$5::jsonb) result',[device,epoch,op(id),kind,JSON.stringify(payload)]);
const receive=(db,p)=>q(db,'select sync_mirror_candidate.receive_local($1::jsonb) result',[JSON.stringify(p)]);
const ack=(db,r)=>q(db,'select sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(r)]);
test('cloud online sale and customer reach local in order; direct writes and uncaught-up offline handoff blocked',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await q(cloud,'select public.farmi_open_cash_shift($1,50) result',[shift]);await cloud.exec(bootstrap);
  const exported=await q(cloud,'select sync_bootstrap_candidate.export_snapshot() result');await seedIdentities(local);await local.exec(bootstrap);await restoreToSyntheticTarget(local,exported,exported.checksum);
  for(const db of [cloud,local]){await db.exec(protocol);await db.exec(gate);await db.exec(transport);await db.exec(mirror);}
  await cloud.query("update sync_gate_candidate.control set enabled=true,online_journal=true,mirror_device=$1 where singleton",[device]);
  await local.query("update sync_gate_candidate.control set enabled=true,node_kind='local',online_journal=true,mirror_device=$1 where singleton",[device]);
  await assert.rejects(cloud.exec('update private.farmi_shared_inventory set state=state where singleton'),/online journal required/i);
  await assert.rejects(local.exec('update private.farmi_shared_inventory set state=state where singleton'),/local writes require confirmed authority/i);
  const state=await read(cloud),number=await q(cloud,"select public.farmi_next_invoice_number('pos') result");
  const sale={...state.state.sales[0],id:997302550,invoiceNumber:number.number,date:new Date().toISOString(),cashShiftId:shift};
  const movement={...state.state.inventoryMovements[0],id:997302551,referenceId:sale.id,stockBefore:3,stockAfter:2,date:sale.date};
  const first=await send(cloud,11,'pos.sale',{sale,movements:[movement]});
  assert.equal(first.direction,'cloud-to-local');assert.equal(first.sequence,1);
  const customer={id:770011,code:'CLOUD-TEST',name:'Synthetic online customer',active:true,phone:''};
  const second=await send(cloud,12,'customer.create',{customer});
  assert.equal(second.sequence,2);
  assert.equal((await read(cloud)).state.products[0].stock,2);assert.equal((await read(local)).state.products[0].stock,3);
  await assert.rejects(q(cloud,'select sync_candidate.grant_offline($1,0) result',[device]),/mirror not caught up/i);
  await assert.rejects(receive(local,second),/sequence gap/i);
  await claims(local,SELLER);await assert.rejects(receive(local,first),/actor mismatch/i);await claims(local,ADMIN);
  const receipt=await receive(local,first);
  assert.deepEqual(await receive(local,first),receipt);
  await ack(cloud,receipt);
  await assert.rejects(q(cloud,'select sync_candidate.grant_offline($1,0) result',[device]),/mirror not caught up/i);
  await assert.rejects(receive(local,{...second,postDigest:'0'.repeat(64)}),/state conflict after mirror/i);
  assert.equal(((await read(local)).state.customers??[]).length,0);
  const secondReceipt=await receive(local,second);await ack(cloud,secondReceipt);
  assert.deepEqual((await read(local)).state,(await read(cloud)).state);
  assert.equal((await q(local,'select public.farmi_cash_shift_status(false) result')).current.expected,70.7);
  assert.equal(await q(local,'select count(*)::int result from sync_transport_candidate.inbox'),2);
  assert.equal(await q(cloud,'select count(*)::int result from sync_transport_candidate.outbox where acknowledged_at is null'),0);
  assert.equal(await q(cloud,'select sync_candidate.grant_offline($1,0) result',[device]),1);
  await assert.rejects(send(cloud,13,'customer.create',{customer:{...customer,id:770012,code:'MORE'}}),/cloud authority mismatch/i);
  // In-process grant delivery for this test only. Authentic signed device
  // handoff is still a prerequisite for any network deployment.
  assert.equal(await q(local,'select sync_candidate.grant_offline($1,0) result',[device]),1);
  const offlineCustomer={...customer,id:770013,code:'LOCAL-RETURN',name:'Synthetic offline return customer'};
  await assert.rejects(q(local,'select sync_transport_candidate.enqueue($1,1,$2,$3,$4::jsonb) result',[device,op(11),'customer.create',JSON.stringify({customer:offlineCustomer})]),/other direction/i);
  const offline=await q(local,'select sync_transport_candidate.enqueue($1,1,$2,$3,$4::jsonb) result',[device,op(14),'customer.create',JSON.stringify({customer:offlineCustomer})]);
  const cloudReceipt=await q(cloud,'select sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(offline)]);
  await ack(local,cloudReceipt);
  const seal=await q(local,'select sync_transport_candidate.seal_local($1,1) result',[device]);
  const released=await q(cloud,'select sync_transport_candidate.release_cloud($1::jsonb) result',[JSON.stringify(seal)]);
  await q(local,'select sync_transport_candidate.complete_return($1::jsonb) result',[JSON.stringify(released)]);
  const newOnline=await send(cloud,15,'customer.create',{customer:{...customer,id:770015,code:'CLOUD-AGAIN'}},2);
  assert.equal(newOnline.sequence,1);
  await ack(cloud,await receive(local,newOnline));
  assert.deepEqual((await read(local)).state,(await read(cloud)).state);
  assert.equal((await read(cloud)).state.customers.length,3);
 }finally{await cloud.close();await local.close()}
});
