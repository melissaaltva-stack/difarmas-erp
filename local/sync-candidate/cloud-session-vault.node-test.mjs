import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID,createCipheriv,createDecipheriv} from 'node:crypto';
import * as module from './cloud-session-vault.mjs';
const actor='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',device='33333333-3333-4333-8333-333333333333',authOrigin='https://farmi-testing.example.invalid';
function encryption(){
 const key=randomBytes(32);
 return {protect:b=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,c.update(b),c.final(),c.getAuthTag()])},
 unprotect:b=>{const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));return Buffer.concat([d.update(b.subarray(12,-16)),d.final()])}};
}
test('vault only retains protected refresh material for the same verified actor and rotates it after restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'farmi-cloud-session-')),enc=encryption(),now=Date.now();
 let time=now,refreshCount=0;
 const options={directory:dir,device,authOrigin,...enc,clock:()=>time,signIn:async({email,password})=>{
  assert.equal(email,'synthetic@invalid.test');assert.equal(password,'one-time-password');
  return {actor,accessToken:'short-token',refreshToken:'refresh-1',expiresAt:now+3600000};
 },refresh:async token=>{refreshCount++;assert.equal(token,refreshCount===1?'refresh-1':'refresh-2');return {actor,accessToken:'rotated-'+refreshCount,refreshToken:'refresh-'+(refreshCount+1),expiresAt:time+3600000}}};
 try{
  assert.equal(typeof module.createCloudSessionVault,'function');
  const vault=await module.createCloudSessionVault(options);
  assert.equal(await vault.getAccessToken(actor),null);assert.equal(await vault.hasSession(actor),false);
  await assert.rejects(vault.authenticate(other,'synthetic@invalid.test','one-time-password'),/account|actor/i);
  assert.equal(await vault.authenticate(actor,'synthetic@invalid.test','one-time-password'),true);
  const p=join(dir,'cloud-session-'+actor+'.json'),raw=await readFile(p,'utf8');
  for(const secret of ['one-time-password','short-token','refresh-1'])assert.ok(!raw.includes(secret));
  assert.equal(await vault.getAccessToken(actor),'short-token');assert.equal(refreshCount,0);
  assert.equal(await vault.getAccessToken(other),null);
  const restarted=await module.createCloudSessionVault(options);
  assert.equal(await restarted.hasSession(actor),true);assert.equal(refreshCount,0);assert.equal(await restarted.getAccessToken(actor),'rotated-1');
  assert.equal(await restarted.getAccessToken(actor),'rotated-1');
  assert.equal(refreshCount,1);
  time+=3600000;
  assert.equal(await restarted.getAccessToken(actor),'rotated-2');assert.equal(refreshCount,2);
  assert.ok(!(await readFile(p,'utf8')).includes('refresh-3'));
  const wrongDevice=await module.createCloudSessionVault({...options,device:randomUUID()});
  await assert.rejects(wrongDevice.getAccessToken(actor),/binding/i);
  const wrongOrigin=await module.createCloudSessionVault({...options,authOrigin:'https://other.invalid'});
  await assert.rejects(wrongOrigin.getAccessToken(actor),/binding/i);
  await restarted.disconnect(actor);assert.equal(await restarted.getAccessToken(actor),null);
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('Windows DPAPI protects a cloud refresh token at rest', {skip:process.platform!=='win32'},async()=>{
 const directory=await mkdtemp(join(tmpdir(),'farmi-cloud-session-win-')),now=Date.now();
 try{
  const options={directory,device,authOrigin,signIn:async()=>({actor,accessToken:'access',refreshToken:'private-refresh',expiresAt:now+3600000}),refresh:async r=>{assert.equal(r,'private-refresh');return {actor,accessToken:'recovered',refreshToken:'private-rotated',expiresAt:now+3600000}}};
  const vault=await module.createCloudSessionVault(options);await vault.authenticate(actor,'synthetic@invalid.test','password');
  assert.ok(!(await readFile(join(directory,'cloud-session-'+actor+'.json'),'utf8')).includes('private-refresh'));
  const fresh=await module.createCloudSessionVault(options);assert.equal(await fresh.getAccessToken(actor),'recovered');
 }finally{await rm(directory,{recursive:true,force:true})}
});
