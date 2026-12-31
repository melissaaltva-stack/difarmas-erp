import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {issueActorGrant,authorizeActorPacket} from './actor-grant.mjs';
import {publicFingerprint} from './signed-frame.mjs';
const cloud=generateKeyPairSync('ed25519'),device='00000000-0000-4000-8000-000000000001',actor='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const now=Date.parse('2026-12-31T18:58:00Z');
const principal={id:actor,active:true,role:'Ventas',permissions:['ventas']};
const request={actor,device,epoch:3,allowedKinds:['pos.sale','customer.create']};
const packet={actor,device,epoch:3,kind:'pos.sale'};
const issue=(p=principal,r=request)=>issueActorGrant(p,r,cloud.privateKey,now);
const trust={publicKey:cloud.publicKey,fingerprint:publicFingerprint(cloud.publicKey),now:now+1000,expectedDevice:device,expectedEpoch:3};
test('actor-specific cloud grant must derive from active verified principal and allowed module',()=>{
 const g=issue();
 assert.equal(authorizeActorPacket(packet,g,trust,principal,()=>false).actor,actor);
 assert.throws(()=>issue(principal,{...request,actor:other}),/actor mismatch/i);
 assert.throws(()=>issue({...principal,active:false}),/inactive/i);
 assert.throws(()=>issue({...principal,permissions:['clientes']}),/not permitted/i);
 assert.throws(()=>issue(principal,{...request,allowedKinds:['arbitrary.sql']}),/not permitted/i);
});
test('different actor, device, epoch, tampering and expiry fail closed',()=>{
 const g=issue();
 assert.throws(()=>authorizeActorPacket({...packet,actor:other},g,trust,principal,()=>false),/actor mismatch/i);
 assert.throws(()=>authorizeActorPacket({...packet,device:other},g,trust,principal,()=>false),/device mismatch/i);
 assert.throws(()=>authorizeActorPacket({...packet,epoch:4},g,trust,principal,()=>false),/epoch mismatch/i);
 assert.throws(()=>authorizeActorPacket(packet,{...g,body:{...g.body,allowedKinds:['arbitrary.sql']}},trust,principal,()=>false),/signature/i);
 assert.throws(()=>authorizeActorPacket(packet,g,{...trust,now:g.body.expiresAt+1},principal,()=>false),/expired/i);
});
test('valid signature never bypasses live permission changes, bans, missing actor or revoked grant',()=>{
 const g=issue();
 assert.throws(()=>authorizeActorPacket(packet,g,trust,{...principal,active:false},()=>false),/inactive/i);
 assert.throws(()=>authorizeActorPacket(packet,g,trust,{...principal,permissions:[]},()=>false),/not permitted/i);
 assert.throws(()=>authorizeActorPacket(packet,g,trust,null,()=>false),/inactive/i);
 assert.throws(()=>authorizeActorPacket(packet,g,trust,principal,()=>true),/revoked/i);
 assert.throws(()=>authorizeActorPacket(packet,g,trust,principal,null),/revocation/i);
 const narrow=issue(principal,{...request,allowedKinds:['customer.create']});assert.throws(()=>authorizeActorPacket(packet,narrow,trust,principal,()=>false),/not permitted/i);
});

test('the server signs the exact persisted actor grant, not a separately invented ID',async()=>{
 const {signRegisteredActorGrant,verifyActorGrantSignature}=await import('./actor-grant.mjs');
 const body={grantId:other,actor,device,epoch:3,allowedKinds:['pos.sale'],issuedAt:now,expiresAt:now+60000};
 const grant=signRegisteredActorGrant(body,cloud.privateKey);
 assert.deepEqual(verifyActorGrantSignature(packet,grant,trust),body);
 assert.throws(()=>verifyActorGrantSignature({...packet,kind:'sale.return'},grant,trust),/not permitted/i);
 assert.throws(()=>signRegisteredActorGrant({...body,expiresAt:now+90000000},cloud.privateKey),/invalid actor grant/i);
});
