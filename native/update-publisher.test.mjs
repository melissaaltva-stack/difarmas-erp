import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {buildUpdatePackage,readPublisherKey} from './update-publisher.mjs';
import {UPDATE_FILES,keyFingerprint,uiIdentity,verifyUpdatePackage} from './update-lib.mjs';
const plan='a'.repeat(64);
function fixture(fn){
 const tmp=mkdtempSync(join(tmpdir(),'farmi-publisher-'));
 try{
  const baseUi=join(tmp,'base'),candidateUi=join(tmp,'candidate'),outputParent=join(tmp,'output'),keys=join(tmp,'keys');
  for(const p of [baseUi,candidateUi,outputParent,keys])mkdirSync(p);
  for(const f of UPDATE_FILES){writeFileSync(join(baseUi,f),f==='ui.js'?'const value = 1;':'base '+f);writeFileSync(join(candidateUi,f),f==='ui.js'?'const value = 2;':'candidate '+f);}
  const {publicKey,privateKey}=generateKeyPairSync('ed25519'),expectedFingerprint=keyFingerprint(publicKey.export({format:'pem',type:'spki'}));
  const file=join(keys,'private.pem');writeFileSync(file,privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600});
  fn({tmp,baseUi,candidateUi,outputParent,file,publicKey,options:{baseUi,candidateUi,outputParent,privateKey,expectedFingerprint,plan,fromRelease:1,release:2,version:'0.2.0-pilot'}});
 }finally{rmSync(tmp,{recursive:true,force:true});}
}
test('publisher creates only signed manifest and allowlisted UI; consumer verifies it',()=>fixture(({baseUi,candidateUi,outputParent,publicKey,options})=>{
 const result=buildUpdatePackage(options);
 assert.equal(result.published,false);
 assert.deepEqual(readdirSync(result.directory).sort(),['manifest.json','manifest.sig','payload']);
 const v=verifyUpdatePackage({packageDir:result.directory,key:publicKey,plan,current:1,baseUiSha256:uiIdentity(baseUi)});
 for(const f of UPDATE_FILES)assert.deepEqual(v.contents.get(f),readFileSync(join(candidateUi,f)));
 assert.throws(()=>buildUpdatePackage(options),/ya existe/);
 assert.equal(readdirSync(outputParent).length,1);
}));
test('publisher rejects wrong key fingerprint, downgrade, bad syntax and additional files',()=>fixture(({candidateUi,outputParent,options})=>{
 assert.throws(()=>buildUpdatePackage({...options,expectedFingerprint:'b'.repeat(64)}),/huella/);
 assert.throws(()=>buildUpdatePackage({...options,release:1}),/Versión/);
 writeFileSync(join(candidateUi,'ui.js'),'const = ;');assert.throws(()=>buildUpdatePackage(options),/Sintaxis/);
 writeFileSync(join(candidateUi,'ui.js'),'const value=2;');writeFileSync(join(candidateUi,'extra.sql'),'select 1');
 assert.throws(()=>buildUpdatePackage(options),/exactamente/);assert.deepEqual(readdirSync(outputParent),[]);
}));
test('private key must remain outside source and distribution directories',()=>fixture(({tmp,baseUi,outputParent,file})=>{
 assert.equal(readPublisherKey({file,repository:baseUi,outputParent}).asymmetricKeyType,'ed25519');
 assert.throws(()=>readPublisherKey({file,repository:tmp,outputParent}),/fuera/);
 assert.throws(()=>readPublisherKey({file,repository:baseUi,outputParent:tmp}),/fuera/);
}));
