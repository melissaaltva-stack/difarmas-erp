// Actual end-to-end candidate test on a second fresh hosted Docker runner,
// with synthetic identity and history only. Never accepts real files.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {prepareIsolatedRestoreTarget,importTransferIntoFreshProfile} from './restore-orchestrator.mjs';
import {readAndEncryptBootstrap,encryptBrowserBootstrap} from './bootstrap-browser.mjs';
import {replaySchema} from './replay-schema.mjs';
import {seedIdentities,seedOperations,ADMIN,q} from './restore-fixture.mjs';
import {prepareRestoreProfile,localChildEnv,publicKey} from '../local-lib.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REF,'refs/heads/candidate/farmi-bidirectional-sync-20261231');
const root=process.cwd(),source=await replaySchema();
let envelope;
try{
 await seedIdentities(source);
 await source.query("insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3,$4)",['33333333-3333-4333-8333-333333333333','second-admin@example.invalid',{farmi_role:'Administrador',farmi_active:true,farmi_permissions:[],farmi_pos_edit_product:true},{username:'second-admin',full_name:'Second synthetic administrator'}]);
 await seedOperations(source);
 // Realistic complete source volume, distinct synthetic product identities
 // and incompressible images. Existing invoice and cash history remain.
 await source.exec(`WITH random_images AS (
 SELECT i, 'data:image/png;base64,' || string_agg(replace(encode(extensions.gen_random_bytes(768),'base64'),chr(10),''),'') AS img
 FROM generate_series(1,1768) i CROSS JOIN generate_series(1,10) j GROUP BY i
 ), catalog AS (
 SELECT jsonb_agg(jsonb_build_object('id',710000000+i,'code','CI-RESTORE-'||i,'name','Synthetic restore fixture '||i,'stock',1,'cost',10,'retail',20,'wholesale',15,'taxEnabled',false,'taxRate',0,'priceIncludesTax',false,'imageUrl',img) ORDER BY i) AS products FROM random_images
 )
 UPDATE private.farmi_shared_inventory s SET revision=gen_random_uuid(),updated_at=clock_timestamp(),state=jsonb_set(s.state,'{products}',private.farmi_pack_catalog_images((s.state->'products')||catalog.products)) FROM catalog WHERE s.singleton;`);
 await source.exec(await readFile(new URL('./bootstrap-export.sql',import.meta.url),'utf8'));
 envelope=await q(source,'select sync_bootstrap_candidate.export_snapshot() result');
}finally{await source.close()}
const receipt={exportId:randomUUID(),actorId:ADMIN,checksum:envelope.checksum,bytes:Buffer.byteLength(envelope.payloadText),createdAt:new Date().toISOString()};
assert.ok(receipt.bytes>=35000000&&receipt.bytes<67108864,'Synthetic input is smaller than representative source');
const phrase='ci-only-'+randomBytes(20).toString('base64url');
const encrypted=await encryptBrowserBootstrap({exportId:receipt.exportId,envelope},receipt,phrase);
const file={format:'farmi-sync-transfer-file-v1',receipt,encrypted};
assert.equal((await prepareIsolatedRestoreTarget(root)).ready,true);
await assert.rejects(importTransferIntoFreshProfile({root,file,receipt,phrase,confirm:false}),/confirma/i);
const result=await importTransferIntoFreshProfile({root,file,receipt:{...receipt},phrase,confirm:true});
assert.equal(result.restored,true);assert.equal(result.snapshotReadOnly,true);assert.equal(result.syncActivated,false);assert.equal(result.counts.products,1769);assert.equal(result.credentials.length,3);
const cwd=prepareRestoreProfile(root),env=localChildEnv();
const status=spawnSync('supabase',['status','-o','json'],{cwd,env,encoding:'utf8',timeout:60000});
assert.equal(status.status,0);
const info=JSON.parse(status.stdout),key=publicKey(info.PUBLISHABLE_KEY??info.ANON_KEY??info.anon_key);
const client=createClient('http://127.0.0.1:15421',key,{auth:{persistSession:false,autoRefreshToken:false}});
const admin=result.credentials.find(c=>c.id===ADMIN);
const login=await client.auth.signInWithPassword({email:'admin@example.invalid',password:admin.password});assert.equal(login.error,null);
const stock=await client.rpc('farmi_shared_inventory_read');assert.equal(stock.error,null);assert.equal(stock.data.state.products.length,1769);assert.equal(stock.data.state.products[0].stock,3);
const cash=await client.rpc('farmi_cash_shift_status',{p_company:false});assert.equal(cash.error,null);assert.equal(cash.data.history[0].expected,120.7);
const blocked=await client.rpc('farmi_open_cash_shift',{p_id:randomUUID(),p_opening:100});assert.equal(blocked.error?.code,'55000','Copied profile allowed a new cash turn');
const stillClosed=await client.rpc('farmi_cash_shift_status',{p_company:false});assert.equal(stillClosed.data.current,null);assert.equal(stillClosed.data.history.length,1);
const adminControl=createClient('http://127.0.0.1:15421',info.SECRET_KEY??info.SERVICE_ROLE_KEY??info.service_role_key,{auth:{persistSession:false,autoRefreshToken:false}});
const roleChange=await adminControl.auth.admin.updateUserById(ADMIN,{app_metadata:{farmi_role:'Ventas'}});assert.ok(roleChange.error,'Copied profile allowed permission divergence');
const nextPassword='Fl!'+randomBytes(18).toString('base64url')+'9';
const passwordChange=await adminControl.auth.admin.updateUserById(ADMIN,{password:nextPassword});assert.equal(passwordChange.error,null,'Local password change was incorrectly blocked');
const newLogin=await client.auth.signInWithPassword({email:'admin@example.invalid',password:nextPassword});assert.equal(newLogin.error,null);assert.equal(newLogin.data.user.app_metadata.farmi_role,'Administrador');
await assert.rejects(importTransferIntoFreshProfile({root,file,receipt,phrase,confirm:true}),/destino|perfil|registros/i);
await client.auth.signOut();
console.log('End-to-end separate profile: '+result.counts.products+' synthetic products, '+receipt.bytes+' payload bytes; encrypted file, receipt, identities, invoice, stock and cash restored; duplicate, new cash turn and role changes blocked; password change allowed. No real sync activated.');

// End-to-end UI: same Farmi application, separate read-only banner, exact
// inventory search against the restored profile, and no network to cloud.
const built=spawnSync(process.execPath,['local/sync-candidate/snapshot-preview.mjs','build'],{cwd:root,env,encoding:'utf8',timeout:240000,maxBuffer:24*1024*1024});
assert.equal(built.status,0,'Could not compile initial copy UI');
const web='http://127.0.0.1:4181',app=spawn(process.execPath,['local/sync-candidate/snapshot-preview.mjs','serve'],{cwd:root,env,detached:true,stdio:['ignore','inherit','inherit']});
let browser;
try{
 let ready=false;for(let i=0;i<90&&app.exitCode===null;i++){const r=await fetch(web,{signal:AbortSignal.timeout(1000)}).catch(()=>null);if(r?.ok){ready=true;break;}await delay(1000);}
 assert.ok(ready,'Read-only copy UI unavailable');
 browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1440,height:900}});
 const external=[],fatal=[];
 page.on('pageerror',e=>fatal.push(e.name));
 await page.route('**/*',route=>{const u=new URL(route.request().url());if([web,'http://127.0.0.1:15421'].includes(u.origin))return route.continue();external.push(u.origin);return route.abort();});
 await page.goto(web);
 await page.locator('#erp-email').fill('admin@example.invalid');await page.locator('#erp-password').fill(nextPassword);await page.locator('.auth-login-card [type=submit]').click();
 await page.getByText('Copia local · Solo lectura',{exact:true}).waitFor({timeout:60000});
 await page.getByText('COPIA INICIAL · SOLO LECTURA',{exact:true}).waitFor();
 const inventory=page.getByRole('button',{name:'Inventario',exact:true});if(await inventory.getAttribute('aria-expanded')!=='true')await inventory.click();
 await page.locator('#inventory-subnav').getByRole('button',{name:'Productos',exact:true}).click();
 await page.getByLabel('Buscar en inventario',{exact:true}).fill('Synthetic shift product');
 await page.getByText('Synthetic shift product',{exact:true}).first().waitFor({timeout:40000});
 assert.deepEqual(external,[]);assert.deepEqual(fatal,[]);
 console.log('Browser read-only copy: Farmi UI, restored product search, isolated API and no external connections.');
}finally{await browser?.close();if(app.pid&&app.exitCode===null)process.kill(-app.pid,'SIGTERM');}
