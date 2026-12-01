import {test,expect} from '@playwright/test';
const product={id:1,code:'AUDIT-001',name:'Producto de auditoría',category:'Medicamentos',laboratory:'Prueba',presentation:'Unidad',cost:10,retail:20,wholesale:15,stock:5,minStock:1,lot:'AUDIT',expiry:'2099-12-31',supplier:'Prueba'};
const empty={customers:[],products:[product],sales:[],purchases:[],expenses:[],receivables:[],payables:[],inventoryMovements:[],monthlyGoal:100000,fixedExpenses:25000};
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
async function setup(page,{demo=false,deny=false,readOnly=false,hr=false}={}){
 let commits=0;const patches=[];let released=false;let resolveCommit;const gate=new Promise(r=>resolveCommit=r);
 const user={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'audit@farmi.invalid',app_metadata:{farmi_active:true,farmi_role:hr?'RRHH':readOnly?'Solo lectura':'Administrador',farmi_permissions:hr?['rrhh']:['dashboard','ventas','inventario','facturacion_estandar']},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
 const token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600,app_metadata:user.app_metadata})+'.test';
 const session={access_token:token,refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
 await page.addInitScript(({demo,session})=>{
  window.__auditPrints=0;window.print=()=>{window.__auditPrints++};
  if(!sessionStorage.getItem('audit-init')){
   sessionStorage.setItem('audit-init','yes');
   if(demo)localStorage.setItem('farmi_demo_session','active');
   else localStorage.setItem('sb-farmi-e2e-auth-token',JSON.stringify(session));
  }
 },{demo,session});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.hostname==='127.0.0.1')return route.continue();
  if(url.hostname!=='farmi-e2e.invalid')return route.abort();
  const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS, PATCH','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
  const json=(value,status=200)=>route.fulfill({status,headers:cors,json:value});
  if(url.pathname==='/auth/v1/user')return json(user);
  if(hr&&['/rest/v1/hr_employees','/rest/v1/hr_attendance','/rest/v1/hr_leave_requests'].includes(url.pathname)){
   if(route.request().method()==='GET')return json([]);
   commits++;patches.push(route.request().postDataJSON());await gate;
   if(deny)return json({code:'42501',message:'Denied',details:null,hint:null},403);
   return json({id:route.request().postDataJSON().id});
  }
  if(url.pathname==='/rest/v1/rpc/farmi_shared_inventory_read')return json({state:empty,inventory_revision:'audit-rev-1',personal_revision:null});
  if(url.pathname==='/rest/v1/rpc/farmi_next_invoice_number')return json({number:'FAC-00000001',sequence:1,kind:'pos'});
  if(url.pathname==='/rest/v1/rpc/farmi_shared_inventory_commit'){
   commits++;patches.push(route.request().postDataJSON().p_patch);await gate;
   if(deny)return json({code:'40001',message:'Inventory revision conflict',details:null,hint:null},409);
   return json({inventory_revision:'audit-rev-2',personal_revision:'2026-12-01T16:00:00Z'});
  }
  return json(null);
 });
 return {commits:()=>commits,patches,release:()=>{if(!released){released=true;resolveCommit();}}};
}
async function openPos(page){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const response=await page.goto('/');
 expect(response?.status()).toBe(200);
 try{await expect(page.locator('.topbar')).toBeVisible({timeout:15000});}catch(error){console.log('Startup diagnostics:',JSON.stringify({url:page.url(),errors,body:(await page.locator('body').innerText()).slice(0,1200)}));throw error;}
 await page.getByRole('button',{name:'Ventas / POS',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'Buscar o escanear código de producto'})).toBeVisible();
}
async function checkout(page){
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill('AUDIT-001');await search.press('Enter');
 await page.getByRole('button',{name:'Cobrar',exact:true}).click();
 await page.getByRole('button',{name:/Exacto/}).click();
 await page.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
}
test('desktop light/dark and mobile demo navigation',async({page})=>{
 await setup(page,{demo:true});
 await openPos(page);
 await expect(page.getByRole('switch')).toHaveAttribute('aria-checked','false');
 await page.getByRole('switch').click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await page.getByRole('switch').click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','light');
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByRole('button',{name:'Abrir menú',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Abrir menú',exact:true}).click();
 await page.getByRole('button',{name:'Inventario',exact:true}).click();
 await expect(page.locator('.topbar h1')).toHaveText('Inventario');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
});
test('authenticated simulated POS waits for confirmation before printing',async({page})=>{
 const backend=await setup(page);
 try{
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await checkout(page);await expect.poll(backend.commits).toBe(1);
 expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
 await expect(page.getByRole('button',{name:'Confirmando guardado…'})).toBeDisabled();
 backend.release();
 await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
 }finally{backend.release();}
});
test('rejected simulated POS keeps cart and does not print',async({page})=>{
 const backend=await setup(page,{deny:true});
 try{
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await checkout(page);await expect.poll(backend.commits).toBe(1);
 backend.release();
 await expect(page.getByText('Error de sincronización',{exact:true}).first()).toBeVisible();
 expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
 await expect(page.getByRole('button',{name:'Confirmar cobro',exact:true})).toBeDisabled();
 }finally{backend.release();}
});

async function enterPurchase(page){
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/^Compras(?:\s|$)/}).click();
 await page.getByRole('button',{name:'Nueva compra',exact:true}).click();
 await page.getByRole('combobox',{name:'Buscar proveedor'}).fill('Proveedor de prueba');
 await page.getByPlaceholder('N.º de factura',{exact:true}).fill('AUDIT-COMPRA-1');
 await page.getByRole('combobox',{name:'Términos de pago',exact:true}).selectOption('Crédito a 30 días');
 await page.getByPlaceholder('Buscar producto para agregar...').fill('AUDIT-001');
 await page.getByRole('button',{name:'Agregar Producto de auditoría a la compra',exact:true}).click();
 await page.getByLabel('Fecha de vencimiento de Producto de auditoría',{exact:true}).fill('2099-12-31');
 await page.getByLabel('Número de lote de Producto de auditoría',{exact:true}).fill('AUDIT-LOTE');
 await expect(page.getByRole('button',{name:'Recibir mercancía',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'Recibir mercancía',exact:true}).click();
}
for(const deny of [false,true]){
 test(deny?'rejected purchase retains invoice and cart':'purchase waits for server and saves stock and payable together',async({page})=>{
  const backend=await setup(page,{deny});
  try{
   await enterPurchase(page);
   await expect.poll(backend.commits).toBe(1);
   await expect(page.locator('#purchase-order .checkout-btn')).toBeDisabled();
   await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('AUDIT-COMPRA-1');
   await expect(page.locator('.purchase-row-expiry')).toHaveCount(1);
   const patch=backend.patches[0];
   expect(patch.products.find(p=>p.id===1).stock).toBe(6);
   expect(patch.purchases).toHaveLength(1);
   expect(patch.inventoryMovements).toHaveLength(1);
   expect(patch.purchaseCostHistory).toHaveLength(1);
   expect(patch.payables).toHaveLength(1);
   expect(patch.payables[0].purchaseId).toBe(patch.purchases[0].id);
   expect(patch.payables[0].total).toBe(patch.purchases[0].total);
   backend.release();
   if(deny){
    await expect(page.getByText(/No se confirmó la compra/)).toBeVisible();
    await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('AUDIT-COMPRA-1');
    await expect(page.locator('.purchase-row-expiry')).toHaveCount(1);
   }else{
    await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('');
    await expect(page.locator('.purchase-row-expiry')).toHaveCount(0);
    await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   }
   expect(backend.commits()).toBe(1);
  }finally{backend.release();}
 });
}

for(const deny of [false,true]){
 test(deny?'HR rejected employee insert preserves form':'HR employee insert waits for server confirmation',async({page})=>{
  const backend=await setup(page,{hr:true,deny});
  try{
   await page.goto('/');
   await expect(page.getByRole('heading',{name:'Recursos Humanos',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Ventas / POS',exact:true})).toHaveCount(0);
   await expect(page.getByRole('button',{name:'Inventario',exact:true})).toHaveCount(0);
   await page.getByRole('button',{name:'Nuevo colaborador',exact:true}).click();
   await page.getByLabel('Nombre completo *',{exact:true}).fill('Colaborador de auditoría');
   await page.getByLabel('Puesto *',{exact:true}).fill('Auditoría');
   await page.getByRole('button',{name:'Guardar expediente',exact:true}).click();
   await expect.poll(backend.commits).toBe(1);
   await expect(page.getByRole('button',{name:'Guardar expediente',exact:true})).toBeDisabled();
   expect(backend.patches[0].full_name).toBe('Colaborador de auditoría');
   backend.release();
   if(deny){
    await expect(page.getByText('No se confirmó el guardado de RRHH.',{exact:false})).toBeVisible();
    await expect(page.getByLabel('Nombre completo *',{exact:true})).toHaveValue('Colaborador de auditoría');
   }else{
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Colaborador de auditoría',{exact:true})).toBeVisible();
   }
  }finally{backend.release();}
 });
}
