import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertLocalApi,publicKey,localChildEnv,prepare } from './local-lib.mjs';
test('only loopback and expected port',()=>{
 assert.equal(assertLocalApi('http://localhost:55421'),'http://127.0.0.1:55421');
 for(const url of ['https://example.supabase.co','http://192.168.1.1:55421','http://127.0.0.1:54321','http://user:pass@127.0.0.1:55421','http://127.0.0.1:55421/path'])assert.throws(()=>assertLocalApi(url));
});
test('public keys and sanitized environment',()=>{
 assert.equal(publicKey('sb_publishable_example'),'sb_publishable_example');
 assert.throws(()=>publicKey('sb_secret_example'));
 assert.throws(()=>publicKey('a.'+Buffer.from(JSON.stringify({role:'service_role'})).toString('base64url')+'.b'));
 assert.deepEqual(localChildEnv({PATH:'x',SUPABASE_ACCESS_TOKEN:'secret',VITE_SUPABASE_URL:'remote',PGHOST:'remote',DATABASE_URL:'remote'}),{PATH:'x'});
});
test('plan immutable and detects tampering',()=>{
 const root=mkdtempSync(join(tmpdir(),'farmi-local-'));
 try{
 mkdirSync(join(root,'local','sql'),{recursive:true});
 writeFileSync(join(root,'local','config.toml'),'project_id="farmi-local-pilot"');
 writeFileSync(join(root,'local','migration-plan.json'),JSON.stringify({version:1,files:['local/sql/initialize.sql']}));
 writeFileSync(join(root,'local','sql','initialize.sql'),'select 1;');
 const dir=prepare(root);assert.equal(prepare(root),dir);
 const migration=join(dir,'supabase','migrations',readdirSync(join(dir,'supabase','migrations'))[0]);
 assert.equal(readFileSync(migration,'utf8'),'select 1;');
 writeFileSync(migration,'select 2;');assert.throws(()=>prepare(root),/alteradas/);assert.equal(readFileSync(migration,'utf8'),'select 2;');
 }finally{rmSync(root,{recursive:true,force:true});}
});
