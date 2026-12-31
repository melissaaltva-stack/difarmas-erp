import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {signOnlineIntent,verifyOnlineIntent,signOnlineCancellation,verifyOnlineCancellation} from './online-request.mjs';
import {publicFingerprint} from './signed-frame.mjs';
test('online intent proof binds actor, device, audience, epoch, cursor, payload, and freshness',()=>{
 const key=generateKeyPairSync('ed25519'),actor=randomUUID(),device=randomUUID(),now=Date.now(),audience='farmi-testing-sync';
 const intent={operationId:randomUUID(),actor,device,epoch:0,lastSequence:2,baselineDigest:'a'.repeat(64),kind:'customer.create',payload:{customer:{id:9,name:'Synthetic'}}};
 const trust={actor,device,audience,now,publicKey:key.publicKey,fingerprint:publicFingerprint(key.publicKey)};
 const frame=signOnlineIntent(intent,audience,key.privateKey,now);
 assert.deepEqual(verifyOnlineIntent(frame,trust),intent);
 const cancelFrame=signOnlineIntent(intent,audience,key.privateKey,now,'cancel');
 assert.throws(()=>verifyOnlineIntent(cancelFrame,trust));
 assert.deepEqual(verifyOnlineIntent(cancelFrame,{...trust,purpose:'cancel'}),intent);
 const disposition=signOnlineCancellation(intent,audience,key.privateKey);
 assert.deepEqual(verifyOnlineCancellation(disposition,intent,{issuer:audience,publicKey:key.publicKey,fingerprint:trust.fingerprint}),intent);
 assert.throws(()=>verifyOnlineCancellation(disposition,{...intent,lastSequence:3},{issuer:audience,publicKey:key.publicKey,fingerprint:trust.fingerprint}));
 for(const change of [{actor:randomUUID()},{device:randomUUID()},{epoch:1},{lastSequence:3},{baselineDigest:'b'.repeat(64)},{payload:{customer:{id:99}}}]){
  assert.throws(()=>verifyOnlineIntent({...frame,body:{...frame.body,intent:{...intent,...change}}},trust));
 }
 for(const altered of [{actor:randomUUID()},{device:randomUUID()},{audience:'other-cloud'},{now:now-1},{now:now+60000},{fingerprint:'0'.repeat(64)}]){
  assert.throws(()=>verifyOnlineIntent(frame,{...trust,...altered}));
 }
 assert.throws(()=>signOnlineIntent({...intent,kind:'arbitrary.write'},audience,key.privateKey,now));
 assert.throws(()=>signOnlineIntent({...intent,payload:{large:'x'.repeat(1100001)}},audience,key.privateKey,now));
});
