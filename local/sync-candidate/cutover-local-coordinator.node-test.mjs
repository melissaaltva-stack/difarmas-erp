import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {publicFingerprint} from './signed-frame.mjs';
import {activateRestoredProfile} from './cutover-local-coordinator.mjs';
const key=generateKeyPairSync('ed25519').publicKey,cloudKey=generateKeyPairSync('ed25519').publicKey;
const m={format:'farmi-sync-cutover-manifest-v1',ticket:randomUUID(),admin:randomUUID(),device:randomUUID(),deviceFingerprint:publicFingerprint(key),cloudFingerprint:publicFingerprint(cloudKey),cloudOrigin:'https://testing.example.invalid',epoch:0,digest:'a'.repeat(64),exportId:randomUUID(),checksum:'b'.repeat(64),bytes:200};
const receipt={exportId:m.exportId,actorId:m.admin,checksum:m.checksum,bytes:m.bytes,createdAt:'2026-12-31T00:00:00Z'};
test('the trusted coordinator prepares matching held restore before releasing source, recovers lost cloud ACK',async()=>{
 let local='held',remote='frozen',attempts=0;const calls=[];
 const rpc=async(name,args)=>{calls.push(name);
  if(name==='farmi_sync_cutover_local_prepare_candidate'){assert.deepEqual(args.p_manifest,m);local=local==='active'?'active':'prepared';return m;}
  if(name==='farmi_sync_cutover_local_complete_candidate'){assert.equal(remote,'active');assert.deepEqual(args.p_manifest,m);local='active';return m;}
  if(name==='farmi_sync_cutover_local_state_candidate')return {phase:local,manifest:m};
  throw Error('unexpected');
 };
 const cloud={cutoverManifest:async()=>m,activateCutover:async proof=>{assert.deepEqual(proof,m);assert.equal(local,'prepared');remote='active';if(++attempts===1)throw Error('lost acknowledgement');return m;}};
 const options={cloud,admin:m.admin,receipt,accessToken:'private',devicePublicSpkiHex:key.export({format:'der',type:'spki'}).toString('hex'),openLocal:async()=>rpc};
 await assert.rejects(activateRestoredProfile(options),/lost acknowledgement/i);assert.equal(local,'prepared');assert.equal(remote,'active');
 assert.deepEqual(await activateRestoredProfile(options),{active:true,manifest:m});assert.equal(local,'active');
 assert.equal(calls.filter(x=>x.includes('complete')).length,1);
});
test('different receipt or rejected local preparation cannot release cloud',async()=>{
 let opened=0,activated=0;
 const cloud={cutoverManifest:async()=>m,activateCutover:async()=>{activated++;return m;}};
 const options={cloud,admin:m.admin,receipt,accessToken:'private',devicePublicSpkiHex:key.export({format:'der',type:'spki'}).toString('hex'),openLocal:async()=>{opened++;return async()=>{throw Error('no restore');}}};
 await assert.rejects(activateRestoredProfile({...options,receipt:{...receipt,checksum:'0'.repeat(64)}}),/comprobante/i);assert.equal(opened,0);
 await assert.rejects(activateRestoredProfile(options),/no restore/i);assert.equal(activated,0);
});
