import test from 'node:test';
import assert from 'node:assert/strict';
import * as module from './sync-worker.mjs';
import {createSyncWorker} from './sync-worker.mjs';
const device='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
test('automatic loop backs off on disconnect, resumes and never exposes error payloads',async()=>{
 let attempts=0,overlap=0,maxOverlap=0;const sleeps=[],reports=[];
 const controller=new AbortController();
 const worker=createSyncWorker({device,getGrant:async()=>null,local:{status:async()=>{maxOverlap=Math.max(maxOverlap,++overlap);await Promise.resolve();overlap--;return {device,epoch:1,applied:0,authorityHolder:null}},pendingMirrorAcks:async()=>[]},cloud:{pull:async()=>{if(++attempts<=2)throw Error('private payload x');return []}}});
 assert.equal(typeof module.runSyncWorkerLoop,'function');
 await module.runSyncWorkerLoop({worker,signal:controller.signal,intervalMs:1000,maxBackoffMs:4000,report:s=>reports.push(s),sleep:async(ms)=>{sleeps.push(ms);if(sleeps.length===4)controller.abort()}});
 assert.equal(attempts,4);assert.equal(maxOverlap,1);assert.deepEqual(sleeps,[1000,2000,1000,1000]);
 assert.deepEqual(reports.map(x=>x.state),['retrying','retrying','connected','connected']);
 assert.ok(!JSON.stringify(reports).includes('private payload'));
});
test('worker states for unreconciled authority and missing grants stay blocked',async()=>{
 const controller=new AbortController(),reports=[];let i=0;
 const worker={runOnce:async()=>{if(i++===0){const e=Error('private data');e.status=409;throw e;}return {mode:'offline',blocked:'actor-grant',confirmed:0,applied:0}}};
 await module.runSyncWorkerLoop({worker,signal:controller.signal,intervalMs:1000,maxBackoffMs:4000,report:s=>reports.push(s),sleep:async()=>{if(i===2)controller.abort()}});
 assert.deepEqual(reports.map(x=>[x.state,x.reason]),[['blocked','reconciliation'],['blocked','actor-grant']]);
});
