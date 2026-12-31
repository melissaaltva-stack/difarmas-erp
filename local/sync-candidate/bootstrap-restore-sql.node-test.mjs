import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,ADMIN,SELLER,q} from './restore-fixture.mjs';
const read=n=>readFile(new URL(n,import.meta.url),'utf8');
const exportSql=await read('./bootstrap-export.sql');
const checksum=s=>createHash('sha256').update(s).digest('hex');
test('owner-only restore transaction rejects missing profile, changed digest, and replay; reconciles synthetic source',async()=>{
 const source=await replaySchema(),target=await replaySchema();
 try{
  await seedIdentities(source);await seedOperations(source);await source.exec(exportSql);
  const envelope=await q(source,'select sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(target,'LOCAL_ONLY');await target.exec(exportSql);
  // Must fail closed when the distinct profile marker is absent.
  const restoreSql=await read('./bootstrap-restore.sql');
  await assert.rejects(target.exec(restoreSql),/restore profile/i);
  await target.exec(await read('./bootstrap-restore-marker.sql'));
  await target.exec(restoreSql);
  const restore=(body,digest)=>q(target,'select sync_bootstrap_candidate.restore_snapshot($1,$2) result',[body,digest]);
  await assert.rejects(restore(envelope.payloadText,'0'.repeat(64)),/checksum/i);
  const altered=JSON.parse(envelope.payloadText);altered.derived['private.farmi_sale_history_rows'].sha256='0'.repeat(64);
  const bad=JSON.stringify(altered);
  await assert.rejects(restore(bad,checksum(bad)),/projection/i);
  assert.equal(await q(target,'select count(*)::int result from public.erp_state'),0);
  assert.equal(await q(target,'select enabled result from private.farmi_cash_shift_control where singleton'),true);
  await claims(target,SELLER);await target.exec('set role authenticated');
  await assert.rejects(restore(envelope.payloadText,envelope.checksum),/permission/i);
  await target.exec('reset role');await claims(target,ADMIN);
  assert.equal((await restore(envelope.payloadText,envelope.checksum)).restored,true);
  assert.equal(await q(target,"select count(*)::int result from auth.users where encrypted_password='LOCAL_ONLY'"),2);
  assert.equal((await q(target,'select public.farmi_shared_inventory_read() result')).state.products[0].stock,3);
  assert.equal((await q(target,'select public.farmi_cash_shift_status(false) result')).history[0].expected,120.7);
  await assert.rejects(restore(envelope.payloadText,envelope.checksum),/not pristine|already restored/i);
 }finally{await source.close();await target.close()}
});
