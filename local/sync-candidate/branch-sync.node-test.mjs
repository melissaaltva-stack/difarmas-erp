import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {randomUUID} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';import {seedIdentities,seedOperations,claims,q,ADMIN,SELLER} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const device='00000000-0000-4000-8000-000000000001',read=n=>readFile(new URL(n,import.meta.url),'utf8');
test('branch directory synchronization preserves principal stock and deterministic IDs, admin permission and optimistic edit scope',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));
  const envelope=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,envelope,envelope.checksum);
  for(const db of [cloud,local]){for(const f of ['protocol.sql','write-gate.sql','transport.sql'])await db.exec(await read('./'+f));await q(db,'SELECT sync_candidate.grant_offline($1,0) result',[device]);}
  await cloud.exec("UPDATE sync_gate_candidate.control SET enabled=true WHERE singleton");await local.exec("UPDATE sync_gate_candidate.control SET enabled=true,node_kind='local' WHERE singleton");
  const original=await q(local,'SELECT public.farmi_branch_directory_read() result'),principal=original.branches[0],now=new Date().toISOString(),id=randomUUID();
  const journal=(payload,op=randomUUID())=>q(local,'SELECT sync_transport_candidate.enqueue($1,1,$2,\'branch.save\',$3::jsonb) result',[device,op,JSON.stringify(payload)]);
  const sync=async(payload,op)=>{const packet=await journal(payload,op),receipt=await q(cloud,'SELECT sync_transport_candidate.receive($1::jsonb) result',[JSON.stringify(packet)]);await q(local,'SELECT sync_transport_candidate.acknowledge($1::jsonb) result',[JSON.stringify(receipt)]);return packet};
  const input={name:'Synthetic North',code:'N-01',location:'Synthetic address'},first={id:null,input,expected:null,occurredAt:now};
  await claims(local,SELLER);await assert.rejects(journal(first,id),/admin|forbidden/i);await claims(local,ADMIN);
  await sync(first,id);
  assert.equal((await q(local,'SELECT public.farmi_branch_directory_read() result')).branches.find(b=>b.id===id).units,0);
  const next={...input,location:'Synthetic updated address'};
  await assert.rejects(journal({id,input:next,expected:{...input,code:'WRONG'},occurredAt:now}),/revision/i);
  await sync({id,input:next,expected:input,occurredAt:now});
  const p={name:principal.name,code:principal.code,location:principal.location};
  await assert.rejects(journal({id:principal.id,input:{...p,code:'OTHER'},expected:p,occurredAt:now}),/principal/i);
  const c=await q(cloud,'SELECT public.farmi_branch_directory_read() result'),l=await q(local,'SELECT public.farmi_branch_directory_read() result');
  assert.deepEqual(c,l);assert.equal(c.branches.find(b=>b.id===principal.id).units,principal.units);assert.equal(c.branches.find(b=>b.id===id).location,next.location);
  assert.equal(await q(cloud,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]),await q(local,'SELECT sync_transport_candidate.state_digest($1) result',[ADMIN]));
 }finally{await cloud.close();await local.close()}
});
