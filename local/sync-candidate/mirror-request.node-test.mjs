import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {publicFingerprint} from './signed-frame.mjs';
import {signMirrorPull,verifyMirrorPull} from './mirror-request.mjs';
const deviceKey=generateKeyPairSync('ed25519'),wrong=generateKeyPairSync('ed25519');
const device='22222222-2222-4222-8222-222222222222',audience='farmi-testing-sync',now=Date.now();
const trust={device,audience,now:now+1,publicKey:deviceKey.publicKey,fingerprint:publicFingerprint(deviceKey.publicKey)};
test('mirror pull is bound to device, cloud audience, epoch and short expiry',()=>{
 const frame=signMirrorPull({device,audience,epoch:3,after:4,limit:10},deviceKey.privateKey,now);
 const body=verifyMirrorPull(frame,trust);assert.equal(body.epoch,3);assert.equal(body.after,4);assert.equal(body.limit,10);
 assert.throws(()=>verifyMirrorPull(frame,{...trust,publicKey:wrong.publicKey}),/pinned/i);
 assert.throws(()=>verifyMirrorPull(frame,{...trust,audience:'another-project'}),/context/i);
 assert.throws(()=>verifyMirrorPull(frame,{...trust,now:now+60000}),/expired/i);
 assert.throws(()=>verifyMirrorPull({...frame,body:{...body,after:5}},trust),/signature/i);
 assert.throws(()=>signMirrorPull({device,audience,epoch:3,after:0,limit:51},deviceKey.privateKey,now),/invalid/i);
});
