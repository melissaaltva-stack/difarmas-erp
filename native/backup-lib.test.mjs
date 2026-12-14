import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync,mkdirSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localBackupRoot,hondurasBackupDay,createLocalBackup,verifyBackup,backupNames} from './backup-lib.mjs';
const toc='; Archive created at 2026-12-14\n1; 0 1 TABLE DATA public erp_state farmi_native_owner\n2; 0 2 TABLE DATA private farmi_shared_inventory farmi_native_owner\n3; 0 3 TABLE DATA farmi_native installation farmi_native_owner';
const now=new Date('2026-12-15T02:00:00Z'),plan='a'.repeat(64);
function fixture(fn){const home=mkdtempSync(join(tmpdir(),'farmi-backup-test-'));try{fn(localBackupRoot(home));}finally{rmSync(home,{recursive:true,force:true});}}
test('Honduras daily boundary',()=>assert.equal(hondurasBackupDay(now),'2026-12-14'));
test('backup publishes once, daily skips verified copy, manual preserves earlier file',()=>fixture(root=>{
 let calls=0;const options={root,plan,now,dumpArchive:file=>{calls++;writeFileSync(file,'synthetic archive');},listArchive:()=>toc};
 const a=createLocalBackup({...options,daily:true});assert.equal(a.created,true);assert.equal(a.manifest.restoreVerified,false);
 const b=createLocalBackup({...options,daily:true});assert.equal(b.created,false);assert.equal(b.manifest.id,a.manifest.id);assert.equal(calls,1);
 const c=createLocalBackup(options);assert.notEqual(c.manifest.id,a.manifest.id);assert.equal(backupNames(root).length,2);
 assert.deepEqual(verifyBackup(root,a.manifest.id,()=>toc),a.manifest);
}));
test('tampering, invalid paths and missing TOC rejected',()=>fixture(root=>{
 const a=createLocalBackup({root,plan,now,dumpArchive:file=>writeFileSync(file,'abc'),listArchive:()=>toc});
 assert.throws(()=>verifyBackup(root,'../outside',()=>toc));
 assert.throws(()=>verifyBackup(root,a.manifest.id,()=>'; Archive created at 2026'));
 writeFileSync(join(root,a.manifest.id,'database.dump'),'changed');
 assert.throws(()=>verifyBackup(root,a.manifest.id,()=>toc),/SHA-256/);
 assert.throws(()=>createLocalBackup({root,plan,now,daily:true,dumpArchive:()=>{throw Error('must not dump');},listArchive:()=>toc}),/SHA-256/);
}));
test('failed dump leaves no completed package; active lock blocks parallel calls',()=>fixture(root=>{
 const opts={root,plan,now,dumpArchive:file=>{writeFileSync(file,'partial');throw Error('failed dump');},listArchive:()=>toc};
 assert.throws(()=>createLocalBackup(opts),/failed dump/);assert.deepEqual(readdirSync(root),[]);
 mkdirSync(join(root,'.backup-lock'));assert.throws(()=>createLocalBackup(opts),/bloqueo/);
}));

test('latest backup follows actual UTC time across midnight on the same Honduras day',()=>fixture(root=>{
 const opts={root,plan,dumpArchive:file=>writeFileSync(file,'archive'),listArchive:()=>toc};
 const a=createLocalBackup({...opts,now:new Date('2026-12-14T23:59:59Z')}).manifest;
 const b=createLocalBackup({...opts,now:new Date('2026-12-15T00:01:00Z')}).manifest;
 assert.equal(a.localDay,b.localDay);assert.deepEqual(backupNames(root),[b.id,a.id]);
}));
