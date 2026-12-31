import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,q,claims,ADMIN,SELLER} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const files=await Promise.all(['bootstrap-export.sql','protocol.sql','write-gate.sql','transport.sql'].map(x=>readFile(new URL('./'+x,import.meta.url),'utf8')));
const [bootstrap,protocol,gate,transport]=files;
const device='00000000-0000-4000-8000-000000000001',shift='c2222222-2222-4222-8222-222222222222';
const op=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const snapshot=db=>q(db,'select sync_bootstrap_candidate.export_snapshot() result');
const read=db=>q(db,'select public.farmi_shared_inventory_read() result');
const journal=(db,id,kind,payload)=>q(db,'select sync_transport_candidate.enqueue($1,$2,$3,$4,$5::jsonb) result',[device,1,op(id),kind,JSON.stringify(payload)]);
const receive=(db,p)=>q(db,'select sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(p)]);
const ack=(db,r)=>q(db,'select sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(r)]);
test('two actual ERP schemas: offline sale and customer, atomic journal, ordered cloud replay, lost ACK and actor denial',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.query("insert into public.erp_state(user_id,state) values($1,'{}'::jsonb)",[SELLER]);await q(cloud,'select public.farmi_open_cash_shift($1,50) result',[shift]);await cloud.exec(bootstrap);
  const exported=await snapshot(cloud);await seedIdentities(local);await local.exec(bootstrap);await restoreToSyntheticTarget(local,exported,exported.checksum);
  for(const db of [cloud,local]){await db.exec(protocol);await db.exec(gate);await db.exec(transport);await q(db,'select sync_candidate.grant_offline($1,0) result',[device]);}
  // Content addressed asset keys are global state. Bytes are checked at
  // insertion, not re-hashed with every POS sale.
  const assetBefore=await q(cloud,'select sync_transport_candidate.state_digest($1) result',[ADMIN]);
  await assert.rejects(cloud.exec("insert into private.farmi_catalog_image_assets values('99730239',repeat('0',64),'data:image/png;base64,YYYY')"),/hash|check|constraint/i);
  await cloud.exec("insert into private.farmi_catalog_image_assets values('99730239',encode(sha256(convert_to('data:image/png;base64,YYYY','UTF8')),'hex'),'data:image/png;base64,YYYY')");
  assert.notEqual(await q(cloud,'select sync_transport_candidate.state_digest($1) result',[ADMIN]),assetBefore);
  await cloud.exec("delete from private.farmi_catalog_image_assets where image_source='data:image/png;base64,YYYY'");
  assert.equal(await q(cloud,'select sync_transport_candidate.state_digest($1) result',[ADMIN]),assetBefore);
  // The digest must detect an unrelated workspace change, not just the actor.
  const allBefore=await q(cloud,'select sync_transport_candidate.state_digest($1) result',[ADMIN]);
  await cloud.query("update public.erp_state set state=state||jsonb_build_object('syntheticConflict',true) where user_id=$1",[SELLER]);
  assert.notEqual(await q(cloud,'select sync_transport_candidate.state_digest($1) result',[ADMIN]),allBefore);
  await cloud.query("update public.erp_state set state=state-'syntheticConflict' where user_id=$1",[SELLER]);
  assert.equal(await q(cloud,'select sync_transport_candidate.state_digest($1) result',[ADMIN]),allBefore);
  await cloud.exec('update sync_gate_candidate.control set enabled=true where singleton');
  await local.exec("update sync_gate_candidate.control set enabled=true,node_kind='local' where singleton");
  await assert.rejects(local.exec('update private.farmi_shared_inventory set state=state where singleton'),/local authority holds commercial writes/i);
  const state=await read(local),number=await q(local,"select public.farmi_next_invoice_number('pos') result");
  const sale={...state.state.sales[0],id:997302450,invoiceNumber:number.number,date:new Date().toISOString(),cashShiftId:shift};
  const movement={...state.state.inventoryMovements[0],id:997302451,referenceId:sale.id,stockBefore:3,stockAfter:2,date:sale.date};
  const first=await journal(local,1,'pos.sale',{sale,movements:[movement]});
  assert.equal(first.sequence,1);assert.equal((await read(local)).state.products[0].stock,2);
  assert.deepEqual(await journal(local,1,'pos.sale',{sale,movements:[movement]}),first);
  await assert.rejects(journal(local,1,'pos.sale',{sale:{...sale,total:21},movements:[movement]}),/operation mismatch/i);
  await assert.rejects(journal(local,2,'pos.sale',{sale:{...sale,id:997302452,invoiceNumber:'INVALID'},movements:[{...movement,id:997302453,referenceId:997302452}]}));
  const customer={id:770001,code:'SYNC-TEST',name:'Synthetic offline customer',active:true,phone:''};
  const second=await journal(local,3,'customer.create',{customer});
  assert.equal(second.sequence,2);assert.equal((await read(cloud)).state.products[0].stock,3);
  await assert.rejects(receive(cloud,second),/sequence gap/i);
  await claims(cloud,SELLER);await assert.rejects(receive(cloud,first),/actor mismatch/i);await claims(cloud,ADMIN);
  await assert.rejects(q(local,'select sync_transport_candidate.seal_local($1,1) result',[device]),/pending acknowledgements/i);
  const receipt=await receive(cloud,first); // simulate lost ACK after cloud commit
  assert.equal((await read(cloud)).state.products[0].stock,2);
  const retry=await receive(cloud,first);assert.deepEqual(retry,receipt);
  await assert.rejects(ack(local,{...retry,packetHash:'0'.repeat(64)}),/receipt mismatch/i);
  await ack(local,retry);
  assert.equal((await read(cloud)).state.sales.length,2);
  await assert.rejects(receive(cloud,{...first,payload:{...first.payload,sale:{...sale,total:21}}}),/operation mismatch/i);
  await assert.rejects(receive(cloud,{...second,preDigest:'0'.repeat(64)}),/state conflict/i);
  await assert.rejects(receive(cloud,{...second,device:'00000000-0000-4000-8000-000000000099'}),/authority mismatch/i);
  await assert.rejects(receive(cloud,{...second,postDigest:'0'.repeat(64)}),/state conflict after replay/i);
  assert.equal(((await read(cloud)).state.customers??[]).length,0);
  assert.equal(await q(cloud,'select count(*)::int result from sync_gate_candidate.replay_context'),0);
  const receipt2=await receive(cloud,second);await ack(local,receipt2);
  const c=await read(cloud),l=await read(local);
  assert.deepEqual(c.state,l.state);assert.equal(c.state.customers[0].name,customer.name);
  const cash=await q(cloud,'select public.farmi_cash_shift_status(false) result');assert.equal(cash.current.expected,70.7);assert.equal(cash.current.entries,1);
  const pending=await q(local,'select count(*)::int result from sync_transport_candidate.outbox where acknowledged_at is null');assert.equal(pending,0);
  assert.equal(await q(cloud,'select count(*)::int result from sync_transport_candidate.inbox'),2);
  assert.equal(await q(cloud,'select count(*)::int result from sync_gate_candidate.replay_context'),0);
  await assert.rejects(journal(local,4,'arbitrary.sql',{sql:'drop table public.erp_state'}),/unsupported command/i);
  const seal=await q(local,'select sync_transport_candidate.seal_local($1,1) result',[device]);
  await assert.rejects(journal(local,4,'customer.create',{customer:{...customer,id:770002,code:'MORE'}}),/authority mismatch/i);
  await assert.rejects(q(cloud,'select sync_transport_candidate.release_cloud($1::jsonb) result',[JSON.stringify({...seal,packetDigest:'0'.repeat(64)})]),/receipt sequence or digest mismatch/i);
  const released=await q(cloud,'select sync_transport_candidate.release_cloud($1::jsonb) result',[JSON.stringify(seal)]);
  assert.equal(released.releasedEpoch,2);
  const repeated=await q(cloud,'select sync_transport_candidate.release_cloud($1::jsonb) result',[JSON.stringify(seal)]);
  assert.deepEqual(repeated,released);
  await q(local,'select sync_transport_candidate.complete_return($1::jsonb) result',[JSON.stringify(released)]);
  assert.equal(await q(cloud,'select sync_candidate.cloud_write_allowed() result'),true);
  await assert.rejects(local.exec('update private.farmi_shared_inventory set state=state where singleton'),/local writes require confirmed authority/i);
  for(const role of ['anon','authenticated','service_role'])assert.equal((await dbHas(cloud,role)).allowed,false);
 }finally{await cloud.close();await local.close()}
});
async function dbHas(db,role){return (await db.query("select has_schema_privilege($1,'sync_transport_candidate','USAGE') allowed",[role])).rows[0]}
