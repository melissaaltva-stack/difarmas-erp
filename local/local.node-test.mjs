import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertLocalApi,publicKey,localChildEnv,checkDockerEndpoint,prepare,LOCAL_API} from './local-lib.mjs';
test('only the independent loopback API is accepted',()=>{
 assert.equal(assertLocalApi('http://127.0.0.1:57421'),LOCAL_API);
 assert.equal(assertLocalApi('http://localhost:57421'),LOCAL_API);
 for(const url of ['https://euqvcpoicbyzdhemzlwu.supabase.co','http://127.0.0.1:55421','http://127.0.0.1:57421/cloud','http://192.168.1.2:57421'])assert.throws(()=>assertLocalApi(url));
 assert.throws(()=>publicKey('sb_secret_bad'));
 assert.equal(publicKey('sb_publishable_test'),'sb_publishable_test');
 assert.throws(()=>checkDockerEndpoint('tcp://remote:2375'));
 checkDockerEndpoint('npipe:////./pipe/dockerDesktopLinuxEngine');
 assert.deepEqual(localChildEnv({PATH:'ok',VITE_SUPABASE_URL:'remote',SUPABASE_ACCESS_TOKEN:'token',DATABASE_URL:'db',OPENAI_API_KEY:'x',RESEND_API_KEY:'x'}),{PATH:'ok'});
});
test('generate exact immutable plan and refuse altered files',()=>{
 const root=mkdtempSync(join(tmpdir(),'farmi-local-plan-'));
 try{
  mkdirSync(join(root,'local','sql'),{recursive:true});
  writeFileSync(join(root,'local','migration-plan.json'),JSON.stringify({version:1,files:['local/sql/example.sql']}));
  writeFileSync(join(root,'local','config.toml'),'project_id = "farmi-testing-local-completo-v1"\n[api]\nport = 57421\n');
  writeFileSync(join(root,'local','sql','example.sql'),'select 1;');
  const dir=prepare(root);assert.equal(dir,prepare(root));
  const files=join(dir,'supabase','migrations'),sql=join(files,readdirSync(files)[0]);
  assert.equal(readFileSync(sql,'utf8'),'select 1;');
  writeFileSync(sql,'select 2;');
  assert.throws(()=>prepare(root),/alterad/i);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('all seven standalone migration locks are enclosed in explicit transactions',()=>{
 const source=new URL('../',import.meta.url);
 const root=mkdtempSync(join(tmpdir(),'farmi-local-locks-'));
 try{
  const plan=JSON.parse(readFileSync(new URL('local/migration-plan.json',source),'utf8'));
  const locks=plan.files.filter(p=>/global_invoice_registry|inventory_movement_row_projection|sales_history_row_projection|purchase_and_cost_history_row_projections|financial_history_row_projection|accounting_history_row_projection|testing_history_optimization/.test(p));
  assert.equal(locks.length,7);
  mkdirSync(join(root,'local'),{recursive:true});
  writeFileSync(join(root,'local','migration-plan.json'),JSON.stringify({version:1,files:locks}));
  writeFileSync(join(root,'local','config.toml'),readFileSync(new URL('local/config.toml',source)));
  for(const p of locks){mkdirSync(join(root,p.split('/').slice(0,-1).join('/')),{recursive:true});writeFileSync(join(root,p),readFileSync(new URL(p,source)));}
  const migrations=join(prepare(root),'supabase','migrations');
  for(const filename of readdirSync(migrations)){
   const generated=readFileSync(join(migrations,filename),'utf8');
   assert.match(generated,/^BEGIN;\n/,filename);
   assert.match(generated,/\nCOMMIT;\n$/,filename);
  }
 }finally{rmSync(root,{recursive:true,force:true});}
});
