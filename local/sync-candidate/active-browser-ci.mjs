// Hosted CI only. Actual Farmi UI at the exact Local origin; real local
// GoTrue/PostgREST and candidate HTTP gateway against synthetic records.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from '@playwright/test';
import {localChildEnv,localFrontendEnv} from '../local-lib.mjs';
import {createLocalServer} from '../http-server.mjs';
const testProduct='Synthetic shift product',purchaseProduct='Synthetic browser purchase product',purchaseInvoice='CI-BROWSER-PURCHASE';
const ui='http://127.0.0.1:4181',api='http://127.0.0.1:15421';
async function waitFor(fn,description){for(let i=0;i<160;i++){try{if(await fn())return;}catch{}await delay(250);}throw Error('Browser verification timed out: '+description);}
export async function testActiveBrowser({localInfo,localSession,cloudSession,localGateway,local,worker,device,setLinkAvailable,assertEqualDigest,remoteAddCustomer}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.FARMI_SYNC_CI_ACTIVE_BROWSER,'true');
 assert.equal(process.env.GITHUB_REF,'refs/heads/candidate/farmi-bidirectional-sync-20261231');assert.equal(localInfo.api,api);
 const dir=await mkdtemp(join(process.env.RUNNER_TEMP,'farmi-active-ui-')),env={...localFrontendEnv('http://127.0.0.1:57421',localInfo.key,localChildEnv()),VITE_SUPABASE_URL:api,VITE_FARMI_SYNC_PREVIEW:'false',VITE_FARMI_SYNC_CANDIDATE:'true',VITE_FARMI_SYNC_CANDIDATE_MODE:'local',VITE_FARMI_VERIFIED_BACKUPS:'false',VITE_FARMI_CURRENT_BACKUP_EXPORT:'false',VITE_FARMI_SYNC_BOOTSTRAP_CANDIDATE:'false'};
 const built=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build','--outDir',dir,'--emptyOutDir'],{env,encoding:'utf8',timeout:240000,maxBuffer:16*1024*1024});
 assert.equal(built.status,0,'Active Farmi browser build failed');
 const server=createLocalServer({staticRoot:dir,syncCandidate:true,handlers:{'farmi-sync-local-candidate':async(req,res)=>{const result=await localGateway({method:req.method,authorization:req.headers.authorization,body:req.body});return res.status(result.status).json(result.body);}}});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(4181,'127.0.0.1',resolve)});
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1440,height:900}});
  const external=[],fatal=[],writes=[];
  page.on('pageerror',e=>fatal.push(e.name));page.on('dialog',d=>d.accept());
  await page.addInitScript(()=>{window.print=()=>{};});
  await page.route('**/*',route=>{const u=new URL(route.request().url());if([ui,api].includes(u.origin))return route.continue();if(['data:','blob:'].includes(u.protocol))return route.continue();external.push(u.origin);return route.abort();});
  page.on('response',response=>{if(response.url()===ui+'/api/farmi-sync-local-candidate'&&response.request().method()==='POST'){try{const b=response.request().postDataJSON();if(b?.action==='operation.enqueue')writes.push({kind:b.kind,status:response.status()});}catch{}}});
  const read=async session=>{const r=await session.client.rpc('farmi_shared_inventory_read');if(r.error)throw Error('Synthetic business read failed');return r.data.state;};
  const cash=async session=>{const r=await session.client.rpc('farmi_cash_shift_status',{p_company:false});if(r.error)throw Error('Synthetic cash read failed');return r.data;};
  const stock=(s,name)=>s.products.find(p=>p.name===name)?.stock;
  const productCountBefore=stock(await read(localSession),testProduct),salesBefore=(await read(localSession)).sales.length;
  await page.goto(ui);await page.locator('#erp-email').fill(localSession.email);await page.locator('#erp-password').fill(localSession.password);await page.locator('.auth-login-card [type=submit]').click();
  await page.getByText('Datos locales al día',{exact:true}).waitFor({timeout:60000});
  // A cloud change received by the loopback worker must become visible on the
  // already-open Local UI without manually reloading the browser.
  const customerName=await remoteAddCustomer();
  const customersMenu=page.getByRole('button',{name:'Clientes',exact:true});
  if(await customersMenu.getAttribute('aria-expanded')!=='true')await customersMenu.click();
  await page.locator('#customers-subnav').getByRole('button',{name:'Registros de clientes',exact:true}).click();
  await page.getByLabel('Buscar clientes',{exact:true}).fill(customerName);
  await page.getByText(customerName,{exact:true}).first().waitFor({timeout:40000});
  console.log('Active browser: remote customer refreshed.');

  const pos=page.getByRole('button',{name:'POS Venta',exact:true});await pos.click();
  const cashDialog=page.getByRole('dialog',{name:'Turnos de caja',exact:true});
  try{await cashDialog.waitFor({state:'visible',timeout:3500});}catch{
   try{await page.getByRole('button',{name:'Abrir caja',exact:true}).click({timeout:3500});}catch(e){if(!await cashDialog.isVisible())throw e;}
  }
  await cashDialog.waitFor({state:'visible',timeout:15000});
  await cashDialog.getByLabel('Fondo inicial de efectivo',{exact:true}).fill('100');
  await cashDialog.getByRole('button',{name:'Confirmar apertura de caja',exact:true}).click();
  await waitFor(async()=>(await cash(localSession)).current?.opening===100,'online opening');
  await waitFor(async()=>(await cash(cloudSession)).current?.opening===100,'cloud opening mirror');
  console.log('Active browser: online cash open mirrored.');
  // Opening from the automatic POS reminder closes the dialog itself.
  // A manually opened dialog remains until the cashier dismisses it.
  if(await cashDialog.isVisible())try{await cashDialog.getByRole('button',{name:'Cerrar ventana de turnos'}).click({timeout:3500});}catch(e){if(await cashDialog.isVisible())throw e;}
  await cashDialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Ver turno de caja',exact:true}).waitFor({state:'visible'});
  const sell=async target=>{
   const search=page.getByLabel('Buscar o escanear código de producto',{exact:true});await search.fill('AUDIT-SHIFT');await search.press('Enter');
   await page.getByRole('button',{name:'Quitar '+testProduct,exact:true}).waitFor({timeout:30000});
   await page.getByRole('button',{name:'Cobrar',exact:true}).click();
   const payment=page.getByRole('dialog',{name:'Cobro y emisión de factura',exact:true});
   await payment.getByLabel('Monto entregado por el cliente').fill('100');
   await payment.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   await waitFor(async()=>(await read(localSession)).sales.length===target,'local POS receipt');
   await page.getByRole('button',{name:'Quitar '+testProduct,exact:true}).waitFor({state:'detached',timeout:40000});
   if(await payment.isVisible())try{await payment.getByRole('button',{name:'Cerrar ventana de cobro'}).click({timeout:3500});}catch(e){if(await payment.isVisible())throw e;}
   await page.getByText(/^(Datos locales al día|Local · control exclusivo)$/).waitFor({timeout:30000});
  };
  await sell(salesBefore+1);await waitFor(async()=>(await read(cloudSession)).sales.length===salesBefore+1,'online POS mirror');assertEqualDigest();console.log('Active browser: connected POS mirrored.');
  const transfer=page.getByRole('button',{name:'Sincronización',exact:true});assert.equal(await transfer.count(),1,'One synchronization button after user/session/authority updates');await transfer.click();let modal=page.getByRole('dialog',{name:'Sincronización',exact:true});
  await modal.getByRole('button',{name:'Preparar trabajo sin conexión',exact:true}).click();await modal.getByRole('button',{name:'Confirmar',exact:true}).click();
  await modal.getByText('Este usuario tiene permiso para registrar sin conexión.',{exact:true}).waitFor({timeout:30000});
  assert.equal((await local.status()).authorityHolder,device);
  await modal.getByRole('button',{name:'Cerrar',exact:true}).first().click();
  setLinkAvailable(false);
  // Real browser sale while the machine's cloud HTTPS transport is unreachable.
  // The actual local API remains accessible (this is internet loss, not LAN loss).
  await sell(salesBefore+2);console.log('Active browser: offline POS committed.');
  assert.equal((await read(cloudSession)).sales.length,salesBefore+1);assert.equal(stock(await read(localSession),testProduct),productCountBefore-2);
  assert.equal(stock(await read(cloudSession),testProduct),productCountBefore-1);
  // Receive a second SKU on credit with its own lot while offline.
  const purchases=page.getByRole('button',{name:'Compras',exact:true});
  if(await purchases.getAttribute('aria-expanded')!=='true')await purchases.click();
  await page.locator('#purchases-subnav').getByRole('button',{name:'Nueva compra',exact:true}).click();
  await page.getByPlaceholder('N.º de factura',{exact:true}).fill(purchaseInvoice);
  await page.getByLabel('Buscar proveedor',{exact:true}).fill('Synthetic browser supplier');
  await page.getByLabel('Términos de pago',{exact:true}).selectOption('Crédito a 30 días');
  await page.getByLabel('Buscar producto para compra',{exact:true}).fill(purchaseProduct);
  await page.getByRole('button',{name:'Agregar '+purchaseProduct+' a la compra',exact:true}).click();
  await page.getByLabel('Número de lote de '+purchaseProduct,{exact:true}).fill('BROWSER-LOT');
  await page.getByLabel('Fecha de vencimiento de '+purchaseProduct,{exact:true}).fill('2099-12-31');
  await page.getByLabel('Costo unitario de '+purchaseProduct,{exact:true}).fill('10');
  await page.getByRole('button',{name:'Recibir compra',exact:true}).click();
  const review=page.getByRole('button',{name:'Confirmar recepción',exact:true});
  await delay(300);if(await review.isVisible())await review.click();
  await waitFor(async()=>(await read(localSession)).purchases?.some(p=>p.invoiceNumber===purchaseInvoice),'offline purchase receipt');
  const next=await read(localSession);assert.equal(stock(next,purchaseProduct),2);
  assert.ok(next.inventoryLots.some(p=>p.lotCode==='BROWSER-LOT'&&p.quantityRemaining===1));
  assert.ok(next.payables.some(p=>p.invoiceNumber===purchaseInvoice));
  assert.ok(!(await read(cloudSession)).purchases?.some(p=>p.invoiceNumber===purchaseInvoice));console.log('Active browser: offline FEFO credit purchase committed.');
  await pos.click();await page.getByRole('button',{name:'Ver turno de caja',exact:true}).click();
  const expected=(await cash(localSession)).current.expected;
  await cashDialog.getByLabel('Efectivo contado',{exact:true}).fill(String(expected));
  await cashDialog.getByRole('button',{name:'Confirmar cierre de turno',exact:true}).click();
  await waitFor(async()=>(await cash(localSession)).current===null,'offline shift closure');
  assert.ok((await cash(cloudSession)).current);console.log('Active browser: offline cash closure committed.');
  await cashDialog.getByRole('button',{name:'Cerrar ventana de turnos'}).click();
  assert.ok((await local.pendingOffline(30)).length>=3);
  setLinkAvailable(true);
  await transfer.click();modal=page.getByRole('dialog',{name:'Sincronización',exact:true});
  await modal.getByRole('button',{name:'Devolver control a Testing',exact:true}).click();
  await modal.getByRole('button',{name:'Confirmar',exact:true}).click();
  await modal.getByText('Farmi Testing recuperó el control.',{exact:true}).waitFor({timeout:40000});
  assert.equal((await local.status()).authorityHolder,null);assert.equal((await local.pendingMirrorAcks(30)).length,0);
  assertEqualDigest();
  const final=await read(cloudSession);assert.equal(final.sales.length,salesBefore+2);assert.equal(stock(final,testProduct),productCountBefore-2);
  assert.equal(final.purchases.filter(p=>p.invoiceNumber===purchaseInvoice).length,1);
  assert.equal(final.inventoryLots.filter(p=>p.lotCode==='BROWSER-LOT').length,1);
  assert.equal(final.payables.filter(p=>p.invoiceNumber===purchaseInvoice).length,1);
  assert.equal((await cash(cloudSession)).current,null);
  for(const kind of ['cash.open','pos.sale','purchase.receive','cash.close'])assert.ok(writes.some(x=>x.kind===kind&&x.status===200),'Browser did not confirm '+kind);
  assert.deepEqual(external,[]);assert.deepEqual(fatal,[]);
  console.log('Active Farmi browser on 4181: connected cash and POS sale, offline sale and credit lot purchase, closure, reconnect and exact cloud reconciliation.');
 }finally{setLinkAvailable(true);await browser?.close();await new Promise(r=>server.close(r));}
}
