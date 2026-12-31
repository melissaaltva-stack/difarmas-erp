// Fresh, disposable hosted CI only, with real local Docker Supabase.
// No credentials printed, no cloud requests, no real business data.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {chromium} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {assertLocalApi,localChildEnv,prepare,publicKey,LOCAL_WEB} from './local-lib.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REF,'refs/heads/local/farmi-testing-completo-20261231');
const env=localChildEnv(),cwd=prepare(process.cwd());
function run(bin,args,dir=process.cwd()){return spawnSync(bin,args,{cwd:dir,env,encoding:'utf8',timeout:240000,maxBuffer:24*1024*1024});}
const status=run('supabase',['status','-o','json'],cwd);assert.equal(status.status,0,'No API local');
const data=JSON.parse(status.stdout),api=assertLocalApi(data.API_URL??data.api_url),key=publicKey(data.PUBLISHABLE_KEY??data.ANON_KEY??data.anon_key);
const create=run(process.execPath,['scripts/farmi-local.mjs','admin','ci-local']);
assert.equal(create.status,0,'Creación de administrador local falló');
const password=/Contraseña generada: (\S+)/.exec(create.stdout)?.[1];assert.ok(password);
assert.notEqual(run(process.execPath,['scripts/farmi-local.mjs','admin','ci-local']).status,0,'Cuenta duplicada aceptada');
const client=()=>createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const db=client();const auth=await db.auth.signInWithPassword({email:'ci-local@users.farmi.invalid',password});assert.equal(auth.error,null);
assert.equal(auth.data.user.app_metadata.farmi_role,'Administrador');assert.equal(auth.data.user.app_metadata.farmi_active,true);
assert.ok((await client().rpc('farmi_shared_inventory_read_compact')).error,'Lectura anónima aceptada');
const signup=await client().auth.signUp({email:'unwanted@users.farmi.invalid',password});assert.ok(signup.error&&signup.data.user===null,'Registro público activado');
async function rpc(name,args={}){const r=await db.rpc(name,args);assert.equal(r.error,null,name+' '+(r.error?.code??''));return r.data;}
const before=await rpc('farmi_shared_inventory_read');assert.equal(before.state.products.length,0);
const customer={id:777001,name:'Cliente ficticio local',active:true,phone:'',code:'LOCAL-777001'};
const patch={p_inventory_revision:before.inventory_revision,p_personal_revision:before.personal_revision,p_patch:{customers:[customer]}};
await rpc('farmi_shared_inventory_commit',patch);
const after=await rpc('farmi_shared_inventory_read');assert.ok(after.state.customers.some(x=>x.id===777001));
const cash=await rpc('farmi_cash_shift_status',{p_company:false});assert.equal(cash.enabled,true);assert.equal(cash.current,null);
const id=randomUUID();const open=await rpc('farmi_open_cash_shift',{p_id:id,p_opening:0});assert.equal(open.current.id,id);
const closed=await rpc('farmi_close_cash_shift',{p_id:id,p_counted:0,p_note:'CI'});assert.equal(closed.current,null);
const branches=await rpc('farmi_branch_directory_read');assert.ok(branches.branches.length>=1);
console.log('OK autenticación, registro público bloqueado, inventario, cliente persistido, turnos y sucursales.');
assert.equal(run(process.execPath,['scripts/farmi-local.mjs','stop']).status,0,'Detener no confirmado');
const app=spawn(process.execPath,['scripts/farmi-local.mjs','start'],{env,detached:true,stdio:['ignore','inherit','inherit']});
let browser;
try{
 let ready=false;for(let i=0;i<200&&app.exitCode===null;i++){const r=await fetch(LOCAL_WEB,{signal:AbortSignal.timeout(1000)}).catch(()=>null);if(r?.ok){ready=true;break;}await delay(1000);}
 assert.ok(ready,'La interfaz no está disponible');
 browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1440,height:900}});
 const external=[],fatal=[];
 page.on('pageerror',e=>fatal.push(e.name));
 await page.route('**/*',route=>{const u=new URL(route.request().url());if([LOCAL_WEB,api].includes(u.origin))return route.continue();external.push(u.origin);return route.abort();});
 await page.goto(LOCAL_WEB);
 await page.locator('#erp-email').fill('ci-local');await page.locator('#erp-password').fill(password);await page.locator('.auth-login-card [type=submit]').click();
 await page.getByText('Sincronizado con Supabase',{exact:true}).waitFor({timeout:40000});
 await page.getByRole('heading',{name:'Panel de control',exact:true}).first().waitFor();
 const customers=page.getByRole('button',{name:'Clientes',exact:true});if(await customers.getAttribute('aria-expanded')!=='true')await customers.click();
 await page.locator('#customers-subnav').getByRole('button',{name:'Registros de clientes',exact:true}).click();
 await page.locator('tr.customer-clickable-row').filter({hasText:customer.name}).waitFor();
 await page.getByRole('button',{name:'POS Venta',exact:true}).click();
 await page.getByRole('dialog',{name:'Turnos de caja'}).waitFor();
 await page.getByRole('button',{name:'Cerrar ventana de turnos'}).click();
 await page.getByRole('button',{name:'Cobrar',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Cobrar',exact:true}).isDisabled(),true);
 assert.deepEqual(external,[]);assert.deepEqual(fatal,[]);
 console.log('OK interfaz Testing exacta, datos persistidos tras reiniciar Docker, POS exige apertura, cero peticiones externas.');
}finally{await browser?.close();if(app.pid&&app.exitCode===null)process.kill(-app.pid,'SIGTERM');}
