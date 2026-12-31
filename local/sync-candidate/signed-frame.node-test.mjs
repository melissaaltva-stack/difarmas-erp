import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {canonical,publicFingerprint,signFrame,verifyFrame} from './signed-frame.mjs';
const local=generateKeyPairSync('ed25519'),cloud=generateKeyPairSync('ed25519'),wrong=generateKeyPairSync('ed25519');
const device='00000000-0000-4000-8000-000000000001',actor='11111111-1111-4111-8111-111111111111',op='22222222-2222-4222-8222-222222222222';
const packet={operationId:op,device,epoch:1,sequence:1,actor,kind:'customer.create',payload:{customer:{id:1,name:'Synthetic'}},preDigest:'1'.repeat(64),postDigest:'2'.repeat(64)};
const opts={issuer:device,audience:'farmi-testing-sync',kind:'operation',direction:'local-to-cloud'};
const expected={...opts,publicKey:local.publicKey,fingerprint:publicFingerprint(local.publicKey)};
test('canonical frame signs exactly the domain, identifiers and payload; wrong issuer or key fails',()=>{
 assert.equal(canonical({b:2,a:1}),canonical({a:1,b:2}));
 const f=signFrame(packet,opts,local.privateKey);
 assert.deepEqual(verifyFrame(f,expected),packet);
 assert.throws(()=>verifyFrame(f,{...expected,publicKey:wrong.publicKey}),/key mismatch/i);
 assert.throws(()=>verifyFrame(f,{...expected,fingerprint:publicFingerprint(wrong.publicKey)}),/key mismatch/i);
 assert.throws(()=>verifyFrame(f,{...expected,audience:'another-project'}),/context mismatch/i);
 assert.throws(()=>verifyFrame({...f,body:{...packet,sequence:2}},expected),/signature/i);
 assert.throws(()=>verifyFrame({...f,body:{...packet,actor:op}},expected),/signature/i);
 assert.throws(()=>verifyFrame({...f,signature:wrong.publicKey.export({format:'der',type:'spki'}).toString('base64url')},expected));
});
test('cloud receipt and grant are separately signed, signatures cannot be replayed between frame kinds',()=>{
 const receipt={operationId:op,device,epoch:1,sequence:1,packetHash:'3'.repeat(64),postDigest:packet.postDigest};
 const receiptOpts={issuer:'farmi-testing-sync',audience:device,kind:'receipt',direction:'local-to-cloud'};
 const f=signFrame(receipt,receiptOpts,cloud.privateKey);
 const trust={...receiptOpts,publicKey:cloud.publicKey,fingerprint:publicFingerprint(cloud.publicKey)};
 assert.deepEqual(verifyFrame(f,trust),receipt);
 assert.throws(()=>verifyFrame(f,{...trust,kind:'grant'}),/context mismatch/i);
 const grant={device,epoch:1,requestId:op,admin:actor,baselineDigest:'4'.repeat(64),lastSequence:0};
 const g=signFrame(grant,{...receiptOpts,kind:'grant'},cloud.privateKey);
 assert.deepEqual(verifyFrame(g,{...trust,kind:'grant'}),grant);
 assert.throws(()=>verifyFrame({...g,body:{...grant,device:actor}},{...trust,kind:'grant'}),/signature/i);
});
test('rejects extra fields, unsafe numbers, non-JSON inputs and malformed key data',()=>{
 assert.throws(()=>canonical({x:NaN}),/unsafe/i);
 assert.throws(()=>canonical({x:9007199254740992}),/unsafe/i);
 assert.throws(()=>canonical({x:undefined}),/non-JSON/i);
 assert.throws(()=>canonical(new Date()),/non-JSON/i);
 assert.throws(()=>signFrame({...packet,device:actor},opts,local.privateKey),/device mismatch/i);
 assert.throws(()=>signFrame({...packet,extra:'unexpected'},opts,local.privateKey),/frame body/i);
 assert.throws(()=>verifyFrame({...signFrame(packet,opts,local.privateKey),publicKey:'untrusted'},expected),/frame shape/i);
});

test('validated non-fiscal return is representable in both signed directions',()=>{
 const returned={...packet,kind:'sale.return',payload:{adjustment:{id:42,saleId:9},movementIds:[12]}};
 const frame=signFrame(returned,opts,local.privateKey);
 assert.deepEqual(verifyFrame(frame,expected),returned);
 const mirrored={...returned,direction:'cloud-to-local'};
 const mirrorOpts={issuer:'farmi-testing-sync',audience:device,kind:'operation',direction:'cloud-to-local'};
 assert.deepEqual(verifyFrame(signFrame(mirrored,mirrorOpts,cloud.privateKey),{...mirrorOpts,publicKey:cloud.publicKey,fingerprint:publicFingerprint(cloud.publicKey)}),mirrored);
});
test('each closed command kind is transportable and unknown operations fail closed',async()=>{
 const {commandKinds,cloudOnlyCommandKinds}=await import('./command-kinds.mjs');
 for(const kind of commandKinds){
  const body={...packet,kind};if(cloudOnlyCommandKinds.includes(kind))assert.throws(()=>signFrame(body,opts,local.privateKey),/frame body/i);else assert.deepEqual(verifyFrame(signFrame(body,opts,local.privateKey),expected),body);
  const mirrored={...body,direction:'cloud-to-local'},c={issuer:'farmi-testing-sync',audience:device,kind:'operation',direction:'cloud-to-local'};
  assert.deepEqual(verifyFrame(signFrame(mirrored,c,cloud.privateKey),{...c,publicKey:cloud.publicKey,fingerprint:publicFingerprint(cloud.publicKey)}),mirrored);
 }
 assert.throws(()=>signFrame({...packet,kind:'arbitrary.sql'},opts,local.privateKey),/frame body/i);
});
