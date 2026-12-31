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
 return {format:'farmi-sync-bootstrap-v1',createdAt:'2026-12-31T00:00:00Z',tables,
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
