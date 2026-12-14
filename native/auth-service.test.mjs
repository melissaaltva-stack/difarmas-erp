import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createAuthService} from './auth-service.mjs';
import {hashPassword} from './auth-core.mjs';
test('HTTP loopback login, logout, invalid origin, rate limit and unknown routes',async()=>{
 const hash=await hashPassword('Synthetic-Only!2026'),sessions=new Map();
 const credential={id:'synthetic',password_hash:hash};
 const user={id:'synthetic',app_metadata:{farmi_role:'Administrador'}};
 const store={credential:email=>email==='admin-local@users.farmi.invalid'?credential:null,issue:(id,h,d)=>{sessions.set(d,user);return {expires_at:'synthetic'};},user:d=>sessions.get(d)??null,revoke:d=>sessions.delete(d)};
 const server=createAuthService(store,{maxFailures:2});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port;
 const call=(path,options={})=>fetch(url+path,options);
 const login=(password,username='admin-local')=>call('/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
 try{
  assert.equal((await call('/health')).status,200);
  assert.equal((await call('/health',{headers:{Origin:'https://example.invalid'}})).status,403);
  assert.equal((await call('/rpc/arbitrary')).status,404);
  assert.equal((await call('/auth/login',{method:'POST',body:'abc'})).status,415);
  const ok=await login('Synthetic-Only!2026');assert.equal(ok.status,200);const payload=await ok.json();assert.equal(payload.user.id,'synthetic');assert.ok(!('password_hash' in payload.user));
  const headers={Authorization:'Bearer '+payload.access_token};
  assert.equal((await call('/auth/session',{headers})).status,200);
  assert.equal((await call('/auth/logout',{method:'POST',headers})).status,200);
  assert.equal((await call('/auth/session',{headers})).status,401);
  assert.equal((await login('Wrong-Password!2026')).status,401);
  assert.equal((await login('Wrong-Password!2026','unknown')).status,401);
  assert.equal((await login('Synthetic-Only!2026')).status,429);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
