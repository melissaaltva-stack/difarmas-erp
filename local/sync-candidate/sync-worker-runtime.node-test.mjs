import test from 'node:test';import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {publicFingerprint} from './signed-frame.mjs';
import * as module from './sync-worker.mjs';
const device='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',key=generateKeyPairSync('ed25519'),cloudKey=generateKeyPairSync('ed25519');
const identity={device,privateKey:key.privateKey,publicKey:key.publicKey,fingerprint:publicFingerprint(key.publicKey)},cloudFingerprint=publicFingerprint(cloudKey.publicKey),cloudOrigin='https://farmi-testing.example.invalid';
test('bound background runtime will not start or allow mutation unless local DB binding matches protected identity and cloud pin',async()=>{
 let binding={device,deviceFingerprint:identity.fingerprint,cloudFingerprint,cloudOrigin},calls=0,mutations=0;
 const local={binding:async()=>binding,status:async()=>({device,epoch:0,applied:0,authorityHolder:null,sealed:null}),pendingMirrorAcks:async()=>[],pendingHandoff:async()=>null,getGrant:async()=>null};
 const cloud={pull:async()=>{calls++;return []}};
 assert.equal(typeof module.createBoundLocalRuntime,'function');
 await assert.rejects(module.createBoundLocalRuntime({identity,cloudOrigin,cloudFingerprint:'0'.repeat(64),local,cloud,mutation:async()=>({status:200}),audit:async()=>true}),/binding/i);
 await assert.rejects(module.createBoundLocalRuntime({identity,cloudOrigin:'https://untrusted.example.invalid',cloudFingerprint,local,cloud,mutation:async()=>({status:200}),audit:async()=>true}),/binding/i);
 const runtime=await module.createBoundLocalRuntime({identity,cloudOrigin,cloudFingerprint,local,cloud,mutation:async()=>{mutations++;return {status:200}},audit:async()=>true});
 assert.equal((await runtime.mutate({})).status,200);assert.equal(mutations,1);
 const controller=new AbortController(),reports=[];
 await runtime.run({signal:controller.signal,intervalMs:1000,maxBackoffMs:2000,report:s=>reports.push(s),sleep:async()=>controller.abort()});
 assert.equal(calls,1);assert.equal(reports[0].state,'connected');
 binding={...binding,deviceFingerprint:'1'.repeat(64)};
 assert.equal((await runtime.mutate({})).status,503);assert.equal(mutations,1);
 await assert.rejects(runtime.run({signal:new AbortController().signal}),/binding/i);
});
test('machine trust configuration permits only an exact HTTPS origin and pinned Ed25519 key',async()=>{
 const {parseMachineTrust}=await import('./sync-worker-runtime.mjs');
 const record={format:'farmi-sync-trust-v1',cloudOrigin,cloudFingerprint,cloudSpkiHex:cloudKey.publicKey.export({format:'der',type:'spki'}).toString('hex')};
 assert.equal(parseMachineTrust(record).cloudOrigin,cloudOrigin);
 for(const bad of [{...record,cloudOrigin:'http://farmi-testing.example.invalid'},{...record,cloudOrigin:cloudOrigin+'/other'},{...record,cloudOrigin:'https://secret@farmi-testing.example.invalid'},{...record,cloudFingerprint:'0'.repeat(64)},{...record,privateKey:'never'}])assert.throws(()=>parseMachineTrust(bad));
});
test('expired or missing replay grant renews only with same-actor cloud auth and saves signed grant first',async()=>{
 const actor='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',packet={actor,device,epoch:4,kind:'customer.create'};
 let token=null,saved=false,issued=0,existing=null;
 const renewed={body:{grantId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}};
 const local={getGrant:async p=>{assert.deepEqual(p,packet);return existing},saveGrant:async(g,pin)=>{assert.equal(g,renewed);assert.equal(pin,cloudFingerprint);saved=true;return renewed.body.grantId}};
 const cloud={createGrant:async(a,e,k,t)=>{assert.equal(a,actor);assert.equal(e,4);assert.deepEqual(k,['customer.create']);assert.equal(t,'cloud-account-token');issued++;return renewed}};
 const get=module.createReplayGrantResolver({local,cloud,cloudFingerprint,getCloudAccessToken:async a=>{assert.equal(a,actor);return token}});
 assert.equal(await get(packet),null);assert.equal(issued,0);
 token='cloud-account-token';assert.equal(await get(packet),renewed);assert.equal(issued,1);assert.equal(saved,true);
 existing=renewed;assert.equal(await get(packet),renewed);assert.equal(issued,1);
});
test('exclusive offline POS writes do not wait behind a stalled network retry',async()=>{
 let networkStarted,releaseNetwork;
 const started=new Promise(r=>networkStarted=r),network=new Promise(r=>releaseNetwork=r);
 const packet={device,actor:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',epoch:1,sequence:1,operationId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',kind:'customer.create',postDigest:'a'.repeat(64)};
 const binding={device,deviceFingerprint:identity.fingerprint,cloudFingerprint,cloudOrigin};
 const local={binding:async()=>binding,status:async()=>({device,epoch:1,applied:0,authorityHolder:device,sealed:null}),pendingMirrorAcks:async()=>[],pendingOffline:async()=>[packet],getGrant:async()=>({}),confirmOffline:async()=>{}};
 const cloud={receiveOffline:async()=>{networkStarted();return network}};
 const runtime=await module.createBoundLocalRuntime({identity,cloudOrigin,cloudFingerprint,local,cloud,mutation:async(_request,online)=>{assert.equal(online,null);return {status:200}},audit:async()=>true});
 const controller=new AbortController(),running=runtime.run({signal:controller.signal,sleep:async()=>controller.abort()});
 try{
  await started;
  const result=await Promise.race([runtime.mutate({body:{action:'operation.enqueue'}}),new Promise(r=>setTimeout(()=>r({status:504}),150))]);
  assert.equal(result.status,200,'Local write waited for external network retry');
 }finally{controller.abort();releaseNetwork({device,epoch:1,sequence:1,operationId:packet.operationId,postDigest:packet.postDigest});await running}
});
