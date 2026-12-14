import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalBackup,verifyBackup} from './backup-lib.mjs';
import {newRecoveryKey,readRecoveryKey,exportEncrypted,importEncrypted,decryptArchive,retentionReport} from './backup-protection.mjs';
const toc='; Archive created at 2026-12-14\n1; 0 1 TABLE DATA public erp_state farmi_native_owner\n2; 0 2 TABLE DATA private farmi_shared_inventory farmi_native_owner\n3; 0 3 TABLE DATA farmi_native installation farmi_native_owner';
const listArchive=()=>toc,plan='a'.repeat(64),now=new Date('2026-12-14T20:00:00Z');
function fixture(fn){
 const tmp=mkdtempSync(join(tmpdir(),'farmi-protection-'));
 try{const root=join(tmp,'local'),destination=join(tmp,'external'),recovered=join(tmp,'recovered');for(const p of [root,destination,recovered])mkdirSync(p);
  const keyFile=join(tmp,'key');newRecoveryKey(keyFile);const key=readRecoveryKey(keyFile);
  const m=createLocalBackup({root,plan,now,dumpArchive:file=>writeFileSync(file,Buffer.alloc(2*1024*1024+15,83)),listArchive}).manifest;
  fn({root,destination,recovered,key,keyFile,m});
 }finally{rmSync(tmp,{recursive:true,force:true});}
}
test('portable encrypted export, authenticated import, no overwriting',()=>fixture(({root,destination,recovered,key,keyFile,m})=>{
 assert.throws(()=>newRecoveryKey(keyFile));
 exportEncrypted({root,name:m.id,destination,key,listArchive});
 const file=join(destination,m.id+'.encrypted','database.farmi');
 assert.equal(decryptArchive(file,key).sha256,m.sha256);
 assert.throws(()=>exportEncrypted({root,name:m.id,destination,key,listArchive}));
 assert.throws(()=>decryptArchive(file,Buffer.alloc(32,0)),/Clave incorrecta/);
 importEncrypted({root:recovered,file,key,listArchive});
 assert.deepEqual(verifyBackup(recovered,m.id,listArchive),m);
 assert.throws(()=>importEncrypted({root:recovered,file,key,listArchive}));
 const bytes=readFileSync(file);bytes[bytes.length-17]^=1;writeFileSync(file,bytes);
 assert.throws(()=>decryptArchive(file,key),/alterado/);
 assert.equal(readdirSync(recovered).length,1);
}));
test('tampered export never publishes a plaintext recovered package',()=>fixture(({root,destination,recovered,key,m})=>{
 exportEncrypted({root,name:m.id,destination,key,listArchive});
 const file=join(destination,m.id+'.encrypted','database.farmi'),b=readFileSync(file);b[b.length-1]^=1;writeFileSync(file,b);
 const direct=join(recovered,'partial.dump');
 assert.throws(()=>decryptArchive(file,key,direct));assert.deepEqual(readdirSync(recovered),[]);
 assert.throws(()=>importEncrypted({root:recovered,file,key,listArchive}));assert.deepEqual(readdirSync(recovered),[]);
}));
test('retention is advisory and preserves newest verified backup',()=>fixture(({root,m})=>{
 const next=createLocalBackup({root,plan,now:new Date('2026-12-15T20:00:00Z'),dumpArchive:f=>writeFileSync(f,'new'),listArchive}).manifest;
 const report=retentionReport({root,days:30,now:new Date('2027-02-01T20:00:00Z'),listArchive});
 assert.equal(report.automaticDeletion,false);assert.equal(report.entries.find(e=>e.id===m.id).status,'review-retention');assert.equal(report.entries.find(e=>e.id===next.id).status,'keep-latest');assert.equal(readdirSync(root).length,2);
}));
