// Disposable GitHub-hosted CI only. Uses synthetic identities, never a backup
// containing real records. Confirms actual GoTrue UUID provisioning contract.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {replaySchema} from './replay-schema.mjs';
import {seedOperations,claims,ADMIN,q} from './restore-fixture.mjs';
import {verifyBootstrapEnvelope,inspectRestoreReadiness,withVerifiedRestore} from './bootstrap-verify.mjs';
import {readAndEncryptBootstrap,encryptBrowserBootstrap} from './bootstrap-browser.mjs';
import {restoreSnapshotPsqlInput} from './restore-input.mjs';
import {createClient} from '@supabase/supabase-js';
import {prepareRestoreProfile,localChildEnv,publicKey} from '../local-lib.mjs';
import {planLocalIdentities} from './identity-plan.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REF,'refs/heads/candidate/farmi-bidirectional-sync-20261231');
const cwd=prepareRestoreProfile(process.cwd()),env=localChildEnv();
const status=spawnSync('supabase',['status','-o','json'],{cwd,env,encoding:'utf8',timeout:60000});
assert.equal(status.status,0,'Restore profile API unavailable');
const info=JSON.parse(status.stdout),url=new URL(info.API_URL??info.api_url);
assert.ok(['127.0.0.1','localhost'].includes(url.hostname)&&url.port==='15421'&&url.protocol==='http:'&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash,'Non-local API rejected');
const api='http://127.0.0.1:15421',key=publicKey(info.PUBLISHABLE_KEY??info.ANON_KEY??info.anon_key),secret=info.SECRET_KEY??info.SERVICE_ROLE_KEY??info.service_role_key;
assert.ok(typeof secret==='string'&&secret.length>20,'Missing local admin credential');
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(api,secret,opts);
const list=await admin.auth.admin.listUsers();assert.equal(list.error,null);assert.equal(list.data.users.length,0,'Restore profile not pristine');
const rows=[
 {id:'11111111-1111-4111-8111-111111111111',email:'restore-ci-admin@users.farmi.invalid',username:'restore-ci-admin',name:'CI synthetic admin',role:'Administrador',active:true,permissions:[],posEditProduct:true,banned:false},
 {id:'22222222-2222-4222-8222-222222222222',email:'restore-ci-seller@users.farmi.invalid',username:'restore-ci-seller',name:'CI synthetic seller',role:'Ventas',active:true,permissions:['ventas'],posEditProduct:false,banned:false},
 {id:'33333333-3333-4333-8333-333333333333',email:'restore-ci-banned@users.farmi.invalid',username:'restore-ci-banned',name:'CI synthetic suspended',role:'Ventas',active:true,permissions:['ventas'],posEditProduct:false,banned:true}
];
const passwords=new Map();
for(const attributes of planLocalIdentities(rows)){
 const password='Fl!'+randomBytes(18).toString('base64url')+'9';passwords.set(attributes.id,password);
 const result=await admin.auth.admin.createUser({...attributes,password});
 assert.equal(result.error,null,'Local Auth createUser failed: '+(result.error?.code??''));
 assert.equal(result.data.user.id,attributes.id,'Pinned Auth implementation did not preserve source UUID');
 const client=createClient(api,key,opts);
 const login=await client.auth.signInWithPassword({email:attributes.email,password});
 assert.equal(login.error,null,'Local credential login failed');
 assert.equal(login.data.user.id,attributes.id);
 assert.equal(login.data.user.app_metadata.farmi_role,attributes.app_metadata.farmi_role);
 assert.equal(login.data.user.app_metadata.farmi_active,attributes.app_metadata.farmi_active);
 const access=await client.rpc('farmi_shared_inventory_read');
 if(attributes.app_metadata.farmi_active)assert.equal(access.error,null,'Authorized ERP read failed');
 else assert.ok(access.error,'Suspended user obtained ERP access');
 await client.auth.signOut();
}
assert.ok((await createClient(api,key,opts).rpc('farmi_shared_inventory_read')).error,'Anonymous ERP read accepted');
console.log('Restore stack migrated, preserved synthetic identity UUIDs, local credentials and roles; suspended/anonymous ERP access denied.');

// Real PostgreSQL restore test; source is synthetic and the Docker target is
// the exact fresh, isolated profile. Do not allow arbitrary DSNs or containers.
const container='supabase_db_farmi-testing-restore-isolated-v1';
const infoDocker=spawnSync('docker',['inspect',container],{env,encoding:'utf8',timeout:30000});
assert.equal(infoDocker.status,0,'Dedicated database container missing');
const inspected=JSON.parse(infoDocker.stdout);
assert.equal(inspected.length,1);assert.equal(inspected[0].Name,'/'+container);
assert.ok(inspected[0].NetworkSettings.Ports['5432/tcp'].some(p=>p.HostPort==='15422'),'Wrong database port');
const source=await replaySchema();
let envelope;
try{
 for(const a of rows){
  const meta={farmi_role:a.role,farmi_active:a.active,farmi_permissions:a.permissions,farmi_pos_edit_product:a.posEditProduct};
  await source.query('insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,banned_until) values($1,$2,$3,$4,$5) on conflict(id) do update set email=excluded.email,raw_app_meta_data=excluded.raw_app_meta_data,raw_user_meta_data=excluded.raw_user_meta_data,banned_until=excluded.banned_until',[a.id,a.email,meta,{username:a.username,full_name:a.name},a.banned?'2099-01-01T00:00:00Z':null]);
 }
 await claims(source,ADMIN);await seedOperations(source);
 await source.exec(await readFile(new URL('./bootstrap-export.sql',import.meta.url),'utf8'));
 envelope=await q(source,'select sync_bootstrap_candidate.export_snapshot() result');
 assert.equal(verifyBootstrapEnvelope(envelope,envelope.checksum).reviewRequired,false);
}finally{await source.close()}
const readSql=n=>readFile(new URL(n,import.meta.url),'utf8');
const db=(sql,expectedError)=> {
 const r=spawnSync('docker',['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-f','-'],{input:sql,env,encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 if(expectedError){assert.notEqual(r.status,0,'Rejected restore unexpectedly succeeded');assert.match(r.stderr,expectedError);return ''}
 assert.equal(r.status,0,'Synthetic restore SQL failed: '+r.stderr.split('\n').filter(x=>x.includes('ERROR')).slice(0,1).join(''));
 return r.stdout.trim();
};
db(await readSql('./bootstrap-export.sql'));
db(await readSql('./bootstrap-restore.sql'),/restore profile/i);
db(await readSql('./bootstrap-restore-marker.sql'));
db(await readSql('./bootstrap-restore.sql'));
const restore=(body,digest,expectedError)=>db(restoreSnapshotPsqlInput(body,digest,ADMIN),expectedError);
const invalid=JSON.parse(envelope.payloadText);invalid.derived['private.farmi_sale_history_rows'].sha256='0'.repeat(64);
const wrong=JSON.stringify(invalid);restore(wrong,createHash('sha256').update(wrong).digest('hex'),/restore refused/i);
assert.equal(db('SELECT count(*) FROM public.erp_state;'),'0');
const receipt={exportId:'b1111111-1111-4111-8111-111111111111',actorId:ADMIN,checksum:envelope.checksum,bytes:Buffer.byteLength(envelope.payloadText),createdAt:new Date().toISOString()};
const sourcePhrase='synthetic-import-'+randomBytes(18).toString('base64url');
const encrypted=await encryptBrowserBootstrap({exportId:receipt.exportId,envelope},receipt,sourcePhrase);
const file={format:'farmi-sync-transfer-file-v1',receipt,encrypted};
const restored=await withVerifiedRestore(file,sourcePhrase,{...receipt},checked=>JSON.parse(restore(checked.envelope.payloadText,checked.envelope.checksum)));
assert.equal(restored.restored,true);
restore(envelope.payloadText,envelope.checksum,/restore refused/i);
for(const attributes of planLocalIdentities(rows)){
 const client=createClient(api,key,opts);
 const login=await client.auth.signInWithPassword({email:attributes.email,password:passwords.get(attributes.id)});
 assert.equal(login.error,null,'Local password was changed by restore');
 if(attributes.app_metadata.farmi_active){
  const stock=await client.rpc('farmi_shared_inventory_read');assert.equal(stock.error,null);assert.equal(stock.data.state.products[0].stock,3);
  const cash=await client.rpc('farmi_cash_shift_status',{p_company:false});
  if(attributes.id===ADMIN){
   assert.equal(cash.error,null);assert.equal(cash.data.history[0].expected,120.7);
   assert.equal(cash.data.history[0].difference,0);
  }
 }else assert.ok((await client.rpc('farmi_shared_inventory_read')).error,'Suspended account gained ERP access');
 await client.auth.signOut();
}
console.log('Real PostgreSQL restored synthetic inventory, invoice and cash ledger; verified rollback, duplicate restore denial and unchanged local login.');


// Transport capacity test after all restore assertions, on the same disposable
// GitHub-hosted target. Generate noncompressible synthetic image payloads:
// 1,769 products and roughly 37 MB expanded catalogue + original image assets.
// No customer records or credentials are read from any hosted environment.
db(`SET request.jwt.claims = '{"sub":"${ADMIN}"}';
WITH random_images AS (
 SELECT i, 'data:image/png;base64,' || string_agg(replace(encode(extensions.gen_random_bytes(768),'base64'),chr(10),''),'') AS img
 FROM generate_series(1,1768) i CROSS JOIN generate_series(1,10) j GROUP BY i
), catalog AS (
 SELECT jsonb_agg(jsonb_build_object('id',700000000+i,'code','CI-SIZE-'||i,'name','Synthetic image fixture '||i,'stock',1,'cost',10,'retail',20,'wholesale',15,'taxEnabled',false,'taxRate',0,'priceIncludesTax',false,'imageUrl',img) ORDER BY i) AS products FROM random_images
)
UPDATE private.farmi_shared_inventory s SET revision=gen_random_uuid(),updated_at=clock_timestamp(),state=jsonb_set(s.state,'{products}',private.farmi_pack_catalog_images((s.state->'products')||catalog.products)) FROM catalog WHERE s.singleton;`);
assert.equal(db("SELECT jsonb_array_length(state->'products') FROM private.farmi_shared_inventory WHERE singleton;"),'1769');
assert.ok(Number(db('SELECT count(*) FROM private.farmi_catalog_image_assets;'))>=1769,'Synthetic image assets missing');
db(await readSql('./bootstrap-admin-api.sql'));
const sourceAdmin=planLocalIdentities(rows).find(a=>a.id===ADMIN);
const sourceClient=createClient(api,key,opts);
const sourceLogin=await sourceClient.auth.signInWithPassword({email:sourceAdmin.email,password:passwords.get(ADMIN)});
assert.equal(sourceLogin.error,null);
const syntheticPhrase='CI-only-'+randomBytes(18).toString('base64url');
const started=Date.now();
const transfer=await readAndEncryptBootstrap(sourceClient,ADMIN,syntheticPhrase);
assert.ok(transfer.receipt.bytes>=35000000&&transfer.receipt.bytes<67108864,'Fixture not representative of the expected payload size');
const assessment=await inspectRestoreReadiness(transfer,syntheticPhrase,{...transfer.receipt});
assert.equal(assessment.readyForIsolatedRestore,true);
assert.equal(assessment.verified,true);
assert.equal(assessment.reviewRequired,false);
assert.equal(assessment.counts.products,1769);
assert.equal(assessment.counts.invoices,1);
assert.ok(!JSON.stringify(transfer).includes('Synthetic image fixture'),'Plaintext business records leaked');
await sourceClient.auth.signOut();
console.log('Real authenticated API and encrypted custody: '+assessment.counts.products+' synthetic products, '+transfer.receipt.bytes+' payload bytes, '+(Date.now()-started)+' ms; offline verification passed.');
