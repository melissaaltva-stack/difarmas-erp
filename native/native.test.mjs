import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,mkdirSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanEnv,verifyIdentity,readSchema,OWNER,PORT,HOST,serverIdentitySql,postgresStartStdio } from './native-lib.mjs';
test('native identity rejects other servers and data directories',()=>{
 const path=resolve('native-test-data');
 const good={user:OWNER,port:PORT,host:HOST,listen:HOST,version:170012,data:path};
 assert.doesNotThrow(()=>verifyIdentity(good,path));
 for(const bad of [{port:5432},{host:'192.168.1.1'},{listen:'*'},{data:resolve('other')},{user:'postgres'},{version:180000}])assert.throws(()=>verifyIdentity({...good,...bad},path));
});
test('strip cloud and libpq environment',()=>{
 const out=cleanEnv({PATH:'x',PGHOST:'remote',PGPASSWORD:'secret',SUPABASE_ACCESS_TOKEN:'secret',VITE_SUPABASE_URL:'remote',DATABASE_URL:'remote',VERCEL:'1'});
 assert.deepEqual(out,{PATH:'x',LC_ALL:'C',LANG:'C'});
});
test('schema plan is stable and has no seeded native users',()=>{
 const root=fileURLToPath(new URL('../',import.meta.url));
 const a=readSchema(root),b=readSchema(root);
 assert.equal(a.count,44);assert.equal(a.hash,b.hash);assert.match(a.hash,/^[a-f0-9]{64}$/);
 assert.ok(!a.sql.includes('admin@example.invalid'));assert.ok(!a.sql.includes('sales@example.invalid'));
 assert.match(a.sql,/create table farmi_native\.installation/);
});

test('daemon launch does not capture inheritable pipe handles; identity uses host-only inet',()=>{
 assert.deepEqual(postgresStartStdio(),['ignore','ignore','ignore']);
 assert.match(serverIdentitySql,/host\(inet_server_addr\(\)\)/);
 assert.doesNotMatch(serverIdentitySql,/inet_server_addr\(\)::text/);
});

test('synthetic diagnostics retain checkpoint and SQL error but omit raw statements and detail',async()=>{
 const {syntheticSmokeDiagnostics}=await import('./native-lib.mjs');
 const out=syntheticSmokeDiagnostics([
  'psql:<stdin>:44: NOTICE:  00000: FARMI_LOT_PHASE: commit_opening',
  'psql:<stdin>:44: ERROR:  22023: Invalid lot record',
  'DETAIL: private fixture value',
  'STATEMENT: select secret from test',
  'CONTEXT: PL/pgSQL function private.farmi_validate_fefo(jsonb,jsonb,jsonb) line 19 at RAISE'
 ].join('\n'));
 assert.deepEqual(out,['Lot smoke phase: commit_opening','Synthetic SQL error at line 44 [22023]: Invalid lot record','SQL context: private.farmi_validate_fefo(jsonb,jsonb,jsonb) line 19']);
 assert.ok(!out.join(' ').includes('secret'));
});
