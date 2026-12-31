import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {tableClasses} from './bootstrap-coverage.mjs';
import {verifyBootstrapEnvelope,encryptBootstrap,decryptBootstrap} from './bootstrap-verify.mjs';
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const entry=rows=>{const rowsText=JSON.stringify(rows);return {rowsText,count:rows.length,sha256:hash(rowsText)}};
const manifest=rows=>{const {rowsText,...rest}=entry(rows);return rest};
const a='11111111-1111-4111-8111-111111111111',shift='11111111-1111-4111-8111-111111111112';
function fixture(){
 const tables=Object.fromEntries(tableClasses.authoritative.map(t=>[t,entry([])]));
 tables['private.farmi_shared_inventory']=entry([{singleton:true,state:{products:[{id:1,stock:5}],inventoryMovements:[]}}]);
 tables['public.erp_state']=entry([{user_id:a,state:{sales:[{id:99,invoiceNumber:'FAC-1',cashShiftId:shift}]}}]);
 tables['private.farmi_invoice_registry']=entry([{owner_id:a,sale_id:'99',invoice_number:'FAC-1'}]);
 tables['private.farmi_cash_shifts']=entry([{id:shift,owner_id:a,opening:10,closed_at:'2026-12-31T10:00Z',counted:25,expected:25,difference:0}]);
 tables['private.farmi_cash_shift_entries']=entry([{id:1,shift_id:shift,kind:'pos_sale',amount:15,source_id:'99'}]);
 return {format:'farmi-sync-bootstrap-v1',createdAt:'2026-12-31T00:00:00Z',createdBy:a,tables,
 derived:Object.fromEntries(tableClasses.derived.map(t=>[t,manifest([])])),
 policy:Object.fromEntries(tableClasses.localPolicy.map(t=>[t,entry([])])),excluded:[...tableClasses.excluded],
 accounts:entry([{id:a,email:'admin@example.invalid',username:'synthetic',role:'Administrador',active:true,permissions:[]}])};
}
const envelope=p=>{const payloadText=JSON.stringify(p);return {format:'farmi-sync-bootstrap-envelope-v1',payloadText,checksum:hash(payloadText)};};
function verify(p){const e=envelope(p);return verifyBootstrapEnvelope(e,e.checksum)}
test('independent digest and sections verify; no claim of database restoration',()=>{
 const p=fixture(),e=envelope(p),r=verify(p);
 assert.equal(r.verified,true);assert.equal(r.databaseRestored,false);assert.equal(r.counts.products,1);assert.equal(r.counts.invoices,1);assert.equal(r.counts.cashShifts,1);
 assert.throws(()=>verifyBootstrapEnvelope(e,'0'.repeat(64)),/checksum/i);
 p.tables['private.farmi_cash_shifts'].rowsText='[]';
 assert.throws(()=>verify(p),/section/i);
});
test('missing sections, unresolved shift entries and unbalanced closed cash block import',()=>{
 let p=fixture();delete p.tables['private.farmi_cash_shift_entries'];assert.throws(()=>verify(p),/coverage/i);
 p=fixture();p.tables['private.farmi_cash_shift_entries']=entry([{id:1,shift_id:'other',amount:15}]);assert.throws(()=>verify(p),/cash shift/i);
 p=fixture();p.tables['private.farmi_cash_shifts']=entry([{id:shift,owner_id:a,opening:10,closed_at:'2026-12-31T10:00Z',counted:26,expected:25,difference:0}]);assert.throws(()=>verify(p),/cash shift/i);
});
test('orphaned historic registry and any new schema are never silently discarded',()=>{
 let p=fixture();p.tables['private.farmi_invoice_registry']=entry([{owner_id:a,sale_id:'missing',invoice_number:'FAC-1'}]);
 assert.equal(verify(p).reviewRequired,true);
 p=fixture();p.tables['private.farmi_future_table']=entry([]);assert.throws(()=>verify(p),/coverage/i);
});
test('encrypted custody roundtrips without plaintext in ciphertext and rejects wrong phrase',async()=>{
 const e=envelope(fixture()),phrase='synthetic password only 2026';
 const encrypted=await encryptBootstrap(e,e.checksum,phrase);
 assert.notEqual(JSON.stringify(encrypted).includes('admin@example.invalid'),true);
 const r=await decryptBootstrap(encrypted,e.checksum,phrase);assert.equal(r.counts.products,1);
 await assert.rejects(decryptBootstrap(encrypted,e.checksum,'wrong phrase'),/decrypt/i);
 const tampered={...encrypted,ciphertext:encrypted.ciphertext.slice(0,-8)+'AAAAAAAA'};
 await assert.rejects(decryptBootstrap(tampered,e.checksum,phrase));
});

test('browser custody verifies separate receipt and encrypts compatible with offline verifier',async()=>{
 const {encryptBrowserBootstrap}=await import('./bootstrap-browser.mjs');
 const e=envelope(fixture()),exportId='11111111-1111-4111-8111-111111111111';
 const response={exportId,envelope:e},receipt={exportId,actorId:a,checksum:e.checksum,bytes:Buffer.byteLength(e.payloadText),createdAt:'2026-12-31T00:00:00Z'};
 const phrase='synthetic browser passphrase only';
 const cipher=await encryptBrowserBootstrap(response,receipt,phrase);
 assert.equal((await decryptBootstrap(cipher,e.checksum,phrase)).counts.products,1);
 assert.equal(JSON.stringify(cipher).includes('admin@example.invalid'),false);
 await assert.rejects(encryptBrowserBootstrap(response,{...receipt,checksum:'0'.repeat(64)},phrase),/integrity/i);
 await assert.rejects(encryptBrowserBootstrap(response,{...receipt,exportId:'22222222-2222-4222-8222-222222222222'},phrase),/receipt/i);
 const bad=fixture();bad.tables['private.farmi_shared_inventory'].rowsText='[]';
 const broken=envelope(bad);
 await assert.rejects(encryptBrowserBootstrap({exportId,envelope:broken},{...receipt,checksum:broken.checksum,bytes:Buffer.byteLength(broken.payloadText)},phrase),/integrity/i);
});
test('browser export transport checks session around each request, never sends passphrase',async()=>{
 const {readAndEncryptBootstrap}=await import('./bootstrap-browser.mjs');
 const e=envelope(fixture()),exportId='11111111-1111-4111-8111-111111111111',uid=a;
 const response={exportId,envelope:e},receipt={exportId,actorId:a,checksum:e.checksum,bytes:Buffer.byteLength(e.payloadText),createdAt:'2026-12-31T00:00:00Z'};
 const calls=[];let session=uid;
 const client={auth:{getUser:async()=>({data:{user:{id:session}},error:null})},rpc:async(name,args)=>{calls.push([name,args]);return {data:name.endsWith('export_candidate')?response:receipt,error:null}}};
 const phrase='unique browser secret fixture';
 const result=await readAndEncryptBootstrap(client,uid,phrase);
 assert.deepEqual(calls,[['farmi_sync_bootstrap_export_candidate',undefined],['farmi_sync_bootstrap_receipt_candidate',{p_export_id:exportId}]]);
 assert.equal((await decryptBootstrap(result.encrypted,result.receipt.checksum,phrase)).counts.products,1);
 const {inspectTransferFile}=await import('./bootstrap-verify.mjs');
 const preflight=await inspectTransferFile(result,phrase,e.checksum);assert.equal(preflight.databaseRestored,false);
 await assert.rejects(inspectTransferFile({...result,receipt:{...result.receipt,bytes:1}},phrase,e.checksum),/byte count/i);
 await assert.rejects(inspectTransferFile(result,phrase,'0'.repeat(64)),/receipt/i);
 assert.ok(!JSON.stringify(calls).includes(phrase));
 session='33333333-3333-4333-8333-333333333333';
 await assert.rejects(readAndEncryptBootstrap(client,uid,phrase),/session/i);assert.equal(calls.length,2);
 session=uid;const original=client.rpc;
 client.rpc=async(...args)=>{const r=await original(...args);session='33333333-3333-4333-8333-333333333333';return r};
 await assert.rejects(readAndEncryptBootstrap(client,uid,phrase),/session/i);assert.equal(calls.length,3);
});

test('import preflight requires independent receipt, valid identities, reconciled records and no CAI',async()=>{
 const {inspectRestoreReadiness,withVerifiedRestore}=await import('./bootstrap-verify.mjs');
 const p=fixture();p.accounts=entry([{id:a,email:'admin@example.invalid',username:'synthetic',name:'Synthetic admin',role:'Administrador',active:true,permissions:[],posEditProduct:true,banned:false},{id:'22222222-2222-4222-8222-222222222222',email:'second@example.invalid',username:'second-admin',name:'Second synthetic admin',role:'Administrador',active:true,permissions:[],posEditProduct:true,banned:false}]);
 const phrase='synthetic restore readiness phrase';
 async function transfer(p){
  const e=envelope(p),receipt={exportId:'11111111-1111-4111-8111-111111111111',actorId:a,checksum:e.checksum,bytes:Buffer.byteLength(e.payloadText),createdAt:'2026-12-31T00:00:00Z'};
  return {format:'farmi-sync-transfer-file-v1',receipt,encrypted:await encryptBootstrap(e,e.checksum,phrase)};
 }
 const good=await transfer(p),r=await inspectRestoreReadiness(good,phrase,{...good.receipt});
 assert.equal(r.readyForIsolatedRestore,true);assert.equal(r.databaseRestored,false);assert.equal(r.activeErpAccounts,2);
 assert.ok(!JSON.stringify(r).includes('admin@example.invalid'));
 let calls=0;await assert.rejects(withVerifiedRestore(good,'wrong phrase',{...good.receipt},()=>{calls++;}),/decrypt/i);assert.equal(calls,0);
 const checked=await withVerifiedRestore(good,phrase,{...good.receipt},v=>{calls++;assert.equal(v.envelope.checksum,good.receipt.checksum);assert.equal(v.identities[0].id,a);assert.equal(v.actorId,a);return {ready:true};});assert.deepEqual(checked,{ready:true});assert.equal(calls,1);
 await assert.rejects(inspectRestoreReadiness({...good,receipt:{...good.receipt,actorId:'22222222-2222-4222-8222-222222222222'}},phrase,{...good.receipt,actorId:'22222222-2222-4222-8222-222222222222'}),/actor receipt/i);
 await assert.rejects(inspectRestoreReadiness(good,phrase,{...good.receipt,exportId:'22222222-2222-4222-8222-222222222222'}),/independent/i);
 let bad=structuredClone(p);const rows=JSON.parse(bad.tables['public.erp_state'].rowsText);rows[0].state.settings={billingInfo:{cai:'SYNTHETIC-FISCAL-AUTHORIZATION'}};bad.tables['public.erp_state']=entry(rows);
 let file=await transfer(bad);await assert.rejects(inspectRestoreReadiness(file,phrase,file.receipt),/fiscal/i);
 bad=structuredClone(p);const identities=JSON.parse(bad.accounts.rowsText);identities[0].active=false;bad.accounts=entry(identities);file=await transfer(bad);await assert.rejects(inspectRestoreReadiness(file,phrase,file.receipt),/administrator/i);
 bad=structuredClone(p);bad.tables['private.farmi_invoice_registry']=entry([{owner_id:a,sale_id:'missing',invoice_number:'FAC-1'}]);file=await transfer(bad);await assert.rejects(inspectRestoreReadiness(file,phrase,file.receipt),/reconciliation/i);
});
