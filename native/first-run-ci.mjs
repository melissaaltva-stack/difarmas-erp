// First installation from packaged runtime in a separate disposable Windows profile.
// No production data, no deletion of the existing synthetic installation.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Prueba exclusiva de CI Windows alojada.');
const originalProfile=process.env.LOCALAPPDATA,tempParent=process.env.RUNNER_TEMP,packagePath=process.argv[2];
if(!originalProfile||!tempParent||!packagePath||![originalProfile,tempParent,packagePath].every(isAbsolute)||process.argv.length!==3)throw Error('Rutas de CI inválidas.');
const originalNode=join(originalProfile,'DIFARMAS-FarmiNativeProgram-v1','runtime','node.exe');
const originalLauncher=join(originalProfile,'DIFARMAS-FarmiNativeProgram-v1','native','launcher.mjs');
const originalMarker=join(originalProfile,'DIFARMAS-FarmiNativePilot-v1','installation.json');
const before=readFileSync(originalMarker);
const run=(node,script,env,...args)=>spawnSync(node,[script,...args],{env,encoding:'utf8',timeout:240000,windowsHide:true,maxBuffer:4*1024*1024});
function checked(result,step){assert.equal(result.status,0,step+' failed');return result.stdout;}
checked(run(originalNode,originalLauncher,process.env,'stop'),'Stop existing synthetic cluster');
const profile=mkdtempSync(join(tempParent,'farmi-first-run-'));
const env={...process.env,LOCALAPPDATA:profile};
const root=join(profile,'DIFARMAS-FarmiNativeProgram-v1'),data=join(profile,'DIFARMAS-FarmiNativePilot-v1');
const node=join(root,'runtime','node.exe'),launcher=join(root,'native','launcher.mjs');
const cmd=(...args)=>run(node,launcher,env,...args);
const base='http://127.0.0.1:56433';
let child=null,stopped=false;
async function stopChild(){
 if(!child)return;
 if(child.exitCode===null&&child.signalCode===null){
  child.stdin.on('error',()=>{});
  child.stdin.end('FARMI_DESKTOP_STOP\n');
 }
 for(let i=0;i<200&&child.exitCode===null&&child.signalCode===null;i++)await delay(100);
 if(child.exitCode===null&&child.signalCode===null){child.kill();throw Error('Graceful HTTP stop not confirmed; synthetic profile preserved.');}
 const exit=child.exitCode;child=null;assert.equal(exit,0,'HTTP child did not exit cleanly');
}
async function startChild(){
 child=spawn(node,[launcher,'desktop-run'],{env,stdio:['pipe','pipe','ignore'],windowsHide:true});
 let output='';child.stdout.on('data',chunk=>{output=(output+chunk.toString('utf8')).slice(-16000);});
 for(let i=0;i<360&&!output.split(/\r?\n/).includes('FARMI_DESKTOP_READY');i++){if(child.exitCode!==null||child.signalCode!==null)break;await delay(250);}
 assert.ok(output.split(/\r?\n/).includes('FARMI_DESKTOP_READY'),'Fresh desktop startup failed');
 assert.equal((await fetch(base+'/health',{signal:AbortSignal.timeout(5000)})).status,200);
}
async function loginHeaders(password){
 const response=await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin-local',password}),signal:AbortSignal.timeout(10000)});
 assert.equal(response.status,200,'Fresh administrator cannot sign in');
 const session=await response.json();assert.equal(session.user.app_metadata.farmi_role,'Administrador');
 return {Authorization:'Bearer '+session.access_token};
}
async function api(path,headers,body){
 const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 assert.equal(res.status,200,'Unexpected status: '+path);return await res.json();
}
try{
 checked(run(join(packagePath,'runtime','node.exe'),join(packagePath,'package-install.mjs'),env,'--install'),'Fresh package copy');
 assert.equal(existsSync(data),false,'Program install created database');
 checked(run(node,join(root,'package-install.mjs'),env,'--verify'),'Installed integrity');
 // Verify the installer detects a corrupted UI before any database exists.
 const asset=join(root,'native','ui','ui.js'),original=readFileSync(asset);
 try{
  writeFileSync(asset,'corrupted synthetic package');
  assert.notEqual(run(node,join(root,'package-install.mjs'),env,'--verify').status,0,'Corrupted installed package accepted');
 }finally{writeFileSync(asset,original);}
 checked(run(node,join(root,'package-install.mjs'),env,'--verify'),'Restored package integrity');
 const created=checked(cmd('desktop-setup'),'Fresh database and administrator setup');
 const marker=readFileSync(join(data,'installation.json'));
 const password=created.match(/Contraseña generada: ([^\r\n]+)/)?.[1];assert.ok(password,'Admin credential absent');
 assert.notEqual(cmd('auth-admin').status,0,'Duplicate administrator accepted');
 assert.notEqual(cmd('desktop-prepare').status,0,'Existing database reinitialized');
 assert.notEqual(cmd('desktop-setup').status,0,'Combined setup accepted existing database');
 assert.deepEqual(readFileSync(join(data,'installation.json')),marker);
 checked(cmd('stop'),'Stop newly prepared database');
 await startChild();
 const headers=await loginHeaders(password);
 const inventory=await api('/erp/inventory?offset=0',headers);assert.equal(inventory.total,0);
 const draft=await api('/erp/catalog/detail',headers,{id:null});
 const fields={code:'FIRST-RUN-CI',name:'Producto ficticio persistencia CI',laboratory:'CI',category:'Prueba',presentation:'Unidad',minStock:2,cost:10,retail:17,wholesale:13,taxRate:0};
 const product=await api('/erp/catalog/save',headers,{id:null,revision:draft.revision,fields});
 assert.ok(Number.isSafeInteger(product.id)&&product.id>0);
 const saved=await api('/erp/catalog/detail',headers,{id:product.id});
 assert.equal(saved.product.code,fields.code);assert.equal(saved.product.stock,0);
 assert.equal((await fetch(base+'/auth/logout',{method:'POST',headers,signal:AbortSignal.timeout(10000)})).status,200);
 // Verify an actual shutdown/restart of BOTH components, then read the same record.
 await stopChild();checked(cmd('stop'),'Stop new cluster after write');await startChild();
 const afterHeaders=await loginHeaders(password);
 assert.deepEqual((await api('/erp/catalog/detail',afterHeaders,{id:product.id})).product,saved.product);
 assert.equal((await api('/erp/inventory?offset=0',afterHeaders)).total,1);
 assert.equal((await fetch(base+'/auth/logout',{method:'POST',headers:afterHeaders,signal:AbortSignal.timeout(10000)})).status,200);
 // Block and record all browser requests outside the local origin.
 const {chromium}=await import('@playwright/test');
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const context=await browser.newContext({serviceWorkers:'block'}),external=[],errors=[];
  await context.route('**/*',route=>{
   if(new URL(route.request().url()).origin!==base){external.push('external');return route.abort();}
   return route.continue();
  });
  const page=await context.newPage();page.on('pageerror',()=>errors.push('pageerror'));
  await page.goto(base);await page.getByRole('heading',{name:'Iniciar sesión'}).waitFor();
  await page.getByLabel('Nombre de usuario').fill('admin-local');
  await page.getByLabel('Contraseña',{exact:true}).fill(password);
  const loginResponse=page.waitForResponse(res=>res.url()===base+'/auth/login'&&res.request().method()==='POST');
  await page.getByRole('button',{name:'Entrar a FARMI',exact:true}).click();
  assert.equal((await loginResponse).status(),200);
  await page.getByRole('button',{name:'Cerrar sesión'}).waitFor();
  await page.getByRole('button',{name:'Cerrar sesión'}).click();
  await page.getByRole('heading',{name:'Iniciar sesión'}).waitFor();
  assert.equal(external.length,0,'External request during packaged login');assert.equal(errors.length,0,'Packaged browser errors');
 }finally{await browser.close();}
 checked(cmd('backup-create'),'Fresh installation backup');checked(cmd('backup-verify'),'Fresh backup integrity');
 console.log('Fresh package: integrity rejection, setup, restart persistence, local-only browser login and backup verified.');
}finally{
 // Fail closed: never delete a possibly running data directory or the original profile.
 try{
  await stopChild();
  if(existsSync(data)){
   const result=cmd('stop');stopped=result.status===0;
   if(!stopped)throw Error('Fresh cluster stop not confirmed; disposable directory preserved.');
  }else stopped=true;
  if(stopped)rmSync(profile,{recursive:true,force:true});
 }finally{
  assert.deepEqual(readFileSync(originalMarker),before,'Original synthetic installation marker changed');
  if(stopped)checked(run(originalNode,originalLauncher,process.env,'start'),'Restart original synthetic cluster');
 }
}
