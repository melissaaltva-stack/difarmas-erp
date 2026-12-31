import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,ADMIN,SELLER,q} from './restore-fixture.mjs';
import {verifyBootstrapEnvelope} from './bootstrap-verify.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
const sql=await readFile(new URL('./bootstrap-export.sql',import.meta.url),'utf8');
const snapshot=d=>q(d,'select sync_bootstrap_candidate.export_snapshot() result');
test('source POS sale and closed cash shift restored to real tables in second disposable schema',async()=>{
 const source=await replaySchema(),target=await replaySchema();
 try{
  await seedIdentities(source,'SOURCE_PASSWORD_NEVER_COPY');await seedOperations(source);
  // Keep an unreferenced historical image version too; current image reconstruction alone cannot preserve it.
  await source.exec("insert into private.farmi_catalog_image_assets values('99730239',encode(sha256(convert_to('data:image/png;base64,BBBB','UTF8')),'hex'),'data:image/png;base64,BBBB')");
  await source.exec(sql);
  const envelope=await snapshot(source),verified=verifyBootstrapEnvelope(envelope,envelope.checksum);
  assert.equal(verified.reviewRequired,false);assert.equal(verified.counts.invoices,1);assert.equal(verified.counts.cashEntries,1);
  await seedIdentities(target,'TARGET_PASSWORD_KEEP_LOCAL');await target.exec(sql);
  const result=await restoreToSyntheticTarget(target,envelope,envelope.checksum);
  assert.equal(result.restored,true);assert.equal(result.sourceInventoryCount,1);assert.equal(result.sourceInvoiceCount,1);
  const restored=await snapshot(target),p=JSON.parse(restored.payloadText);
  const origin=JSON.parse(envelope.payloadText);
  for(const k of Object.keys(origin.tables)){
   if(k.endsWith('_audit'))continue;
   assert.equal(p.tables[k].sha256,origin.tables[k].sha256,k);
  }
  for(const k of Object.keys(origin.derived))assert.equal(p.derived[k].sha256,origin.derived[k].sha256,k);
  assert.equal(p.tables['private.farmi_catalog_image_assets'].count,2);
  assert.equal((await target.query("select count(*)::int n from auth.users where encrypted_password='TARGET_PASSWORD_KEEP_LOCAL'")).rows[0].n,2);
  const state=await q(target,'select public.farmi_shared_inventory_read() result');assert.equal(state.state.products[0].stock,3);assert.equal(state.state.products[0].imageUrl,'data:image/png;base64,AAAA');
  const cash=await q(target,'select public.farmi_cash_shift_status(false) result');assert.equal(cash.enabled,true);assert.equal(cash.history[0].expected,120.7);assert.equal(cash.history[0].entries,1);assert.equal(cash.history[0].difference,0);
  const next=await q(target,"select public.farmi_next_invoice_number('pos') result");assert.equal(next.number,'FAC-00000002');
  await claims(target,SELLER);await target.exec('set role authenticated');const other=await q(target,'select public.farmi_shared_inventory_read() result');assert.equal((other.state.sales??[]).length,0);assert.equal((await q(target,'select public.farmi_cash_shift_status(false) result')).history.length,0);
  await target.exec('reset role');await claims(target,ADMIN);
  await assert.rejects(restoreToSyntheticTarget(target,envelope,envelope.checksum),/not pristine/i);
 }finally{await source.close();await target.close()}
});
