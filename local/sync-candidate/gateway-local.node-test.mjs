import test from 'node:test';import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {publicFingerprint} from './signed-frame.mjs';
import {signRegisteredActorGrant} from './actor-grant.mjs';
import * as module from './local-worker-adapter.mjs';
const device='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',actor='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',op='cccccccc-cccc-4ccc-8ccc-cccccccccccc',grantId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const now=Date.now(),keys=generateKeyPairSync('ed25519');
const grant=signRegisteredActorGrant({grantId,actor,device,epoch:1,allowedKinds:['customer.create'],issuedAt:now-1000,expiresAt:now+30000},keys.privateKey);
const revision={inventory_revision:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',personal_revision:'2026-12-31T20:00:00+00:00'};
const nextRevision={inventory_revision:'ffffffff-ffff-4fff-8fff-ffffffffffff',personal_revision:'2026-12-31T20:01:00+00:00'};
const body={action:'operation.enqueue',operationId:op,kind:'customer.create',payload:{customer:{id:1,name:'Synthetic'}},revision};
test('local mutation derives actor from local JWT, verifies stored grant, and rejects cloud authority or spoofed actor',async()=>{
 let holder=device,calls=0,storedGrant=grant;
 assert.equal(typeof module.createLocalMutationGateway,'function');
 const handle=module.createLocalMutationGateway({device,cloudPublicKey:keys.publicKey,cloudFingerprint:publicFingerprint(keys.publicKey),clock:()=>now,verifyUser:async token=>token==='local-session'?{id:actor}:null,rpc:async(name,args)=>{
  if(name==='farmi_sync_local_status_candidate')return {device,epoch:1,authorityHolder:holder,sealed:null};
  if(name==='farmi_sync_local_grant_candidate'){assert.equal(args.p_actor,actor);return storedGrant;}
  if(name==='farmi_sync_local_enqueue_revision_candidate'){calls++;assert.equal(args.p_actor,actor);assert.deepEqual(args.p_grant,grant.body);assert.equal(args.p_inventory,revision.inventory_revision);assert.equal(args.p_personal,revision.personal_revision);return {...nextRevision,operation:{device,epoch:1,sequence:1,actor,operationId:op,kind:body.kind,payload:body.payload}};}
  assert.fail('Unexpected RPC');
 }});
 const send=(b=body,token='local-session')=>handle({method:'POST',authorization:'Bearer '+token,body:b});
 assert.equal((await send(body,'foreign-session')).status,403);
 assert.equal((await send({...body,actor:'spoofed'})).status,400);
 assert.equal((await send({...body,revision:undefined})).status,400);
 holder=null;assert.equal((await send()).status,409);assert.equal(calls,0);
 holder=device;storedGrant={...grant,signature:'A'.repeat(86)};assert.equal((await send()).status,403);
 storedGrant=grant;const result=await send();assert.equal(result.status,200);assert.deepEqual(result.body,{operationId:op,epoch:1,sequence:1,...nextRevision});assert.equal(calls,1);
});
test('cloud login bridge requires a verified local session and never returns tokens',async()=>{
 let verified=0,bound=false,disconnected=false;
 const handle=module.createLocalMutationGateway({device,cloudPublicKey:keys.publicKey,cloudFingerprint:publicFingerprint(keys.publicKey),verifyUser:async token=>token==='local-session'?{id:actor}:null,rpc:async()=>({device,epoch:1,authorityHolder:null,sealed:null}),online:{
  getCloudAccessToken:async a=>{assert.equal(a,actor);return bound?'private-access-token':null},
  vault:{authenticate:async(a,email,password)=>{assert.equal(a,actor);assert.equal(email,'synthetic@invalid.test');assert.equal(password,'temporary-password');verified++;bound=true;return true},disconnect:async a=>{assert.equal(a,actor);bound=false;disconnected=true;return true}}
 }});
 const login={action:'online.authenticate',email:'synthetic@invalid.test',password:'temporary-password'};
 const send=(b,token='local-session')=>handle({method:'POST',authorization:'Bearer '+token,body:b});
 assert.equal((await send(login,'forged')).status,403);assert.equal(verified,0);
 assert.equal((await send({...login,actor:device})).status,400);assert.equal(verified,0);
 assert.deepEqual((await send({action:'online.status'})).body,{configured:true,connected:false,authority:'cloud'});
 const result=await send(login);assert.equal(result.status,200);assert.deepEqual(result.body,{connected:true});assert.equal(verified,1);
 assert.deepEqual((await send({action:'online.status'})).body,{configured:true,connected:true,authority:'cloud'});
 assert.deepEqual((await send({action:'online.disconnect'})).body,{connected:false});assert.equal(disconnected,true);
});
test('local sync health exposes only queue counts and worker status after verified identity',async()=>{
 const handle=module.createLocalMutationGateway({device,cloudPublicKey:keys.publicKey,cloudFingerprint:publicFingerprint(keys.publicKey),verifyUser:async token=>token==='local-session'?{id:actor}:null,rpc:async(name,args)=>{assert.equal(name,'farmi_sync_local_queue_health_candidate');assert.equal(args.p_actor,actor);return {pendingWrites:2,pendingAcks:1,handoffPending:false}}});
 const request={method:'POST',authorization:'Bearer local-session',body:{action:'sync.health'}};
 assert.equal((await handle({...request,authorization:'Bearer fake'})).status,403);
 const result=await handle(request,null,{state:'retrying',lastChecked:'2026-12-31T20:00:00.000Z'});
 assert.deepEqual(result,{status:200,body:{pendingWrites:2,pendingAcks:1,handoffPending:false,workerState:'retrying',lastChecked:'2026-12-31T20:00:00.000Z'}});
});
test('local password reset uses the local provider only, never a sync command, and requires a live admin',async()=>{
 const target='22222222-2222-4222-8222-222222222222',calls=[],password='synthetic-local-password';
 const handle=module.createLocalMutationGateway({device,cloudPublicKey:keys.publicKey,cloudFingerprint:publicFingerprint(keys.publicKey),verifyUser:async token=>token==='local-session'?{id:actor}:null,rpc:async(name,args)=>{
  assert(!JSON.stringify(args).includes(password));calls.push(name);
  if(name==='farmi_sync_local_status_candidate')return {device,epoch:1,authorityHolder:device,sealed:null};
  if(name==='farmi_sync_local_password_authorize_candidate'){assert.deepEqual(args,{p_actor:actor,p_target:target});return true;}
  throw Error('unexpected RPC');
 },resetLocalPassword:async(id,secret)=>{assert.equal(id,target);assert.equal(secret,password);calls.push('provider');return true;}});
 const request={method:'POST',authorization:'Bearer local-session',body:{action:'identity.local-password',targetId:target,password}};
 assert.equal((await handle({...request,authorization:'Bearer wrong'})).status,403);assert.equal(calls.length,0);
 const result=await handle(request);
 assert.deepEqual(result,{status:200,body:{message:'Contraseña local actualizada.'}});
 assert.deepEqual(calls,['farmi_sync_local_status_candidate','farmi_sync_local_password_authorize_candidate','provider']);
});
