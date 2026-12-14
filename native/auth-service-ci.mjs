// Windows CI: fresh synthetic cluster only. Never print generated credentials.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
const env={...process.env};
const cmd=(...args)=>spawnSync(process.execPath,['native/launcher.mjs',...args],{env,encoding:'utf8',timeout:120000,windowsHide:true});
const created=cmd('auth-admin');
assert.equal(created.status,0,'First bootstrap failed');
const password=created.stdout.match(/Contraseña generada: ([^\r\n]+)/)?.[1];
assert.ok(password,'Generated credential missing');
assert.notEqual(cmd('auth-admin').status,0,'Second bootstrap accepted');
const server=spawn(process.execPath,['native/launcher.mjs','ui-serve'],{env,stdio:'ignore',windowsHide:true});
const base='http://127.0.0.1:56433';
try{
 let ready=false;
 for(let i=0;i<60;i++){try{if((await fetch(base+'/health',{signal:AbortSignal.timeout(1000)})).ok){ready=true;break;}}catch{}await delay(250);}
 assert.ok(ready,'Auth service unavailable');
 const login=async password=>fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin-local',password})});
 assert.equal((await login('Incorrect-Password!2026')).status,401);
 const response=await login(password);assert.equal(response.status,200);
 const payload=await response.json();assert.equal(payload.user.app_metadata.farmi_role,'Administrador');assert.ok(!('password_hash' in payload.user));
 const headers={Authorization:'Bearer '+payload.access_token};
 assert.equal((await fetch(base+'/auth/session',{headers})).status,200);
 assert.equal((await fetch(base+'/auth/logout',{method:'POST',headers})).status,200);
 assert.equal((await fetch(base+'/auth/session',{headers})).status,401);
 assert.equal((await fetch(base+'/erp/inventory?offset=0')).status,401);
 const login2=await login(password);assert.equal(login2.status,200);
 const token2=(await login2.json()).access_token;
 const head2={Authorization:'Bearer '+token2};
 const inventory=await fetch(base+'/erp/inventory?offset=0',{headers:head2});assert.equal(inventory.status,200);assert.equal((await inventory.json()).total,0);
 assert.equal((await fetch(base+'/erp/inventory?offset=1',{headers:head2})).status,400);
 const search=(headers,body)=>fetch(base+'/erp/inventory/search',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await search({}, {offset:0,query:'',stock:'all'})).status,401);
 const found=await search(head2,{offset:0,query:'sintético',stock:'low'});assert.equal(found.status,200);assert.equal((await found.json()).total,0);
 assert.equal((await search(head2,{offset:1,query:'',stock:'all'})).status,400);
 assert.equal((await search(head2,{offset:0,query:'',stock:'invalid'})).status,400);
 assert.equal((await fetch(base+'/auth/logout',{method:'POST',headers:head2})).status,200);
 assert.equal((await fetch(base+'/erp/inventory?offset=0',{headers:head2})).status,401);
 // Real Windows Edge, same-origin UI served by the native process.
 const {chromium}=await import('@playwright/test');
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();const external=[],errors=[];
  page.on('request',req=>{if(!req.url().startsWith(base+'/'))external.push(req.url());});
  page.on('pageerror',()=>errors.push('pageerror'));
  await page.goto(base);
  await page.getByLabel('Nombre de usuario').fill('admin-local');
  await page.getByLabel('Contraseña',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Entrar a FARMI'}).click();
  await page.getByText('No hay productos registrados.',{exact:true}).waitFor();
  await page.getByLabel('Buscar productos').fill('prueba');
  await page.getByLabel('Existencias').selectOption('zero');
  await page.getByRole('button',{name:'Buscar',exact:true}).click();
  await page.getByText('No hay productos registrados.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Limpiar',exact:true}).click();
  await page.getByText('No hay productos registrados.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Actualizar'}).click();
  await page.getByText('No hay productos registrados.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Nuevo producto'}).click();
  await page.getByLabel('Código',{exact:true}).fill('EDGE-NATIVE-001');
  await page.getByLabel('Nombre',{exact:true}).fill('Producto Edge sintético');
  await page.getByLabel('Costo (L)',{exact:true}).fill('10');
  await page.getByLabel('Precio detalle (L)',{exact:true}).fill('16.67');
  await page.getByLabel('Precio mayoreo (L)',{exact:true}).fill('12.50');
  await page.getByRole('button',{name:'Guardar producto'}).click();
  await page.getByRole('cell',{name:'Producto Edge sintético',exact:true}).waitFor();
  await page.getByRole('button',{name:'Editar',exact:true}).click();
  await page.getByLabel('Nombre',{exact:true}).fill('Producto Edge editado');
  await page.getByRole('button',{name:'Guardar producto'}).click();
  await page.getByRole('cell',{name:'Producto Edge editado',exact:true}).waitFor();
  await page.getByRole('button',{name:'Cerrar sesión'}).click();
  await page.getByRole('heading',{name:'Iniciar sesión'}).waitFor();
  assert.equal(external.length,0,'Unexpected external request');assert.equal(errors.length,0,'Browser errors');
 }finally{await browser.close();}
 console.log('Native HTTP and Edge: login, projected inventory, logout and no external requests verified.');
}finally{server.kill();}
