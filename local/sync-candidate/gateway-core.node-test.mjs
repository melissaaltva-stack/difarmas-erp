import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {createSyncGateway} from './gateway-core.mjs';
import {answerPairingChallenge} from './device-pairing.mjs';
import {publicFingerprint,signFrame,verifyFrame} from './signed-frame.mjs';
const cloud=generateKeyPairSync('ed25519'),deviceKey=generateKeyPairSync('ed25519'),wrong=generateKeyPairSync('ed25519');
const actor='11111111-1111-4111-8111-111111111111',device='22222222-2222-4222-8222-222222222222',issuer='farmi-testing-sync',now=Date.parse('2026-12-31T20:00:00Z');
const spki=deviceKey.publicKey.export({format:'der',type:'spki'}).toString('hex'),fingerprint=publicFingerprint(deviceKey.publicKey);
function fixture(){
 const calls=[];
 const gateway=createSyncGateway({issuer,cloudPrivateKey:cloud.privateKey,clock:()=>now,verifyUser:async token=>token==='valid-session'?{id:actor}:null,
 rpc:async(name,args)=>{
  calls.push({name,args});
  if(name==='farmi_sync_service_begin_pairing_candidate')return args.p_challenge;
  if(name==='farmi_sync_service_finish_pairing_candidate')return fingerprint;
  if(name==='farmi_sync_service_device_candidate')return {device,publicSpkiHex:spki,fingerprint,revoked:false};
  if(name==='farmi_sync_service_grant_candidate')return {grantId:args.p_grant,actor:args.p_actor,device:args.p_device,epoch:args.p_epoch,allowedKinds:args.p_kinds,issuedAt:now,expiresAt:now+60000};
  if(name==='farmi_sync_service_receive_candidate')return {operationId:args.p_packet.operationId,device,epoch:1,sequence:1,packetHash:'1'.repeat(64),postDigest:args.p_packet.postDigest};
  throw Error('private error should never leak');
 }});
 return {gateway,calls};
}
const req=(action,body={},token='valid-session')=>({method:'POST',authorization:token?'Bearer '+token:undefined,body:{action,...body}});
test('gateway issues verified-admin pairing challenge, consumes signed response and signs persisted grant',async()=>{
 const {gateway,calls}=fixture();
 assert.equal((await gateway(req('pair.start',{device,publicSpkiHex:spki},null))).status,403);
 assert.equal(calls.length,0);
 const started=await gateway(req('pair.start',{device,publicSpkiHex:spki}));
 assert.equal(started.status,200);
 const challenge=started.body.challenge;
 assert.equal(calls[0].args.p_admin,actor);
 const answer=answerPairingChallenge(challenge,{issuer,admin:actor,device,cloudPublicKey:cloud.publicKey,cloudFingerprint:publicFingerprint(cloud.publicKey),now},deviceKey.privateKey);
 assert.equal((await gateway(req('pair.finish',{challenge,response:{...answer,signature:'A'.repeat(86)},publicSpkiHex:spki}))).status,403);
 assert.equal(calls.length,1);
 assert.equal((await gateway(req('pair.finish',{challenge,response:answer,publicSpkiHex:spki}))).body.fingerprint,fingerprint);
 const granted=await gateway(req('grant.create',{device,epoch:1,allowedKinds:['customer.create']}));
 assert.equal(granted.status,200);assert.equal(granted.body.grant.body.actor,actor);
});
test('signed operation and exact actor grant are verified before DB replay; receipt is signed',async()=>{
 const {gateway,calls}=fixture(),g=(await gateway(req('grant.create',{device,epoch:1,allowedKinds:['customer.create']}))).body.grant;
 const packet={operationId:randomUUID(),device,epoch:1,sequence:1,actor,kind:'customer.create',payload:{customer:{id:1}},preDigest:'2'.repeat(64),postDigest:'3'.repeat(64)};
 const ctx={issuer:device,audience:issuer,kind:'operation',direction:'local-to-cloud'};
 const accepted=await gateway(req('operation.receive',{frame:signFrame(packet,ctx,deviceKey.privateKey),grant:g},null));
 assert.equal(accepted.status,200);
 assert.equal(verifyFrame(accepted.body.receipt,{issuer,audience:device,kind:'receipt',direction:'local-to-cloud',publicKey:cloud.publicKey,fingerprint:publicFingerprint(cloud.publicKey)}).operationId,packet.operationId);
 const before=calls.filter(x=>x.name==='farmi_sync_service_receive_candidate').length;
 assert.equal((await gateway(req('operation.receive',{frame:signFrame(packet,ctx,wrong.privateKey),grant:g},null))).status,403);
 assert.equal((await gateway(req('operation.receive',{frame:signFrame({...packet,actor:device},ctx,deviceKey.privateKey),grant:g},null))).status,403);
 assert.equal(calls.filter(x=>x.name==='farmi_sync_service_receive_candidate').length,before);
 assert.equal((await gateway(req('operation.receive',{frame:signFrame(packet,ctx,deviceKey.privateKey),grant:g,extra:true},null))).status,400);
 assert.equal((await gateway({method:'GET',body:{action:'pair.start'}})).status,405);
});
test('cloud browser mutations require the snapshot revision and return atomic confirmed revisions',async()=>{
 const operationId=randomUUID(),revision={inventory_revision:randomUUID(),personal_revision:'2026-12-31T20:00:00.123456+00:00'},next={inventory_revision:randomUUID(),personal_revision:'2026-12-31T20:01:00+00:00'};let calls=0;
 const gateway=createSyncGateway({issuer,cloudPrivateKey:cloud.privateKey,verifyUser:async()=>({id:actor}),rpc:async(name,args)=>{
  assert.equal(name,'farmi_sync_service_enqueue_cloud_revision_candidate');assert.equal(args.p_inventory,revision.inventory_revision);assert.equal(args.p_personal,revision.personal_revision);calls++;
  return {...next,operation:{actor,device,operationId,epoch:0,sequence:1,kind:'customer.create',payload:args.p_payload,preDigest:'1'.repeat(64),postDigest:'2'.repeat(64),direction:'cloud-to-local'}};
 }});
 const command={operationId,kind:'customer.create',payload:{customer:{id:1}}};
 assert.equal((await gateway(req('mirror.enqueue',command))).status,400);assert.equal(calls,0);
 const result=await gateway(req('mirror.enqueue',{...command,revision}));assert.equal(result.status,200);
 assert.equal(result.body.inventory_revision,next.inventory_revision);assert.equal(result.body.personal_revision,next.personal_revision);
 assert.equal(calls,1);
});
test('cross-account command returns only the confirmed receipt belonging to the operation',async()=>{
 const operationId=randomUUID(),owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',revision={inventory_revision:randomUUID(),personal_revision:'2026-12-31T20:00:00+00:00'};
 const payload={mode:'collection',requestId:operationId,ownerId:owner,accountId:81,invoice:'FAC-SYN',amount:20,reference:'SYN-REF',occurredAt:'2026-12-31T20:00:00Z',ownerRevision:revision.personal_revision,cashRevision:null,supplier:null};
 let confirmation={requestId:operationId,ownerId:owner,accountId:81,invoice:'FAC-SYN',amount:20,reference:'SYN-REF',transactionId:123,paid:20,balance:80,recordedAt:'2026-12-31T20:00:00+00:00'};
 const gateway=createSyncGateway({issuer,cloudPrivateKey:cloud.privateKey,verifyUser:async()=>({id:actor}),rpc:async()=>({...revision,result:confirmation,operation:{actor,device,operationId,epoch:0,sequence:1,kind:'company.settlement',payload,preDigest:'1'.repeat(64),postDigest:'2'.repeat(64),direction:'cloud-to-local'}})});
 const input=req('mirror.enqueue',{operationId,kind:'company.settlement',payload,revision});
 const result=await gateway(input);assert.equal(result.status,200);assert.deepEqual(result.body.result,confirmation);
 confirmation={...confirmation,ownerId:actor};
 assert.notEqual((await gateway(input)).status,200);
});

test('email invitation sends once after durable reservation; a lost provider response remains unknown',async()=>{
 const targetId=randomUUID();let state=null,mailCalls=0;
 const gateway=createSyncGateway({issuer,cloudPrivateKey:cloud.privateKey,verifyUser:async token=>token==='valid-session'?{id:actor}:null,
  sendIdentityInvitation:async email=>{assert.equal(email,'fixture@example.invalid');mailCalls++;throw Error('lost provider response')},
  rpc:async(name,args)=>{
   assert.equal(args.p_actor,actor);assert.equal(args.p_target,targetId);
   if(name==='farmi_sync_service_begin_invitation_candidate'){
    if(state)return {status:state==='submitted'?'submitted':'unknown'};
    state='dispatching';return {status:'dispatch',email:'fixture@example.invalid'};
   }
   if(name==='farmi_sync_service_finish_invitation_candidate'){state=args.p_status;return true;}
   throw Error('Unexpected action');
  }});
 assert.equal((await gateway(req('identity.invite-mail',{targetId},null))).status,403);
 assert.equal(mailCalls,0);
 assert.deepEqual((await gateway(req('identity.invite-mail',{targetId}))).body,{targetId,status:'unknown'});
 assert.deepEqual((await gateway(req('identity.invite-mail',{targetId}))).body,{targetId,status:'unknown'});
 assert.equal(mailCalls,1);
});
