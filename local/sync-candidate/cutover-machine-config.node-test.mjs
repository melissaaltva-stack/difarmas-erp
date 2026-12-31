import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {publicFingerprint} from './signed-frame.mjs';
import {prepareMachineTrust,loadMachineTrust,validateInstallTrust,storeActiveReceipt,readActiveReceipt} from './cutover-machine-config.mjs';
const pub=generateKeyPairSync('ed25519').publicKey;
const bundle={format:'farmi-sync-install-trust-v1',admin:randomUUID(),trust:{format:'farmi-sync-trust-v1',cloudOrigin:'https://testing.example.invalid',cloudFingerprint:publicFingerprint(pub),cloudSpkiHex:pub.export({format:'der',type:'spki'}).toString('hex')},auth:{format:'farmi-sync-cloud-auth-v1',authOrigin:'https://euqvcpoicbyzdhemzlwu.supabase.co',publicKey:'sb_publishable_synthetic'}};
const protect=async b=>Buffer.concat([Buffer.from('TEST-ONLY-'),b]);const unprotect=async b=>Buffer.from(b.subarray(10));
test('immutable trust package and protected device survive retry; rejects mismatched origin and admin',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'farmi-cutover-trust-test-'));
 try{
  const a=await prepareMachineTrust(dir,bundle,{protect,unprotect}),b=await prepareMachineTrust(dir,bundle,{protect,unprotect}),c=await loadMachineTrust(dir,{unprotect});
  assert.equal(a.identity.device,b.identity.device);assert.equal(a.identity.fingerprint,c.identity.fingerprint);
  const receipt={format:'farmi-sync-cutover-manifest-v1',ticket:randomUUID(),admin:a.admin,device:a.identity.device,deviceFingerprint:a.identity.fingerprint,cloudFingerprint:a.trust.cloudFingerprint,cloudOrigin:a.trust.cloudOrigin,epoch:0,digest:'1'.repeat(64),exportId:randomUUID(),checksum:'2'.repeat(64),bytes:100};
  await storeActiveReceipt(dir,a,receipt);await storeActiveReceipt(dir,c,receipt);
  assert.deepEqual(await readActiveReceipt(dir,c),receipt);
  await assert.rejects(storeActiveReceipt(dir,c,{...receipt,deviceFingerprint:'3'.repeat(64)}),/no corresponde/i);
  await assert.rejects(storeActiveReceipt(dir,c,{...receipt,digest:'3'.repeat(64)}),/no se sustituye/i);
  await assert.rejects(prepareMachineTrust(dir,{...bundle,admin:randomUUID()},{protect,unprotect}),/no se sustituye/i);
  assert.throws(()=>validateInstallTrust({...bundle,auth:{...bundle.auth,authOrigin:'https://other.invalid'}}),/proyecto Testing/i);
 }finally{await rm(dir,{recursive:true,force:true});}
});
