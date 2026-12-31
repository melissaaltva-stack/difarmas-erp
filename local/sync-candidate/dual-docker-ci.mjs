// Disposable hosted CI. Two real Supabase/PostgreSQL/Auth instances, no
// actual Testing URLs, Windows data, credentials, or deployment.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:https';
import {readFile,mkdir,mkdtemp,cp,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {generateKeyPairSync,randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createClient} from '@supabase/supabase-js';
import {prepareIsolatedRestoreTarget} from './restore-orchestrator.mjs';
import {assertLocalDockerEngine} from './restore-network.mjs';
import {prepareRestoreProfile,localChildEnv,publicKey} from '../local-lib.mjs';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,ADMIN,SELLER,q} from './restore-fixture.mjs';
import {planLocalIdentities} from './identity-plan.mjs';
import {restoreSnapshotPsqlInput} from './restore-input.mjs';
import {createSupabaseSyncGateway} from './gateway-supabase.mjs';
import {createSyncGateway,SyncGatewayError} from './gateway-core.mjs';
import {createGatewayClient} from './gateway-client.mjs';
import {createLocalWorkerAdapter,createLocalMutationGateway} from './local-worker-adapter.mjs';
import {ensureProviderStage,ensurePortalShadow} from './identity-provider.mjs';
import {createSyncWorker} from './sync-worker.mjs';
import {publicFingerprint} from './signed-frame.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REF,'refs/heads/candidate/farmi-bidirectional-sync-20261231');assert.ok(process.env.RUNNER_TEMP);
const browserMode=process.env.FARMI_SYNC_CI_ACTIVE_BROWSER==='true',primaryProject='farmi-testing-restore-isolated-v1',secondaryProject='farmi-sync-ci-replica-v1';
const root=process.cwd(),cloudProject=browserMode?secondaryProject:primaryProject,localProject=browserMode?primaryProject:secondaryProject,localNetwork='farmi-sync-ci-replica-loopback-v1',device='00000000-0000-4000-8000-000000000001',issuer='farmi-testing-sync';
const env=localChildEnv(),read=n=>readFile(new URL(n,import.meta.url),'utf8'),authOptions={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
function run(cmd,args,opts={}){
 const r=spawnSync(cmd,args,{env,encoding:'utf8',timeout:600000,maxBuffer:4*1024*1024,...opts});
 if(r.status!==0)throw Error('Disposable dual-profile command failed: '+cmd+' / '+String(r.stderr??'').split('\n').filter(x=>/SQLSTATE|ERROR: +[A-Z0-9]{5}/.test(x)).slice(-3).join(' ').slice(0,300));return r.stdout.trim();
}
function db(project,input){assert.ok([cloudProject,localProject].includes(project));return run('docker',['exec','-i','supabase_db_'+project,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-U','postgres','-d','postgres','-f','-'],{input,timeout:240000});}
const credential=()=> 'Fl!'+randomBytes(26).toString('base64url')+'9';
async function prepareSecond(cwd){
 const dir=await mkdtemp(join(process.env.RUNNER_TEMP,'farmi-sync-ci-replica-')),sup=join(dir,'supabase');await mkdir(sup);
 let config=await readFile(join(cwd,'supabase','config.toml'),'utf8');
 const changes=[[primaryProject,secondaryProject],...[15420,15421,15422,15423,15424].map(p=>['port = '+p,'port = '+(p+100)]),['site_url = "http://127.0.0.1:4181"','site_url = "http://127.0.0.1:4182"'],['additional_redirect_urls = ["http://127.0.0.1:4181"]','additional_redirect_urls = ["http://127.0.0.1:4182"]']];
 for(const [before,after] of changes){assert.equal(config.split(before).length,2);config=config.replace(before,after);}
 assert(!/1542[0-4]|farmi-testing-restore-isolated-v1/.test(config));
 await writeFile(join(sup,'config.toml'),config,{flag:'wx'});await cp(join(cwd,'supabase','migrations'),join(sup,'migrations'),{recursive:true,errorOnExist:true,force:false});
 return dir;
}
function verifySecondNetwork(){
 const [n]=JSON.parse(run('docker',['network','inspect',localNetwork]));assert.equal(n.Driver,'bridge');assert.equal(n.Options['com.docker.network.bridge.host_binding_ipv4'],'127.0.0.1');
 const names=Object.values(n.Containers).map(c=>c.Name);assert.ok(names.includes('supabase_db_'+secondaryProject)&&names.includes('supabase_kong_'+secondaryProject));
 const views=JSON.parse(run('docker',['inspect',...names]));
 for(const c of views){assert.ok(c.Name.endsWith('_'+secondaryProject));assert.deepEqual(Object.keys(c.NetworkSettings.Networks),[localNetwork]);assert.equal(c.State.Running,true);
  for(const binds of Object.values(c.NetworkSettings.Ports))for(const b of binds??[]){assert.ok(['127.0.0.1','::1'].includes(b.HostIp));assert.ok([15521,15522,15523,15524].includes(Number(b.HostPort)));}}
}
function clientInfo(cwd,port){
 const s=JSON.parse(run('supabase',['status','-o','json'],{cwd,timeout:60000})),url=new URL(s.API_URL??s.api_url);
 assert.equal(url.protocol,'http:');assert.ok(['127.0.0.1','localhost'].includes(url.hostname));assert.equal(url.port,String(port));assert.equal(url.pathname,'/');
 const api='http://127.0.0.1:'+port,key=publicKey(s.PUBLISHABLE_KEY??s.ANON_KEY??s.anon_key),secret=s.SECRET_KEY??s.SERVICE_ROLE_KEY??s.service_role_key;
 assert.ok(typeof secret==='string'&&secret.length>20);
 return {api,key,secret,admin:createClient(api,secret,authOptions)};
}
async function provision(info,identities){
 const sessions=new Map();
 for(const account of identities){const password=credential(),r=await info.admin.auth.admin.createUser({...account,password});assert.equal(r.error,null);assert.equal(r.data.user.id,account.id);
  const client=createClient(info.api,info.key,authOptions),login=await client.auth.signInWithPassword({email:account.email,password});assert.equal(login.error,null);sessions.set(account.id,{password,email:account.email,client,token:login.data.session.access_token});}
 return sessions;
}
async function rpc(info,name,args={}){
 const r=await info.admin.rpc(name,args);if(r.error)throw Object.assign(Error('Disposable RPC denied: '+name+' / '+r.error.code),{status:r.error.code==='42501'?403:['40001','55000','P0001','23505','22023'].includes(r.error.code)?409:503});return r.data;
}
async function waitApi(info){let code='unknown';for(let i=0;i<60;i++){try{
 const r=await info.admin.rpc('farmi_sync_cutover_pair_status_candidate',{p_admin:ADMIN,p_device:device,p_fingerprint:'0'.repeat(64)});
 if(!r.error&&typeof r.data==='boolean')return;code=r.error?.code??'invalid-response';
}catch{code='network';}await delay(500);}throw Error('Candidate cutover RPC schema not available: '+code);}
const fixture=await replaySchema();let cloudCwd,localCwd,server;
try{
 assertLocalDockerEngine();await seedIdentities(fixture);await seedOperations(fixture);
 if(browserMode){
  const b=await q(fixture,'SELECT public.farmi_shared_inventory_read() result');
  const p={id:98701001,code:'CI-PURCHASE-SKU',name:'Synthetic browser purchase product',stock:1,cost:10,retail:20,wholesale:15,taxEnabled:false,taxRate:0,priceIncludesTax:false};
  await q(fixture,'SELECT public.farmi_shared_inventory_commit($1,$2,$3::jsonb) result',[b.inventory_revision,b.personal_revision,JSON.stringify({products:[...b.state.products,p]})]);
  // Activate FEFO through the existing source validator. A one-lot purchase
  // otherwise only records traceability in cost history for an untracked SKU.
  const after=await q(fixture,'SELECT public.farmi_shared_inventory_read() result'),stamp=new Date().toISOString();
  const opening={id:randomUUID(),productId:p.id,lotCode:'CI-OPENING',expiry:'2099-12-31',receivedAt:stamp,supplier:'Synthetic opening',unitCost:10,quantityReceived:1,quantityRemaining:1,sourceReference:'APERTURA',opening:true};
  const ledger={id:randomUUID(),lotId:opening.id,productId:p.id,productName:p.name,lotCode:opening.lotCode,expiry:opening.expiry,type:'Apertura',quantity:1,stockBefore:0,stockAfter:1,unitCost:10,reference:'APERTURA',date:stamp};
  await q(fixture,'SELECT public.farmi_shared_inventory_commit($1,$2,$3::jsonb) result',[after.inventory_revision,after.personal_revision,JSON.stringify({inventoryLots:[...(after.state.inventoryLots??[]),opening],lotKardex:[...(after.state.lotKardex??[]),ledger],fefoProductIds:[...(after.state.fefoProductIds??[]),p.id]})]);
 }
 await fixture.exec(await read('./bootstrap-export.sql'));
 const envelope=await q(fixture,'SELECT sync_bootstrap_candidate.export_snapshot() result'),snapshot=JSON.parse(envelope.payloadText),identities=planLocalIdentities(JSON.parse(snapshot.accounts.rowsText));
 await prepareIsolatedRestoreTarget(root);const primaryCwd=prepareRestoreProfile(root),secondaryCwd=await prepareSecond(primaryCwd);
 cloudCwd=browserMode?secondaryCwd:primaryCwd;localCwd=browserMode?primaryCwd:secondaryCwd;
 run('docker',['network','create','--driver','bridge','--opt','com.docker.network.bridge.host_binding_ipv4=127.0.0.1',localNetwork]);
 run('supabase',['start','--network-id',localNetwork],{cwd:secondaryCwd});verifySecondNetwork();
 const c=clientInfo(cloudCwd,browserMode?15521:15421),l=clientInfo(localCwd,browserMode?15421:15521),cloudSessions=await provision(c,identities),localSessions=await provision(l,identities);
 assert.notEqual(cloudSessions.get(ADMIN).password,localSessions.get(ADMIN).password);
 const wrong=createClient(l.api,l.key,authOptions);assert.ok((await wrong.auth.signInWithPassword({email:cloudSessions.get(ADMIN).email,password:cloudSessions.get(ADMIN).password})).error);
 const install=await Promise.all(['bootstrap-restore-marker.sql','bootstrap-export.sql','bootstrap-restore.sql'].map(n=>read('./'+n)));
 const common=await Promise.all(['bootstrap-admin-api.sql','protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql','external-intake.sql','cutover.sql'].map(n=>read('./'+n)));
 // Bootstrap the disposable cloud fixture. The local target stays pristine,
 // with separately provisioned Auth accounts until the final frozen export.
 db(cloudProject,['BEGIN;',...install,'COMMIT;'].join('\n'));
 assert.equal(JSON.parse(db(cloudProject,restoreSnapshotPsqlInput(envelope.payloadText,envelope.checksum,ADMIN))).restored,true);
 for(const sql of common)db(cloudProject,sql);
 // A restored profile keeps its public settings disabled and its payment
 // timestamps local. Restore the synthetic SOURCE policy on cloud only.
 db(cloudProject,`WITH s AS (SELECT jsonb_populate_recordset(NULL::private.farmi_store_settings,(source_policy->'private.farmi_store_settings'->>'rowsText')::jsonb) r FROM farmi_restore_target_v1.source_policy WHERE singleton) UPDATE private.farmi_store_settings t SET enabled=(s.r).enabled,requests_enabled=(s.r).requests_enabled,wholesale_enabled=(s.r).wholesale_enabled,promotions_enabled=(s.r).promotions_enabled,customer_portal_enabled=(s.r).customer_portal_enabled FROM s WHERE t.singleton;
 WITH s AS (SELECT jsonb_populate_recordset(NULL::private.farmi_web_payment_methods,(source_policy->'private.farmi_web_payment_methods'->>'rowsText')::jsonb) r FROM farmi_restore_target_v1.source_policy WHERE singleton) UPDATE private.farmi_web_payment_methods t SET enabled=(s.r).enabled,updated_at=(s.r).updated_at,updated_by=(s.r).updated_by FROM s WHERE t.code=(s.r).code;`);
 db(cloudProject,"NOTIFY pgrst, 'reload schema';");
 await waitApi(c);
 const cloudKey=generateKeyPairSync('ed25519'),machine=generateKeyPairSync('ed25519'),cloudFingerprint=publicFingerprint(cloudKey.publicKey);
 // Production adapter is unchanged: only the optional browser CI fixture
 // reverses the test stacks, with an explicitly scoped real cloud API client.
 const gateway=browserMode?createSyncGateway({issuer,cloudPrivateKey:cloudKey.privateKey,
  verifyUser:async token=>{const r=await c.admin.auth.getUser(token);return r.error?null:{id:r.data.user.id}},
  rpc:async(name,args)=>{try{return await rpc(c,name,args)}catch(e){throw new SyncGatewayError(e.status??503)}},
  createIdentityStage:(id,plan,password)=>ensureProviderStage(c.admin.auth.admin,id,plan,password)
 }):createSupabaseSyncGateway({apiUrl:c.api,serviceKey:c.secret,cloudPrivateKey:cloudKey.privateKey,issuer});
 const cert=await readFile(process.env.FARMI_SYNC_CI_TLS_CERT),tlsKey=await readFile(process.env.FARMI_SYNC_CI_TLS_KEY);
 server=createServer({cert,key:tlsKey},async(req,res)=>{try{const chunks=[];let size=0;for await(const part of req){size+=part.length;if(size>2*1024*1024){res.writeHead(413);res.end();return;}chunks.push(part)}
  const answer=await gateway({method:req.method,authorization:req.headers.authorization,body:JSON.parse(Buffer.concat(chunks).toString('utf8'))});res.writeHead(answer.status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(answer.body));}catch{res.writeHead(400,{'Content-Type':'application/json'});res.end('{"error":"Invalid synthetic request"}')}});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 let linkAvailable=true;
 const origin='https://127.0.0.1:'+server.address().port,cloud=createGatewayClient({origin,issuer,device,devicePrivateKey:machine.privateKey,cloudPublicKey:cloudKey.publicKey,cloudFingerprint,fetchImpl:(url,options)=>{if(!linkAvailable)throw Error('Synthetic internet outage');return fetch(url,options)}});
 const cloudToken=cloudSessions.get(ADMIN).token,localToken=localSessions.get(ADMIN).token;
 assert.equal(await cloud.cutoverPairStatus(cloudToken),false);
 assert.equal((await cloud.pairDevice(ADMIN,cloudToken)).device,device);
 assert.equal(await cloud.cutoverPairStatus(cloudToken),true);
 const ticket=randomUUID();
 assert.ok((await cloudSessions.get(ADMIN).client.rpc('farmi_sync_bootstrap_export_candidate')).error,'Export must require the source freeze');
 const freeze=db(cloudProject,`SELECT set_config('request.jwt.claim.sub','${ADMIN}',false); SELECT sync_cutover_candidate.freeze_source('${ticket}','${ADMIN}','${device}','${cloudFingerprint}','${origin}');`);
 assert.equal(JSON.parse(freeze.split('\n').at(-1)).phase,'frozen');
 assert.throws(()=>db(cloudProject,'UPDATE private.farmi_shared_inventory SET state=state WHERE singleton;'),'Legacy source write must remain blocked');
 const finalExport=await cloudSessions.get(ADMIN).client.rpc('farmi_sync_bootstrap_export_candidate');
 assert.equal(finalExport.error,null,'Frozen cloud export failed');
 const finalEnvelope=finalExport.data.envelope;
 const manifest=await cloud.cutoverManifest(ADMIN,finalExport.data.exportId,cloudToken);
 assert.equal(manifest.checksum,finalEnvelope.checksum);
 db(localProject,['BEGIN;',...install,await read('./bootstrap-restore-hold.sql'),'COMMIT;'].join('\n'));
 assert.equal(JSON.parse(db(localProject,restoreSnapshotPsqlInput(finalEnvelope.payloadText,finalEnvelope.checksum,ADMIN))).restored,true);
 for(const sql of common)db(localProject,sql);
 db(localProject,"NOTIFY pgrst, 'reload schema';");
 await waitApi(l);
 assert.equal((await rpc(l,'farmi_sync_cutover_local_state_candidate')).phase,'held');
 const spki=machine.publicKey.export({format:'der',type:'spki'}).toString('hex');
 await assert.rejects(rpc(l,'farmi_sync_cutover_local_prepare_candidate',{p_manifest:{...manifest,checksum:'0'.repeat(64)},p_spki_hex:spki}));
 assert.deepEqual(await rpc(l,'farmi_sync_cutover_local_prepare_candidate',{p_manifest:manifest,p_spki_hex:spki}),manifest);
 assert.deepEqual(await rpc(l,'farmi_sync_cutover_local_prepare_candidate',{p_manifest:manifest,p_spki_hex:spki}),manifest);
 assert.equal(db(localProject,'SELECT farmi_restore_target_v1.snapshot_is_held();'),'t');
 assert.throws(()=>db(localProject,'UPDATE private.farmi_shared_inventory SET state=state WHERE singleton;'));
 const confirmation=await cloud.activateCutover(manifest,cloudToken);
 assert.deepEqual(await cloud.activateCutover(manifest,cloudToken),confirmation);
 assert.equal(db(localProject,'SELECT farmi_restore_target_v1.snapshot_is_held();'),'t');
 assert.deepEqual(await rpc(l,'farmi_sync_cutover_local_complete_candidate',{p_manifest:confirmation}),manifest);
 assert.equal(db(localProject,'SELECT farmi_restore_target_v1.snapshot_is_held();'),'f');
 assert.equal((await rpc(l,'farmi_sync_cutover_local_state_candidate')).phase,'active');
 assert.throws(()=>db(localProject,'UPDATE private.farmi_shared_inventory SET state=state WHERE singleton;'));
 console.log('Verified actual two-provider source freeze, exact final export, held restore and signed activation with repeatable confirmation.');
 const localPasswords=new Map(),passFor=id=>{if(!localPasswords.has(id))localPasswords.set(id,credential());return localPasswords.get(id);};
 const local=createLocalWorkerAdapter((name,args)=>rpc(l,name,args),(id,plan)=>ensureProviderStage(l.admin.auth.admin,id,plan,passFor(id),{allowFinalized:true}),(id,email)=>ensurePortalShadow(l.admin.auth.admin,id,email,passFor(id)));
 const worker=createSyncWorker({local,cloud,device,getGrant:p=>local.getGrant(p)});
 const localGateway=createLocalMutationGateway({device,cloudPublicKey:cloudKey.publicKey,cloudFingerprint,verifyUser:async token=>{const r=await l.admin.auth.getUser(token);return r.error?null:{id:r.data.user.id}},rpc:(name,args)=>rpc(l,name,args),online:{local,cloud,worker,getCloudAccessToken:async a=>a===ADMIN?cloudToken:null,cloudFingerprint,vault:{hasSession:async a=>a===ADMIN}}});
 const localRequest=body=>localGateway({method:'POST',authorization:'Bearer '+localToken,body});
 const readState=async session=>{const r=await session.client.rpc('farmi_shared_inventory_read');assert.equal(r.error,null);return r.data;};
 const customer=i=>({customer:{id:993000+i,name:'Dual real synthetic '+i,code:'DUAL-'+i,phone:'',active:true}});
 const browserCommand=async(i)=>{const s=await readState(localSessions.get(ADMIN));return localRequest({action:'operation.enqueue',operationId:randomUUID(),kind:'customer.create',payload:customer(i),revision:{inventory_revision:s.inventory_revision,personal_revision:s.personal_revision}})};
 const assertEqualDigest=()=>assert.equal(db(cloudProject,"SELECT sync_transport_candidate.state_digest('"+ADMIN+"');"),db(localProject,"SELECT sync_transport_candidate.state_digest('"+ADMIN+"');"));
 assertEqualDigest();
 assert.equal((await browserCommand(1)).status,200);assertEqualDigest();
 assert.equal((await localRequest({action:'offline.acquire',confirmation:true})).status,200);
 assert.equal((await browserCommand(2)).status,200);assert.equal((await local.pendingOffline(10)).length,1);
 assert.equal((await worker.runOnce()).confirmed,1);assertEqualDigest();
 assert.equal((await localRequest({action:'offline.return',confirmation:true})).status,200);
 assert.equal((await local.status()).authorityHolder,null);
 const id=randomUUID(),plan={email:'dual-seller@users.farmi.invalid',username:'dual-seller',name:'Dual synthetic seller',role:'Ventas',permissions:['ventas']},password=credential();
 assert.equal((await cloud.createIdentity(ADMIN,id,plan,password,cloudToken)).operationId,id);
 assert.equal((await worker.runOnce()).applied,1);assert.notEqual(localPasswords.get(id),password);
 const remoteAuth=createClient(c.api,c.key,authOptions),localAuth=createClient(l.api,l.key,authOptions);
 assert.equal((await remoteAuth.auth.signInWithPassword({email:plan.email,password})).error,null);
 assert.ok((await localAuth.auth.signInWithPassword({email:plan.email,password})).error);
 assert.equal((await localAuth.auth.signInWithPassword({email:plan.email,password:localPasswords.get(id)})).error,null);
 const localUser=await l.admin.auth.admin.getUserById(id);assert.equal(localUser.data.user.app_metadata.farmi_role,'Ventas');assert.equal(localUser.data.user.id,id);assertEqualDigest();
 const adminCloud=cloudSessions.get(ADMIN).client,pol=(await adminCloud.rpc('farmi_sync_store_policy_read_candidate')).data,s=await readState(cloudSessions.get(ADMIN));
 const publication=await gateway({method:'POST',authorization:'Bearer '+cloudToken,body:{action:'mirror.enqueue',operationId:randomUUID(),kind:'web.policy',payload:{mode:'flag',field:'customer_portal_enabled',enabled:true,expectedRevision:pol.revision,occurredAt:new Date().toISOString()},revision:{inventory_revision:s.inventory_revision,personal_revision:s.personal_revision}}});assert.equal(publication.status,200);
 assert.equal((await worker.runOnce()).applied,1);
 const portalId=randomUUID(),portalEmail='dual-portal@example.invalid',portalPassword=credential(),created=await c.admin.auth.admin.createUser({id:portalId,email:portalEmail,password:portalPassword,email_confirm:true});assert.equal(created.error,null);
 const portal=createClient(c.api,c.key,authOptions);assert.equal((await portal.auth.signInWithPassword({email:portalEmail,password:portalPassword})).error,null);
 assert.equal((await portal.rpc('farmi_portal_register',{p_name:'Dual synthetic portal',p_type:'Minorista',p_consent:true})).error,null);
 assert.equal((await worker.runOnce()).applied,1);
 const placeholder=await l.admin.auth.admin.getUserById(portalId);assert.equal(placeholder.error,null);assert.equal(placeholder.data.user.app_metadata.farmi_sync_portal_shadow,portalId);assert.equal(placeholder.data.user.app_metadata.farmi_role,undefined);
 assert.notEqual(localPasswords.get(portalId),portalPassword);assertEqualDigest();
 const portalLocal=createClient(l.api,l.key,authOptions);assert.equal((await portalLocal.auth.signInWithPassword({email:portalEmail,password:localPasswords.get(portalId)})).error,null);
 assert.ok((await portalLocal.rpc('farmi_shared_inventory_read')).error);assert.equal((await portalLocal.rpc('farmi_portal_available')).data,false);
 if(browserMode){const {testActiveBrowser}=await import('./active-browser-ci.mjs');await testActiveBrowser({localInfo:l,localSession:localSessions.get(ADMIN),cloudSession:cloudSessions.get(ADMIN),localGateway,local,worker,device,assertEqualDigest,setLinkAvailable:v=>{linkAvailable=v},remoteAddCustomer:async()=>{
  const before=await readState(cloudSessions.get(ADMIN));
  const r=await gateway({method:'POST',authorization:'Bearer '+cloudToken,body:{action:'mirror.enqueue',operationId:randomUUID(),kind:'customer.create',payload:customer(89),revision:{inventory_revision:before.inventory_revision,personal_revision:before.personal_revision}}});
  assert.equal(r.status,200);assert.equal((await worker.runOnce()).applied,1);return customer(89).customer.name;
 }});}
 console.log('Two real Docker Auth/PostgREST/PostgreSQL instances: online Local, exclusive offline and return, same ERP UUID with independent credentials, signed portal placeholder without ERP rights, exact semantic digest.');
}finally{
 if(server)await new Promise(r=>server.close(r));await fixture.close();
 for(const cwd of [localCwd,cloudCwd])if(cwd)try{run('supabase',['stop'],{cwd,timeout:120000});}catch{}
}
