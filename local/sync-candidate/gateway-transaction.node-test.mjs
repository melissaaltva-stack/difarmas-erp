import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,claims,ADMIN,q} from './restore-fixture.mjs';
import {restoreToSyntheticTarget} from './bootstrap-restore-fixture.mjs';
import {issuePairingChallenge,answerPairingChallenge,verifyPairingResponse} from './device-pairing.mjs';
import {signRegisteredActorGrant,verifyActorGrantSignature} from './actor-grant.mjs';
import {signFrame,verifyFrame,publicFingerprint} from './signed-frame.mjs';
const read=n=>readFile(new URL(n,import.meta.url),'utf8');
const device='00000000-0000-4000-8000-000000000001',issuer='farmi-testing-sync';
const asService=async(db,fn,args)=>{
 await db.exec("SET ROLE service_role; SELECT set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); SELECT set_config('request.jwt.claim.sub','',false);");
 try{return await q(db,fn,args)}finally{await db.exec('RESET ROLE')}
};
test('verified pairing and signed offline operation cross the service transaction with revoked and forgery rollback',async()=>{
 const cloud=await replaySchema(),local=await replaySchema();
 try{
  await seedIdentities(cloud);await seedOperations(cloud);await cloud.exec(await read('./bootstrap-export.sql'));
  const source=await q(cloud,'SELECT sync_bootstrap_candidate.export_snapshot() result');
  await seedIdentities(local);await local.exec(await read('./bootstrap-export.sql'));await restoreToSyntheticTarget(local,source,source.checksum);
  for(const db of [cloud,local]){for(const f of ['protocol.sql','write-gate.sql','transport.sql'])await db.exec(await read('./'+f));await q(db,'SELECT sync_candidate.grant_offline($1,0) result',[device]);}
  await cloud.exec(await read('./device-registry.sql'));await cloud.exec(await read('./gateway-service.sql'));
  await cloud.exec("UPDATE sync_gate_candidate.control SET enabled=true WHERE singleton");
  await local.exec("UPDATE sync_gate_candidate.control SET enabled=true,node_kind='local' WHERE singleton");
  const server=generateKeyPairSync('ed25519'),client=generateKeyPairSync('ed25519'),now=Date.now();
  const pairing=issuePairingChallenge({issuer,admin:ADMIN,device,publicKey:client.publicKey},server.privateKey,now);
  const cid=pairing.challenge.body.challengeId;
  await asService(cloud,'SELECT public.farmi_sync_service_begin_pairing_candidate($1,$2,$3,$4,$5) result',[ADMIN,cid,device,pairing.publicSpki.toString('hex'),pairing.nonceHash.toString('hex')]);
  const trust={issuer,admin:ADMIN,device,cloudPublicKey:server.publicKey,cloudFingerprint:publicFingerprint(server.publicKey),now:now+1};
  const proof=verifyPairingResponse(pairing.challenge,answerPairingChallenge(pairing.challenge,trust,client.privateKey),trust,client.publicKey);
  const fingerprint=await asService(cloud,'SELECT public.farmi_sync_service_finish_pairing_candidate($1,$2,$3,$4) result',[proof.admin,proof.challengeId,proof.device,proof.nonce.toString('hex')]);
  assert.equal(fingerprint,publicFingerprint(client.publicKey));
  const identity=await asService(cloud,'SELECT public.farmi_sync_service_device_candidate($1) result',[device]);
  assert.equal(identity.fingerprint,fingerprint);
  const register=()=>asService(cloud,'SELECT public.farmi_sync_service_grant_candidate($1,$2,$3,1,$4) result',[ADMIN,randomUUID(),device,['customer.create']]);
  const initial=await register();
  await claims(local,ADMIN);
  const packet=await q(local,'SELECT sync_transport_candidate.enqueue($1,1,$2,$3,$4::jsonb) result',[device,randomUUID(),'customer.create',JSON.stringify({customer:{id:8872001,code:'SYNC-GATEWAY',name:'Synthetic gateway customer',active:true,phone:''}})]);
  const frameCtx={issuer:device,audience:issuer,kind:'operation',direction:'local-to-cloud'};
  const signed=signFrame(packet,frameCtx,client.privateKey);
  const verified=verifyFrame(signed,{...frameCtx,publicKey:client.publicKey,fingerprint});
  const receive=body=>asService(cloud,'SELECT public.farmi_sync_service_receive_candidate($1::jsonb,$2::jsonb,$3) result',[JSON.stringify(verified),JSON.stringify(body),fingerprint]);
  const grant=signRegisteredActorGrant(initial,server.privateKey),grantTrust={publicKey:server.publicKey,fingerprint:publicFingerprint(server.publicKey),now:Date.now(),expectedDevice:device,expectedEpoch:1};
  assert.deepEqual(verifyActorGrantSignature(verified,grant,grantTrust),initial);
  await claims(cloud,ADMIN);await q(cloud,'SELECT sync_identity_candidate.revoke_actor_grant($1) result',[initial.grantId]);
  await assert.rejects(receive(initial),/revoked/i);
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM sync_transport_candidate.inbox'),0);
  const fresh=await register(),verifiedGrant=verifyActorGrantSignature(verified,signRegisteredActorGrant(fresh,server.privateKey),{...grantTrust,now:Date.now()});
  await assert.rejects(receive({...verifiedGrant,expiresAt:verifiedGrant.expiresAt+1}),/grant body/i);
  await assert.rejects(asService(cloud,'SELECT public.farmi_sync_service_receive_candidate($1::jsonb,$2::jsonb,$3) result',[JSON.stringify(verified),JSON.stringify(verifiedGrant),'0'.repeat(64)]),/fingerprint/i);
  const receipt=await receive(verifiedGrant);assert.deepEqual(await receive(verifiedGrant),receipt);
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM sync_transport_candidate.inbox'),1);
  assert.equal(await q(cloud,'SELECT count(*)::int result FROM sync_gate_candidate.replay_context'),0);
  assert.equal(await q(cloud,'SELECT auth.uid() result'),null);
  await claims(cloud,ADMIN);const state=await q(cloud,'SELECT public.farmi_shared_inventory_read() result');
  assert.equal(state.state.customers[0].name,'Synthetic gateway customer');
  for(const role of ['anon','authenticated'])assert.equal(await q(cloud,"SELECT has_function_privilege($1,'public.farmi_sync_service_receive_candidate(jsonb,jsonb,text)','EXECUTE') result",[role]),false);
  assert.equal(await q(cloud,"SELECT has_schema_privilege('service_role','sync_transport_candidate','USAGE') result"),false);
 }finally{await cloud.close();await local.close()}
});
