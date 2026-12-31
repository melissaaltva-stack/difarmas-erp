// Disposable GitHub-hosted CI only. Uses synthetic identities, never a backup
// containing real records. Confirms actual GoTrue UUID provisioning contract.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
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
assert.ok(['127.0.0.1','localhost'].includes(url.hostname)&&url.port==='57521'&&url.protocol==='http:'&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash,'Non-local API rejected');
const api='http://127.0.0.1:57521',key=publicKey(info.PUBLISHABLE_KEY??info.ANON_KEY??info.anon_key),secret=info.SECRET_KEY??info.SERVICE_ROLE_KEY??info.service_role_key;
assert.ok(typeof secret==='string'&&secret.length>20,'Missing local admin credential');
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(api,secret,opts);
const list=await admin.auth.admin.listUsers();assert.equal(list.error,null);assert.equal(list.data.users.length,0,'Restore profile not pristine');
const rows=[
 {id:'11111111-1111-4111-8111-111111111111',email:'restore-ci-admin@users.farmi.invalid',username:'restore-ci-admin',name:'CI synthetic admin',role:'Administrador',active:true,permissions:[],posEditProduct:true,banned:false},
 {id:'22222222-2222-4222-8222-222222222222',email:'restore-ci-seller@users.farmi.invalid',username:'restore-ci-seller',name:'CI synthetic seller',role:'Ventas',active:true,permissions:['ventas'],posEditProduct:false,banned:false},
 {id:'33333333-3333-4333-8333-333333333333',email:'restore-ci-banned@users.farmi.invalid',username:'restore-ci-banned',name:'CI synthetic suspended',role:'Ventas',active:true,permissions:['ventas'],posEditProduct:false,banned:true}
];
for(const attributes of planLocalIdentities(rows)){
 const password='Fl!'+randomBytes(18).toString('base64url')+'9';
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
