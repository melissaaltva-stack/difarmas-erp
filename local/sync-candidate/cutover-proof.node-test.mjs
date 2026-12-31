import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {publicFingerprint} from './signed-frame.mjs';
import {signCutoverProof,verifyCutoverProof,validCutoverManifest} from './cutover-proof.mjs';
import {createSyncGateway} from './gateway-core.mjs';
import {createGatewayClient} from './gateway-client.mjs';
const cloud=generateKeyPairSync('ed25519'),deviceKey=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519'),device=randomUUID(),admin=randomUUID(),issuer='farmi-testing-sync',origin='https://testing.example.invalid';
const m={format:'farmi-sync-cutover-manifest-v1',ticket:randomUUID(),admin,device,deviceFingerprint:publicFingerprint(deviceKey.publicKey),cloudFingerprint:publicFingerprint(cloud.publicKey),cloudOrigin:origin,epoch:0,digest:'a'.repeat(64),exportId:randomUUID(),checksum:'b'.repeat(64),bytes:12000000};
const trust=(kind,key,extra={})=>({kind,issuer,device,cloudFingerprint:m.cloudFingerprint,deviceFingerprint:m.deviceFingerprint,cloudOrigin:origin,publicKey:key,...extra});
test('persistent cutover proofs are role, device, origin and full manifest bound',()=>{
 assert.equal(validCutoverManifest(m),true);
 const manifest=signCutoverProof('manifest',issuer,m,cloud.privateKey);
 assert.deepEqual(verifyCutoverProof(manifest,trust('manifest',cloud.publicKey)),m);
 assert.throws(()=>verifyCutoverProof({...manifest,manifest:{...m,checksum:'0'.repeat(64)}},trust('manifest',cloud.publicKey)));
 assert.throws(()=>verifyCutoverProof(manifest,trust('active',cloud.publicKey)));
 assert.throws(()=>verifyCutoverProof(manifest,trust('manifest',other.publicKey)));
 assert.throws(()=>verifyCutoverProof(manifest,trust('manifest',cloud.publicKey,{cloudOrigin:'https://other.example.invalid'})));
 assert.throws(()=>verifyCutoverProof(manifest,trust('manifest',cloud.publicKey,{expectedManifest:{...m,exportId:randomUUID()}})));
 assert.throws(()=>signCutoverProof('ready',issuer,m,cloud.privateKey));
 assert.throws(()=>signCutoverProof('manifest',issuer,{...m,extra:true},cloud.privateKey));
 const ready=signCutoverProof('ready',issuer,m,deviceKey.privateKey);assert.deepEqual(verifyCutoverProof(ready,trust('ready',deviceKey.publicKey)),m);
});
test('signed gateway handshake never accepts a different admin or malformed ready proof; exact confirmation is retryable',async()=>{
 let activationCalls=0,phase='frozen';
 const gateway=createSyncGateway({issuer,cloudPrivateKey:cloud.privateKey,verifyUser:async t=>t==='admin-token'?{id:admin}:t==='other-token'?{id:randomUUID()}:null,
  rpc:async (method,args)=>{
   if(method==='farmi_sync_service_device_candidate')return {device,revoked:false,fingerprint:m.deviceFingerprint,publicSpkiHex:deviceKey.publicKey.export({type:'spki',format:'der'}).toString('hex')};
   if(method==='farmi_sync_cutover_pair_status_candidate')return args.p_admin===admin&&args.p_device===device&&args.p_fingerprint===m.deviceFingerprint;
   if(method==='farmi_sync_cutover_manifest_candidate')return m;
   if(method==='farmi_sync_cutover_activate_candidate'){assert.deepEqual(args.p_manifest,m);assert.equal(args.p_admin,admin);activationCalls++;phase='active';return m;}
   throw Error('Unexpected route');
  }});
 const fetchImpl=async (url,opts)=>{
  assert.equal(url,origin+'/api/farmi-sync-candidate');
  const r=await gateway({method:opts.method,authorization:opts.headers.Authorization,body:JSON.parse(opts.body)});
  return new Response(JSON.stringify(r.body),{status:r.status,headers:{'content-type':'application/json'}});
 };
 const client=createGatewayClient({origin,issuer,device,devicePrivateKey:deviceKey.privateKey,cloudPublicKey:cloud.publicKey,cloudFingerprint:m.cloudFingerprint,fetchImpl});
 assert.equal(await client.cutoverPairStatus('admin-token'),true);
 assert.deepEqual(await client.cutoverManifest(admin,m.exportId,'admin-token'),m);
 await assert.rejects(client.cutoverManifest(admin,m.exportId,'other-token'));
 const ready=signCutoverProof('ready',issuer,m,deviceKey.privateKey);
 const bad=await gateway({method:'POST',authorization:'Bearer admin-token',body:{action:'cutover.activate',ready:{...ready,manifest:{...m,digest:'c'.repeat(64)}}}});assert.equal(bad.status,403);
 assert.equal(activationCalls,0);assert.equal(phase,'frozen');
 await assert.rejects(client.activateCutover(m,'other-token'));
 assert.equal(activationCalls,0);
 assert.deepEqual(await client.activateCutover(m,'admin-token'),m);assert.equal(phase,'active');
 assert.deepEqual(await client.activateCutover(m,'admin-token'),m);assert.equal(activationCalls,2);
});
