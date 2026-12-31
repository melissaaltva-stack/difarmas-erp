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
