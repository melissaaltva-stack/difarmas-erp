import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,ADMIN,q} from './restore-fixture.mjs';
import {buildLocalCutoverInstall} from './cutover-local-install.mjs';
const read=n=>readFile(new URL(n,import.meta.url),'utf8');
test('local installer refuses an unmarked database and installs only a held separate restore with atomic receipt',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  const plan=await buildLocalCutoverInstall();assert.match(plan.fingerprint,/^[a-f0-9]{64}$/);
  await assert.rejects(local.exec(plan.sql),/held local restore profile required/i);
  await local.exec('ROLLBACK');
  assert.equal(await q(local,"select to_regnamespace('sync_gate_candidate') IS NOT NULL result"),false);
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));await claims(cloud,ADMIN);
  const e=await q(cloud,'select sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local,'LOCAL_ONLY');for(const f of ['bootstrap-restore-marker.sql','bootstrap-export.sql','bootstrap-restore.sql','bootstrap-restore-hold.sql'])await local.exec(await read('./'+f));
  await claims(local,ADMIN);assert.equal((await q(local,'select sync_bootstrap_candidate.restore_snapshot($1,$2) result',[e.payloadText,e.checksum])).restored,true);
  await local.exec(plan.sql);
  assert.equal(await q(local,'select fingerprint result from sync_cutover_candidate.install_receipt where singleton'),plan.fingerprint);
  assert.equal(await q(local,'select farmi_restore_target_v1.snapshot_is_held() result'),true);
  assert.equal(await q(local,'select enabled result from sync_gate_candidate.control where singleton'),false);
  await assert.rejects(local.exec(plan.sql),/partial or different candidate/i);await local.exec('ROLLBACK');
  assert.equal(await q(local,'select fingerprint result from sync_cutover_candidate.install_receipt where singleton'),plan.fingerprint);
 }finally{await local.close();await cloud.close();}
});
