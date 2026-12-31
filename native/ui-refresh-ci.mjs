// Standalone regression against the exact bundled offline UI. Synthetic API only;
// no Windows profile, database, real sales, authentication or remote connections.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.FARMI_PLAYWRIGHT_MODULE||'@playwright/test');
const ui=fileURLToPath(new URL('./ui/',import.meta.url));
const names={'/':'index.html','/ui.css':'ui.css','/ui.js':'ui.js'};
const mime={'/':'text/html','/ui.css':'text/css','/ui.js':'text/javascript'};
let shift=null,reads=0,opens=0,failRead=false;
const product={id:1,code:'LOCAL-001',name:'Medicamento ficticio',laboratory:'Laboratorio piloto',category:'Medicamentos',presentation:'Tableta',stock:10,minStock:1,archived:false};
const revision='10000000-0000-4000-8000-000000000001';
function current(){return {mode:'synthetic-cash-only',realCashEnabled:false,shift};}
const server=createServer(async(req,res)=>{
 const path=req.url,resJson=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 if(names[path]){res.writeHead(200,{'Content-Type':mime[path]});res.end(await readFile(ui+names[path]));return;}
 const chunks=[];for await (const chunk of req)chunks.push(chunk);const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{};
 if(path==='/auth/login')return resJson(200,{access_token:'synthetic-token',user:{email:'admin@localhost',app_metadata:{farmi_role:'Administrador'}}});
 if(req.headers.authorization!=='Bearer synthetic-token')return resJson(401,{error:'Sesión no disponible'});
 if(path==='/erp/inventory/search'){const item=body.stock==='zero'?{...product,id:2,code:'LOCAL-002',name:'Producto agotado ficticio',stock:0}:body.stock==='low'?{...product,id:3,code:'LOCAL-003',name:'Existencia baja ficticia',stock:1}:product;return resJson(200,{offset:0,total:1,products:[item]});}
 if(path==='/erp/cash/current'){reads++;return failRead?resJson(503,{error:'Servicio local no disponible'}):resJson(200,current());}
 if(path==='/erp/cash/open'){assert.equal(body.synthetic,true);assert.equal(body.amount,25);opens++;shift={id:'20000000-0000-4000-8000-000000000001',revision,openingAmount:25,openedAt:new Date().toISOString(),closedAt:null,status:'open',synthetic:true};return resJson(200,{...current(),duplicate:false});}
 if(path==='/erp/cash/entries')return resJson(200,{...current(),offset:0,records:[],totals:{income:0,expense:0,balance:shift.openingAmount,count:0}});
 if(path==='/erp/pos/preview')return resJson(200,{mode:'preview-only',revision,asOf:'2026-12-31',subtotal:20,tax:0,total:20,lines:[{productId:1,quantity:1,priceMode:'retail',name:product.name,unitPrice:20,tax:0,total:20,allocations:[{lotCode:'PILOT',expiry:'2027-01-01',quantity:1}]}]});
 return resJson(404,{error:'Ruta no prevista'});
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(process.env.FARMI_CHROMIUM_PATH?{executablePath:process.env.FARMI_CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']}:{channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(base+'/'))external.push(r.url());});
 await page.goto(base);
 await page.getByLabel('Nombre de usuario').fill('admin-local');
 await page.getByLabel('Contraseña',{exact:true}).fill('ficticia');
 await page.getByRole('button',{name:'Entrar a FARMI'}).click();
 await page.locator('#products tr').waitFor();
 await page.locator('#native-alerts-trigger').click({timeout:5000});
 const alerts=page.locator('#native-alerts-panel');
 await alerts.getByText('Prioridad alta',{exact:true}).waitFor();await alerts.getByText('Producto agotado ficticio',{exact:true}).waitFor();
 await alerts.getByText('Otras alertas',{exact:true}).waitFor();await alerts.getByText('Existencia baja ficticia',{exact:true}).waitFor();
 await page.keyboard.press('Escape');assert.equal(await alerts.isHidden(),true);
 await page.locator('#native-alerts-trigger').click();
 await alerts.getByRole('button',{name:'Ver productos agotados'}).click();
 await page.locator('#products tr').filter({hasText:'Producto agotado ficticio'}).waitFor();
 assert.equal(await page.locator('#stock-filter').inputValue(),'zero');

 await page.locator('#nav-pos').click();
 await page.locator('#cash-dialog[open]').waitFor({timeout:5000});
 await page.locator('#cash-opening-form').waitFor();
 assert.equal(await page.locator('#cash-opening-amount').evaluate(el=>document.activeElement===el),true);
 await page.locator('#cash-close').click();
 await page.locator('#cash-dialog[open]').waitFor({state:'hidden'});
 assert.equal(await page.locator('#pos-payment-open').isDisabled(),true);
 await page.locator('#pos-query').fill('LOCAL-001');await page.locator('#pos-search button').click();
 await page.locator('#pos-results button').first().click();await page.locator('#pos-validate').click();
 await page.locator('#pos-status').filter({hasText:'Carrito verificado'}).waitFor();
 assert.equal(await page.locator('#pos-payment-open').isDisabled(),true);
 await page.locator('#pos-cash-open').click();await page.locator('#cash-opening-form').waitFor();
 await page.locator('#cash-opening-amount').fill('25');await page.locator('#cash-opening-confirm').check();await page.locator('#cash-opening-submit').click();
 await page.locator('#cash-dialog[open]').waitFor({state:'hidden'});
 await page.locator('#pos-cash-status').filter({hasText:'Caja piloto abierta'}).waitFor();
 assert.equal(await page.locator('#pos-rows tr').count(),1);
 assert.equal(await page.locator('#pos-payment-open').isEnabled(),true);
 assert.equal(await page.locator('#pos-charge').isDisabled(),true);
 await page.locator('#pos-payment-open').click();
 await page.locator('#pos-payment-dialog[open]').waitFor();
 await page.locator('#pos-payment-close').click();
 failRead=true;await page.locator('#pos-payment-open').click();
 await page.locator('#pos-cash-status').filter({hasText:'No se pudo verificar'}).waitFor();
 assert.equal(await page.locator('#pos-payment-dialog').isVisible(),false);
 assert.equal(await page.locator('#pos-payment-open').isDisabled(),true);
 failRead=false;await page.setViewportSize({width:390,height:844});await page.locator('#pos-cash-open').click();
 await page.locator('#cash-shift-view').waitFor();
 const bounds=await page.locator('#cash-dialog').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=391);
 await page.locator('#cash-reconcile-open').click();
 await page.locator('#cash-count-denominations').check();
 await page.getByLabel('Billetes de 20 lempiras').fill('1');await page.getByLabel('Billetes de 5 lempiras').fill('1');
 assert.equal(await page.locator('#cash-reconcile-counted').inputValue(),'25.00');
 assert.equal(await page.locator('#cash-reconcile-difference').textContent(),'Sin diferencia');
 await page.getByLabel('Billetes de 20 lempiras').fill('1.5');
 assert.equal(await page.locator('#cash-reconcile-submit').isDisabled(),true);
 await page.locator('#cash-reconcile-close').click();

 await page.locator('#cash-close').click();
 assert.equal(await page.locator('#pos-charge').isDisabled(),true);
 page.once('dialog',d=>d.accept());await page.locator('#pos-close').click();
 await page.locator('#nav-pos').click();await page.locator('#pos-cash-status').filter({hasText:'Caja piloto abierta'}).waitFor();
 assert.equal(await page.locator('#cash-dialog').isVisible(),false);
 assert.equal(opens,1);assert.ok(reads>=5);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 console.log('Native: alertas locales agrupadas, apertura automática, cancelación, carrito preservado, caja confirmada, simulación bloqueada ante error, recuento por billetes, móvil y cero conexiones externas.');
}finally{await browser.close();server.close();}
