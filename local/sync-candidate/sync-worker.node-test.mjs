import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyncWorker} from './sync-worker.mjs';
const device='22222222-2222-4222-8222-222222222222',actor='11111111-1111-4111-8111-111111111111';
const packet=(sequence,epoch=0)=>({operationId:'00000000-0000-4000-8000-'+String(sequence).padStart(12,'0'),device,epoch,sequence,actor,kind:'customer.create',payload:{customer:{id:sequence}},preDigest:'1'.repeat(64),postDigest:'2'.repeat(64)});
const receipt=p=>({operationId:p.operationId,device,epoch:p.epoch,sequence:p.sequence,packetHash:'3'.repeat(64),postDigest:p.postDigest});
test('local mirror writes once; lost acknowledgement reply is drained before next pull',async()=>{
 let applied=0,applies=0,acks=0,failed=true;const pending=new Map(),seen=[];
 const local={
  status:async()=>({device,epoch:0,applied,authorityHolder:null,sealed:null}),
  pendingMirrorAcks:async()=>[...pending.values()],
  receiveCloud:async p=>{applies++;applied=p.sequence;const r=receipt(p);pending.set(p.operationId,r);return r},
  confirmMirrorAck:async r=>{pending.delete(r.operationId)}
 };
 const cloud={pull:async(e,after)=>{seen.push(after);return after===0?[{...packet(1),direction:'cloud-to-local'}]:[]},ackMirror:async r=>{acks++;if(failed){failed=false;throw Error('network lost after cloud ACK')}return {acknowledged:true,operationId:r.operationId}}};
 const worker=createSyncWorker({local,cloud,device,getGrant:async()=>null});
 await assert.rejects(worker.runOnce(),/network lost/);assert.equal(applies,1);assert.equal(pending.size,1);
 const retry=await worker.runOnce();assert.equal(retry.mode,'mirror');assert.equal(applies,1);assert.equal(pending.size,0);assert.equal(acks,2);assert.deepEqual(seen,[0,1]);
});
test('offline packet remains queued if receipt is lost; retry keeps original id and never skips missing actor grant',async()=>{
 const first=packet(1,1),second=packet(2,1);let pending=[first,second],failed=true,requests=[],confirmed=[];
 const local={status:async()=>({device,epoch:1,applied:0,authorityHolder:device,sealed:null}),pendingMirrorAcks:async()=>[],pendingOffline:async()=>pending,confirmOffline:async r=>{confirmed.push(r.operationId);pending=pending.filter(p=>p.operationId!==r.operationId)}};
 const cloud={receiveOffline:async p=>{requests.push(p.operationId);if(failed){failed=false;throw Error('lost reply')}return receipt(p)}};
 const worker=createSyncWorker({local,cloud,device,getGrant:async p=>p.sequence===1?{synthetic:true}:null});
 await assert.rejects(worker.runOnce(),/lost reply/);assert.equal(pending.length,2);
 const r=await worker.runOnce();assert.equal(r.blocked,'actor-grant');assert.deepEqual(requests,[first.operationId,first.operationId]);assert.deepEqual(confirmed,[first.operationId]);assert.equal(pending[0].operationId,second.operationId);
});
test('worker rejects a concurrent run and unexpected authority identity',async()=>{
 let unblock;const hold=new Promise(r=>{unblock=r});
 const w=createSyncWorker({device,local:{status:async()=>{await hold;return {device,epoch:0,applied:0,authorityHolder:'unknown'}}},cloud:{},getGrant:async()=>null});
 const one=w.runOnce();const second=await w.runOnce();assert.equal(second.busy,true);unblock();await assert.rejects(one,/authority/i);
});
