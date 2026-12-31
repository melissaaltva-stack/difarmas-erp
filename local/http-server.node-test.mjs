import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalServer} from './http-server.mjs';
test('serve the exact compiled app, local admin route and honest offline status',async()=>{
 const root=mkdtempSync(join(tmpdir(),'farmi-http-'));
 writeFileSync(join(root,'index.html'),'<h1>Farmi Testing</h1>');
 const server=createLocalServer({staticRoot:root,handlers:{'admin-users':async(req,res)=>res.status(200).json({action:req.body.action})}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const html=await fetch(base);assert.match(await html.text(),/Farmi Testing/);
  assert.match(html.headers.get('content-security-policy'),/127.0.0.1:57421/);
  const admin=await fetch(base+'/api/admin-users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'list'})});assert.deepEqual(await admin.json(),{action:'list'});
  const blocked=await fetch(base+'/api/admin-users',{method:'POST',headers:{Origin:'https://unrelated.invalid','Content-Type':'application/json'},body:'{}'});assert.equal(blocked.status,403);
  assert.deepEqual(await (await fetch(base+'/api/invoice-email')).json(),{configured:false});
  assert.equal((await fetch(base+'/api/farmi-doctor',{method:'POST',body:'{}'})).status,503);
  assert.equal((await fetch(base+'/api/unknown')).status,404);
 }finally{await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});}
});

test('snapshot preview permits only its exact isolated API and no admin route',async()=>{
 const root=mkdtempSync(join(tmpdir(),'farmi-preview-http-'));writeFileSync(join(root,'index.html'),'<h1>Copia inicial</h1>');
 assert.throws(()=>createLocalServer({staticRoot:root,snapshotPreview:true,handlers:{'admin-users':()=>{}}}),/administrativas/i);
 const server=createLocalServer({staticRoot:root,snapshotPreview:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const html=await fetch(base);const csp=html.headers.get('content-security-policy');
  assert.match(csp,/127.0.0.1:15421/);assert.doesNotMatch(csp,/57421|8181|8182/);
  assert.equal((await fetch(base+'/api/admin-users',{method:'POST',body:'{}'})).status,404);
  assert.equal((await fetch(base,{method:'POST',body:'{}'})).status,405);
 }finally{await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});}
});
test('active sync route is explicit and isolated from ordinary Local and read-only preview',async()=>{
 const root=mkdtempSync(join(tmpdir(),'farmi-sync-http-'));writeFileSync(join(root,'index.html'),'<h1>Farmi candidato</h1>');
 const handlers={'farmi-sync-local-candidate':async(req,res)=>res.status(req.headers.authorization==='Bearer synthetic'?200:403).json({confirmed:true})};
 assert.throws(()=>createLocalServer({staticRoot:root,handlers}),/sincronización/i);
 assert.throws(()=>createLocalServer({staticRoot:root,snapshotPreview:true,syncCandidate:true,handlers}),/sincronización|copia/i);
 const server=createLocalServer({staticRoot:root,syncCandidate:true,handlers});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const res=await fetch(base);assert.match(res.headers.get('content-security-policy'),/127.0.0.1:15421/);assert.doesNotMatch(res.headers.get('content-security-policy'),/57421/);
  const call=(headers={})=>fetch(base+'/api/farmi-sync-local-candidate',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:'{}'});
  assert.equal((await call()).status,403);assert.equal((await call({Authorization:'Bearer synthetic'})).status,200);
  assert.equal((await call({Authorization:'Bearer synthetic',Origin:'https://outside.invalid'})).status,403);
 }finally{await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});}
});
