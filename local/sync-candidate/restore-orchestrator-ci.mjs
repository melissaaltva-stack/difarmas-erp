// Actual end-to-end candidate test on a second fresh hosted Docker runner,
// with synthetic identity and history only. Never accepts real files.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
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
 await seedIdentities(source);await seedOperations(source);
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
const receipt={exportId:randomUUID(),checksum:envelope.checksum,bytes:Buffer.byteLength(envelope.payloadText),createdAt:new Date().toISOString()};
assert.ok(receipt.bytes>=35000000&&receipt.bytes<67108864,'Synthetic input is smaller than representative source');
const phrase='ci-only-'+randomBytes(20).toString('base64url');
const encrypted=await encryptBrowserBootstrap({exportId:receipt.exportId,envelope},receipt,phrase);
const file={format:'farmi-sync-transfer-file-v1',receipt,encrypted};
assert.equal((await prepareIsolatedRestoreTarget(root)).ready,true);
await assert.rejects(importTransferIntoFreshProfile({root,file,receipt,phrase,confirm:false}),/confirma/i);
const result=await importTransferIntoFreshProfile({root,file,receipt:{...receipt},phrase,confirm:true});
assert.equal(result.restored,true);assert.equal(result.snapshotReadOnly,true);assert.equal(result.syncActivated,false);assert.equal(result.counts.products,1769);assert.equal(result.credentials.length,2);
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
