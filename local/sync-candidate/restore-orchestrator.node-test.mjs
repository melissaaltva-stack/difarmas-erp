import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyBlankRestoreTarget} from './restore-orchestrator.mjs';
import {readFile} from 'node:fs/promises';
import {tableClasses} from './bootstrap-coverage.mjs';
import {RESTORE_PROJECT} from './restore-network.mjs';
const checksum='a'.repeat(64);
function target(){return {counts:Object.fromEntries(tableClasses.authoritative.map(x=>[x,['private.farmi_shared_inventory','private.farmi_branch_directory'].includes(x)?1:0])),users:0,marker:false,exportSchema:false,businessHolds:0,identityHolds:0,localFiscalGuard:true,blankInventory:true,blankBranch:true,cashEnabled:true,storeOff:true}}
test('only fresh isolated profile or same unfinished checksum is accepted',()=>{
 const fresh=target();assert.deepEqual(verifyBlankRestoreTarget(fresh,checksum,null),{resume:false});
 const resumed={...fresh,marker:true,exportSchema:true,users:1,businessHolds:36,identityHolds:2};
 const marker=[{singleton:true,profile:RESTORE_PROJECT,prepared_checksum:checksum,restored_checksum:null}];
 assert.deepEqual(verifyBlankRestoreTarget(resumed,checksum,marker),{resume:true});
 assert.throws(()=>verifyBlankRestoreTarget(resumed,'b'.repeat(64),marker),/reutilizar/i);
 assert.throws(()=>verifyBlankRestoreTarget(resumed,checksum,[{...marker[0],restored_checksum:checksum}]),/reutilizar/i);
});
test('existing commercial data, unexpected accounts or active web access blocks restore',()=>{
 for(const change of [
  x=>{x.counts['public.erp_state']=1},
  x=>{x.counts['private.farmi_cash_shifts']=1},
  x=>{x.users=1},
  x=>{x.storeOff=false},
  x=>{x.localFiscalGuard=false}
 ]){const x=target();change(x);assert.throws(()=>verifyBlankRestoreTarget(x,checksum,null));}
});

test('snapshot hold covers every authoritative, derived and policy table',async()=>{
 const sql=await readFile(new URL('./bootstrap-restore-hold.sql',import.meta.url),'utf8');
 const targets=sql.match(/targets constant text\[\]:=array\[([\s\S]*?)\];/)[1];
 const names=[...targets.matchAll(/'([^']+)'/g)].map(x=>x[1]).sort();
 assert.deepEqual(names,[...tableClasses.authoritative,...tableClasses.derived,...tableClasses.localPolicy].sort());
});
