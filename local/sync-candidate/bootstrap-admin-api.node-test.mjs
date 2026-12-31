import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,claims,q,ADMIN,SELLER} from './restore-fixture.mjs';
import {verifyBootstrapEnvelope} from './bootstrap-verify.mjs';
const files=await Promise.all(['bootstrap-export.sql','bootstrap-admin-api.sql'].map(x=>readFile(new URL('./'+x,import.meta.url),'utf8')));
test('admin export route issues separate receipt, persists metadata only, enforces owner and rate limit',async()=>{
 const db=await replaySchema();
 try{
  await seedIdentities(db);for(const sql of files)await db.exec(sql);
  await claims(db,SELLER);await db.exec('set role authenticated');
  await assert.rejects(q(db,'select public.farmi_sync_bootstrap_export_candidate() result'),/administrador/i);
  await db.exec('reset role');await claims(db,ADMIN);await db.exec('set role authenticated');
  const exported=await q(db,'select public.farmi_sync_bootstrap_export_candidate() result');
  const receipt=await q(db,'select public.farmi_sync_bootstrap_receipt_candidate($1) result',[exported.exportId]);
  assert.equal(receipt.actorId,ADMIN);assert.equal(JSON.parse(exported.envelope.payloadText).createdBy,ADMIN);
  assert.equal(receipt.checksum,exported.envelope.checksum);assert.equal(receipt.exportId,exported.exportId);
  assert.equal(verifyBootstrapEnvelope(exported.envelope,receipt.checksum).verified,true);
  await assert.rejects(q(db,'select public.farmi_sync_bootstrap_export_candidate() result'),/five minutes/i);
  await assert.rejects(db.query('select * from sync_bootstrap_candidate.export_audit'),/permission denied/i);
  await db.exec('reset role');await claims(db,SELLER);await db.exec('set role authenticated');
  await assert.rejects(q(db,'select public.farmi_sync_bootstrap_receipt_candidate($1) result',[exported.exportId]),/administrador/i);
  await db.exec('reset role');await db.query("update auth.users set raw_app_meta_data=raw_app_meta_data||'{\"farmi_role\":\"Administrador\"}'::jsonb where id=$1",[SELLER]);await db.exec('set role authenticated');
  await assert.rejects(q(db,'select public.farmi_sync_bootstrap_receipt_candidate($1) result',[exported.exportId]),/not found/i);
  await db.exec('reset role');
  const metadata=await q(db,'select jsonb_agg(to_jsonb(a)) result from sync_bootstrap_candidate.export_audit a');
  assert.equal(metadata.length,1);assert.equal(metadata[0].checksum,receipt.checksum);
  assert.deepEqual(Object.keys(metadata[0]).sort(),['actor_id','bytes','checksum','created_at','id'].sort());
  for(const role of ['anon','service_role'])assert.equal(await q(db,"select has_function_privilege($1,'public.farmi_sync_bootstrap_export_candidate()','EXECUTE') result",[role]),false);
 }finally{await db.close()}
});
