import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {UPDATE_FILES,pinUpdateKey,keyFingerprint,readTrustedUpdateKey,uiIdentity,verifyUpdatePackage,stageUpdate,activeUi,activateUpdate,rollbackUpdate,recoverActiveUi} from './update-lib.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex'),plan='a'.repeat(64);
function fixture(fn){
 const tmp=mkdtempSync(join(tmpdir(),'farmi-update-'));
 try{
  const home=join(tmp,'home'),ui=join(tmp,'ui'),packageDir=join(tmp,'pkg'),payload=join(packageDir,'payload');
  for(const p of [home,ui,packageDir,payload])mkdirSync(p);
  const {publicKey,privateKey}=generateKeyPairSync('ed25519'),pub=publicKey.export({format:'pem',type:'spki'}),pubPath=join(tmp,'public.pem');writeFileSync(pubPath,pub);
  const files=UPDATE_FILES.map(path=>{writeFileSync(join(ui,path),'old '+path);const bytes=Buffer.from('new '+path);writeFileSync(join(payload,path),bytes);return {path,bytes:bytes.length,sha256:hash(bytes)};});
  const baseUiSha256=uiIdentity(ui),manifest={kind:'FARMI_NATIVE_UPDATE',format:1,channel:'pilot',platform:'win32',scope:'ui-only',fromRelease:1,release:2,version:'0.2.0-pilot',plan,baseUiSha256,files};
  const writeManifest=m=>{const raw=Buffer.from(JSON.stringify(m));writeFileSync(join(packageDir,'manifest.json'),raw);writeFileSync(join(packageDir,'manifest.sig'),sign(null,raw,privateKey));};
  writeManifest(manifest);
  fn({home,ui,packageDir,payload,pubPath,pub,publicKey,manifest,writeManifest,options:{packageDir,key:publicKey,plan,baseUiSha256}});
 }finally{rmSync(tmp,{recursive:true,force:true});}
}
test('key pinning requires trusted fingerprint and never overwrites',()=>fixture(({home,pubPath,pub})=>{
 assert.throws(()=>pinUpdateKey(home,pubPath,'b'.repeat(64)));
 const fp=keyFingerprint(pub);assert.equal(pinUpdateKey(home,pubPath,fp),fp);
 assert.equal(keyFingerprint(readTrustedUpdateKey(home).export({format:'pem',type:'spki'})),fp);
 assert.throws(()=>pinUpdateKey(home,pubPath,fp));
}));
test('reject altered signature, payload, extra files and untrusted key',()=>fixture(({packageDir,payload,options,manifest,writeManifest})=>{
 const verified=verifyUpdatePackage(options);assert.equal(verified.manifest.release,2);
 const other=generateKeyPairSync('ed25519').publicKey;assert.throws(()=>verifyUpdatePackage({...options,key:other}),/Firma/);
 writeFileSync(join(packageDir,'manifest.sig'),Buffer.alloc(64));assert.throws(()=>verifyUpdatePackage(options),/Firma/);writeManifest(manifest);
 writeFileSync(join(payload,'other.exe'),'unexpected');assert.throws(()=>verifyUpdatePackage(options),/Contenido inesperado/);rmSync(join(payload,'other.exe'));
 writeFileSync(join(payload,'ui.js'),'modified');assert.throws(()=>verifyUpdatePackage(options),/Contenido firmado/);
}));
test('reject signed rollback, incompatible plan, paths and unexpected scope',()=>fixture(({manifest,writeManifest,options})=>{
 for(const m of [{...manifest,release:1},{...manifest,fromRelease:3},{...manifest,plan:'b'.repeat(64)},{...manifest,baseUiSha256:'c'.repeat(64)},{...manifest,scope:'database'},{...manifest,files:[{...manifest.files[0],path:'../launcher.mjs'},...manifest.files.slice(1)]}]){
  writeManifest(m);assert.throws(()=>verifyUpdatePackage(options));
 }
}));
test('stage needs fresh backup confirmation and never changes installed UI',()=>fixture(({home,ui,options})=>{
 const v=verifyUpdatePackage(options),backup={id:'farmi-2026-12-14-180000Z-'+'a'.repeat(32),sha256:'b'.repeat(64),plan};const old=uiIdentity(ui);
 assert.throws(()=>stageUpdate({home,verified:v,backup,confirmBackup:()=>{throw Error('bad backup');}}));
 assert.deepEqual(readdirSync(home),[]);
 const receipt=stageUpdate({home,verified:v,backup,confirmBackup:()=>{}});assert.equal(receipt.installed,false);assert.equal(receipt.databaseModified,false);
 assert.equal(uiIdentity(ui),old);assert.equal(readFileSync(join(home,'updates','release-2','payload','ui.js'),'utf8'),'new ui.js');
 assert.throws(()=>stageUpdate({home,verified:v,backup,confirmBackup:()=>{}}),/ya preparada/);
}));

test('activation is reversible, rechecks signature and preserves high-water release',()=>fixture(({home,ui,pubPath,pub,options})=>{
 pinUpdateKey(home,pubPath,keyFingerprint(pub));const v=verifyUpdatePackage(options);
 const backup={id:'farmi-2026-12-14-180000Z-'+'a'.repeat(32),sha256:'b'.repeat(64),plan};
 stageUpdate({home,verified:v,backup,confirmBackup:()=>{}});
 const opts={home,uiDir:ui,plan,release:2,confirmBackup:r=>assert.equal(r.backupSha256,backup.sha256),preflight:()=>{}};
 assert.equal(activeUi(opts).state.active.release,1);
 assert.throws(()=>activateUpdate({...opts,preflight:()=>{throw Error('syntax');}}),/syntax/);
 assert.equal(activeUi(opts).state.active.release,1);
 assert.throws(()=>activateUpdate({...opts,confirmBackup:()=>{throw Error('missing backup');}}),/missing backup/);
 assert.equal(activateUpdate(opts).active.release,2);
 assert.equal(activeUi(opts).contents.get('ui.js').toString(),'new ui.js');
 assert.equal(readFileSync(join(ui,'ui.js'),'utf8'),'old ui.js');
 assert.throws(()=>activateUpdate(opts),/anterior/);
 writeFileSync(join(home,'updates','release-2','payload','ui.js'),'broken');
 assert.throws(()=>activeUi(opts),/Contenido firmado/);
 assert.equal(rollbackUpdate(opts).active.release,1);
 assert.equal(activeUi(opts).state.highWater,2);
 assert.equal(activeUi(opts).contents.get('ui.js').toString(),'old ui.js');
 assert.throws(()=>activateUpdate(opts),/anterior/);
 assert.throws(()=>rollbackUpdate(opts),/No hay/);
}));

test('explicit recovery requires a valid record and verified previous release',()=>fixture(({home,ui,pubPath,pub,options})=>{
 pinUpdateKey(home,pubPath,keyFingerprint(pub));const v=verifyUpdatePackage(options);
 const backup={id:'farmi-2026-12-14-180000Z-'+'a'.repeat(32),sha256:'b'.repeat(64),plan};
 stageUpdate({home,verified:v,backup,confirmBackup:()=>{}});
 const opts={home,uiDir:ui,plan,release:2,confirmBackup:()=>{},preflight:()=>{}};
 activateUpdate(opts);assert.equal(recoverActiveUi(opts).recovered,false);
 writeFileSync(join(home,'updates','release-2','payload','ui.js'),'damaged');
 assert.throws(()=>activeUi(opts),/Contenido firmado/);
 const result=recoverActiveUi(opts);assert.equal(result.recovered,true);assert.equal(result.failedRelease,2);assert.equal(result.state.active.release,1);assert.equal(result.state.highWater,2);
 assert.equal(recoverActiveUi(opts).recovered,false);
 writeFileSync(join(home,'updates','active.json'),'broken');assert.throws(()=>recoverActiveUi(opts));
}));
