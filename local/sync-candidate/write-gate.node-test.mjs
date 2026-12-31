import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,q,claims,ADMIN} from './restore-fixture.mjs';
import {tableClasses} from './bootstrap-coverage.mjs';
const protocol=await readFile(new URL('./protocol.sql',import.meta.url),'utf8');
const gate=await readFile(new URL('./write-gate.sql',import.meta.url),'utf8');
const device='00000000-0000-4000-8000-000000000001',shift='c2222222-2222-4222-8222-222222222222';
async function nextSale(db){
 const r=await q(db,'select public.farmi_shared_inventory_read() result');
 const c=await q(db,"select public.farmi_next_invoice_number('pos') result");
 const sale={...r.state.sales[0],id:997302400,invoiceNumber:c.number,cashShiftId:shift,date:new Date().toISOString()};
 const m={...r.state.inventoryMovements[0],id:997302401,referenceId:sale.id,stockBefore:3,stockAfter:2,date:sale.date};
 return q(db,'select public.farmi_save_pos_sale_delta($1,$2,$3::jsonb,$4::jsonb) result',[r.inventory_revision,r.personal_revision,JSON.stringify(sale),JSON.stringify([m])]);
}
test('cloud actual ERP writes fail closed while local authority held, read remains available',async()=>{
 const db=await replaySchema();try{
  await seedIdentities(db);await db.exec(protocol);await db.exec(gate);
  // Installation is inert before explicit activation.
  await seedOperations(db);
  await q(db,'select public.farmi_open_cash_shift($1,50) result',[shift]);
  const before=await q(db,'select public.farmi_shared_inventory_read() result');
  await db.exec('update sync_gate_candidate.control set enabled=true where singleton');
  assert.equal(await q(db,'select sync_candidate.grant_offline($1,0) result',[device]),1);
  const guards=(await db.query("select n.nspname||'.'||c.relname name from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where t.tgname='farmi_candidate_authority_gate' order by name")).rows.map(x=>x.name);
  assert.deepEqual(guards,[...tableClasses.authoritative,...tableClasses.derived,...tableClasses.localPolicy].sort());
  await db.exec('set role authenticated');
  await assert.rejects(nextSale(db),/local authority holds commercial writes/i);
  await assert.rejects(q(db,"select public.farmi_shared_inventory_commit($1,$2,'{\"customers\":[{\"id\":77001,\"name\":\"Synthetic customer\",\"active\":true}]}'::jsonb) result",[before.inventory_revision,before.personal_revision]),/local authority holds commercial writes/i);
  await assert.rejects(q(db,"select public.farmi_branch_directory_save(null,'Synthetic second branch','B-2','') result"),/local authority holds commercial writes/i);
  await db.exec('reset role');
  await assert.rejects(db.exec('update private.farmi_shared_inventory set state=state where singleton'),/local authority holds commercial writes/i);
  await assert.rejects(db.exec('truncate private.farmi_invoice_registry'),/local authority holds commercial writes/i);
  const unchanged=await q(db,'select public.farmi_shared_inventory_read() result');
  assert.equal(unchanged.inventory_revision,before.inventory_revision);assert.equal(unchanged.personal_revision,before.personal_revision);assert.equal(unchanged.state.products[0].stock,3);
  assert.equal((await q(db,'select public.farmi_cash_shift_status(false) result')).current.expected,50);
  await q(db,'select sync_candidate.seal_offline($1,1,0) result',[device]);
  const digest=await q(db,'select sync_candidate.journal_digest($1,1) result',[device]);
  await q(db,'select sync_candidate.return_to_cloud($1,1,$2) result',[device,digest]);
  await claims(db,ADMIN);await db.exec('set role authenticated');await nextSale(db);await db.exec('reset role');
  const after=await q(db,'select public.farmi_shared_inventory_read() result');
  assert.equal(after.state.products[0].stock,2);assert.equal(after.state.sales.length,2);
  assert.equal((await q(db,'select public.farmi_cash_shift_status(false) result')).current.expected,70.7);
  assert.equal((await db.query("select count(*)::int result from private.farmi_invoice_registry")).rows[0].result,2);
 }finally{await db.close()}
});
