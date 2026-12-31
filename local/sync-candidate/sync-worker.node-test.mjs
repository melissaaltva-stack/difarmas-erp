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
test('restart recovers already granted authority before attempting any cloud pull',async()=>{
 const requestId='44444444-4444-4444-8444-444444444444';let accepted=false,pulls=0;
 const local={status:async()=>({device,epoch:accepted?1:0,applied:0,authorityHolder:accepted?device:null,sealed:null}),pendingMirrorAcks:async()=>[],pendingHandoff:async()=>({body:{device,epoch:0,requestId}}),acceptHandoff:async b=>{assert.equal(b.requestId,requestId);accepted=true;return 1},pendingOffline:async()=>[]};
 const cloud={recoverHandoff:async id=>{assert.equal(id,requestId);return {device,requestId,epoch:1}},pull:async()=>{pulls++;return []}};
 const w=createSyncWorker({device,local,cloud,getGrant:async()=>null});
 const r=await w.runOnce();assert.ok(accepted);assert.equal(pulls,0);assert.equal(r.mode,'offline');
});
test('restart retries explicitly sealed return before next cloud epoch and never seals on its own',async()=>{
 let released=false,calls=0;const seal={device,epoch:1,lastSequence:0};
 const local={status:async()=>({device,epoch:released?2:1,applied:0,authorityHolder:released?null:device,sealed:released?null:0}),pendingMirrorAcks:async()=>[],pendingOffline:async()=>[],readSeal:async()=>seal,completeReturn:async r=>{assert.equal(r.releasedEpoch,2);released=true}};
 const cloud={releaseHandoff:async s=>{assert.deepEqual(s,seal);if(++calls===1)throw Error('lost release response');return {device,epoch:1,releasedEpoch:2}},pull:async()=>[]};
 const w=createSyncWorker({device,local,cloud,getGrant:async()=>null});await assert.rejects(w.runOnce(),/lost release/);assert.equal(released,false);
 assert.equal((await w.runOnce()).mode,'mirror');assert.equal(calls,2);assert.ok(released);
});

test('staged mirror resumes missing chunks before writing, and offline replay never sends a partial operation',async()=>{
 const manifest={bytes:196609,chunks:2,sha256:'c'.repeat(64)},chunks=['A'.repeat(262144),'AA=='];
 const p={...packet(1),payload:{staged:manifest},direction:'cloud-to-local'};
 let missing=[0,1],mirrored=0,fail=true;const downloads=[];
 const local={status:async()=>({device,epoch:0,applied:mirrored,authorityHolder:null,sealed:null}),pendingMirrorAcks:async()=>[],mirrorMissing:async()=>missing,mirrorStage:async(_p,i,c)=>{assert.equal(c,chunks[i]);missing=missing.filter(x=>x!==i);return true},receiveCloud:async x=>{assert.equal(missing.length,0);mirrored++;return receipt(x)},confirmMirrorAck:async()=>{}};
 const cloud={pull:async()=>mirrored?[]:[p],mirrorChunk:async(_p,i)=>{downloads.push(i);if(fail&&i===1){fail=false;throw Error('Lost chunk')}return chunks[i]},ackMirror:async r=>({acknowledged:true,operationId:r.operationId})};
 const w=createSyncWorker({device,local,cloud,getGrant:async()=>null});await assert.rejects(w.runOnce(),/lost chunk/i);assert.equal(mirrored,0);assert.deepEqual(missing,[1]);
 assert.equal((await w.runOnce()).applied,1);assert.deepEqual(downloads,[0,1,1]);
 const offline={...packet(1,1),payload:{staged:manifest}};let replayed=0,pending=[offline],broken=true;const uploaded=[];
 const wl=createSyncWorker({device,getGrant:async()=>({fixture:true}),local:{status:async()=>({device,epoch:1,applied:0,authorityHolder:device,sealed:null}),pendingMirrorAcks:async()=>[],pendingOffline:async()=>pending,outboxChunk:async(_p,i)=>({operationId:offline.operationId,index:i,chunk:chunks[i],manifest}),confirmOffline:async()=>{pending=[]}},cloud:{stageOffline:async(_p,_g,i,c)=>{assert.equal(c,chunks[i]);uploaded.push(i);if(i===1&&broken){broken=false;throw Error('Lost stage')}return true},receiveOffline:async x=>{replayed++;return receipt(x)}}});
 await assert.rejects(wl.runOnce(),/lost stage/i);assert.equal(replayed,0);
 assert.equal((await wl.runOnce()).confirmed,1);assert.equal(replayed,1);assert.deepEqual(uploaded,[0,1,0,1]);
});
