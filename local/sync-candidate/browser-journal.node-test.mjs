import test from 'node:test';
import assert from 'node:assert/strict';
import {createBrowserJournal} from './browser-journal.mjs';
const user='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',revision={inventory_revision:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',personal_revision:'2026-12-31T20:00:00+00:00'};
const resultRev={inventory_revision:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',personal_revision:'2026-12-31T20:01:00+00:00'};
function fixture(fetchImpl){const m=new Map();return {m,journal:createBrowserJournal({mode:'local',storage:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)},withLock:(_,f)=>f(),fetchImpl})}}
test('browser journal retries the same operation without storing business records, token or changing event date',async()=>{
 const attempts=[];const {m,journal}=fixture(async(url,init)=>{assert.equal(url,'/api/farmi-sync-local-candidate');const body=JSON.parse(init.body);attempts.push(body);if(attempts.length===1)throw Error('lost reply');if(body.action==='operation.status')return Response.json({status:'unknown',operationId:body.operationId});return Response.json({operationId:body.operationId,epoch:1,sequence:1,...resultRev});});
 const input={userId:user,token:'private-test-token',name:'farmi_shared_inventory_commit',args:{p_patch:{customers:[{id:1,name:'Sensitive customer'}]}},revision};
 await assert.rejects(journal.submit(input),/no se confirmó/i);
 assert.equal(m.size,1);assert.ok(!JSON.stringify([...m]).includes('Sensitive customer'));assert.ok(!JSON.stringify([...m]).includes('private-test-token'));
 await assert.rejects(journal.submit({...input,args:{p_patch:{customers:[{id:2}]}}}),/pendiente/i);assert.equal(attempts.length,2);
 const confirmed=await journal.submit(input);assert.deepEqual(confirmed,resultRev);assert.deepEqual(attempts[0],attempts[2]);assert.equal(m.size,0);
});
test('unsupported routes and incorrect confirmations never fall back or clear an uncertain operation',async()=>{
 let n=0;const {m,journal}=fixture(async()=>{n++;return Response.json({operationId:'wrong',epoch:1,sequence:1,...resultRev});});
 await assert.rejects(journal.submit({userId:user,token:'token',revision,name:'arbitrary.rpc',args:{}}),/no es compatible/i);assert.equal(n,0);
 await assert.rejects(journal.submit({userId:user,token:'token',revision,name:'farmi_open_cash_shift',args:{p_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',p_opening:100}}),/no se confirmó/i);
 assert.equal(n,1);assert.equal(m.size,1);
});
test('a verified committed receipt clears a lost browser response without sending the next mutation',async()=>{
 const attempted=[];const {m,journal}=fixture(async(url,init)=>{const body=JSON.parse(init.body);attempted.push(body);if(body.action==='operation.status')return Response.json({status:'committed',operationId:body.operationId,...resultRev});throw Error('lost response')});
 const input={userId:user,token:'token',name:'farmi_shared_inventory_commit',args:{p_patch:{customers:[{id:1}]}},revision};
 await assert.rejects(journal.submit(input),/no se confirmó/i);
 await assert.rejects(journal.submit({...input,revision:resultRev,args:{p_patch:{customers:[{id:2}]}}}),/confirmada/i);
 assert.equal(m.size,0);assert.deepEqual(attempted.map(x=>x.action),['operation.enqueue','operation.status']);
});
test('workspace revision is the durable operation ID, not a fresh value on retry',async()=>{
 const attempts=[];const {journal}=fixture(async(_url,init)=>{const body=JSON.parse(init.body);attempts.push(body);assert.equal(body.payload.newRevision,body.operationId);if(attempts.length===1)throw Error('missing reply');return Response.json({operationId:body.operationId,epoch:1,sequence:1,...resultRev})});
 const input={userId:user,token:'token',revision,name:'farmi_sync_workspace_write_candidate',args:{p_scope:'order_drafts',p_payload:{drafts:[{id:1}]},p_expected_revision:null}};
 await assert.rejects(journal.submit(input),/no se confirmó/i);
 const confirmed=await journal.submit(input);assert.equal(confirmed.workspace_revision,attempts[0].operationId);assert.deepEqual(attempts[0],attempts[1]);
});
test('only exact durable negative confirmation clears a local operation without pretending it committed',async()=>{
 let attempts=0;
 const {m,journal}=fixture(async(_url,init)=>{const b=JSON.parse(init.body);attempts++;return Response.json({status:'cancelled',operationId:attempts===1?'wrong':b.operationId},{status:409})});
 const input={userId:user,token:'token',revision,name:'farmi_shared_inventory_commit',args:{p_patch:{customers:[{id:1}]}}};
 await assert.rejects(journal.submit(input));assert.equal(m.size,1);
 await assert.rejects(journal.submit(input),/no se registró/i);assert.equal(m.size,0);
});
test('a later cancelled status clears only the original pending operation and requires reload',async()=>{
 const attempted=[];const {m,journal}=fixture(async(_url,init)=>{const b=JSON.parse(init.body);attempted.push(b);if(b.action==='operation.status')return Response.json({status:'cancelled',operationId:b.operationId});throw Error('lost response')});
 const input={userId:user,token:'token',revision,name:'farmi_shared_inventory_commit',args:{p_patch:{customers:[{id:1}]}}};
 await assert.rejects(journal.submit(input));await assert.rejects(journal.submit({...input,revision:resultRev,args:{p_patch:{customers:[{id:2}]}}}),/no se registró/i);
 assert.equal(m.size,0);assert.deepEqual(attempted.map(x=>x.action),['operation.enqueue','operation.status']);
});
test('new branch identity is the exact durable journal operation ID',async()=>{
 let id;
 const {journal}=fixture(async(_url,init)=>{const b=JSON.parse(init.body);id=b.operationId;return Response.json({operationId:id,epoch:1,sequence:1,...resultRev})});
 const confirmed=await journal.submit({userId:user,token:'token',revision,name:'farmi_sync_branch_write_candidate',args:{p_id:null,p_input:{name:'North',code:'N-01',location:''},p_expected:null}});
 assert.equal(confirmed.branch_id,id);
});

test('receipt-only reconciliation never submits business work and leaves unknown pending',async()=>{
 let known=false;const attempted=[];const {journal,m}=fixture(async(_url,init)=>{const b=JSON.parse(init.body);attempted.push(b);if(b.action==='operation.status')return Response.json(known?{status:'committed',operationId:b.operationId,...resultRev}:{status:'unknown',operationId:b.operationId});throw Error('lost response')});
 const input={userId:user,token:'token',revision,name:'farmi_shared_inventory_commit',args:{p_patch:{customers:[{id:1}]}}};
 assert.equal(await journal.reconcile(input),'none');await assert.rejects(journal.submit(input));
 assert.equal(await journal.reconcile(input),'unknown');assert.equal(m.size,1);
 known=true;assert.equal(await journal.reconcile(input),'committed');assert.equal(m.size,0);
 assert.deepEqual(attempted.map(x=>x.action),['operation.enqueue','operation.status','operation.status']);
});

test('large browser operation persists only its identity, retries exact chunks, and submits one whole manifest',async()=>{
 const attempts=[];let interrupted=true;
 const {m,journal}=fixture(async(_url,init)=>{
  const b=JSON.parse(init.body);attempts.push(b);
  if(b.action==='operation.stage'){
   if(b.index===1&&interrupted){interrupted=false;throw Error('lost stage ACK');}
   return Response.json({operationId:b.operationId,index:b.index,stored:true});
  }
  return Response.json({operationId:b.operationId,epoch:1,sequence:1,...resultRev});
 });
 const customer={id:123,name:'Synthetic big '+('á'.repeat(400000))};
 const input={userId:user,token:'token',revision,name:'farmi_shared_inventory_commit',args:{p_patch:{customers:[customer]}}};
 await assert.rejects(journal.submit(input),/no se confirmó/i);assert.equal(m.size,1);assert.equal(attempts.length,2);
 assert(!JSON.stringify([...m]).includes('Synthetic big'));
 const first=attempts[0];assert.equal(first.action,'operation.stage');
 assert.deepEqual(await journal.submit(input),resultRev);
 assert.deepEqual(attempts[2],first);assert.deepEqual(attempts[3],attempts[1]);
 const final=attempts.at(-1);assert.deepEqual(final.payload,{staged:first.manifest});assert.equal(final.operationId,first.operationId);
 const chunks=attempts.slice(2,-1);assert.equal(chunks.length,first.manifest.chunks);
 const bytes=Buffer.concat(chunks.map(x=>Buffer.from(x.chunk,'base64')));
 assert.equal(bytes.length,first.manifest.bytes);assert.equal((await import('node:crypto')).createHash('sha256').update(bytes).digest('hex'),first.manifest.sha256);
 assert.equal(JSON.parse(bytes).patch.customers[0].name,customer.name);assert.equal(m.size,0);
});

test('explicit discard is receipt-based, never clears an unknown or mismatched response',async()=>{
 let outcome='wrong',op;const calls=[];
 const {journal,m}=fixture(async(_url,init)=>{const b=JSON.parse(init.body);calls.push(b.action);
  if(b.action==='operation.enqueue'){op=b.operationId;throw Error('lost response')}
  if(outcome==='wrong')return Response.json({status:'cancelled',operationId:'other'});
  return Response.json({status:outcome,operationId:op,...(outcome==='committed'?resultRev:{})});
 });
 const input={userId:user,token:'token',revision,name:'farmi_shared_inventory_commit',args:{p_patch:{customers:[{id:1}]}}};
 await assert.rejects(journal.submit(input));assert.equal(await journal.discard(input),'unknown');assert.equal(m.size,1);
 outcome='cancelled';assert.equal(await journal.discard(input),'cancelled');assert.equal(m.size,0);
 assert.deepEqual(calls,['operation.enqueue','operation.cancel','operation.cancel']);
});
