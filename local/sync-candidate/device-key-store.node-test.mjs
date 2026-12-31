import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {createProtectedDevice,loadProtectedDevice} from './device-key-store.mjs';
import {publicFingerprint} from './signed-frame.mjs';
test('device private key is protected, pinned on reload, and never overwritten silently',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'farmi-device-')),key=randomBytes(32);
 const protect=b=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,c.update(b),c.final(),c.getAuthTag()])};
 const unprotect=b=>{const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));return Buffer.concat([d.update(b.subarray(12,-16)),d.final()])};
 try{
  const created=await createProtectedDevice({directory:dir,protect});
  const stored=await readFile(join(dir,'device-key.json'),'utf8');
  assert.ok(!stored.includes(created.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')));
  const loaded=await loadProtectedDevice({directory:dir,unprotect});
  assert.equal(created.device,loaded.device);assert.equal(publicFingerprint(loaded.publicKey),created.fingerprint);
  await assert.rejects(createProtectedDevice({directory:dir,protect}),/exist/i);
  await assert.rejects(loadProtectedDevice({directory:dir,unprotect:()=>Buffer.from('not a key')}));
 }finally{key.fill(0);await rm(dir,{recursive:true,force:true})}
});
test('Windows DPAPI CurrentUser protects and recovers a device identity', {skip:process.platform!=='win32'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'farmi-device-win-'));
 try{
  const first=await createProtectedDevice({directory:dir});
  const stored=await readFile(join(dir,'device-key.json'),'utf8');
  assert.ok(!stored.includes(first.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')));
  const loaded=await loadProtectedDevice({directory:dir});
  assert.equal(loaded.device,first.device);
  assert.equal(loaded.fingerprint,first.fingerprint);
  await assert.rejects(createProtectedDevice({directory:dir}),/exist/i);
 }finally{await rm(dir,{recursive:true,force:true})}
});
