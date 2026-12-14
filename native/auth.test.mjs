import test from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,verifyPassword,normalizeUsername,newSession,tokenDigest} from './auth-core.mjs';
test('scrypt salts differ, verification rejects wrong and unknown credentials',async()=>{
 const p='Synthetic-Only!2026';
 const a=await hashPassword(p),b=await hashPassword(p);
 assert.notEqual(a,b);assert.match(a,/^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
 assert.equal(await verifyPassword(p,a),true);
 assert.equal(await verifyPassword('Wrong-Password!2026',a),false);
 assert.equal(await verifyPassword(p,null),false);
 await assert.rejects(hashPassword('short'));
 await assert.rejects(hashPassword('x'.repeat(129)));
});
test('opaque tokens are random and only digests stored',()=>{
 const a=newSession(),b=newSession();
 assert.notEqual(a.token,b.token);assert.notEqual(a.token,a.digest);
 assert.equal(tokenDigest(a.token),a.digest);assert.throws(()=>tokenDigest('invalid'));
});
test('canonical username cannot introduce SQL or arbitrary email',()=>{
 assert.equal(normalizeUsername('  Admin-Local  '),'admin-local@users.farmi.invalid');
 for(const bad of ["a';select 1","x@example.com","../name","ab","ñame"])assert.throws(()=>normalizeUsername(bad));
});
