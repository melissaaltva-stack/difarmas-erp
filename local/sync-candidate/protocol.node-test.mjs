import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const modulePath=process.env.FARMI_PGLITE_MODULE || '@electric-sql/pglite';
const {PGlite}=await import(modulePath);
const sql=await readFile(new URL('./protocol.sql',import.meta.url),'utf8');
const device='00000000-0000-4000-8000-000000000001', other='00000000-0000-4000-8000-000000000002';
const operation=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
async function setup(){
 const db=new PGlite();await db.exec('create role anon;create role authenticated;create role service_role;');await db.exec(sql);return db;
}
const q=(db,sql,params=[])=>db.query(sql,params).then(r=>r.rows[0]);
const grant=(db,d=device,epoch=0)=>q(db,'select sync_candidate.grant_offline($1,$2) epoch',[d,epoch]);
const accept=(db,seq,id,qty=1,d=device,epoch=1)=>q(db,'select sync_candidate.accept_demo($1,$2,$3,$4,$5,$6) result',[d,epoch,seq,operation(id),'TEST',qty]);
const inventory=db=>q(db,"select quantity from sync_candidate.demo_inventory where product_id='TEST'").then(r=>r.quantity);
test('cloud authority is exclusive and an offline epoch cannot be reassigned or expired',async()=>{
 const db=await setup();try{
  assert.equal((await grant(db)).epoch,1);
  assert.equal((await q(db,'select sync_candidate.cloud_write_allowed() allowed')).allowed,false);
  await assert.rejects(grant(db,other,1),/authority held/i);
  await assert.rejects(accept(db,1,1,1,other),/authority mismatch/i);
  await assert.rejects(accept(db,1,1,1,device,2),/authority mismatch/i);
  assert.equal(await inventory(db),5);
 }finally{await db.close()}
});
test('retries are idempotent, altered payloads and out-of-order writes are rejected',async()=>{
 const db=await setup();try{
  await grant(db);
  assert.equal((await accept(db,1,1,2)).result,'applied');
  assert.equal((await accept(db,1,1,2)).result,'duplicate');
  assert.equal(await inventory(db),3);
  await assert.rejects(accept(db,1,1,1),/operation mismatch/i);
  await assert.rejects(accept(db,1,2),/sequence gap/i);
  await assert.rejects(accept(db,3,3),/sequence gap/i);
  await assert.rejects(accept(db,2,2,4),/insufficient/i);
  assert.equal(await inventory(db),3);
  assert.equal((await accept(db,2,2,3)).result,'applied');
  assert.equal(await inventory(db),0);
 }finally{await db.close()}
});
test('return to cloud requires sealed complete sequence and matching reconciliation digest',async()=>{
 const db=await setup();try{
  await grant(db);await accept(db,1,1);
  await assert.rejects(q(db,'select sync_candidate.return_to_cloud($1,$2,$3)',[device,1,'0'.repeat(64)]),/not sealed/i);
  await q(db,'select sync_candidate.seal_offline($1,$2,$3)',[device,1,2]);
  await assert.rejects(accept(db,3,3),/sealed range/i);
  await assert.rejects(q(db,'select sync_candidate.return_to_cloud($1,$2,$3)',[device,1,'0'.repeat(64)]),/incomplete/i);
  await accept(db,2,2);
  await assert.rejects(q(db,'select sync_candidate.return_to_cloud($1,$2,$3)',[device,1,'0'.repeat(64)]),/digest mismatch/i);
  const digest=(await q(db,'select sync_candidate.journal_digest($1,$2) digest',[device,1])).digest;
  await q(db,'select sync_candidate.return_to_cloud($1,$2,$3)',[device,1,digest]);
  assert.equal((await q(db,'select sync_candidate.cloud_write_allowed() allowed')).allowed,true);
  assert.equal((await accept(db,2,2)).result,'duplicate');
  await assert.rejects(accept(db,3,3),/authority mismatch/i);
  assert.equal((await grant(db,other,2)).epoch,3);
 }finally{await db.close()}
});
test('all candidate state and routines are denied to browser roles',async()=>{
 const db=await setup();try{
  for(const role of ['anon','authenticated','service_role']){
   const r=await q(db,'select has_schema_privilege($1,$2,$3) schema_access,has_function_privilege($1,$4,$5) execute_access',[role,'sync_candidate','USAGE','sync_candidate.grant_offline(uuid,bigint)','EXECUTE']);
   assert.deepEqual(r,{schema_access:false,execute_access:false});
  }
 }finally{await db.close()}
});
