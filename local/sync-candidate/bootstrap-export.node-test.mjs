import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {tableClasses} from './bootstrap-coverage.mjs';
import {verifyBootstrapEnvelope,encryptBootstrap,decryptBootstrap} from './bootstrap-verify.mjs';
const sql=await readFile(new URL('./bootstrap-export.sql',import.meta.url),'utf8');
const hash=t=>createHash('sha256').update(t,'utf8').digest('hex');
const admin='11111111-1111-4111-8111-111111111111',seller='22222222-2222-4222-8222-222222222222';
const claims=(db,id)=>db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id})]);
test('actual 116-step synthetic schema exports complete classified data with integrity and no credentials',async()=>{
 const db=await replaySchema();try{
  await db.query("update auth.users set raw_app_meta_data=jsonb_build_object('farmi_role',case when id=$1 then 'Administrador' else 'Ventas' end,'farmi_active',true,'farmi_permissions','[]'::jsonb),raw_user_meta_data=jsonb_build_object('username','synthetic','secret','DO_NOT_EXPORT_METADATA'),encrypted_password='DO_NOT_EXPORT_PASSWORD'",[admin]);
  await db.query("insert into private.farmi_cash_shifts(id,owner_id,opening) values('33333333-3333-4333-8333-333333333333',$1,20)",[admin]);
  await db.query("insert into private.farmi_cash_shift_entries(shift_id,kind,source_id,amount) values('33333333-3333-4333-8333-333333333333','pos_sale','synthetic-sale',15)");
  await db.exec(sql);
  await claims(db,seller);
  await assert.rejects(db.query('select sync_bootstrap_candidate.export_snapshot()'),/administrador/i);
  await claims(db,admin);
  const row=(await db.query('select sync_bootstrap_candidate.export_snapshot() as envelope')).rows[0].envelope;
  assert.equal(hash(row.payloadText),row.checksum);
  assert.equal(row.format,'farmi-sync-bootstrap-envelope-v1');
  const payload=JSON.parse(row.payloadText);
  assert.equal(payload.format,'farmi-sync-bootstrap-v1');assert.equal(payload.createdBy,admin);
  assert.deepEqual(Object.keys(payload.tables).sort(),tableClasses.authoritative.slice().sort());
  assert.deepEqual(Object.keys(payload.derived).sort(),tableClasses.derived.slice().sort());
  assert.deepEqual(Object.keys(payload.policy).sort(),tableClasses.localPolicy.slice().sort());
  assert.deepEqual(payload.excluded.slice().sort(),tableClasses.excluded.slice().sort());
  for(const entry of Object.values({...payload.tables,...payload.policy})){assert.equal(hash(entry.rowsText),entry.sha256);assert.equal(JSON.parse(entry.rowsText).length,entry.count);}
  assert.equal(payload.tables['private.farmi_cash_shifts'].count,1);
  assert.equal(payload.tables['private.farmi_cash_shift_entries'].count,1);
  assert.equal(JSON.parse(payload.tables['private.farmi_cash_shift_entries'].rowsText)[0].amount,15);
  assert.equal(payload.accounts.count,2);assert.equal(hash(payload.accounts.rowsText),payload.accounts.sha256);
  assert.ok(!row.payloadText.includes('DO_NOT_EXPORT'));
  const verified=verifyBootstrapEnvelope(row,row.checksum);assert.equal(verified.counts.cashShifts,1);
  const encrypted=await encryptBootstrap(row,row.checksum,'synthetic fixture phrase 2026');
  assert.equal((await decryptBootstrap(encrypted,row.checksum,'synthetic fixture phrase 2026')).counts.cashEntries,1);
  // Source is not mutated, and unknown tables fail closed.
  assert.equal((await db.query('select count(*)::int n from private.farmi_cash_shifts')).rows[0].n,1);
  await db.exec('create table private.farmi_future_unreviewed(id integer)');
  await assert.rejects(db.query('select sync_bootstrap_candidate.export_snapshot()'),/schema coverage mismatch/i);
  await db.exec('drop table private.farmi_future_unreviewed');
  for(const role of ['anon','authenticated','service_role']){
    const p=(await db.query("select has_function_privilege($1,'sync_bootstrap_candidate.export_snapshot()','EXECUTE') allowed",[role])).rows[0];
    assert.equal(p.allowed,false);
  }
 }finally{await db.close()}
});
