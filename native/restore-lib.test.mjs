import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {RESTORE_PORT,verifyRestoreIdentity,restoreRolesSql,fingerprintSql,verifyFingerprint,REQUIRED_TABLES} from './restore-lib.mjs';
import {HOST,OWNER,PORT} from './native-lib.mjs';
test('restore only accepts its own port and data directory',()=>{
 const path=resolve('restore-test'),source=resolve('native-test');
 const good={user:OWNER,port:RESTORE_PORT,host:HOST,listen:HOST,version:170001,data:path};
 assert.doesNotThrow(()=>verifyRestoreIdentity(good,path,source));
 for(const bad of [{port:PORT},{data:source},{listen:'*'},{host:'192.0.2.1'},{user:'postgres'},{version:180000}])assert.throws(()=>verifyRestoreIdentity({...good,...bad},path,source));
 assert.throws(()=>verifyRestoreIdentity(good,path,path));
});
test('restore role definitions never allow login or elevated rights',()=>{
 assert.equal(restoreRolesSql.split('\n').length,5);
 for(const line of restoreRolesSql.split('\n'))assert.match(line,/ nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;/);
});
test('fingerprints allow only fixed table names and valid digest',()=>{
 for(const t of REQUIRED_TABLES)assert.match(fingerprintSql(t),/sha256/);
 assert.throws(()=>fingerprintSql('public.other'));
 assert.throws(()=>verifyFingerprint({count:-1,sha256:'a'.repeat(64)}));
 assert.throws(()=>verifyFingerprint({count:0,sha256:'bad'}));
 assert.doesNotThrow(()=>verifyFingerprint({count:0,sha256:'a'.repeat(64)}));
});
