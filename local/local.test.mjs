import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertLocalApi,publicKey,localChildEnv,prepare,checkDockerEndpoint } from './local-lib.mjs';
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

test('pilot registry migration holds the lock until the trigger is installed', () => {
 const root = mkdtempSync(join(tmpdir(), 'farmi-registry-'));
 try {
  const file = 'supabase/migrations/20261201000400_global_invoice_registry.sql';
  const sql = readFileSync(file, 'utf8');
  mkdirSync(join(root,'local'));
  mkdirSync(join(root,'supabase','migrations'), {recursive:true});
  writeFileSync(join(root,file),sql);
  writeFileSync(join(root,'local','config.toml'),'project_id="farmi-local-pilot"');
  writeFileSync(join(root,'local','migration-plan.json'),JSON.stringify({version:2,files:[file]}));
  const dir = prepare(root);
  const generated = readFileSync(join(dir,'supabase','migrations','20261214000001_global_invoice_registry.sql'),'utf8');
  assert.match(generated,/^BEGIN;\s+[\s\S]*lock table public\.erp_state[\s\S]*create trigger farmi_enforce_invoice_registry[\s\S]*COMMIT;\s*$/i);
  assert.equal(readFileSync(join(root,file),'utf8'),sql);
  assert.equal(prepare(root),dir);
 } finally { rmSync(root, {recursive:true,force:true}); }
});

test('L01 upgrade requires exact generated files and never executes SQL or changes other files', () => {
 const root = mkdtempSync(join(tmpdir(), 'farmi-upgrade-'));
 try {
  const registry = 'supabase/migrations/20261201000400_global_invoice_registry.sql';
  const other = 'local/sql/initialize.sql';
  mkdirSync(join(root,'local','sql'),{recursive:true});
  mkdirSync(join(root,'supabase','migrations'), {recursive:true});
  const original = readFileSync(registry);
  writeFileSync(join(root,registry),original);
  writeFileSync(join(root,other),'select 1;');
  writeFileSync(join(root,'local','config.toml'),'project_id="farmi-local-pilot"');
  writeFileSync(join(root,'local','migration-plan.json'),JSON.stringify({version:2,files:[registry,other]}));
  const dir=prepare(root);
  const sql=join(dir,'supabase','migrations','20261214000001_global_invoice_registry.sql');
  const marker=join(dir,'manifest.json');
  const expected=readFileSync(marker,'utf8');
  const old=JSON.parse(expected);
  old.version=1;
  old.files[0].sha256=createHash('sha256').update(original).digest('hex');
  const v1=JSON.stringify(old,null,2)+'\n';
  writeFileSync(marker,v1);
  writeFileSync(sql,original);
  const preserve=join(dir,'keep.txt');
  writeFileSync(preserve,'keep');
  const upgrade=()=>prepare(root,{upgradeV1:true});
  assert.throws(()=>prepare(root),/upgrade-plan/);
  const env=join(dir,'.env');
  writeFileSync(env,'VITE_FARMI_TEST=true');
  assert.throws(upgrade,/enlazada/);
  rmSync(env);
  writeFileSync(sql,'altered');
  assert.throws(upgrade,/alteradas/);
  assert.equal(readFileSync(marker,'utf8'),v1);
  assert.equal(readFileSync(sql,'utf8'),'altered');
  writeFileSync(sql,original);
  assert.equal(upgrade(),dir);
  assert.equal(readFileSync(marker,'utf8'),expected);
  assert.match(readFileSync(sql,'utf8'),/^BEGIN;/);
  writeFileSync(marker,v1); // interrupted after replacing only the SQL copy
  assert.equal(upgrade(),dir);
  assert.equal(prepare(root),dir);
  assert.equal(readFileSync(preserve,'utf8'),'keep');
  assert.deepEqual(readFileSync(join(root,registry)),original);
 } finally { rmSync(root,{recursive:true,force:true}); }
});

test('only local Docker sockets and Windows named pipes', () => {
 for(const value of ['npipe:////./pipe/docker_engine','npipe:////./pipe/dockerDesktopLinuxEngine','unix:///var/run/docker.sock']){
  assert.doesNotThrow(()=>checkDockerEndpoint(value));
 }
 for(const value of [undefined,'','ssh://example.invalid','tcp://192.168.1.1:2376','npipe:////remote/pipe/docker_engine','unix://remote/path']){
  assert.throws(()=>checkDockerEndpoint(value));
 }
});
