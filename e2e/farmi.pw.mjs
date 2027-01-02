import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
const product={id:1,code:'AUDIT-001',name:'Producto de auditoría',category:'Medicamentos',laboratory:'Prueba',presentation:'Unidad',cost:10,retail:20,wholesale:15,stock:5,minStock:1,lot:'AUDIT',expiry:'2099-12-31',supplier:'Prueba'};
const empty={customers:[],products:[product],sales:[],purchases:[],expenses:[],receivables:[],payables:[],inventoryMovements:[],monthlyGoal:100000,fixedExpenses:25000};
const printSettings={
 businessName:'Empresa de formatos',businessSubtitle:'',rtn:'',phone:'',address:'',email:'',
 primaryColor:'#168568',currency:'HNL',templates:[],users:[],
};
const printFormatFixture=(title,paper='A5')=>({
 fields:[{id:'title',binding:'title',label:'',text:title,visible:true,width:100,size:14,align:'center',bold:true,space:2}],
 paper,margin:paper==='ticket'?4:13,font:'Georgia',orientation:'landscape',logoWidth:30,columns:{},
});
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
async function setup(page,{demo=false,deny=false,readOnly=false,hr=false,moduleSettingsLimited=false,hrRecords={},socialLeads=[],fixture=empty,workspaceDelay=450,workspaceWriteDelay=0,workspaceMissing=false,workspaceDeny=false,workspaceLoseAckOnce=false,companyAccountingFixture=false,persistFixture=false,writeLatencyMs=0,writeBandwidthBytesPerMs=0,posHistoryDelay=0,saleLoseAck=false,returnLoseAck=false,orderLoseAck=false,supplierReturnLoseAck=false,supplierLotCapability=false,exhaustInvoiceRange=false,routeScope=page,abandonSaleResponse=false,initialReadDelay=0,initialReadFailure=false,authRefreshDelay=0,extraAppMetadata={},cashShiftFixture=null}={}){
 let commits=0;let lostWorkspaceAck=false;let lostSaleCommitted=false;const recoveryReads=[];const patches=[];const writeMetrics=[];const invoiceNumberRequests=[];const imageReads=[];const historyReads=[];const workspaceReads=[],workspaceWrites=[],workspaceSaved=[];const workspaceRows=new Map();let released=false;let resolveCommit;const gate=new Promise(r=>resolveCommit=r);
 const user={id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',email:'audit@farmi.invalid',app_metadata:{farmi_active:true,farmi_role:hr?'RRHH':readOnly?'Solo lectura':moduleSettingsLimited?'Supervisor':'Administrador',farmi_permissions:hr?['rrhh']:moduleSettingsLimited?['dashboard','inventario','configuracion']:['dashboard','ventas','inventario','facturacion_estandar'],...extraAppMetadata},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
 const token=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:user.id,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600,app_metadata:user.app_metadata})+'.test';
 const session={access_token:token,refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user};
 const storedSession=authRefreshDelay?{...session,expires_at:Math.floor(Date.now()/1000)-10}:session;
 await routeScope.addInitScript(({demo,session})=>{
  window.__auditPrints=0;window.print=()=>{window.__auditPrints++};
  const descriptor=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'contentWindow');
  Object.defineProperty(HTMLIFrameElement.prototype,'contentWindow',{...descriptor,get(){
   const win=descriptor.get.call(this);
   if(win&&this.hasAttribute('data-farmi-document-print')){
    win.focus=()=>{};
    win.print=()=>{this.dataset.printCalled='yes';window.__auditPrints++;};
   }
   return win;
  }});
  if(!sessionStorage.getItem('audit-init')){
   sessionStorage.setItem('audit-init','yes');
   if(demo)localStorage.setItem('farmi_demo_session','active');
   else localStorage.setItem('sb-farmi-e2e-auth-token',JSON.stringify(session));
  }
 },{demo,session:storedSession});
 await routeScope.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.hostname==='127.0.0.1')return route.continue();
  if(url.hostname!=='farmi-e2e.invalid')return route.abort();
  const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS, PATCH','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
  const json=(value,status=200)=>route.fulfill({status,headers:cors,json:value});
  if(url.pathname==='/auth/v1/user')return json(user);
  if(url.pathname==='/auth/v1/token'&&authRefreshDelay){await new Promise(r=>setTimeout(r,authRefreshDelay));return json(session);}
  if(hr&&['/rest/v1/hr_employees','/rest/v1/hr_attendance','/rest/v1/hr_leave_requests'].includes(url.pathname)){
   if(route.request().method()==='GET')return json(hrRecords[url.pathname.split('/').at(-1)]??[]);
   commits++;patches.push(route.request().postDataJSON());await gate;
   if(deny)return json({code:'42501',message:'Denied',details:null,hint:null},403);
   return json({id:route.request().postDataJSON().id});
  }
  if(url.pathname==='/rest/v1/farmi_account_workspaces'){
   const scope=(url.searchParams.get('scope')||'').replace('eq.','');
   if(route.request().method()==='GET'){
    workspaceReads.push(scope);
    await new Promise(resolve=>setTimeout(resolve,workspaceDelay));
    if(workspaceRows.has(scope))return json(workspaceRows.get(scope));
    if(workspaceMissing)return json(null);
    const row={user_id:user.id,scope,revision:'audit-workspace-1',payload:scope==='order_drafts'?{drafts:[{id:'audit-draft',orderNumber:'PED-AUDIT-1',customer:'',customerRtn:'',items:[],priceList:'Precio de venta 1'}],titles:{}}:{leads:socialLeads,links:{whatsapp:'',instagram:'',facebook:'',tiktok:''}}};
    workspaceRows.set(scope,row);return json(row);
   }
   const body=route.request().postDataJSON(),writeScope=scope||body.scope;
   workspaceWrites.push({scope:writeScope,body,expected:url.searchParams.get('revision')});
   await new Promise(resolve=>setTimeout(resolve,workspaceWriteDelay));
   if(workspaceDeny)return json({code:'23505',message:'Revision conflict'},409);
   const previous=workspaceRows.get(writeScope);
   if(route.request().method()==='PATCH'&&url.searchParams.get('revision')!=='eq.'+previous?.revision)return json(null);
   workspaceRows.set(writeScope,{user_id:user.id,scope:writeScope,payload:body.payload,revision:body.revision});
   workspaceSaved.push({scope:writeScope,body});
   if(workspaceLoseAckOnce&&!lostWorkspaceAck&&writeScope==='order_drafts'&&body.payload.drafts.some(d=>d.id.startsWith('web-'))){lostWorkspaceAck=true;return json({code:'08006',message:'Simulated lost acknowledgement'},503);}
   return json({revision:body.revision});
  }
  if(url.pathname==='/rest/v1/rpc/farmi_company_accounting'&&companyAccountingFixture){
   const body=route.request().postDataJSON();
   return json({scope:'company-accounting',from:body.p_from,to:body.p_to,code:body.p_code,offset:body.p_offset,workspaces:2,issues:[],accounts:[{code:'1101',name:'Caja prueba',type:'Activo',nature:'Deudora',active:true,openingDebit:5,openingCredit:0,debit:20,credit:0,closingDebit:25,closingCredit:0}],rows:[{ownerId:'fixture',ownerLabel:'Cuenta prueba',entryId:'ASI-EMPRESA',date:body.p_from,description:'Movimiento consolidado',reference:'REF',code:'1101',lineDescription:'',debit:20,credit:0,ordinal:1,runningDebit:25,runningCredit:0}],totals:{debit:20,credit:20,opening_debit:5,opening_credit:0,closing_debit:25,closing_credit:0,income:20,costs:0,expenses:0,result:20,entries:1},lineCount:101});
  }
  if(['/rest/v1/rpc/farmi_shared_inventory_read','/rest/v1/rpc/farmi_shared_inventory_read_compact'].includes(url.pathname)){
   if(initialReadDelay)await new Promise(r=>setTimeout(r,initialReadDelay));
   if(initialReadFailure)return json({code:'42501',message:'Lectura de prueba denegada'},403);
   if(lostSaleCommitted)recoveryReads.push(url.pathname);
   return json({state:fixture,inventory_revision:lostSaleCommitted?'audit-rev-2':'audit-rev-1',personal_revision:lostSaleCommitted?'2026-12-01T16:00:00Z':null});
  }
  if(url.pathname==='/rest/v1/rpc/farmi_catalog_image_read'){
   const body=route.request().postDataJSON();imageReads.push(body);
   const p=fixture.products.find(p=>p.id===body.p_product_id&&p.imageUrl===body.p_reference);
   return json(p?'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7':null);
  }
  if(url.pathname==='/rest/v1/rpc/farmi_pos_history_page'){
   const body=route.request().postDataJSON();historyReads.push(body);
   if(posHistoryDelay)await new Promise(resolve=>setTimeout(resolve,posHistoryDelay));
   const term=String(body.p_search||'').toLowerCase();
   const rows=(fixture.sales??[]).filter(s=>['minorista','mayorista'].includes(s.type)&&(!body.p_from||s.date.slice(0,10)>=body.p_from)&&(!body.p_to||s.date.slice(0,10)<=body.p_to)&&[s.invoiceNumber,s.customer,s.customerRtn,...(s.items??[]).map(i=>i.productName)].join(' ').toLowerCase().includes(term)).sort((a,b)=>new Date(b.date)-new Date(a.date));
   const page=Math.min(body.p_page,Math.max(1,Math.ceil(rows.length/25)));
   return json({total:rows.length,page,rows:rows.slice((page-1)*25,page*25)});
  }
  if(url.pathname==='/rest/v1/rpc/farmi_operational_history_page'){
   const body=route.request().postDataJSON();historyReads.push(body);
   const purchase=body.p_scope==='purchases';
   const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
   const day=r=>purchase?String(r.invoiceDate||r.date||'').slice(0,10):/^\d{4}-\d{2}-\d{2}$/.test(r.date)?r.date:new Intl.DateTimeFormat('en-CA',{timeZone:body.p_timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(r.date));
   const rows=(fixture[body.p_scope]??[]).filter(r=>{
    const p=fixture.products.find(p=>p.id===r.productId);
    const text=purchase?[r.supplier,r.invoiceNumber,r.notes].join(' ').toLowerCase():norm([r.productName,p?.name,p?.code,r.type,r.note,r.referenceId].join(' '));
    const query=String(body.p_search||'').trim();
    return (!body.p_from||day(r)>=body.p_from)&&(!body.p_to||day(r)<=body.p_to)&&(!purchase||((!body.p_supplier||r.supplier===body.p_supplier)&&(!body.p_payment||r.paymentMethod===body.p_payment)))&&(purchase?text.includes(query.toLowerCase()):norm(query).split(/\s+/).every(t=>text.includes(t)));
   }).sort((a,b)=>purchase?day(b).localeCompare(day(a))||b.id-a.id:String(b.date).localeCompare(String(a.date)));
   const page=Math.min(body.p_page,Math.max(1,Math.ceil(rows.length/25)));
   return json({total:rows.length,page,rows:rows.slice((page-1)*25,page*25)});
  }
  if(url.pathname==='/rest/v1/rpc/farmi_cash_shift_status')return json(cashShiftFixture??{enabled:false,canOpen:true,canReview:false,current:null,history:[]});
  if(url.pathname==='/rest/v1/rpc/farmi_open_cash_shift'){
   const b=route.request().postDataJSON();if(!cashShiftFixture?.enabled||cashShiftFixture.current)return json({code:'23505',message:'Cash shift already open'},409);
   const shift={id:b.p_id,ownerId:user.id,ownerName:user.email,openedAt:new Date().toISOString(),opening:b.p_opening,closedAt:null,counted:null,difference:null,expected:b.p_opening,incoming:0,outgoing:0,posSales:0,cashSales:0,entries:0,note:''};
   cashShiftFixture.current=shift;cashShiftFixture.history.unshift(shift);return json(cashShiftFixture);
  }
  if(url.pathname==='/rest/v1/rpc/farmi_close_cash_shift'){
   const b=route.request().postDataJSON(),shift=cashShiftFixture?.current;if(!shift||shift.id!==b.p_id)return json({code:'42501',message:'Invalid current shift'},403);
   Object.assign(shift,{closedAt:new Date().toISOString(),counted:b.p_counted,difference:b.p_counted-shift.expected,note:b.p_note,countDetails:b.p_denominations});
   cashShiftFixture.current=null;return json(cashShiftFixture);
  }
  if(url.pathname==='/rest/v1/rpc/farmi_supplier_lot_returns_capability')return json(supplierLotCapability?1:null);
  if(url.pathname==='/rest/v1/rpc/farmi_next_invoice_number'){
   const kind=route.request().postDataJSON().p_kind;
   invoiceNumberRequests.push(kind);
   if(exhaustInvoiceRange)return json({code:'22023',message:'Invoice range exhausted',details:null,hint:null},400);
   const sequence=fixture.settings?.documentNumbering?.factura?.nextNumber??1;
   return json({number:'FAC-'+String(sequence).padStart(8,'0'),sequence,kind});
  }
  if(['/rest/v1/rpc/farmi_shared_inventory_commit','/rest/v1/rpc/farmi_save_catalog_delta','/rest/v1/rpc/farmi_save_purchase_delta','/rest/v1/rpc/farmi_save_shared_product_delta','/rest/v1/rpc/farmi_save_pos_sale_delta','/rest/v1/rpc/farmi_candidate_purchase_incremental','/rest/v1/rpc/farmi_register_inventory_loss','/rest/v1/rpc/farmi_edit_pos_product'].includes(url.pathname)){
   const body=route.request().postDataJSON();
   const requestAt=Date.now();
   const requestBytes=Buffer.byteLength(route.request().postData()??'');
   const rpc=url.pathname.split('/').at(-1);
   // Exercise the current RPC contracts, recording the logical changes without bypassing server confirmation.
   let patch=body.p_patch;
   if(rpc==='farmi_candidate_purchase_incremental'){
    const additions=body.p_additions;
    if(body.p_inventory_revision!=='audit-rev-1'||body.p_personal_revision!==null)return json({code:'40001',message:'Inventory revision conflict'},409);
    if(!patch||!Array.isArray(body.p_changed_products)||!additions||!Array.isArray(additions.purchases)||additions.purchases.length!==1||!Array.isArray(additions.purchaseCostHistory)||!Array.isArray(additions.inventoryMovements))return json({code:'22023',message:'Invalid purchase delta'},400);
    patch={...patch};
    for(const [key,rows] of Object.entries(additions)){
     if(!['purchases','purchaseCostHistory','inventoryMovements','lotKardex'].includes(key)||key in patch||!Array.isArray(rows)||!rows.length)return json({code:'22023',message:'Invalid history additions'},400);
     const before=fixture[key]??[],ids=new Set(before.map(row=>String(row.id)));
     for(const row of rows){if(row.id==null||ids.has(String(row.id)))return json({code:'23505',message:'Duplicate history row'},409);ids.add(String(row.id));}
     patch[key]=['purchases','purchaseCostHistory'].includes(key)?[...rows,...before]:[...before,...rows];
    }
   }
   if(rpc==='farmi_edit_pos_product'){
    if(user.app_metadata.farmi_role!=='Administrador'&&user.app_metadata.farmi_pos_edit_product!==true)return json({code:'42501',message:'POS edit forbidden'},403);
    if(!body.p_changes||Object.keys(body.p_changes).some(k=>!['name','code','laboratory','category','presentation','retail','wholesale'].includes(k)))return json({code:'22023',message:'Invalid POS edit'},400);
    patch={products:fixture.products.map(p=>p.id===body.p_product_id?{...p,...body.p_changes}:p)};
   }else if(rpc==='farmi_register_inventory_loss'){
    const m=body.p_movement,lm=body.p_lot_movement;
    if(!m?.loss||body.p_patch||body.p_changed_products||m.stockBefore-m.stockAfter!==m.quantity)return json({code:'22023',message:'Invalid loss'},400);
    patch={products:fixture.products.map(p=>p.id===m.productId?{...p,stock:m.stockAfter}:p),inventoryMovements:[...(fixture.inventoryMovements??[]),m]};
    if(lm){patch.inventoryLots=fixture.inventoryLots.map(l=>l.id===lm.lotId?{...l,quantityRemaining:lm.stockAfter}:l);patch.lotKardex=[...(fixture.lotKardex??[]),lm];}
   }else if(url.pathname.endsWith('_product_delta')){
    const next=body.p_is_new?[...fixture.products,body.p_product]:fixture.products.map(p=>p.id===body.p_product.id?body.p_product:p);
    patch={products:next,...(body.p_movement?{inventoryMovements:[body.p_movement]}:{})};
   }else if(url.pathname.endsWith('_pos_sale_delta')){
    if(!body.p_sale||!Array.isArray(body.p_movements)||body.p_patch||body.p_changed_products)return json({code:'22023',message:'Invalid POS delta'},400);
    const numbering=fixture.settings?.documentNumbering??{};
    const nextNumber=Number(body.p_sale.invoiceNumber.slice(-8))+1;
    patch={settings:{...fixture.settings,documentNumbering:{...numbering,factura:{prefix:'FAC-',nextNumber}}},sales:[...(fixture.sales??[]),body.p_sale],inventoryMovements:[...(fixture.inventoryMovements??[]),...body.p_movements],products:fixture.products.map(p=>{const movement=body.p_movements.find(m=>m.productId===p.id);return movement?{...p,stock:movement.stockAfter}:p;})};
   }else if(Array.isArray(body.p_changed_products)){
    patch={...patch,products:fixture.products.map(p=>body.p_changed_products.find(next=>next.id===p.id)??p)};
   }
   if(!patch||typeof patch!=='object')return json({code:'22023',message:'Missing patch'},400);
   if(cashShiftFixture?.enabled&&Array.isArray(patch.sales)){
    const additions=patch.sales.filter(s=>!(fixture.sales??[]).some(old=>old.id===s.id)&&['minorista','mayorista'].includes(s.type));
    if(additions.some(s=>!cashShiftFixture.current||s.cashShiftId!==cashShiftFixture.current.id))return json({code:'42501',message:'POS requires the current open cash shift'},403);
    for(const sale of additions){const shift=cashShiftFixture.current;const cash=sale.payments?.length?sale.payments.filter(p=>p.kind==='cash').reduce((a,p)=>a+p.amount,0):sale.payment==='Efectivo'?sale.total:0;shift.expected+=cash;shift.incoming+=cash;shift.cashSales+=cash;shift.posSales++;shift.entries++;}
   }
   commits++;patches.push(patch);await gate;
   if(writeLatencyMs||writeBandwidthBytesPerMs)await new Promise(resolve=>setTimeout(resolve,writeLatencyMs+(writeBandwidthBytesPerMs?Math.ceil(requestBytes/writeBandwidthBytesPerMs):0)));
   writeMetrics.push({rpc,requestBytes,requestAt,responseReadyAt:Date.now()});
   if(deny)return json({code:'40001',message:'Inventory revision conflict',details:null,hint:null},409);
   if(persistFixture)Object.assign(fixture,structuredClone(patch));
   if(abandonSaleResponse&&Array.isArray(patch.sales)){
    // The test closes the original page before releasing the synthetic server gate.
    lostSaleCommitted=persistFixture;
    await route.abort().catch(()=>{});return;
   }
   if(orderLoseAck&&Array.isArray(patch.orders)&&!lostSaleCommitted){lostSaleCommitted=persistFixture;return json({code:'08006',message:'Simulated lost order acknowledgement'},503);}
   if(saleLoseAck&&Array.isArray(patch.sales)){lostSaleCommitted=persistFixture;return json({code:'08006',message:'Simulated lost sale acknowledgement'},503);}
   if(supplierReturnLoseAck&&Array.isArray(patch.supplierReturns)&&patch.supplierReturns.some(r=>r.status==='Enviado al proveedor')&&!lostSaleCommitted){lostSaleCommitted=persistFixture;return json({code:'08006',message:'Simulated lost supplier-return acknowledgement'},503);}
   if(returnLoseAck&&Array.isArray(patch.saleAdjustments)&&!lostSaleCommitted){lostSaleCommitted=persistFixture;return json({code:'08006',message:'Simulated lost return acknowledgement'},503);}
   return json({inventory_revision:'audit-rev-2',personal_revision:['farmi_register_inventory_loss','farmi_edit_pos_product'].includes(rpc)?body.p_personal_revision:'2026-12-01T16:00:00Z'});
  }
  return json(null);
 });
 return {commits:()=>commits,patches,writeMetrics,recoveryReads,invoiceNumberRequests,imageReads,historyReads,workspaceReads,workspaceWrites,workspaceSaved,release:()=>{if(!released){released=true;resolveCommit();}}};
}
async function openPos(page){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const response=await page.goto('/');
 expect(response?.status()).toBe(200);
 try{await expect(page.locator('.topbar')).toBeVisible({timeout:15000});}catch(error){console.log('Startup diagnostics:',JSON.stringify({url:page.url(),errors,body:(await page.locator('body').innerText()).slice(0,1200)}));throw error;}
 const mobileToggle=page.getByRole('button',{name:'Abrir menú',exact:true});
 if(await mobileToggle.isVisible()&&!(await page.locator('.app').evaluate(el=>el.classList.contains('mobile-menu-open'))))await mobileToggle.click();
 await page.locator('.sidebar').getByRole('button',{name:'POS Venta',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'Buscar o escanear código de producto'})).toBeVisible();
}
async function checkout(page,{beforeConfirm=()=>{}}={}){
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill('AUDIT-001');await search.press('Enter');
 await page.getByRole('button',{name:'Cobrar',exact:true}).click();
 // Fixture: one unit at L 20. The current checkout requires an explicit amount.
 const amount=page.getByRole('spinbutton',{name:'Monto entregado por el cliente',exact:true});
 await expect(amount).toBeVisible();
 await amount.fill('20');
 const confirm=page.getByRole('button',{name:'Confirmar cobro',exact:true});
 await beforeConfirm(confirm);
 await confirm.click();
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
 await selectInventoryPage(page);
 await expect(page.locator('.topbar h1')).toHaveText('Inventario');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
});
test('authenticated simulated POS waits for confirmation before printing',async({page})=>{
 const backend=await setup(page,{fixture:{
  ...empty,settings:{...printSettings,documentLayouts:{
   'pos-ticket':printFormatFixture('Ticket de caja personalizado','ticket'),
   'pos-letter':printFormatFixture('Factura POS en carta','carta'),
  }},
 }});
 try{
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await checkout(page);await expect.poll(backend.commits).toBe(1);
 expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
 await expect(page.getByRole('button',{name:'Confirmando guardado…'})).toBeDisabled();
 await expect(page.getByRole('button',{name:'Cerrar ventana de cobro',exact:true})).toBeDisabled();
 backend.release();
 await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
 await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
 await expect(page.getByRole('dialog',{name:'Cobro y emisión de factura'}).getByRole('status')).toContainText('Guardado:');
 const printed=page.locator('iframe[data-print-called="yes"]');
 const ticket=printed.first().contentFrame();
 await expect(ticket.locator('.receipt')).toContainText('Ticket de caja personalizado');
 await expect(ticket.locator('.receipt')).toContainText(product.name);
 const ticketCss=await ticket.locator('style').textContent();
 expect(ticketCss).toContain('@page{size:auto;margin:0}');
 expect(ticketCss).toContain('.receipt{width:72mm;');
 expect(ticketCss).toContain('body{width:80mm;min-height:0mm');
 const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
 await dialog.getByLabel('Formato de factura').selectOption('carta');
 await dialog.getByRole('button',{name:'Imprimir factura',exact:true}).click();
 await expect(printed).toHaveCount(2);
 const letter=printed.last().contentFrame();
 await expect(letter.locator('.receipt')).toContainText('Factura POS en carta');
 expect(await letter.locator('style').textContent()).toContain('@page{size:letter landscape;margin:13mm}');
 expect(backend.commits()).toBe(1);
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

test.describe('operational POS synthetic acceptance',()=>{
 for(const kind of ['pos','standard']){
  test('occasional customer name is saved and printed without registration in '+kind,async({page})=>{
   const registered={id:9301,name:'Cliente habitual de prueba',code:'CI-9301',phone:'00000000',rtn:'08011990000001',active:true,notes:''};
   const fixture=structuredClone({...empty,settings:printSettings,customers:[registered]});
   const backend=await setup(page,{fixture,persistFixture:true});backend.release();
   const standard=kind==='standard',name='María José & Asociados',rtn='08011990000002';
   await openPos(page);
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   if(standard)await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
   const input=page.getByRole('combobox',{name:'Cliente',exact:true});
   const tax=standard?page.locator('#standard-invoice-rtn'):page.getByLabel('RTN (opcional)',{exact:true});
   await input.fill(registered.name);
   await page.getByRole('option').filter({hasText:registered.name}).click();
   await expect(tax).toHaveValue(registered.rtn);
   await input.fill('  '+name+'  ');
   await expect(tax).toHaveValue('');
   const useName=page.getByRole('option',{name:/Usar nombre sin registrar/});
   await expect(useName).toBeVisible();
   // Direct typing suffices in standard; the POS explicit choice is also supported.
   if(!standard)await useName.click();
   await tax.fill(rtn);
   if(standard){
    await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
    await page.locator('.invoice-product-add').filter({hasText:product.name}).click();
    await page.getByRole('button',{name:'Imprimir factura',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
    await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
    await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('23');
    await dialog.getByLabel('Formato de impresión de factura estándar').selectOption('carta');
    await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   }else await checkout(page,{beforeConfirm:async()=>{await page.getByRole('dialog',{name:'Cobro y emisión de factura'}).getByLabel('Formato de factura').selectOption('ticket');}});
   await expect.poll(()=>fixture.sales.length).toBe(1);
   await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
   expect(fixture.sales[0].customer).toBe(name);
   expect(fixture.sales[0].customerRtn).toBe(rtn);
   expect(fixture.customers).toEqual([registered]);
   expect(backend.patches.every(patch=>!('customers' in patch))).toBe(true);
   let printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame();
   await expect(printed.locator('[data-layout-id="customer"]')).toContainText(name);
   await expect(printed.locator('[data-layout-id="customerRtn"]')).toContainText(rtn);
   if(!standard){
    await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
    await page.getByRole('button',{name:'Cerrar ventana de cobro',exact:true}).click();
   }
   if(standard)await expect(input).toHaveValue('Consumidor Final');
   else await expect(input).toHaveValue('');
   await expect(tax).toHaveValue('');
   await page.getByRole('button',{name:/Historial de documentos/}).click();
   const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
   await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
   const row=history.locator('tbody tr').filter({hasText:fixture.sales[0].invoiceNumber});
   await expect(row).toContainText(name);
   await row.getByRole('button',{name:'Ver detalle',exact:true}).click();
   await history.getByLabel('Formato de reimpresión de factura').selectOption(standard?'ticket':'carta');
   await history.getByRole('button',{name:'Reimprimir factura',exact:true}).click();
   await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(2);
   printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame();
   await expect(printed.locator('[data-layout-id="customer"]')).toContainText(name);
   await expect(printed.locator('[data-layout-id="customerRtn"]')).toContainText(rtn);
   expect(backend.commits()).toBe(1);
   expect(backend.invoiceNumberRequests).toEqual([kind]);
   expect(fixture.customers).toEqual([registered]);
  });
 }
  test('POS and standard invoices advance one counter across reloads',async({page})=>{
  const fixture=structuredClone({...empty,settings:printSettings});
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  for(const [i,kind] of ['pos','standard','pos'].entries()){
   await openPos(page);
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   if(kind==='pos')await checkout(page);
   else{
    await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
    await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
    await page.locator('.invoice-product-add').filter({hasText:product.name}).click();
    await page.getByRole('button',{name:'Imprimir factura',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
    await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
    await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('23');
    await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   }
   await expect.poll(()=>fixture.sales.length).toBe(i+1);
   await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBeGreaterThan(0);
   expect(fixture.settings.documentNumbering.factura.nextNumber).toBe(i+2);
  }
  expect(backend.invoiceNumberRequests).toEqual(['pos','standard','pos']);
  expect(fixture.sales.map(s=>s.invoiceNumber)).toEqual(['FAC-00000001','FAC-00000002','FAC-00000003']);
  expect(fixture.products[0].stock).toBe(2);
  expect(fixture.inventoryMovements).toHaveLength(3);
 });
 test('O01 O03 confirms once after double activation and records checkout stages',async({page})=>{
  const fixture=structuredClone({...empty,settings:printSettings});
  const backend=await setup(page,{fixture,persistFixture:true});
  try{
   await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
   await search.fill('AUDIT-001');await search.press('Enter');
   await page.getByRole('button',{name:'Cobrar',exact:true}).click();
   await page.getByRole('spinbutton',{name:'Monto entregado por el cliente',exact:true}).fill('20');
   const button=page.getByRole('button',{name:'Confirmar cobro',exact:true});
   await button.evaluate(el=>{el.click();el.click();});
   await expect.poll(backend.commits).toBe(1);
   await expect(page.getByRole('button',{name:'Confirmando guardado…'})).toBeDisabled();
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
   backend.release();
   await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
   await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
   const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
   const status=dialog.getByRole('status').filter({hasText:'Factura preparada:'});
   await expect(status).toContainText('Validación:');
   await expect(status).toContainText('Guardado:');
   await expect(status).toContainText('Formato:');
   expect(backend.commits()).toBe(1);
   expect(fixture.sales).toHaveLength(1);
   expect(fixture.products[0].stock).toBe(4);
   expect(fixture.inventoryMovements).toHaveLength(1);
   const number=fixture.sales[0].invoiceNumber;
   await dialog.getByRole('button',{name:'Imprimir factura',exact:true}).click();
   await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(2);
   expect(backend.commits()).toBe(1);
   expect(fixture.sales[0].invoiceNumber).toBe(number);
   expect(fixture.products[0].stock).toBe(4);
   console.log('FARMI_POS_OPERATIONAL O01 O03: simulated sale and explicit reprint passed; no physical output');
  }finally{backend.release();}
 });
 for(const method of ['Transferencia','Mixto','Crédito']){
  test('O02 O14 confirms '+method+' with exact sale and inventory effects',async({page})=>{
   const customer={id:9300,name:'Cliente sintético crédito',code:'CI-9300',phone:'',rtn:'',active:true,creditLimit:100,notes:''};
   const fixture=structuredClone({...empty,settings:printSettings,customers:[customer]});
   const backend=await setup(page,{fixture,persistFixture:true});
   try{
    await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
    const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
    await search.fill('AUDIT-001');await search.press('Enter');
    const customerInput=page.getByRole('combobox',{name:'Cliente',exact:true});
    if(method==='Crédito'){
     await customerInput.fill(customer.name);
     await page.getByRole('option').filter({hasText:customer.name}).click();
    }
    await page.getByRole('button',{name:'Cobrar',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
    const confirm=dialog.getByRole('button',{name:'Confirmar cobro',exact:true});
    if(method==='Mixto'){
     await dialog.getByRole('button',{name:'Pago combinado',exact:true}).click();
     const amounts=dialog.getByLabel('Monto (L)',{exact:true});
     await expect(amounts).toHaveCount(2);
     await amounts.nth(0).fill('12');
     await amounts.nth(1).fill('10');
     await expect(confirm).toBeDisabled();
     await dialog.getByLabel('Referencia',{exact:true}).fill('CI-TRANSFER-10');
    }else{
     await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption(method);
     if(method==='Transferencia')await dialog.getByRole('spinbutton',{name:'Monto entregado por el cliente'}).fill('20');
     else await expect(dialog.getByRole('spinbutton',{name:'Monto entregado por el cliente'})).toHaveCount(0);
    }
    await dialog.getByLabel('Formato de factura').selectOption(method==='Transferencia'?'carta':'ticket');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect.poll(backend.commits).toBe(1);
    expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
    backend.release();
    await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
    expect(backend.commits()).toBe(1);
    expect(fixture.sales).toHaveLength(1);
    const sale=fixture.sales[0];
    expect(sale).toMatchObject({payment:method,total:20,invoiceNumber:'FAC-00000001'});
    expect(fixture.products[0].stock).toBe(4);
    expect(fixture.inventoryMovements).toHaveLength(1);
    expect(fixture.inventoryMovements[0]).toMatchObject({referenceId:sale.id,quantity:1,stockBefore:5,stockAfter:4});
    if(method==='Crédito'){
     expect(fixture.receivables).toHaveLength(1);
     expect(fixture.receivables[0]).toMatchObject({saleId:sale.id,customer:customer.name,total:20,paid:0,dueDate:sale.dueDate});
     expect(sale.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
     expect(['farmi_save_catalog_delta','farmi_shared_inventory_commit']).toContain(backend.writeMetrics[0].rpc);
    }else{
     expect(fixture.receivables).toEqual([]);
     if(method==='Mixto'){
      expect(sale.payments).toEqual([{method:'Efectivo',kind:'cash',amount:10,received:12},{method:'Transferencia',kind:'other',amount:10,received:10,reference:'CI-TRANSFER-10'}]);
      expect(sale.posReceipt).toMatchObject({received:22,change:2});
      expect(['farmi_save_catalog_delta','farmi_shared_inventory_commit']).toContain(backend.writeMetrics[0].rpc);
     }
    }
    const printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame();
    await expect(printed.locator('.receipt')).toContainText(sale.invoiceNumber);
    if(method==='Transferencia')expect(await printed.locator('style').textContent()).toContain('@page{size:letter');
    console.log('FARMI_POS_OPERATIONAL O02 O14: '+method+' simulated sale passed; no physical output');
   }finally{backend.release();}
  });
 }
 test('O11 allocates earliest eligible lot and preserves other lots and opening history',async({page})=>{
  const date='2026-12-01T12:00:00Z';
  const lot=(id,expiry,qty)=>({id,productId:product.id,lotCode:id,expiry,receivedAt:date,supplier:'CI',unitCost:10,quantityReceived:qty,quantityRemaining:qty,sourceReference:'CI-OPEN',opening:true});
  const lots=[lot('CI-LATER','2099-12-31',3),lot('CI-FIRST','2098-12-31',2)];
  const openings=lots.map((l,i)=>({id:'CI-OPEN-'+i,lotId:l.id,productId:product.id,productName:product.name,lotCode:l.lotCode,expiry:l.expiry,type:'Apertura',quantity:l.quantityReceived,stockBefore:0,stockAfter:l.quantityReceived,unitCost:10,reference:'CI-OPEN',date}));
  const fixture=structuredClone({...empty,settings:printSettings,inventoryLots:lots,lotKardex:openings,fefoProductIds:[product.id]});
  const backend=await setup(page,{fixture,persistFixture:true});
  try{
   await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   await checkout(page);await expect.poll(backend.commits).toBe(1);
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
   backend.release();
   await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
   await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
   expect(backend.commits()).toBe(1);
   expect(fixture.sales).toHaveLength(1);
   expect(fixture.products[0].stock).toBe(4);
   expect(fixture.inventoryMovements).toHaveLength(1);
   expect(fixture.sales[0].lotAllocations).toEqual([{lotId:'CI-FIRST',lotCode:'CI-FIRST',expiry:'2098-12-31',quantity:1,unitCost:10}]);
   expect(fixture.inventoryLots).toEqual([lots[0],{...lots[1],quantityRemaining:1}]);
   expect(fixture.lotKardex.slice(0,2)).toEqual(openings);
   expect(fixture.lotKardex).toHaveLength(3);
   expect(fixture.lotKardex[2]).toMatchObject({lotId:'CI-FIRST',type:'Venta',quantity:1,stockBefore:2,stockAfter:1,reference:fixture.sales[0].invoiceNumber});
   expect(['farmi_save_catalog_delta','farmi_shared_inventory_commit']).toContain(backend.writeMetrics[0].rpc);
  }finally{backend.release();}
 });
 test('O10 POS calculates 15% and 18% after discounts, saves net profit and prints ISV',async({page})=>{
  const fixture=structuredClone({...empty,settings:printSettings,products:[{...product,taxEnabled:true,taxRate:15,priceIncludesTax:false},{...product,id:2,code:'AUDIT-018',name:'Producto 18',taxEnabled:true,taxRate:18,priceIncludesTax:false},{...product,id:3,code:'AUDIT-000',name:'Producto sin ISV',taxEnabled:false}]});
  const backend=await setup(page,{fixture,persistFixture:true});
  try{
   await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
   for(const code of ['AUDIT-001','AUDIT-001','AUDIT-018','AUDIT-000']){await search.fill(code);await search.press('Enter');}
   await page.getByRole('spinbutton',{name:'Porcentaje de descuento para Producto de auditoría',exact:true}).fill('10');
   const money=value=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(value);
   await expect(page.locator('.pos-summary-tax strong')).toContainText(money(9));
   await expect(page.locator('.checkout-grand-total strong')).toContainText(money(85));
   await expect(page.locator('.pos-sale-summary .summary-line').filter({hasText:'Utilidad estimada'})).toContainText(money(36));
   await page.getByRole('button',{name:'Cobrar',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
   await expect(dialog.locator('.pos-payment-tax')).toContainText(money(9));
   await expect(dialog.locator('.payment-modal-total')).toContainText(money(85));
   await dialog.getByRole('spinbutton',{name:'Monto entregado por el cliente',exact:true}).fill('100');
   await expect(dialog.locator('.payment-modal-change')).toContainText(money(15));
   await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   await expect.poll(backend.commits).toBe(1);
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
   backend.release();await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
   expect(fixture.sales).toHaveLength(1);
   const sale=fixture.sales[0];
   expect(sale).toMatchObject({type:'minorista',posPricingVersion:1,payment:'Efectivo',discountTotal:4,taxTotal:9,total:85,cost:40,profit:36});
   expect(sale.items[0]).toMatchObject({qty:2,unitPrice:18,baseUnitPrice:20,discountAmount:4,taxPercent:15,taxAmount:5.4,lineTotal:41.4,revenue:36});
   expect(sale.items[1]).toMatchObject({taxPercent:18,taxAmount:3.6,lineTotal:23.6});
   expect(sale.items[2]).toMatchObject({taxPercent:0,taxAmount:0,lineTotal:20});
   expect(fixture.products.map(p=>p.stock)).toEqual([3,4,4]);
   expect(fixture.inventoryMovements).toHaveLength(3);
   const printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame();
   await expect(printed.locator('.receipt')).toContainText('ISV');
   await expect(printed.locator('.receipt')).toContainText(money(9));
   await expect(printed.locator('.receipt')).toContainText(money(85));
   const breakdown=printed.locator('.fl-invoice-tax-pair');
   for(const [label,value] of [['Exento',20],['Gravado 15%',36],['ISV 15%',5.4],['Gravado 18%',20],['ISV 18%',3.6],['Importe exonerado',0]]){
    const row=breakdown.filter({has:printed.getByText(label,{exact:true})});
    await expect(row.locator('strong')).toHaveText(money(value));
   }
   expect(backend.commits()).toBe(1);
  }finally{backend.release();}
 });
 test('O10 POS refuses ambiguous tax-inclusive catalog pricing without writing',async({page})=>{
  const fixture=structuredClone({...empty,settings:printSettings,products:[{...product,taxEnabled:true,taxRate:15,priceIncludesTax:true}]});
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await checkout(page);
  await expect(page.getByRole('dialog',{name:'Cobro y emisión de factura'}).getByRole('alert')).toContainText('precio contiene ISV');
  expect(backend.commits()).toBe(0);
  expect(fixture.sales).toEqual([]);expect(fixture.products[0].stock).toBe(5);
  expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
 });
 test('O10 standard invoice calculates discounted taxable base and ISV before confirmed print',async({page})=>{
  const taxed={...product,taxEnabled:true,taxRate:15,priceIncludesTax:false};
  const fixture=structuredClone({...empty,settings:printSettings,products:[taxed]});
  const backend=await setup(page,{fixture,persistFixture:true});
  try{
   await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
   await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
   await page.locator('.invoice-product-add').filter({hasText:product.name}).click();
   await page.getByLabel('Cantidad de '+product.name,{exact:true}).fill('2');
   await page.getByLabel('Descuento de '+product.name,{exact:true}).fill('10');
   await expect(page.getByLabel('Impuesto de '+product.name,{exact:true})).toHaveValue('15');
   const money=value=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(value);
   await expect(page.locator('.invoice-summary-isv')).toContainText(money(5.4));
   await expect(page.locator('.invoice-total')).toContainText(money(41.4));
   await page.getByRole('button',{name:'Imprimir factura',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
   await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
   await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('50');
   await dialog.getByLabel('Formato de impresión de factura estándar').selectOption('carta');
   await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   await expect.poll(backend.commits).toBe(1);
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
   backend.release();
   await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
   expect(backend.commits()).toBe(1);
   expect(fixture.sales).toHaveLength(1);
   const sale=fixture.sales[0];
   expect(sale).toMatchObject({type:'factura_estandar',payment:'Efectivo',discountTotal:4,taxTotal:5.4,total:41.4,invoiceNumber:'FAC-00000001'});
   expect(sale.items).toHaveLength(1);
   expect(sale.items[0]).toMatchObject({productId:product.id,qty:2,baseUnitPrice:20,unitPrice:18,discountPercent:10,discountAmount:4,taxPercent:15,taxAmount:5.4,lineTotal:41.4,revenue:36});
   expect(sale.payments).toEqual([{method:'Efectivo',kind:'cash',amount:41.4,received:50}]);
   expect(fixture.products[0].stock).toBe(3);
   expect(fixture.inventoryMovements).toHaveLength(1);
   expect(fixture.inventoryMovements[0]).toMatchObject({referenceId:sale.id,quantity:2,stockBefore:5,stockAfter:3});
   expect(fixture.receivables).toEqual([]);
   const printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame();
   await expect(printed.locator('.receipt')).toContainText(sale.invoiceNumber);
   await expect(printed.locator('.receipt')).toContainText(money(41.4));
   const breakdown=printed.locator('.fl-invoice-tax-pair');
   for(const [label,value] of [['Exento',0],['Gravado 15%',36],['ISV 15%',5.4],['Gravado 18%',0],['ISV 18%',0],['Importe exonerado',0]]){
    const row=breakdown.filter({has:printed.getByText(label,{exact:true})});
    await expect(row.locator('strong')).toHaveText(money(value));
   }
   await expect(printed.locator('.receipt')).toContainText('No constituye una factura fiscal');
  }finally{backend.release();}
 });
 for(const kind of ['pos','standard']){
  test('O12 blocks '+kind+' when the central invoice range is exhausted',async({page})=>{
   const fixture=structuredClone({...empty,settings:printSettings});
   const original=structuredClone(fixture);
   const backend=await setup(page,{fixture,persistFixture:true,exhaustInvoiceRange:true});backend.release();
   await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   if(kind==='pos')await checkout(page);
   else{
    await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
    await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
    await page.locator('.invoice-product-add').filter({hasText:product.name}).click();
    await page.getByRole('button',{name:'Imprimir factura',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
    await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
    await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('23');
    await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   }
   await expect.poll(()=>backend.invoiceNumberRequests).toEqual([kind]);
   await expect(page.getByRole('dialog',{name:'Cobro y emisión de factura'}).getByRole('alert')).toContainText(/no se (pudo|confirmó)|correlativo|venta/i);
   expect(backend.commits()).toBe(0);
   expect(fixture).toEqual(original);
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
  });
 }
 for(const kind of ['pos','standard']){
  test('O06 '+kind+' keeps a confirmed invoice after QZ authorization failure and reprints from history without another sale',async({page})=>{
   const fixture=structuredClone({...empty,settings:{...printSettings,letterPrinterName:'CI-QZ-QUEUE',thermalPrinterName:''}});
   const backend=await setup(page,{fixture,persistFixture:true});
   const standard=kind==='standard';
   let certificateRequests=0;
   // Reject only the QZ certificate request; never contact a physical printer.
   await page.route('**/api/qz-certificate',async route=>{
    certificateRequests++;await route.fulfill({status:401,json:{error:'Synthetic QZ authorization failure'}});
   });
   try{
    await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
    if(standard){
     await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
     await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
     await page.locator('.invoice-product-add').filter({hasText:product.name}).click();
     await page.getByRole('button',{name:'Imprimir factura',exact:true}).click();
     const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
     await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
     await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('23');
     await dialog.getByLabel('Formato de impresión de factura estándar').selectOption('carta');
     await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
    }else{
     await checkout(page,{beforeConfirm:async()=>{await page.getByRole('dialog',{name:'Cobro y emisión de factura'}).getByLabel('Formato de factura').selectOption('carta');}});
    }
    await expect.poll(backend.commits).toBe(1);
    expect(fixture.sales).toHaveLength(0);
    expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
    backend.release();
    const feedback=standard?page:page.getByRole('dialog',{name:'Cobro y emisión de factura'});
    await expect(feedback.getByRole('alert').filter({hasText:/está guardada, pero no se pudo/})).toContainText('No se pudo validar el permiso de impresión');
    expect(certificateRequests).toBeGreaterThan(0);
    expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
    expect(fixture.sales).toHaveLength(1);
    expect(fixture.products[0].stock).toBe(4);
    expect(fixture.inventoryMovements).toHaveLength(1);
    const saved=structuredClone(fixture);
    if(!standard){
     await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
     await page.getByRole('button',{name:'Cerrar ventana de cobro',exact:true}).click();
    }
    await page.getByRole('button',{name:/Historial de documentos/}).click();
    const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
    await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
    const row=history.locator('tbody tr').filter({hasText:saved.sales[0].invoiceNumber});
    await expect(row).toHaveCount(1);
    await row.getByRole('button',{name:'Ver detalle',exact:true}).click();
    // Only the operator's explicit choice of an unconfigured ticket format
    // uses the simulated browser print path. There is no automatic fallback.
    await history.getByLabel('Formato de reimpresión de factura').selectOption('ticket');
    await history.getByRole('button',{name:'Reimprimir factura',exact:true}).click();
    await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
    const printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame().locator('.receipt');
    await expect(printed).toContainText(saved.sales[0].invoiceNumber);
    expect(backend.commits()).toBe(1);
    expect(backend.invoiceNumberRequests).toEqual([kind]);
    expect(fixture).toEqual(saved);
   }finally{backend.release();}
  });
 }
 test('O08 reprints an existing POS invoice from history without commercial writes',async({page})=>{
  const date=new Date().toISOString();
  const sale={id:9001,date,type:'minorista',invoiceNumber:'CI-HISTORY-9001',payment:'Efectivo',total:20,cost:10,profit:10,
   items:[{productId:product.id,productName:product.name,category:product.category,laboratory:product.laboratory,qty:1,unitCost:10,unitPrice:20,revenue:20,cost:10,profit:10}],
   posReceipt:{format:'ticket',customerPhone:'',customerAddress:'',ingredients:[],received:20,change:0}};
  const fixture=structuredClone({...empty,settings:printSettings,sales:[sale],products:[{...product,stock:4}],inventoryMovements:[{id:9002,productId:product.id,productName:product.name,date,type:'Venta',quantity:1,stockBefore:5,stockAfter:4,unitCost:10,referenceId:sale.id}]});
  const original=structuredClone(fixture);
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Historial de documentos',exact:true}).click();
  const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
  await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
  const row=history.locator('tbody tr').filter({hasText:sale.invoiceNumber});
  await expect(row).toHaveCount(1);
  await row.getByRole('button',{name:'Ver detalle',exact:true}).click();
  await expect(history.getByLabel('Formato de reimpresión de factura')).toHaveValue('ticket');
  await history.getByRole('button',{name:'Reimprimir factura',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);
  const printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame().locator('.receipt');
  await expect(printed).toContainText(sale.invoiceNumber);
  await expect(printed).toContainText(product.name);
  await expect(printed).toContainText('No constituye una factura fiscal');
  expect(backend.commits()).toBe(0);
  expect(fixture).toEqual(original);
  console.log('FARMI_POS_OPERATIONAL O08: history invoice reprint without commercial write; no physical output');
 });
 test('O05 standard invoice remains blocked after uncertain save and reload until reviewed discard',async({page})=>{
  const fixture=structuredClone({...empty,settings:printSettings});
  const backend=await setup(page,{fixture,persistFixture:true,saleLoseAck:true});
  try{
   await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   const openStandard=async()=>{await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);};
   const addLine=async()=>{await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);await page.locator('.invoice-product-add').filter({hasText:product.name}).click();};
   await openStandard();await addLine();
   await page.getByRole('button',{name:'Imprimir factura',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
   await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
   await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('23');
   await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   await expect.poll(backend.commits).toBe(1);
   const markerKey='farmi_standard_pending_checkout_11111111-1111-4111-8111-111111111111';
   expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),markerKey)).toMatchObject({draftId:'standard',attemptId:expect.any(String)});
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
   backend.release();
   await expect(dialog.getByRole('alert')).toContainText('No se confirmó el guardado');
   await expect(dialog.getByRole('button',{name:'Confirmar cobro',exact:true})).toBeDisabled();
   await expect.poll(()=>backend.recoveryReads.length,{timeout:10000}).toBeGreaterThan(0);
   const saved=structuredClone(fixture);
   expect(saved.sales).toHaveLength(1);
   expect(saved.products[0].stock).toBe(4);
   await page.reload();await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   await openStandard();await addLine();
   await expect(page.getByText('Factura pendiente de revisión.',{exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Imprimir factura',exact:true})).toBeDisabled();
   await expect(page.getByRole('button',{name:'Guardar pedido',exact:true})).toBeDisabled();
   await page.getByRole('button',{name:/Historial de documentos/}).click();
   const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
   await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
   await expect(history.locator('tbody tr').filter({hasText:saved.sales[0].invoiceNumber})).toHaveCount(1);
   await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();
   const discard=page.getByRole('button',{name:'Descartar factura revisada',exact:true});
   page.once('dialog',dialog=>dialog.dismiss());await discard.click();
   await expect(page.getByRole('button',{name:'Imprimir factura',exact:true})).toBeDisabled();
   page.once('dialog',dialog=>dialog.accept());await discard.click();
   await expect(page.getByText('Factura pendiente de revisión.',{exact:true})).toHaveCount(0);
   expect(await page.evaluate(key=>localStorage.getItem(key),markerKey)).toBeNull();
   await expect(page.locator('.standard-invoice-lines')).toHaveCount(0);
   await addLine();await expect(page.getByRole('button',{name:'Imprimir factura',exact:true})).toBeEnabled();
   expect(backend.commits()).toBe(1);
   expect(backend.invoiceNumberRequests).toEqual(['standard']);
   expect(fixture).toEqual(saved);
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
  }finally{backend.release();}
 });
 for(const kind of ['pos','standard'])for(const persisted of [true,false]){
  test('O05 '+kind+' closes the page during a pending sale ('+(persisted?'committed':'not committed')+') and requires reviewed recovery',async({page,context})=>{
   const fixture=structuredClone({...empty,settings:printSettings});
   const original=structuredClone(fixture);
   const backend=await setup(page,{fixture,persistFixture:persisted,routeScope:context,abandonSaleResponse:true});
   const standard=kind==='standard';
   const openStandard=async p=>{await visualNavigate(p,'Facturación','Facturación estándar','Facturación estándar',false);};
   const addLine=async p=>{await p.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);await p.locator('.invoice-product-add').filter({hasText:product.name}).click();};
   let reopened;
   try{
    await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
    if(standard){
     await openStandard(page);await addLine(page);
     await page.getByRole('button',{name:'Imprimir factura',exact:true}).click();
     const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
     await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
     await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('23');
     await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
    }else await checkout(page);
    await expect.poll(backend.commits).toBe(1);
    expect(fixture.sales).toHaveLength(0);
    expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
    await page.close();
    if(persisted){
     backend.release();
     await expect.poll(()=>fixture.sales.length).toBe(1);
    }
    const saved=structuredClone(fixture);
    expect(saved.products[0].stock).toBe(persisted?4:5);
    expect(saved.inventoryMovements).toHaveLength(persisted?1:0);
    if(!persisted)expect(saved).toEqual(original);
    reopened=await context.newPage();
    await openPos(reopened);await expect(reopened.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
    if(standard){await openStandard(reopened);await addLine(reopened);}
    const warning=standard?'Factura pendiente de revisión.':'Cobro pendiente de revisión.';
    const emit=reopened.getByRole('button',{name:standard?'Imprimir factura':'Cobrar',exact:true});
    await expect(reopened.getByText(warning,{exact:true})).toBeVisible();
    await expect(emit).toBeDisabled();
    await expect(reopened.getByRole('button',{name:'Guardar pedido',exact:true})).toBeDisabled();
    await reopened.getByRole('button',{name:/Historial de documentos/}).click();
    const history=reopened.getByRole('dialog',{name:'Historial de documentos',exact:true});
    await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
    if(persisted)await expect(history.locator('tbody tr').filter({hasText:saved.sales[0].invoiceNumber})).toHaveCount(1);
    else await expect(history.locator('tbody tr').filter({hasText:'FAC-00000001'})).toHaveCount(0);
    await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();
    const discard=reopened.getByRole('button',{name:standard?'Descartar factura revisada':'Descartar borrador revisado',exact:true});
    reopened.once('dialog',d=>d.dismiss());await discard.click();
    await expect(emit).toBeDisabled();
    if(!persisted){
     // A history without a matching invoice is NOT proof that an in-flight write failed.
     // Cancel review while the synthetic request is still in flight, then settle it without persistence.
     expect(backend.writeMetrics).toHaveLength(0);
     expect(fixture).toEqual(original);
     backend.release();
     await expect.poll(()=>backend.writeMetrics.length).toBe(1);
     expect(fixture).toEqual(original);
     await expect(reopened.getByText(warning,{exact:true})).toBeVisible();
     await expect(emit).toBeDisabled();
     await reopened.getByRole('button',{name:/Historial de documentos/}).click();
     await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
     await expect(history.locator('tbody tr').filter({hasText:'FAC-00000001'})).toHaveCount(0);
     await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();
    }
    reopened.once('dialog',d=>d.accept());await discard.click();
    await expect(reopened.getByText(warning,{exact:true})).toHaveCount(0);
    if(standard)await addLine(reopened);
    else{
     const search=reopened.getByRole('textbox',{name:'Buscar o escanear código de producto'});
     await search.fill(product.code);await search.press('Enter');
    }
    await expect(emit).toBeEnabled();
    expect(backend.commits()).toBe(1);
    expect(backend.writeMetrics).toHaveLength(1);
    expect(backend.invoiceNumberRequests).toEqual([kind]);
    expect(fixture).toEqual(saved);
    expect(await reopened.evaluate(()=>window.__auditPrints)).toBe(0);
   }finally{backend.release();if(reopened)await reopened.close();}
  });
 }
 test('O05 lost sale acknowledgement never prints or automatically replays',async({page})=>{
  const fixture=structuredClone({...empty,settings:printSettings});
  const backend=await setup(page,{fixture,persistFixture:true,saleLoseAck:true});
  try{
   await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   await checkout(page);await expect.poll(backend.commits).toBe(1);
   backend.release();
   await expect(page.getByText('Error de sincronización',{exact:true}).first()).toBeVisible();
   await expect(page.getByRole('button',{name:'Confirmar cobro',exact:true})).toBeDisabled();
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
   expect(backend.commits()).toBe(1);
   expect(fixture.sales).toHaveLength(1);
   expect(fixture.products[0].stock).toBe(4);
   expect(fixture.inventoryMovements).toHaveLength(1);
   // The advanced server revision must not silently unlock the stale draft.
   await expect.poll(()=>backend.recoveryReads.length,{timeout:10000}).toBeGreaterThan(0);
   await expect(page.getByText('Error de sincronización',{exact:true}).first()).toBeVisible();
   await expect(page.getByRole('button',{name:'Confirmar cobro',exact:true})).toBeDisabled();
   expect(backend.commits()).toBe(1);
   const saved=structuredClone(fixture);
   const number=saved.sales[0].invoiceNumber;
   await page.reload();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   const pos=page.getByRole('button',{name:'POS Venta',exact:true});
   await pos.click();
   await page.getByRole('button',{name:'Historial de documentos',exact:true}).click();
   const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
   await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
   await expect(history.locator('tbody tr').filter({hasText:number})).toHaveCount(1);
   expect(backend.commits()).toBe(1);
   expect(backend.invoiceNumberRequests).toEqual(['pos']);
   expect(fixture).toEqual(saved);
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
   // Explicit recovery is a history read, not an automatic replay.
   await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();
   await expect(page.getByText('Cobro pendiente de revisión.',{exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toBeDisabled();
   await expect(page.getByRole('button',{name:'Guardar pedido',exact:true})).toBeDisabled();
   const discard=page.getByRole('button',{name:'Descartar borrador revisado',exact:true});
   page.once('dialog',dialog=>dialog.dismiss());
   await discard.click();
   await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toBeDisabled();
   page.once('dialog',dialog=>dialog.accept());
   await discard.click();
   await expect(page.getByText('Cobro pendiente de revisión.',{exact:true})).toHaveCount(0);
   await expect(page.getByText('Agrega productos para iniciar la venta.',{exact:true})).toBeVisible();
   expect(backend.commits()).toBe(1);
   expect(fixture).toEqual(saved);
   await page.reload();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   await page.getByRole('button',{name:'POS Venta',exact:true}).click();
   await expect(page.getByText('Agrega productos para iniciar la venta.',{exact:true})).toBeVisible();
   const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
   await search.fill('AUDIT-001');await search.press('Enter');
   await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toBeEnabled();
   expect(backend.commits()).toBe(1);
   console.log('FARMI_POS_OPERATIONAL O05: durable block after reload, explicit reviewed discard and no commercial replay');
  }finally{backend.release();}
 });
});
test.describe('inventory loss registration',()=>{
 test.skip(process.env.VITE_FARMI_INVENTORY_LOSSES!=='true','Experimental inventory losses only on isolated synthetic CI');
 async function openLossFromCatalog(page,query,changeProduct=false){
  const panel=page.getByRole('region',{name:'Pérdidas y bajas de inventario',exact:true});
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button',{name:'Registrar pérdida',exact:true})).toHaveCount(0);
  const search=panel.getByLabel('Buscar pérdidas',{exact:true});
  await search.fill(query);
  await expect(panel.getByRole('region',{name:'Productos del catálogo'}).locator('.pos-result-add')).toHaveCount(1);
  await search.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Registrar pérdida',exact:true});
  await expect(dialog.getByRole('region',{name:'Producto seleccionado'})).toBeVisible();
  if(changeProduct)await dialog.getByRole('button',{name:'Cambiar',exact:true}).click();
  return dialog;
 }

 test('loss explicitly allows próximo a vencer and preserves actual date and exact stock',async({page})=>{
  test.skip(process.env.VITE_FARMI_LOSSES_SIMULATION==='true','Requires active fixture');
  const expiry=new Date(Date.now()+15*86400000).toISOString().slice(0,10);
  const target={...product,name:'Baja próxima a vencer',expiry};
  const fixture=structuredClone({...empty,products:[target]});
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  await openPos(page);await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');
  const dialog=await openLossFromCatalog(page,target.code);
  const reason=dialog.getByLabel('Motivo de pérdida',{exact:true});
  const review=dialog.getByRole('button',{name:'Revisar baja',exact:true});
  await dialog.getByLabel('Cantidad en unidades base',{exact:true}).fill('1');
  await reason.selectOption('Vencimiento');
  await expect(review).toBeDisabled();
  await reason.selectOption('Próximo a vencer');
  await expect(dialog.getByLabel('Fecha de vencimiento',{exact:true})).toHaveValue(expiry);
  await expect(dialog.getByLabel('Fecha de vencimiento',{exact:true})).not.toBeEditable();
  await expect(review).toBeEnabled();
  await review.click();
  const confirmation=dialog.getByRole('region',{name:'Confirmación de baja'});
  await expect(confirmation).toContainText('Próximo a vencer');
  await expect(confirmation).toContainText(expiry);
  await dialog.getByRole('button',{name:'Confirmar baja',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.products[0]).toMatchObject({stock:4,expiry});
  expect(fixture.inventoryMovements[0].loss).toMatchObject({reason:'Próximo a vencer',expiry,note:''});
  expect(backend.commits()).toBe(1);
  await expect(page.getByRole('region',{name:'Historial de pérdidas'})).toContainText('Próximo a vencer');
 });
 test('loss can be completed without observations and still records reason and reference',async({page})=>{
  test.skip(process.env.VITE_FARMI_LOSSES_SIMULATION==='true','Requires active fixture');
  const target={...product,name:'Baja sin observación',expiry:'2020-01-01'};
  const fixture=structuredClone({...empty,products:[target]});
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  await openPos(page);await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');
  const dialog=await openLossFromCatalog(page,target.code);
  await expect(dialog.getByLabel('Observaciones',{exact:true})).not.toHaveAttribute('required','');
  await dialog.getByLabel('Cantidad en unidades base',{exact:true}).fill('1');
  await expect(dialog.getByRole('button',{name:'Revisar baja',exact:true})).toBeEnabled();
  await dialog.getByRole('button',{name:'Revisar baja',exact:true}).click();
  await expect(dialog.getByRole('region',{name:'Confirmación de baja'})).toContainText('Sin observaciones');
  await dialog.getByRole('button',{name:'Confirmar baja',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.products[0].stock).toBe(4);expect(fixture.inventoryMovements[0].loss).toMatchObject({reason:'Vencimiento',note:''});
  expect(fixture.inventoryMovements[0].note).toMatch(/Baja de inventario · Vencimiento · BAJA-/);expect(backend.commits()).toBe(1);
 });
 test('loss flow has a POS-style lookup and calendar for a missing recorded expiry',async({page})=>{
  test.skip(process.env.VITE_FARMI_LOSSES_SIMULATION==='true','Requires active fixture');
  const target={...product,name:'Sin vencimiento registrado',expiry:'',lot:''};
  const fixture=structuredClone({...empty,products:[target]});
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  await openPos(page);await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');
  const dialog=await openLossFromCatalog(page,target.code,true);
  const search=dialog.getByLabel('Buscar producto para baja',{exact:true});
  await expect(dialog.getByRole('listbox',{name:'Productos encontrados'})).toHaveCount(0);
  await search.fill(target.code);
  await expect(dialog.getByRole('listbox',{name:'Productos encontrados'}).getByRole('option',{name:/Sin vencimiento registrado/})).toBeVisible();
  await search.press('Enter');
  await expect(search).toHaveCount(0);
  await expect(dialog.getByRole('region',{name:'Producto seleccionado'})).toContainText(target.name);
  const expiry=dialog.getByLabel('Fecha de vencimiento',{exact:true});
  await expect(expiry).toHaveAttribute('type','date');await expect(expiry).toBeEditable();
  await expiry.press('Alt+ArrowDown');
  await expect(page.locator('.farmi-calendar-popup:popover-open')).toBeVisible();
  await expiry.press('Escape');
  await expiry.fill('2020-01-01');
  await dialog.getByLabel('Motivo de pérdida',{exact:true}).selectOption('Vencimiento');
  await dialog.getByLabel('Cantidad en unidades base',{exact:true}).fill('1');
  await dialog.getByLabel('Observaciones',{exact:true}).fill('Fecha del envase sintético');
  await dialog.getByRole('button',{name:'Revisar baja',exact:true}).click();
  await expect(dialog.getByRole('region',{name:'Confirmación de baja'})).toContainText('2020-01-01');
  await dialog.getByRole('button',{name:'Confirmar baja',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.products[0].expiry).toBe('');expect(fixture.products[0].stock).toBe(4);
  expect(fixture.inventoryMovements[0].loss).toMatchObject({expiry:'2020-01-01',expirySource:'observed'});expect(backend.commits()).toBe(1);
  await expect(page.getByRole('row').filter({hasText:target.name})).toContainText('2020-01-01 · Observado');
 });
 test('loss registration uses a single picker, visible stock and in-window confirmation',async({page})=>{
  test.skip(process.env.VITE_FARMI_LOSSES_SIMULATION==='true','Requires active fixture');
  const target={...product,name:'Producto para baja',expiry:'2099-12-31',lot:'CI-FLOW'};
  const lot={id:'CI-FLOW',productId:target.id,lotCode:'CI-FLOW',expiry:target.expiry,receivedAt:'2026-01-01',supplier:'CI',unitCost:7.25,quantityReceived:5,quantityRemaining:5,sourceReference:'CI',opening:true};
  const fixture=structuredClone({...empty,products:[target],inventoryLots:[lot],fefoProductIds:[target.id],lotKardex:[]});
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  await openPos(page);await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');
  const dialog=await openLossFromCatalog(page,target.code,true);
  const search=dialog.getByLabel('Buscar producto para baja',{exact:true});
  await search.fill(target.code);
  await expect(dialog.getByRole('listbox',{name:'Productos encontrados'}).getByRole('option',{name:/Producto para baja/})).toBeVisible();
  await search.press('Enter');
  const selected=dialog.getByRole('region',{name:'Producto seleccionado'});
  await expect(selected).toContainText(target.name);await expect(selected).toContainText('5 unidades');
  await expect(dialog.getByLabel('Lote',{exact:true})).toHaveValue(lot.id);
  await expect(dialog.getByLabel('Fecha de vencimiento',{exact:true})).not.toBeEditable();
  await expect(dialog.getByLabel('Motivo de pérdida',{exact:true})).toHaveValue('');
  await dialog.getByLabel('Motivo de pérdida',{exact:true}).selectOption('Vencimiento');
  await expect(dialog.getByRole('alert')).toContainText('no está vencido');
  await dialog.getByLabel('Motivo de pérdida',{exact:true}).selectOption('Rotura');
  const quantity=dialog.getByLabel('Cantidad en unidades base',{exact:true});
  await quantity.fill('6');await expect(dialog.getByRole('alert')).toContainText('5 unidades');
  await quantity.fill('2');
  await dialog.getByLabel('Observaciones',{exact:true}).fill('Prueba ficticia');
  await expect(dialog.getByRole('button',{name:'Revisar baja',exact:true})).toBeEnabled();
  await dialog.getByRole('button',{name:'Revisar baja',exact:true}).click();
  const review=dialog.getByRole('region',{name:'Confirmación de baja'});
  await expect(review).toContainText('14.50');expect(backend.commits()).toBe(0);
  await dialog.screenshot({path:'test-results/loss-flow-review-desktop.png'});
  await page.setViewportSize({width:390,height:844});
  await expect(dialog.getByRole('button',{name:'Confirmar baja',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(392);
  await dialog.screenshot({path:'test-results/loss-flow-review-mobile.png'});
  await page.setViewportSize({width:1440,height:900});
  await dialog.getByRole('button',{name:'Volver',exact:true}).click();
  await expect(quantity).toHaveValue('2');
  await dialog.getByRole('button',{name:'Revisar baja',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirmar baja',exact:true}).click();
  await expect(dialog).toHaveCount(0);expect(backend.commits()).toBe(1);
  expect(fixture.products[0].stock).toBe(3);expect(fixture.inventoryLots[0].quantityRemaining).toBe(3);expect(fixture.expenses).toEqual([]);
 });
 test('authorizes an expired lot loss once, with exact cost and persisted history',async({page})=>{
  test.skip(process.env.VITE_FARMI_LOSSES_SIMULATION==='true','Simulation build must not persist losses');
  const expired={...product,expiry:'2020-01-01',lot:'CI-EXPIRED'};
  const lot={id:'CI-EXPIRED',productId:product.id,lotCode:'CI-EXPIRED',expiry:expired.expiry,receivedAt:'2019-01-01',supplier:'CI',unitCost:7.25,quantityReceived:5,quantityRemaining:5,sourceReference:'CI',opening:true};
  const fixture=structuredClone({...empty,products:[expired],inventoryLots:[lot],lotKardex:[],fefoProductIds:[product.id]});
  const backend=await setup(page,{fixture,persistFixture:true});
  const openLosses=async()=>{await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');};
  try{
   await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();await openLosses();
   const dialog=await openLossFromCatalog(page,product.code);
   await dialog.getByLabel('Lote',{exact:true}).selectOption(lot.id);
   await dialog.getByLabel('Observaciones',{exact:true}).fill('Prueba sintética de vencimiento');
   const quantity=dialog.getByLabel('Cantidad en unidades base',{exact:true}),authorize=dialog.getByRole('button',{name:'Revisar baja',exact:true});
   await quantity.fill('6');await expect(authorize).toBeDisabled();expect(backend.commits()).toBe(0);
   await quantity.fill('2');await expect(authorize).toBeEnabled();
   await authorize.click();await dialog.getByRole('button',{name:'Volver',exact:true}).click();expect(backend.commits()).toBe(0);
   await authorize.click();await dialog.getByRole('button',{name:'Confirmar baja',exact:true}).click();await expect.poll(backend.commits).toBe(1);
   await expect(dialog.getByRole('button',{name:'Confirmando…',exact:true})).toBeDisabled();
   expect(fixture.products[0].stock).toBe(5);
   backend.release();await expect(dialog).toHaveCount(0);
   expect(fixture.products[0].stock).toBe(3);expect(fixture.inventoryLots[0].quantityRemaining).toBe(3);
   expect(backend.writeMetrics[0].rpc).toBe('farmi_register_inventory_loss');
   expect(fixture.inventoryMovements).toHaveLength(1);expect(fixture.inventoryMovements[0].loss).toMatchObject({reason:'Vencimiento',totalCost:14.5,lotId:lot.id});
   expect(fixture.lotKardex).toHaveLength(1);expect(fixture.lotKardex[0]).toMatchObject({stockBefore:5,stockAfter:3,unitCost:7.25});
   expect(fixture.sales).toEqual([]);expect(fixture.expenses).toEqual([]);
   await expect(page.getByRole('row').filter({hasText:'Prueba sintética de vencimiento'})).toHaveCount(1);
   await page.reload();await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();await openLosses();
   await expect(page.getByRole('row').filter({hasText:'Prueba sintética de vencimiento'})).toHaveCount(1);
   expect(backend.commits()).toBe(1);
  }finally{backend.release();}
 });
 test('rejected loss stays unconfirmed and never falls back to a generic write',async({page})=>{
  test.skip(process.env.VITE_FARMI_LOSSES_SIMULATION==='true','Requires write-enabled fixture');
  const expired={...product,expiry:'2020-01-01',lot:'CI-REJECT'};
  const fixture=structuredClone({...empty,products:[expired]});
  const original=structuredClone(fixture);
  const backend=await setup(page,{fixture,deny:true,persistFixture:true});backend.release();
  await openPos(page);await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');
  const dialog=await openLossFromCatalog(page,product.code);
  await dialog.getByLabel('Observaciones',{exact:true}).fill('Rechazo sintético');
  await dialog.getByLabel('Cantidad en unidades base',{exact:true}).fill('1');
  await dialog.getByRole('button',{name:'Revisar baja',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirmar baja',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('No se confirmó la baja');
  await expect(dialog.getByRole('button',{name:'Confirmar baja',exact:true})).toBeDisabled();
  expect(backend.commits()).toBe(1);expect(backend.writeMetrics[0].rpc).toBe('farmi_register_inventory_loss');expect(fixture).toEqual(original);
 });
 test('Testing simulation calculates loss and never writes commercial data',async({page})=>{
  test.skip(process.env.VITE_FARMI_LOSSES_SIMULATION!=='true','Requires the simulation-only synthetic build');
  const expired={...product,expiry:'2020-01-01',lot:'CI-SIM'};
  const lot={id:'CI-SIM',productId:product.id,lotCode:'CI-SIM',expiry:expired.expiry,receivedAt:'2019-01-01',supplier:'CI',unitCost:7.25,quantityReceived:5,quantityRemaining:5,sourceReference:'CI',opening:true};
  const fixture=structuredClone({...empty,products:[expired],inventoryLots:[lot],lotKardex:[],fefoProductIds:[product.id]});
  const original=structuredClone(fixture),backend=await setup(page,{fixture,persistFixture:true});backend.release();
  const openLosses=async()=>{await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');};
  await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();await openLosses();
  await expect(page.getByText(/Vista de Testing: permite simular la baja/)).toBeVisible();
  const dialog=await openLossFromCatalog(page,product.code);
  await dialog.getByLabel('Lote',{exact:true}).selectOption(lot.id);
  await dialog.getByLabel('Observaciones',{exact:true}).fill('Simulación CI sin persistencia');
  const quantity=dialog.getByLabel('Cantidad en unidades base',{exact:true}),simulate=dialog.getByRole('button',{name:'Simular baja',exact:true});
  await quantity.fill('6');await expect(simulate).toBeDisabled();
  await quantity.fill('2');await expect(simulate).toBeEnabled();
  await expect(dialog.getByRole('button',{name:'Revisar baja',exact:true})).toHaveCount(0);
  await simulate.click();await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Simulación completada: 2 unidades/)).toContainText('No se guardó ni descontó inventario.');
  await expect(page.getByText('No hay pérdidas registradas para estos filtros.')).toBeVisible();
  expect(backend.commits()).toBe(0);expect(fixture).toEqual(original);
  await page.reload();await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();await openLosses();
  await expect(page.getByText('No hay pérdidas registradas para estos filtros.')).toBeVisible();
  expect(backend.commits()).toBe(0);expect(fixture).toEqual(original);
 });
 test('searches the complete catalog and explains zero stock in the loss dialog',async({page})=>{
  const extras=Array.from({length:130},(_,i)=>({...product,id:1000+i,code:'CI-EXTRA-'+i,name:'Producto adicional '+i}));
  const target={...product,id:2000,code:'CI-ACIDO-123',name:'Ácido fólico de prueba',stock:0};
  const fixture=structuredClone({...empty,products:[...extras,target]});
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await selectInventoryPage(page);
  await selectInventoryPage(page,'Pérdidas y bajas');
  const dialog=await openLossFromCatalog(page,target.code,true);
  await expect(dialog.getByText(/Escribe un nombre, código/)).toBeVisible();
  await dialog.getByLabel('Buscar producto para baja',{exact:true}).fill('folico acido');
  await expect(dialog.getByText(/1 productos encontrados/)).toBeVisible();
  await dialog.getByRole('listbox',{name:'Productos encontrados'}).getByRole('option',{name:/Ácido fólico de prueba/}).click();
  await expect(dialog.getByRole('alert')).toContainText('Sin existencias');
  await expect(dialog.getByRole('button',{name:/^(Simular baja|Revisar baja)$/})).toBeDisabled();
  await dialog.getByRole('button',{name:'Cambiar',exact:true}).click();
  await dialog.getByLabel('Buscar producto para baja',{exact:true}).fill('CI-ACIDO-123');
  await expect(dialog.getByText(/1 productos encontrados/)).toBeVisible();
  expect(backend.commits()).toBe(0);
 });
 test('losses search shows catalog products without prior losses and supports selection by click and Enter',async({page})=>{
  const target={...product,id:2500,name:'Ácido fólico de catálogo',code:'CI-SEARCH-2500',lot:'LEGACY'};
  const lot={id:'CI-SEARCH-LOT',productId:target.id,lotCode:'LOTE-REAL-2026',expiry:'2020-01-01',receivedAt:'2019-01-01',supplier:'CI',unitCost:10,quantityReceived:5,quantityRemaining:5,opening:true,sourceReference:'CI'};
  const fixture={...empty,products:[product,target],inventoryLots:[lot],fefoProductIds:[target.id],inventoryMovements:[]};
  const backend=await setup(page,{fixture});backend.release();
  await openPos(page);await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');
  const panel=page.getByRole('region',{name:'Pérdidas y bajas de inventario'});
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button',{name:'Registrar pérdida',exact:true})).toHaveCount(0);
  const search=panel.getByLabel('Buscar pérdidas',{exact:true});
  await search.fill('folico acido');
  const catalog=panel.getByRole('region',{name:'Productos del catálogo'});
  await expect(catalog.getByRole('button',{name:/Registrar pérdida de Ácido fólico de catálogo/})).toBeVisible();
  await expect(panel.getByText('No hay pérdidas registradas para estos filtros.')).toBeVisible();
  await catalog.getByRole('button',{name:/Registrar pérdida de Ácido fólico de catálogo/}).click();
  const dialog=page.getByRole('dialog',{name:'Registrar pérdida',exact:true});
  await expect(dialog.getByRole('region',{name:'Producto seleccionado'})).toContainText(target.name);
  await expect(dialog.getByLabel('Lote',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Cambiar',exact:true}).click();
  await dialog.getByLabel('Buscar producto para baja',{exact:true}).fill('LOTE-REAL-2026');
  await expect(dialog.getByRole('listbox',{name:'Productos encontrados'}).getByRole('option',{name:/Ácido fólico de catálogo/})).toBeVisible();
  await dialog.getByLabel('Buscar producto para baja',{exact:true}).press('Enter');
  await expect(dialog.getByRole('region',{name:'Producto seleccionado'})).toContainText(target.name);
  await expect(dialog.getByRole('button',{name:/^(Revisar baja|Simular baja)$/})).toBeDisabled();
  await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
  await search.fill('CI-SEARCH-2500');await expect(catalog.getByRole('button',{name:/Registrar pérdida de Ácido fólico de catálogo/})).toBeVisible();
  await search.press('Enter');await expect(dialog.getByRole('region',{name:'Producto seleccionado'})).toContainText(target.name);
  await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await expect(catalog.getByRole('button',{name:/Registrar pérdida de Ácido fólico de catálogo/})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(392);
  expect(backend.commits()).toBe(0);
 });
 test('loss catalog results reuse the POS row layout rather than outlined action buttons',async({page})=>{
  const products=Array.from({length:12},(_,i)=>({...product,id:900+i,code:'CI-AN-'+i,name:'AN producto de prueba presentación extensa '+i,stock:i+1}));
  const backend=await setup(page,{fixture:{...empty,products}});backend.release();
  await openPos(page);await selectInventoryPage(page);await selectInventoryPage(page,'Pérdidas y bajas');
  await page.getByLabel('Buscar pérdidas',{exact:true}).fill('an producto');
  const catalog=page.getByRole('region',{name:'Productos del catálogo'});
  const rows=catalog.locator('.results .pos-result-row');
  await expect(rows).toHaveCount(6);
  const button=rows.first().locator('.pos-result-add');
  await expect(button).toBeVisible();
  const geometry=async()=>button.evaluate(el=>{
   const b=el.getBoundingClientRect(),copy=el.querySelector('.pos-result-copy').getBoundingClientRect(),side=el.querySelector('.losses-result-stock').getBoundingClientRect();
   return {left:copy.left-b.left,right:b.right-side.right,stock:side.x-b.x,width:b.width,border:parseFloat(getComputedStyle(el).borderLeftWidth),textAlign:getComputedStyle(el).textAlign};
  });
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:900});
   const g=await geometry();
   expect(g.left).toBeLessThan(100);expect(g.right).toBeLessThan(25);expect(g.stock).toBeGreaterThan(g.width/2);expect(g.border).toBeLessThan(1);expect(g.textAlign).toBe('left');
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
   await catalog.screenshot({path:'test-results/loss-pos-results-'+width+'.png'});
  }
  await button.click();const dialog=page.getByRole('dialog',{name:'Registrar pérdida',exact:true});
  await expect(dialog.getByRole('region',{name:'Producto seleccionado'})).toBeVisible();expect(backend.commits()).toBe(0);
  await dialog.getByRole('button',{name:'Cambiar',exact:true}).click();await dialog.getByLabel('Buscar producto para baja',{exact:true}).fill('an producto');
  await expect(dialog.getByRole('listbox',{name:'Productos encontrados'}).locator('.pos-result-row')).toHaveCount(6);
  await expect(dialog.getByRole('listbox').getByRole('option').first()).toBeVisible();expect(backend.commits()).toBe(0);
 });
 test('losses page uses compact shared filters and fits desktop and mobile',async({page})=>{
  const backend=await setup(page,{fixture:structuredClone(empty)});backend.release();
  await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await selectInventoryPage(page);
  await selectInventoryPage(page,'Pérdidas y bajas');
  const panel=page.getByRole('region',{name:'Pérdidas y bajas de inventario',exact:true});
  await expect(panel.getByRole('group',{name:'Filtros de pérdidas'})).toBeVisible();
  await expect(panel.getByLabel('Mes de pérdidas',{exact:true})).toBeVisible();
  await expect(panel.getByLabel('Filtrar por motivo',{exact:true})).toBeVisible();
  await expect(panel.locator('.losses-metric')).toHaveCount(4);
  const metrics=await panel.locator('.losses-metrics').boundingBox();
  expect(metrics.height).toBeLessThan(90);
  const search=await panel.getByLabel('Buscar pérdidas',{exact:true}).boundingBox();
  const pdf=await panel.getByRole('button',{name:'Descargar PDF',exact:true}).boundingBox();
  expect(Math.abs(search.y-pdf.y)).toBeLessThan(25);
  await panel.getByLabel('Limpiar filtros',{exact:true}).click();
  await expect(panel.getByLabel('Mes de pérdidas',{exact:true})).toHaveValue('');
  await expect(panel.getByText('No hay pérdidas registradas para estos filtros.')).toBeVisible();
  expect(await panel.locator('.losses-table-wrap').evaluate(e=>e.scrollWidth<=e.clientWidth+2)).toBe(true);
  await panel.screenshot({path:'test-results/losses-desktop.jpg',type:'jpeg'});
  await page.setViewportSize({width:390,height:844});
  await expect(panel.getByRole('group',{name:'Filtros de pérdidas'})).toBeVisible();
  expect(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2)).toBe(true);
  await panel.screenshot({path:'test-results/losses-mobile.jpg',type:'jpeg'});
  expect(backend.commits()).toBe(0);
 });
 test('read-only session cannot authorize a loss',async({page})=>{
  const backend=await setup(page,{readOnly:true,fixture:structuredClone({...empty,products:[product]})});backend.release();
  await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await selectInventoryPage(page);
  await selectInventoryPage(page,'Pérdidas y bajas');
  const panel=page.getByRole('region',{name:'Pérdidas y bajas de inventario',exact:true});await expect(panel).toBeVisible();
  await expect(panel.getByRole('button',{name:'Registrar pérdida',exact:true})).toHaveCount(0);
  const search=panel.getByLabel('Buscar pérdidas',{exact:true});await search.fill(product.code);await search.press('Enter');
  await expect(panel.getByRole('region',{name:'Productos del catálogo'})).toHaveCount(0);
  await expect(page.getByRole('dialog',{name:'Registrar pérdida',exact:true})).toHaveCount(0);expect(backend.commits()).toBe(0);
 });
});
async function enterPurchase(page,{submit=true,expiry='2099-12-31'}={}){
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
 await page.getByLabel('Fecha de vencimiento de Producto de auditoría',{exact:true}).fill(expiry);
 await page.getByLabel('Número de lote de Producto de auditoría',{exact:true}).fill('AUDIT-LOTE');
 await expect(page.getByRole('button',{name:'Recibir compra',exact:true})).toBeEnabled();
 if(submit)await page.getByRole('button',{name:'Recibir compra',exact:true}).click();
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
   expect(patch.purchaseCostHistory[0]).toMatchObject({lotCode:'AUDIT-LOTE',expiry:'2099-12-31',quantity:1});
   expect(patch.inventoryMovements[0].note).toContain('AUDIT-LOTE');
   expect(patch.inventoryLots??[]).toHaveLength(0);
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
   await expect(page.locator('.hr-page-head').getByRole('heading',{name:'Recursos Humanos',exact:true})).toHaveCount(0);
   await expect(page.getByText('Información interna',{exact:true})).toHaveCount(0);
   await expect(page.getByRole('button',{name:'POS Venta',exact:true})).toHaveCount(0);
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


// Visual review uses the same isolated synthetic backend as the smoke suite.
// Capture screenshots and actual computed layout; never access commercial accounts.
const visualRoutes=[
 ['Dashboard',null,'Panel de control'],
 ['POS Venta',null,'POS Venta'],
 ['Facturación','Facturación estándar','Facturación estándar'],
 ['Facturación','Pedidos','Pedidos guardados'],
 ['Facturación','Cotizaciones','Cotizaciones'],
 ['Facturación','Redes sociales','Redes sociales / Ventas'],
 ['Inventario',null,'Inventario'],
 ['Clientes','Registros de clientes','Clientes'],
 ['Compras','Nueva compra','Nueva compra'],
 ['Compras','Registros de proveedores','Proveedores'],
 ['Finanzas','Resumen financiero','Resumen financiero'],
 ['Finanzas','Cuentas por cobrar','Cuentas por cobrar'],
 ['Finanzas','Cuentas por pagar','Cuentas por pagar'],
 ['Contabilidad',null,'Contabilidad'],
 ['Reportes e impresión',null,'Reportes e impresión'],
 ['Recursos Humanos',null,'Recursos Humanos'],
 ['Configuración',null,'Configuración'],
 ['Compras','Lista de compras','Lista de compras'],
 ['Asistentes IA','Asistente administrativo','Asistentes IA'],
 ['Asistentes IA','Farmi · Orientación médica','Farmi · Orientación médica'],
];
const visualSubpages=[
 ['Notificaciones',null,'Notificaciones'],
 ['Clientes','CRM comercial','CRM comercial'],
 ['Inteligencia 360',null,'Inteligencia 360'],
 ['Auditoría de operaciones',null,'Auditoría de operaciones'],
 ['Farmi Móvil',null,'Farmi Móvil'],
 ['Tienda en línea',null,'Tienda en línea'],
 ...['Gastos','Ventas registradas','Compras recibidas','Historial de cobros y pagos','Movimientos de caja','Cierre de caja diario','Historial de cierres','Gestión y análisis'].map(title=>['Finanzas',title,title]),
];
const inventoryWorkspaceTestKeys={'Productos':'inventario','Control de vencimientos':'inventario:expiry','Historial de movimientos':'inventario:movements','Traslados':'inventario:transfers','Configuración de catálogos':'inventario:catalogs','Impulso de ventas':'inventario:priority','Inventario físico':'inventario:physical','Pérdidas y bajas':'inventario:losses','Ubicaciones':'inventario:locations'};
async function ensureSyntheticWorkspaceCapacity(page,target){
 const count=page.getByLabel('Cantidad de módulos abiertos');
 if(target&&target!=='dashboard'&&await count.isVisible()){
  const [open,limit]=(await count.innerText()).split('/').map(Number);
  if(open>=limit&&await page.locator('.farmi-module-panel[data-farmi-workspace="'+target+'"]').count()===0){
   const close=page.locator('.farmi-workspace-tab:not(.is-active) .farmi-workspace-close').first();
   await expect(close).toBeEnabled();await close.click();await expect(count).toHaveText((open-1)+'/'+limit);
  }
 }
}
async function selectInventoryPage(page, label='Productos'){
 await ensureSyntheticWorkspaceCapacity(page,inventoryWorkspaceTestKeys[label]);
 const mobile=page.getByRole('button',{name:'Abrir menú',exact:true});
 if(await mobile.isVisible()&&!(await page.locator('.app').evaluate(el=>el.classList.contains('mobile-menu-open'))))await mobile.click();
 const parent=page.locator('.sidebar').getByRole('button',{name:'Inventario',exact:true});
 if(await parent.getAttribute('aria-expanded')!=='true')await parent.click();
 await page.locator('#inventory-subnav').getByRole('button',{name:label,exact:true}).click();
}
async function visualNavigate(page, parent, child, expected, mobile){
 if(parent==='Inventario'&&!child)child='Productos';
 const started=Date.now();
 await expect(page.locator('.main')).toBeVisible();
 // The audit visits more modules than the configured capacity. Close an inactive
 // test workspace explicitly, never evict a real user's draft or bypass the limit.
 const target=parent==='Dashboard'?'dashboard':parent==='Inventario'?inventoryWorkspaceTestKeys[child]:parent==='Facturación'?({'Facturación estándar':'facturacion_estandar','Pedidos':'pedidos','Cotizaciones':'cotizaciones','Redes sociales':'redes_sociales'}[child]):parent==='Clientes'?'clientes':parent==='Compras'?(child==='Registros de proveedores'?'proveedores':'compras'):parent==='Finanzas'?(child==='Cuentas por cobrar'?'cuentas_cobrar':child==='Cuentas por pagar'?'cuentas_pagar':'finanzas'):parent==='Asistentes IA'?(child==='Farmi · Orientación médica'?'farmi_doctor':'asistente_ia'):({'POS Venta':'ventas','Inventario':'inventario','Contabilidad':'contabilidad','Reportes e impresión':'reportes','Recursos Humanos':'rrhh','Configuración':'configuracion','Notificaciones':'notificaciones','Inteligencia 360':'inteligencia_360','Auditoría de operaciones':'auditoria_operaciones','Farmi Móvil':'farmi_movil','Tienda en línea':'tienda_online'}[parent]);
 await ensureSyntheticWorkspaceCapacity(page,target);
 await page.evaluate(()=>{
  window.__farmiLoadingTexts=[];
  window.__farmiLoadingObserver?.disconnect();
  window.__farmiLoadingObserver=new MutationObserver(()=>{
   const visible=[...document.querySelectorAll('.main *')].filter(e=>e.childElementCount===0&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0&&/^Cargando(?:\s|…|\.)/i.test(e.textContent.trim())&&getComputedStyle(e).visibility!=='hidden');
   window.__farmiLoadingTexts.push(...visible.map(e=>e.textContent.trim()));
  });
  window.__farmiLoadingObserver.observe(document.querySelector('.main'),{childList:true,subtree:true,characterData:true});
 });
 const mobileToggle=page.getByRole('button',{name:'Abrir menú',exact:true});
 if((mobile||await mobileToggle.isVisible())&&!(await page.locator('.app').evaluate(el=>el.classList.contains('mobile-menu-open'))))await mobileToggle.click();
 const nav=page.locator('.sidebar');
 const groupIds={'Inventario':'inventory-subnav','Facturación':'billing-subnav','Clientes':'customers-subnav','Compras':'purchases-subnav','Finanzas':'finance-subnav','Asistentes IA':'ai-subnav'};
 const parentButton=child?nav.locator('button[aria-controls="'+groupIds[parent]+'"]'):nav.getByRole('button',{name:parent,exact:true});
 if(child){
  if(await parentButton.getAttribute('aria-expanded')!=='true')await parentButton.click();
  const submenuId=await parentButton.getAttribute('aria-controls');
  await page.locator('#'+submenuId).getByRole('button',{name:child==='CRM comercial'?'Registros de clientes':child,exact:true}).click();
 }else await parentButton.click();
 await expect(page.locator('.topbar h1')).toHaveText(parent==='Clientes'?'Registros de clientes':expected);
 await expect(page.getByText('Cargando módulo…',{exact:true})).toHaveCount(0);
 await expect(page.locator('.main .farmi-module-panel:not([data-workspace-inactive="true"]) .content:visible').first()).toBeVisible();
 await expect(page.getByText('Espacio de trabajo sincronizado con Supabase.',{exact:true})).toHaveCount(0);
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.waitForTimeout(100);
 const flashes=await page.evaluate(()=>{window.__farmiLoadingObserver?.disconnect();return [...new Set(window.__farmiLoadingTexts||[])];});
 expect(flashes,'Visible loading messages during '+expected).toEqual([]);
 console.log('FARMI_NAVIGATION_MS '+expected+' '+(Date.now()-started));
 if(mobile){
  const header=await page.locator('.topbar').evaluate(el=>({bottom:el.getBoundingClientRect().bottom,titleBottom:el.querySelector('h1').getBoundingClientRect().bottom,titleWidth:el.querySelector('h1').getBoundingClientRect().width,titleScroll:el.querySelector('h1').scrollWidth}));
  expect(header.titleBottom).toBeLessThanOrEqual(header.bottom+1);
  expect(header.titleScroll).toBeLessThanOrEqual(header.titleWidth+2);
 }
}
async function visualCapture(page,testInfo,slug,{emit=false}={}){
 const data=await page.evaluate(()=>{
  const visible=e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0&&getComputedStyle(e).visibility!=='hidden';
  const measure=selector=>Array.from(document.querySelectorAll(selector)).filter(visible).slice(0,30).map(e=>{
   const s=getComputedStyle(e),r=e.getBoundingClientRect();return {size:s.fontSize,height:Math.round(r.height),width:Math.round(r.width),radius:s.borderTopLeftRadius,bg:s.backgroundColor,fg:s.color,gap:s.gap};
  });
  const outsideActions=[];
  for(const group of document.querySelectorAll('.main :is(.inventory-actions,.invoice-actions,.modal-actions,.report-actions,.receivables-ledger-actions,.customer-form-footer)')){
   if(!visible(group))continue;
   const r=group.getBoundingClientRect();
   for(const button of group.querySelectorAll('button')){
    if(!visible(button))continue;
    const b=button.getBoundingClientRect();
    if(b.left<r.left-2||b.right>r.right+2)outsideActions.push(button.textContent.trim()||button.getAttribute('aria-label'));
   }
  }
  return {outsideActions,viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,
    mainWidth:document.querySelector('.main')?.getBoundingClientRect().width,
    content:measure('.main .content'),cards:measure('.main .content .card'),buttons:measure('.main .content button.primary,.main .content button.secondary'),icons:measure('.main .content button.icon-btn,.main .content button.icon-button'),dialogs:measure('.app .modal')};
 });
 console.log('FARMI_VISUAL_METRICS '+slug+' '+JSON.stringify(data));
 // Screen captures are fixture-only and may be inspected in CI artifacts.
 const shot=await page.screenshot({path:testInfo.outputPath(slug+'.jpg'),type:'jpeg',quality:45,animations:'disabled'});
 if(emit){
  const encoded=shot.toString('base64');
  for(let i=0;i<encoded.length;i+=6000)console.log('FARMI_VISUAL_CAPTURE '+slug+' '+(i/6000)+' '+encoded.slice(i,i+6000));
 }
 expect(data.documentWidth,slug+' document horizontal overflow').toBeLessThanOrEqual(data.viewport+4);
 expect(data.outsideActions,slug+' buttons outside action group').toEqual([]);
 return data;
}
async function expectSharedPageLayout(page,title){
 const layout=await page.locator('.farmi-page').evaluate(frame=>{
  const main=frame.parentElement.getBoundingClientRect();
  const style=getComputedStyle(frame);
  const roots=[...frame.querySelectorAll(':scope > .farmi-module-panel:not([data-workspace-inactive="true"]) > .content, :scope > .content')].filter(node=>node.getClientRects().length);
  return {gutter:parseFloat(style.paddingInlineStart),pages:roots.map(node=>{
   const box=node.getBoundingClientRect();
   return {left:box.left-main.left,right:main.right-box.right,padding:getComputedStyle(node).paddingInline};
  })};
 });
 // Modular's wider desktop workspace uses a 20px gutter; compact
 // screens retain the previous 16px / 12px geometry.
 const width=await page.evaluate(()=>innerWidth);
 const gutter=width>=1280?20:width<=1024?12:16;
 expect(layout.gutter,title+' shared page gutter').toBe(gutter);
 expect(layout.pages.length,title+' page content').toBeGreaterThan(0);
 for(const bounds of layout.pages){
  expect(bounds.left,title+' left edge').toBeCloseTo(gutter,0);
  expect(bounds.right,title+' right edge').toBeCloseTo(gutter,0);
  expect(bounds.padding,title+' internal gutter').toBe('0px');
 }
}
async function expectSharedDirectoryStyle(page,title){
 const table=title==='Inventario'?'.inventory-products-table':'.directory-table';
 const tokens=await page.locator('.farmi-page').evaluate(frame=>{
  const probe=document.createElement('span');
  probe.style.cssText='background:var(--farmi-pro-head);color:var(--farmi-ui-field);border-radius:var(--farmi-card-radius)';
  frame.append(probe);
  const style=getComputedStyle(probe);
  const result={table:style.backgroundColor,field:style.color,cardRadius:style.borderRadius};
  probe.remove();
  return result;
 });
 const list=page.locator('.farmi-page .farmi-module-panel:not([data-workspace-inactive="true"])');
 const search=list.locator('.inventory-toolbar .search:visible').first();
 await expect(search).toHaveCSS('background-color',tokens.field);
 await expect(search.locator('input')).toHaveCSS('border-top-width','0px');
 await expect(list.locator(title==='Inventario'?'.inventory-product-controls:visible':'.inventory-toolbar:visible').first()).toHaveCSS('border-radius',tokens.cardRadius);
 await expect(list.locator(table+' thead th:visible').first()).toHaveCSS('background-color',tokens.table);
}
async function expectVisualControlContract(page,title){
 const result=await page.evaluate(()=>{
  const panel=document.querySelector('.farmi-module-panel:not([data-workspace-inactive="true"])');
  const root=document.querySelector('.farmi-page');
  if(!panel||!root)return {checked:0,issues:[]};
  const probe=document.createElement('div');
  // Entry fields intentionally use 16px on mobile to prevent automatic focus zoom.
  probe.style.cssText='height:var(--farmi-page-control-height);font-size:var(--farmi-entry-font,var(--farmi-ui-font));border-radius:var(--farmi-control-radius);background:var(--farmi-ui-field)';
  root.append(probe);
  const style=getComputedStyle(probe),expected={height:parseFloat(style.height),font:innerWidth<=760?'16px':style.fontSize,radius:style.borderTopLeftRadius,bg:style.backgroundColor};probe.remove();
  const issues=[];let checked=0;
  const visible=n=>n.getBoundingClientRect().width>0&&n.getBoundingClientRect().height>0&&getComputedStyle(n).visibility!=='hidden';
  for(const wrapper of panel.querySelectorAll('.farmi-operational-search')){
   if(!visible(wrapper))continue;
   const input=wrapper.querySelector('input');if(!input||!visible(input))continue;
   const s=getComputedStyle(wrapper),f=getComputedStyle(input),r=wrapper.getBoundingClientRect(),b=input.getBoundingClientRect();
   const label=input.getAttribute('aria-label')||input.placeholder||'search';
   checked++;
   if(s.borderTopLeftRadius!==expected.radius||s.backgroundColor!==expected.bg||f.fontSize!==expected.font||f.borderTopWidth!=='0px')issues.push({label,expected,actual:{radius:s.borderTopLeftRadius,bg:s.backgroundColor,font:f.fontSize,border:f.borderTopWidth}});
   if(!wrapper.classList.contains('search-pos')&&Math.abs(r.height-expected.height)>1)issues.push({label,height:r.height,expected:expected.height});
   if(b.left<r.left-1||b.right>r.right+1||b.top<r.top-1||b.bottom>r.bottom+1)issues.push({label,overflow:true});
  }
  for(const field of panel.querySelectorAll('.farmi-default-filters .farmi-default-filter-field > :is(input,select)')){
   if(!visible(field))continue;
   const s=getComputedStyle(field),r=field.getBoundingClientRect();checked++;
   if(Math.abs(r.height-expected.height)>1||s.fontSize!==expected.font||s.borderTopLeftRadius!==expected.radius||s.backgroundColor!==expected.bg)issues.push({label:field.getAttribute('aria-label')||field.parentElement.textContent.trim().slice(0,50),expected,actual:{height:r.height,font:s.fontSize,radius:s.borderTopLeftRadius,bg:s.backgroundColor}});
  }
  return {checked,issues};
 });
 expect(result.issues,title+' visual controls '+JSON.stringify(result)).toEqual([]);
 console.log('FARMI_CONTROL_CONTRACT '+title+' '+JSON.stringify(result));
 return result.checked;
}
async function expectSurfaceContract(page,title){
 const result=await page.evaluate(({cards,headings,legacy})=>{
  const panel=document.querySelector('.farmi-module-panel:not([data-workspace-inactive="true"])');
  const root=document.querySelector('.farmi-page');
  if(!panel||!root)return {checked:0,issues:[]};
  const probe=document.createElement('div');
  probe.style.cssText='background:var(--farmi-ui-paper);border-radius:var(--farmi-card-radius);color:var(--farmi-ui-ink);font-size:var(--farmi-ui-section)';
  root.append(probe);const s=getComputedStyle(probe);const expected={bg:s.backgroundColor,radius:s.borderTopLeftRadius,heading:getComputedStyle(root).getPropertyValue('--farmi-ui-section').trim(),ink:s.color};
  probe.style.cssText='background:var(--farmi-pro-head);font-size:var(--farmi-list-heading-font);color:var(--farmi-ui-caption)';
  const t=getComputedStyle(probe);const table={bg:t.backgroundColor,font:getComputedStyle(root).getPropertyValue('--farmi-list-heading-font').trim(),fg:t.color};probe.remove();
  const issues=[];let checked=0;
  const visible=n=>n.getBoundingClientRect().width>1&&n.getBoundingClientRect().height>1&&getComputedStyle(n).visibility!=='hidden';
  for(const card of panel.querySelectorAll(cards)){
   if(!visible(card))continue;
   const a=getComputedStyle(card);checked++;
   if(a.backgroundColor!==expected.bg||a.borderTopLeftRadius!==expected.radius)issues.push({kind:'card',className:card.className,actual:{bg:a.backgroundColor,radius:a.borderTopLeftRadius},expected});
  }
  for(const h of panel.querySelectorAll(headings+' h3')){
   if(!visible(h))continue;
   const a=getComputedStyle(h);checked++;
   if(a.fontSize!==expected.heading||a.color!==expected.ink)issues.push({kind:'title',label:h.textContent.trim().slice(0,50),actual:{font:a.fontSize,fg:a.color},expected});
  }
  for(const th of panel.querySelectorAll('table[data-farmi-list="true"] > thead > tr > th, '+legacy+' > thead > tr > th')){
   if(!visible(th)||th.getBoundingClientRect().width<2)continue;
   const a=getComputedStyle(th);checked++;
   if(a.backgroundColor!==table.bg||a.fontSize!==table.font||a.color!==table.fg)issues.push({kind:'table header',label:th.textContent.trim().slice(0,50),actual:{bg:a.backgroundColor,font:a.fontSize,fg:a.color},expected:table});
  }
  return {checked,issues};
 },{cards:".card:not(:where(.card .card,.modal,.modal-card,.customer-modal,.social-modal,.medication-modal,.invoice-history-modal,.invoice-ai-modal,.pos-receivables-modal,.pos-cash-closure-modal,.pos-cash-movement-modal,.orders-pending-modal,.dashboard-hero,.metric,.hr-metric,.alert-card,.pos-expiry-alert,.results,.search-pos,.inventory-toolbar,.farmi-default-filters,.farmi-filter-search-row,.sales-document-workspace,.orders-tab-panel,.purchase-inline-header,.report-print,.farmi-operation-warning,[role=\"alert\"]))",headings:":is(.card-title,.section-heading,.hr-panel-heading,.accounting-section-head,.settings-section-head,.receivables-ledger-head)",legacy:":is(.table-wrap,.finance-table,.hr-table-wrap,.inventory-products-scroll) > table:not([data-farmi-list=\"true\"]):not(:where(.sales-document-page *, .standard-invoice *, .report-print *, .farmi-accounting-draft-table,.catalog-laboratory-table,.product-pricing-table))"});
 console.log('FARMI_SURFACE_CONTRACT '+title+' '+JSON.stringify(result));
 expect.soft(result.issues,title+' surfaces '+JSON.stringify(result)).toEqual([]);
}
async function expectDialogSurfaceContract(dialog){
 const result=await dialog.evaluate((el,headerSelector)=>{
  const probe=document.createElement('span');
  probe.style.cssText='background:var(--farmi-dialog-surface);border-radius:var(--farmi-modal-radius);font-size:var(--farmi-dialog-title-size);color:var(--farmi-ui-ink)';
  el.append(probe);const s=getComputedStyle(probe);const expected={bg:s.backgroundColor,radius:s.borderTopLeftRadius,title:getComputedStyle(el).getPropertyValue('--farmi-dialog-title-size').trim(),ink:s.color};probe.remove();
  const a=getComputedStyle(el),issues=[];
  if(a.backgroundColor!==expected.bg||a.borderTopLeftRadius!==expected.radius)issues.push({kind:'dialog',actual:{bg:a.backgroundColor,radius:a.borderTopLeftRadius},expected});
  const heading=Array.from(el.querySelectorAll(headerSelector+' :is(h2,h3)')).find(n=>n.getBoundingClientRect().width>1&&n.getBoundingClientRect().height>1);
  if(heading){
   const h=getComputedStyle(heading);
   if(h.fontSize!==expected.title||h.color!==expected.ink)issues.push({kind:'dialog title',label:heading.textContent.trim(),actual:{font:h.fontSize,fg:h.color},expected});
  }
  return {issues,checkedTitle:!!heading};
 },":is(.modal-head,.modal-header,.dialog-head,.dialog-header,.customer-form-header,.customer-detail-header,.inventory-detail-head,.invoice-history-heading,.invoice-ai-modal-header,.pos-receivables-modal-head,.pos-cash-closure-header,.pos-cash-movement-header,.medication-modal-header,.orders-pending-modal-header,.purchase-detail-heading,.purchase-pricing-header,.returns-modal-head)");
 expect.soft(result.issues,'dialog surface '+JSON.stringify(result)).toEqual([]);
 console.log('FARMI_DIALOG_CONTRACT '+JSON.stringify(result));
}
for(const mode of [{name:'desktop-light',width:1440,height:900,dark:false},{name:'desktop-dark',width:1440,height:900,dark:true},{name:'laptop-light',width:1280,height:800,dark:false},{name:'tablet-light',width:768,height:900,dark:false},{name:'mobile-light',width:390,height:844,dark:false},{name:'mobile-dark',width:390,height:844,dark:true},{name:'desktop-minimal',width:1440,height:900,dark:false,minimal:true},{name:'mobile-minimal',width:390,height:844,dark:false,minimal:true}]){
 test('visual system '+mode.name,async({page},testInfo)=>{
  test.setTimeout(150000);
  const backend=await setup(page);backend.release();
  if(mode.minimal)await page.addInitScript(()=>localStorage.setItem('farmi-personal-preferences:11111111-1111-4111-8111-111111111111',JSON.stringify({lightPalette:'minimal'})));
  await page.setViewportSize({width:mode.width,height:mode.height});
  await page.goto('/');
  await expect(page.locator('.topbar')).toBeVisible();
  if(mode.minimal)await expect(page.locator('.app')).toHaveAttribute('data-farmi-palette','minimal');
  await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  if(mode.dark){
   await page.getByRole('switch').click();
   await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  }
  const mobile=mode.width<600;
  const routes=['desktop-light','mobile-dark','desktop-minimal','mobile-minimal'].includes(mode.name)?[...visualRoutes,...visualSubpages]:visualRoutes;
  for(let i=0;i<routes.length;i++){
   const [parent,child,title]=routes[i];
   await visualNavigate(page,parent,child,title,mobile);
   await expectSharedPageLayout(page,title);
   await expectVisualControlContract(page,title);
   await expectSurfaceContract(page,title);
   // Shared document actions have a consistent touch height, without enlarging row icons.
   if(mode.width<=650&&[2,3,4].includes(i)){
    const actions=page.locator('.farmi-module-panel:not([data-workspace-inactive="true"]) .sales-document-page .invoice-cart .invoice-actions button:visible');
    expect(await actions.count(),title+' document actions').toBeGreaterThan(0);
    for(const action of await actions.all()){
     const box=await action.boundingBox();
     expect(box?.height,title+' touch action height').toBeGreaterThanOrEqual(44);
    }
   }
   if(['Inventario','Clientes','Proveedores'].includes(title))await expectSharedDirectoryStyle(page,title);
   if(title==='CRM comercial'||title==='Lista de compras'){
    const filters=page.getByRole('group',{name:title==='CRM comercial'?'Filtros de clientes':'Filtros de compras',exact:true});
    const geometry=await filters.evaluate(el=>{
     const root=document.querySelector('.farmi-page');
     const probe=document.createElement('span');probe.style.height='var(--farmi-page-control-height)';root.append(probe);
     const expected=parseFloat(getComputedStyle(probe).height);probe.remove();
     const wrapper=el.previousElementSibling?.querySelector('.purchase-list-filter-search,.search');
     if(!wrapper)throw new Error('El buscador debe preceder a los filtros');
     const rect=wrapper.getBoundingClientRect(),input=wrapper.querySelector('input').getBoundingClientRect();
     const controls=[...el.querySelectorAll('select,button.secondary')].filter(n=>n.getClientRects().length).map(n=>({height:n.getBoundingClientRect().height,radius:getComputedStyle(n).borderTopLeftRadius}));
     return {expected,search:rect.height,inputInside:input.top>=rect.top-1&&input.bottom<=rect.bottom+1&&input.left>=rect.left-1&&input.right<=rect.right+1,controls};
    });
    expect(geometry.search,title+' search height '+JSON.stringify(geometry)).toBeCloseTo(geometry.expected,0);
    expect(geometry.inputInside,title+' compound search overflow').toBeTruthy();
    for(const control of geometry.controls)expect(control.height,title+' filter height').toBeCloseTo(geometry.expected,0);
    if(title==='CRM comercial'){
     await expect(page.getByRole('combobox',{name:'Segmento comercial',exact:true})).toBeVisible();
     const search=page.getByPlaceholder('Buscar por código, nombre, RTN, teléfono o correo...');
     await search.fill('filtro sintético');await filters.getByRole('button',{name:'Limpiar filtros',exact:true}).click();
     await expect(search).toHaveValue('');
    }
   }
   await visualCapture(page,testInfo,mode.name+'-'+String(i).padStart(2,'0'),{emit:(mode.name==='desktop-light'&&[0,1,2,6,8].includes(i))||(mode.name==='desktop-dark'&&[0,1,6,10].includes(i))||(mode.name==='mobile-light'&&[1,6].includes(i))});
   if(i===0)await expect(page.locator('.company-dashboard')).toHaveCount(0);
   if(mode.dark&&(i===3||i===4)){
    const surfaces=await page.locator('.orders-tabs-bar:visible, .orders-tab:visible, .orders-tab-add:visible').evaluateAll(nodes=>nodes.map(el=>({cls:el.className,bg:getComputedStyle(el).backgroundColor,fg:getComputedStyle(el).color})));
    expect(surfaces.length).toBeGreaterThanOrEqual(3);
    for(const surface of surfaces){
     const channels=surface.bg.match(/\d+/g)?.slice(0,3).map(Number)||[];
     expect(channels.length,'tab background '+surface.cls).toBe(3);
     expect(Math.max(...channels),'dark tab background '+surface.cls).toBeLessThan(130);
    }
   }
   if(i===6){
    if(mode.dark){
     const colors=await page.locator('.inventory-tab:visible').evaluateAll(nodes=>nodes.map(el=>({bg:getComputedStyle(el).backgroundColor,fg:getComputedStyle(el.querySelector('strong')).color})));
     expect(colors.every(x=>x.bg!=='rgb(255, 255, 255)'&&x.bg!=='rgba(0, 0, 0, 0)'&&x.fg==='rgb(226, 236, 231)')).toBeTruthy();
    }
    await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();
    await expect(page.locator('.product-edit-modal')).toBeVisible();
    await expectDialogSurfaceContract(page.locator('.product-edit-modal'));
    const modal=await visualCapture(page,testInfo,mode.name+'-product-modal',{emit:mode.name==='desktop-dark'});
    expect(modal.dialogs[0].width).toBeLessThanOrEqual(mode.width);
    const footer=await page.locator('.product-edit-modal > .modal-actions').evaluate(el=>({bottom:el.getBoundingClientRect().bottom,modalBottom:el.parentElement.getBoundingClientRect().bottom}));
    expect(footer.bottom).toBeLessThanOrEqual(footer.modalBottom+1);
    await page.locator('.product-edit-modal').getByRole('button',{name:'Cancelar',exact:true}).click();
   }
  }
 });
}


// Secondary dialogs: use a synthetic credit balance and only open/close forms.
const visualFixture={...empty,customers:[{id:90,name:'Cliente de prueba visual',phone:'00000000',creditLimit:200,active:true,notes:''}],receivables:[{id:91,saleId:92,customer:'Cliente de prueba visual',total:100,paid:0,dueDate:'2099-12-31',date:'2026-12-01'}],sales:[{id:92,invoiceNumber:'AUDIT-VISUAL-92',total:100,cost:50,profit:50,payment:'Crédito',type:'minorista',date:'2026-12-01',customer:'Cliente de prueba visual',items:[{productId:1,name:product.name,qty:5,unitPrice:20,unitCost:10,revenue:100,cost:50,profit:50}]}]};
async function inspectDialog(page,testInfo,mode,slug,selector,closeName){
 const dialog=page.locator(selector);
 await expect(dialog).toBeVisible();
 // Wait for actual finance contents rather than the Suspense loading frame.
 await expect(dialog.getByText(/Cargando (cierre|movimientos) de caja/)).toHaveCount(0);
 await expectDialogSurfaceContract(dialog);
 const bounds=await dialog.evaluate(el=>{
  const r=el.getBoundingClientRect(),style=getComputedStyle(el);
  return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,radius:style.borderTopLeftRadius,bg:style.backgroundColor,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight};
 });
 console.log('FARMI_DIALOG_METRICS '+mode.name+'-'+slug+' '+JSON.stringify(bounds));
 expect(bounds.left).toBeGreaterThanOrEqual(-1);
 expect(bounds.right).toBeLessThanOrEqual(mode.width+1);
 expect(bounds.top).toBeGreaterThanOrEqual(-1);
 expect(bounds.bottom).toBeLessThanOrEqual(mode.height+1);
 if(mode.dark)expect(bounds.bg).not.toBe('rgb(255, 255, 255)');
 if(slug==='devolucion-venta'&&mode.width>760)expect(bounds.height).toBeLessThanOrEqual(400);
 if(slug==='cierre')await expect(dialog.locator('.cash-closing-metrics')).toBeVisible();
 const footer=dialog.locator('.customer-form-footer, .modal-actions').last();
 if(await footer.count()&&await footer.isVisible()){
  await footer.scrollIntoViewIfNeeded();
  const visibleFooter=await footer.boundingBox();
  expect(visibleFooter.y+visibleFooter.height).toBeLessThanOrEqual(mode.height+2);
 }
 await visualCapture(page,testInfo,mode.name+'-dialog-'+slug,{emit:mode.name==='desktop-dark'||(mode.name==='mobile-light'&&['cliente','cxc','cierre'].includes(slug))});
 await dialog.getByRole('button',{name:closeName,exact:true}).click();
 await expect(dialog).toHaveCount(0);
}
for(const mode of [{name:'desktop-dark',width:1440,height:900,dark:true},{name:'mobile-light',width:390,height:844,dark:false},{name:'mobile-minimal',width:390,height:844,dark:false,minimal:true}]){
 test('secondary windows '+mode.name,async({page},testInfo)=>{
  test.setTimeout(150000);
  const backend=await setup(page,{fixture:visualFixture});backend.release();
  if(mode.minimal)await page.addInitScript(()=>localStorage.setItem('farmi-personal-preferences:11111111-1111-4111-8111-111111111111',JSON.stringify({lightPalette:'minimal'})));
  await page.setViewportSize({width:mode.width,height:mode.height});
  await page.goto('/');
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  if(mode.dark)await page.getByRole('switch').click();
  const mobile=mode.width<600;
  await visualNavigate(page,'Clientes','Registros de clientes','Clientes',mobile);
  await page.getByRole('button',{name:'Nuevo cliente',exact:true}).click();
  await inspectDialog(page,testInfo,mode,'cliente','.customer-form-modal','Cancelar');
  await visualNavigate(page,'Compras','Registros de proveedores','Proveedores',mobile);
  await page.getByRole('button',{name:'Nuevo proveedor',exact:true}).click();
  await inspectDialog(page,testInfo,mode,'proveedor','[aria-labelledby="supplier-modal-title"]','Cerrar');
  await visualNavigate(page,'Compras','Nueva compra','Nueva compra',mobile);
  await page.getByRole('button',{name:'Cambios y devoluciones',exact:true}).click();
  await inspectDialog(page,testInfo,mode,'devolucion-proveedor','.supplier-returns-modal','Cerrar panel');
  await visualNavigate(page,'POS Venta',null,'POS Venta',mobile);
  await page.getByRole('button',{name:'Abrir devoluciones',exact:true}).click();
  await inspectDialog(page,testInfo,mode,'devolucion-venta','.returns-modal-shell','Cerrar devoluciones y anulaciones');
  await page.getByRole('button',{name:'Abrir devoluciones',exact:true}).click();
  const returnDialog=page.locator('.returns-modal-shell');
  await returnDialog.locator('#invoice-return-search').fill('AUDIT-VISUAL-92');
  await returnDialog.getByRole('button',{name:/AUDIT-VISUAL-92/}).click();
  await expect(returnDialog.locator('.sales-return-detail')).toBeVisible();
  await expect(returnDialog.getByRole('button',{name:'Registrar operación',exact:true})).toBeVisible();
  await inspectDialog(page,testInfo,mode,'devolucion-detalle','.returns-modal-shell','Cerrar devoluciones y anulaciones');
  await page.getByRole('button',{name:'Abrir cuentas por cobrar',exact:true}).click();
  await expect(page.locator('.pos-receivables-modal #receivables-search')).toBeVisible();
  await page.locator('.pos-receivables-modal #receivables-search').fill('Cliente de prueba visual');
  await page.locator('.pos-receivables-modal .receivables-customer-results').getByRole('button',{name:/Cliente de prueba visual/}).click();
  await expect(page.locator('.pos-receivables-modal .receivables-customer-ledger')).toBeVisible();
  await inspectDialog(page,testInfo,mode,'cxc','.pos-receivables-modal','Cerrar cuentas por cobrar');
  await page.getByRole('button',{name:'Abrir cierre diario de caja',exact:true}).click();
  await inspectDialog(page,testInfo,mode,'cierre','.pos-cash-closure-modal','Cerrar cierre diario');
  await page.getByRole('button',{name:'Abrir movimiento de caja',exact:true}).click();
  await inspectDialog(page,testInfo,mode,'movimiento','.pos-cash-movement-modal','Cerrar movimiento de caja');
  await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',mobile);
  await page.getByRole('button',{name:/Historial de documentos/}).click();
  await inspectDialog(page,testInfo,mode,'historial','.invoice-history-modal','Cerrar historial');
  await visualNavigate(page,'Recursos Humanos',null,'Recursos Humanos',mobile);
  await page.getByRole('button',{name:'Nuevo colaborador',exact:true}).click();
  await inspectDialog(page,testInfo,mode,'colaborador','.hr-employee-modal','Cerrar');
  expect(backend.commits()).toBe(0);
 });
}


// Regression for the overlap reported by the operator: test actual cell and
// button geometry before and after scrolling with long labels and real rows.
const overlapFixture={...empty,products:[{...product,name:'Producto de auditoría con descripción extensa y concentración 500 mg',presentation:'Caja con cien tabletas y descripción extensa',stock:12345,cost:12345.67,retail:23456.78,wholesale:20000.55},{...product,id:2,code:'AUDIT-002',name:'Producto sin vencimiento',expiry:'',stock:0}],inventoryLots:[{id:'audit-layout-lot',productId:1,lotCode:'LOTE-LARGO-AUDITORIA-2026-123456789',expiry:'2099-12-31',receivedAt:'2026-12-01T12:00:00Z',supplier:'Proveedor ficticio de descripción extensa',unitCost:10,quantityReceived:5,quantityRemaining:5,sourceReference:'AUDIT-LAYOUT',opening:true}],lotKardex:[{id:'audit-layout-kardex',lotId:'audit-layout-lot',productId:1,productName:product.name,lotCode:'LOTE-LARGO-AUDITORIA-2026-123456789',expiry:'2099-12-31',type:'Apertura',quantity:5,stockBefore:0,stockAfter:5,unitCost:10,reference:'REFERENCIA-FICTICIA-LARGA-123456789',date:'2026-12-01T12:00:00Z'}]};
async function checkInventoryRowGeometry(page){
 const table=page.locator('.inventory-products-table');
 await expect(table.locator('tbody tr')).toHaveCount(2);
 const report=await table.evaluate(el=>{
  const bounds=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width}};
  const rows=Array.from(el.tBodies[0].rows).map(row=>{
   const expiryCell=row.querySelector('.inventory-expiry-cell'),actionsCell=row.querySelector('.inventory-actions-cell'),locationCell=row.querySelector('.inventory-location-cell');
   const expiry=bounds(expiryCell),actions=bounds(actionsCell),location=bounds(locationCell);
   const buttons=Array.from(actionsCell.querySelectorAll('button')).map(bounds);
   return {expiry,actions,location,buttons,expiryBadge:bounds(expiryCell.querySelector('.stock')),position:getComputedStyle(actionsCell).position,locationAlign:getComputedStyle(locationCell).textAlign,expiryAlign:getComputedStyle(expiryCell).textAlign};
  });
  return {rows,pageWidth:document.documentElement.scrollWidth,viewport:innerWidth,tableWidth:el.getBoundingClientRect().width,scrollWidth:el.parentElement.scrollWidth,scrollClientWidth:el.parentElement.clientWidth};
 });
 for(const row of report.rows){
  expect(row.position).toBe('static');
  expect(Math.abs(row.location.right-row.expiry.left)).toBeLessThanOrEqual(1);
  expect(row.location.width).toBeCloseTo(112,0);
  expect(row.expiry.width).toBeCloseTo(104,0);
  expect(row.locationAlign).toBe('left');expect(row.expiryAlign).toBe('left');
  expect(row.expiryBadge.left-row.expiry.left).toBeLessThanOrEqual(8);
  expect(row.actions.left).toBeGreaterThanOrEqual(row.expiry.right-1);
  expect(row.expiryBadge.right).toBeLessThanOrEqual(row.expiry.right+1);
  expect(row.expiryBadge.left).toBeGreaterThanOrEqual(row.expiry.left-1);
  expect(row.buttons).toHaveLength(4);
  for(let i=0;i<row.buttons.length;i++){
   const b=row.buttons[i];
   expect(b.left).toBeGreaterThanOrEqual(row.actions.left-1);
   expect(b.right).toBeLessThanOrEqual(row.actions.right+1);
   expect(b.top).toBeGreaterThanOrEqual(row.actions.top-1);
   expect(b.bottom).toBeLessThanOrEqual(row.actions.bottom+1);
   expect(b.width).toBeCloseTo(34,0);
   if(i)expect(b.left).toBeGreaterThanOrEqual(row.buttons[i-1].right+4);
  }
 }
 expect(report.pageWidth).toBeLessThanOrEqual(report.viewport+4);
 if(report.viewport>=1440){expect(report.scrollWidth).toBeLessThanOrEqual(report.scrollClientWidth+1);}
 return report;
}
test('inventory product actions never cover expiry and FEFO tables stay within their scroll regions',async({page},testInfo)=>{
 test.setTimeout(150000);
 const backend=await setup(page,{fixture:overlapFixture});backend.release();
 await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 for(const width of [1440,1280,1024,768,390]){
  await page.setViewportSize({width,height:900});
  const region=page.locator('.inventory-products-scroll');
  await region.evaluate(el=>el.scrollLeft=0);
  await checkInventoryRowGeometry(page);
  await region.evaluate(el=>el.scrollLeft=el.scrollWidth);
  const result=await checkInventoryRowGeometry(page);
  console.log('FARMI_INVENTORY_GEOMETRY '+width+' '+JSON.stringify(result));
  await visualCapture(page,testInfo,'inventory-actions-'+width,{emit:width===1280||width===390});
  const button=page.locator('.inventory-products-table tbody tr').first().getByRole('button',{name:/^Editar /});
  await button.click();
  await expect(page.locator('.product-edit-modal')).toBeVisible();
  await page.locator('.product-edit-modal').getByRole('button',{name:'Cancelar',exact:true}).click();
 }
 for(const [view,selector] of [['lots','.inventory-lot-table'],['kardex','.inventory-kardex-table']]){
  await page.locator('#inventory-section-select').selectOption(view);
  const table=page.locator(selector);
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table.getByText('LOTE-LARGO-AUDITORIA-2026-123456789',{exact:true})).toBeVisible();
  for(const width of [1280,390]){
   await page.setViewportSize({width,height:900});
   const geometry=await table.evaluate(el=>({width:document.documentElement.scrollWidth,viewport:innerWidth,container:el.parentElement.clientWidth,scrollWidth:el.parentElement.scrollWidth,tableWidth:el.getBoundingClientRect().width}));
   expect(geometry.width).toBeLessThanOrEqual(geometry.viewport+4);
   expect(geometry.scrollWidth+2).toBeGreaterThanOrEqual(geometry.tableWidth);
   await visualCapture(page,testInfo,'inventory-'+view+'-'+width,{emit:width===1280});
  }
 }
 expect(backend.commits()).toBe(0);
});


test.describe('inventory movement history',()=>{
 test.use({timezoneId:'America/Tegucigalpa'});
 test('finds older movements by code, name, type and reference and keeps the search when changing dates',async({page})=>{
  const old={id:1,productId:1,productName:'Cápsulas de auditoría',type:'Compra',quantity:1,stockBefore:0,stockAfter:1,unitCost:10,referenceId:4158,date:'2024-10-01T03:15:00Z'};
  const other={...old,id:2,productId:2,productName:'Tabletas de prueba',type:'Venta',referenceId:6870,date:'2024-10-01T18:00:00Z'};
  const fixture={...empty,inventoryMovements:[old,other]};
  const backend=await setup(page,{fixture});
  backend.release();
  await page.goto('/');
  await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await visualNavigate(page,'Inventario',null,'Inventario',false);
  await selectInventoryPage(page,'Historial de movimientos');
  const history=page.getByRole('region',{name:'Historial de movimientos',exact:true});
  const search=page.getByRole('textbox',{name:'Buscar movimientos',exact:true});
  const rows=history.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(search).toBeVisible();
  await search.fill('  COMPRA   capsulas  ');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(old.productName);
  await search.fill('audit-001');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(old.productName);
  await search.fill('4158');
  await expect(rows).toContainText(old.productName);
  await history.getByRole('button',{name:'Este mes',exact:true}).click();
  await expect(rows).toContainText('No hay movimientos');
  await expect(search).toHaveValue('4158');
  await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
  await expect(rows).toContainText(old.productName);
  await history.getByLabel('Desde',{exact:true}).fill('2024-09-30');
  await history.getByLabel('Hasta',{exact:true}).fill('2024-09-30');
  await search.clear();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(old.productName);
 });
});

test('authorized workspaces warm on billing menu intent, preserve pending edits and reopen without new reads',async({page})=>{
 const backend=await setup(page,{workspaceDelay:750,workspaceWriteDelay:600});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await page.waitForTimeout(850);
 expect(backend.workspaceReads).toEqual([]);
 expect(backend.workspaceWrites).toHaveLength(0);
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await expect.poll(()=>backend.workspaceReads.slice().sort()).toEqual(['order_drafts','social_sales']);
 const title=page.getByRole('textbox',{name:'Nombre de la pestaña del pedido',exact:true}).first();
 await expect(title).toBeVisible();
 await title.fill('Borrador conservado');
 await expect.poll(()=>backend.workspaceWrites.some(w=>w.scope==='order_drafts'&&w.body.payload.drafts[0].tabTitle==='Borrador conservado')).toBeTruthy();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await expect.poll(()=>backend.workspaceSaved.some(w=>w.scope==='order_drafts'&&w.body.payload.drafts[0].tabTitle==='Borrador conservado')).toBeTruthy();
 await visualNavigate(page,'Facturación','Redes sociales','Redes sociales / Ventas',false);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await expect(title).toHaveValue('Borrador conservado');
 await visualNavigate(page,'Facturación','Redes sociales','Redes sociales / Ventas',false);
 expect(backend.workspaceReads.slice().sort()).toEqual(['order_drafts','social_sales']);
 expect(backend.workspaceWrites.filter(w=>w.scope==='order_drafts').every(w=>w.expected?.startsWith('eq.'))).toBeTruthy();
});
test('unopened workspaces do not read or initialize missing remote records',async({page})=>{
 const backend=await setup(page,{workspaceMissing:true,workspaceDelay:100});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await page.waitForTimeout(850);
 expect(backend.workspaceReads).toHaveLength(0);
 expect(backend.workspaceWrites).toHaveLength(0);
});
test('billing menu preloads permitted workspaces once without opening or creating records',async({page})=>{
 const backend=await setup(page,{workspaceDelay:900,workspaceMissing:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 expect(backend.workspaceReads).toEqual([]);
 const orders=page.waitForResponse(r=>r.url().includes('/rest/v1/farmi_account_workspaces')&&r.url().includes('scope=eq.order_drafts')&&r.request().method()==='GET');
 const social=page.waitForResponse(r=>r.url().includes('/rest/v1/farmi_account_workspaces')&&r.url().includes('scope=eq.social_sales')&&r.request().method()==='GET');
 const parent=page.locator('button[aria-controls="billing-subnav"]');
 await parent.click();await Promise.all([orders,social]);
 await expect.poll(()=>backend.workspaceReads.slice().sort()).toEqual(['order_drafts','social_sales']);
 expect(backend.workspaceWrites).toHaveLength(0);
 await parent.click();await parent.click();
 expect(backend.workspaceReads.slice().sort()).toEqual(['order_drafts','social_sales']);
 expect(backend.workspaceWrites).toHaveLength(0);
});
test('first navigation to warmed billing modules does not repeat the workspace request',async({page})=>{
 const backend=await setup(page,{workspaceDelay:900});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const orders=page.waitForResponse(r=>r.url().includes('/rest/v1/farmi_account_workspaces')&&r.url().includes('scope=eq.order_drafts')&&r.request().method()==='GET');
 const social=page.waitForResponse(r=>r.url().includes('/rest/v1/farmi_account_workspaces')&&r.url().includes('scope=eq.social_sales')&&r.request().method()==='GET');
 await page.locator('button[aria-controls="billing-subnav"]').click();
 await Promise.all([orders,social]);
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await expect(page.getByRole('textbox',{name:'Nombre de la pestaña del pedido',exact:true}).first()).toBeVisible();
 await expect(page.locator('.farmi-workspace-loading')).toHaveCount(0);
 await visualNavigate(page,'Facturación','Redes sociales','Redes sociales / Ventas',false);
 await expect(page.locator('.social-sales')).toBeVisible();
 expect(backend.workspaceReads.slice().sort()).toEqual(['order_drafts','social_sales']);
 expect(backend.commits()).toBe(0);
});
test('HR cannot prefetch unauthorized workspaces',async({page})=>{
 const backend=await setup(page,{hr:true,workspaceDelay:100});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await page.waitForTimeout(600);
 expect(backend.workspaceReads).toEqual([]);
 expect(backend.workspaceWrites).toEqual([]);
});
test('workspace conflict remains visible after navigating away',async({page})=>{
 const backend=await setup(page,{workspaceDelay:100,workspaceWriteDelay:600,workspaceDeny:true});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await page.getByRole('textbox',{name:'Nombre de la pestaña del pedido',exact:true}).first().fill('Conflicto de auditoría');
 await expect.poll(()=>backend.workspaceWrites.length).toBeGreaterThan(0);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await expect(page.getByRole('alert').filter({hasText:'Otra sesión modificó el espacio de trabajo'})).toBeVisible();
 expect(backend.workspaceSaved).toHaveLength(0);
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await expect(page.getByRole('textbox',{name:'Nombre de la pestaña del pedido',exact:true}).first()).toHaveValue('Conflicto de auditoría');
 expect(backend.workspaceReads.filter(s=>s==='order_drafts')).toHaveLength(1);
});

test('sales priorities appear in four selling modules and exclude unsafe inventory',async({page})=>{
 const today=new Date(),future=new Date(today.getFullYear(),today.getMonth(),today.getDate()+15),past=new Date(today.getFullYear(),today.getMonth(),today.getDate()-1);
 const key=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const priority={...product,expiry:key(future),name:'Producto prioritario de prueba',stock:12};
 const expired={...product,id:2,code:'EXPIRED',name:'Producto vencido de prueba',expiry:key(past),stock:12};
 const backend=await setup(page,{fixture:{...empty,products:[priority,expired]}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 for(const [parent,child,title] of visualRoutes.slice(1,5)){
  await visualNavigate(page,parent,child,title,false);
  const ticker=page.getByRole('region',{name:'Próximos vencimientos'});
  await expect(ticker).toBeVisible();
  await expect(ticker.getByRole('button',{name:/Localizar Producto prioritario de prueba/})).toBeVisible();
  const trigger=page.getByRole('button',{name:/^Por vencer/});
  await expect(trigger).toBeVisible();
  await trigger.click();
  const reminder=page.getByRole('dialog',{name:'Productos próximos a vencer'});
  await expect(reminder).toBeVisible();
  await expect(reminder.getByText(priority.name,{exact:true})).toBeVisible();
  await expect(reminder.getByText(expired.name,{exact:true})).toHaveCount(0);
  await reminder.getByRole('button',{name:/31–60 días/}).click();
  await expect(reminder.getByText(priority.name,{exact:true})).toHaveCount(0);
  await reminder.getByRole('button',{name:'Ver todos',exact:true}).click();
  await reminder.getByRole('button',{name:'Buscar '+priority.name,exact:true}).click();
  await expect(reminder).not.toBeVisible();
  const search=page.getByRole('textbox',{name:title==='POS Venta'?'Buscar o escanear código de producto':'Buscar producto',exact:true});
  await expect(search).toHaveValue(priority.code);
  await expect(page.locator('.sales-priority-mark:visible').filter({hasText:'Vence en 15 d'}).first()).toBeVisible();
  await expect(page.locator('.farmi-module-panel:not([data-workspace-inactive="true"]) .sales-document-line')).toHaveCount(0);
  expect(backend.commits()).toBe(0);
 }
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await selectInventoryPage(page,'Impulso de ventas');
 await expect(page.locator('.inventory-page:visible').getByRole('heading',{name:'Impulso de ventas',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Configurar prioridad de '+priority.name}).click();
 await page.getByRole('tab',{name:'Promociones',exact:true}).click();
 await expect(page.getByRole('checkbox',{name:'Marcar producto como prioritario'})).toBeVisible();
 await page.getByRole('checkbox',{name:'Marcar producto como prioritario'}).check();
 await expect(page.getByLabel('Meta (unidades base)')).toBeVisible();
 await page.getByRole('button',{name:'Cancelar',exact:true}).click();
 expect(backend.commits()).toBe(0);
});

for(const mode of [{name:'desktop',width:1440,height:900,dark:false},{name:'mobile-dark',width:390,height:844,dark:true}]){
 test('three sales documents share identical geometry '+mode.name,async({page})=>{
  test.setTimeout(60000);
  const backend=await setup(page);backend.release();
  await page.setViewportSize({width:mode.width,height:mode.height});await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
  if(mode.dark)await page.getByRole('switch').click();
  let base;
  for(const [parent,child,title] of visualRoutes.slice(2,5)){
   await visualNavigate(page,parent,child,title,mode.width<600);
   const editor=page.locator('.sales-document-page:visible');
   await expect(editor.locator('.invoice-header-card:visible').first()).toBeVisible();
   const search=editor.getByRole('textbox',{name:'Buscar producto',exact:true});
   await search.fill(product.name);
   await editor.locator('.invoice-product-add:visible').first().click();
   const row=editor.locator('.sales-document-line:visible').first();
   await expect(row.getByText('Vence: 31/12/2099',{exact:true})).toBeVisible();
   await expect(row.locator('.invoice-code')).toHaveText(/Neto/);
   const details=row.getByRole('button',{name:'Ver detalles de '+product.name,exact:true});
   await details.click();
   await expect(row.locator('.invoice-product-extra-details')).toContainText(product.category);
   await row.getByRole('button',{name:'Ocultar detalles de '+product.name,exact:true}).click();
   await expect(row.locator('.invoice-product-extra-details')).toHaveCount(0);
   const notesCard=editor.locator('.sales-document-notes:visible').first();
   const textarea=notesCard.locator('textarea');
   await expect(textarea).toHaveAttribute('maxlength','500');
   await textarea.fill('Notas de prueba');
   await expect(notesCard.locator('.document-notes-count')).toHaveText('15/500');
   const include=notesCard.getByRole('switch');
   await expect(include).toBeChecked();await include.click();await expect(include).not.toBeChecked();
   await expect(textarea).toHaveValue('Notas de prueba');
   await include.click();await expect(include).toBeChecked();
   await textarea.fill('');
   const customerRow=editor.locator('.invoice-customer-field .customer-search-row:visible').first();
   await expect(customerRow).toBeVisible();
   const customerGeometry=await customerRow.evaluate(el=>{
    const rect=s=>el.querySelector(s).getBoundingClientRect().toJSON();
    return {search:rect('.customer-search-control'),add:rect('.register-customer-icon'),payment:rect('.invoice-payment-inline select'),customerLabel:rect('.customer-search-picker .field-label'),paymentLabel:rect('.invoice-payment-inline .field-label')};
   });
   for(const field of ['search','add','payment'])expect(customerGeometry[field].height,title+' '+field+' height').toBeCloseTo(mode.width>650?36:44,0);
   expect(Math.abs(customerGeometry.search.top-customerGeometry.add.top),title+' search/add top').toBeLessThanOrEqual(1);
   if(mode.width>650){
    expect(Math.abs(customerGeometry.search.top-customerGeometry.payment.top),title+' search/payment top').toBeLessThanOrEqual(1);
    expect(Math.abs(customerGeometry.customerLabel.top-customerGeometry.paymentLabel.top),title+' labels').toBeLessThanOrEqual(1);
   }else{
    expect(customerGeometry.payment.top).toBeGreaterThan(customerGeometry.search.bottom);
    expect(Math.abs(customerGeometry.payment.left-customerGeometry.search.left)).toBeLessThanOrEqual(1);
   }
   for(const selector of ['.sales-document-shortcuts','.invoice-cart .invoice-actions']){
    const group=editor.locator(selector+':visible').first();
    await expect(group).toHaveCSS('justify-content',/^(flex-start|flow-start|start)$/);
    const offset=await group.evaluate(el=>{const first=el.querySelector('button');const css=getComputedStyle(el);return Math.abs(first.getBoundingClientRect().left-el.getBoundingClientRect().left-parseFloat(css.borderLeftWidth)-parseFloat(css.paddingLeft));});
    expect(offset,title+' '+selector+' left alignment').toBeLessThanOrEqual(2);
   }
   const measured=await editor.evaluate(root=>{
    const pick=s=>[...root.querySelectorAll(s)].find(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0);
    const dims=s=>{const e=pick(s);if(!e)throw Error('Missing '+s);const r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.width),Math.round(r.height)];};
    return {header:dims('.invoice-layout>.invoice-header-card'),search:dims('.invoice-search'),cart:dims('.invoice-cart'),number:dims('.invoice-field-number input'),seller:dims('.invoice-field-seller select'),date:dims('.invoice-field-date input'),payment:dims('.invoice-payment-inline select'),price:dims('.invoice-field-price select'),address:dims('.invoice-field-address input'),phone:dims('.invoice-field-phone input'),rtn:dims('.invoice-field-rtn input'),summary:dims('.invoice-cart .invoice-summary'),total:dims('.invoice-cart .invoice-total'),notes:dims('.sales-document-notes textarea'),notesSwitch:dims('.sales-document-notes .document-notes-switch input'),qty:dims('.standard-invoice-lines .invoice-qty'),row:dims('.sales-document-line'),description:dims('.sales-document-line .invoice-product-detail'),metadata:dims('.sales-document-line .invoice-product-meta-secondary'),priceInput:dims('.sales-document-line .invoice-line-price'),net:dims('.sales-document-line .invoice-code'),remove:dims('.sales-document-line .icon-button'),columns:[...pick('.standard-invoice-lines').querySelectorAll('th')].map(e=>[e.textContent.trim(),Math.round(e.getBoundingClientRect().width)])};
   });
   console.log('FARMI_DOCUMENT_GEOMETRY '+mode.name+' '+title+' '+JSON.stringify(measured));
   if(base){
    for(const key of Object.keys(base).filter(k=>k!=='columns'&&k!=='cart')){
     expect(Math.abs(measured[key][0]-base[key][0]),title+' '+key+' position').toBeLessThanOrEqual(2);
     expect(Math.abs(measured[key][1]-base[key][1]),title+' '+key+' width').toBeLessThanOrEqual(2);
     if(key!=='header')expect(Math.abs(measured[key][2]-base[key][2]),title+' '+key+' height').toBeLessThanOrEqual(2);
    }
    expect(measured.columns).toEqual(base.columns);
   }else base=measured;
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(mode.width+4);
  }
 });
}

test('POS FEFO recommendations start minimized, expand by keyboard and collapse without altering the cart',async({page})=>{
 const date=days=>{const d=new Date();d.setDate(d.getDate()+days);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
 const target={...product,code:'FEFO-CART',name:'Producto de venta ficticio',expiry:date(250),activeIngredients:['ingrediente de prueba'],stock:30};
 const candidates=Array.from({length:7},(_,i)=>({...target,id:10+i,code:'FEFO-ALT-'+i,name:'Existencia alternativa '+i,expiry:date(15+i*10),stock:10}));
 const fixture={...empty,products:[target,...candidates,{...target,id:40,code:'FEFO-EXPIRED',name:'Existencia vencida',expiry:date(-2)},{...target,id:41,code:'FEFO-MIX',name:'Composición diferente',activeIngredients:['ingrediente de prueba','otro ingrediente'],expiry:date(10)}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill(target.code);await search.press('Enter');
 await expect(page.locator('.cart-card .cart-row')).toHaveCount(1);
 const panel=page.locator('.expiry-recommendations');
 const toggle=panel.locator('summary');await expect(toggle).toBeVisible();
 await expect(toggle).toContainText('7');
 await expect(toggle.locator('.farmi-button-count')).toHaveText('7 por revisar');
 await expect(toggle.locator('.farmi-button-count')).toHaveCSS('border-top-left-radius','999px');
 await expect(panel).not.toHaveAttribute('open','');
 await expect(panel.getByText('Existencia alternativa 0',{exact:true})).not.toBeVisible();
 const compact=await panel.boundingBox(),cartBefore=await page.locator('.cart-card').boundingBox();
 expect(compact.height).toBeLessThanOrEqual(64);
 await toggle.focus();await toggle.press('Enter');
 await expect(panel).toHaveAttribute('open','');
 await expect(panel.getByText('Existencia alternativa 0',{exact:true})).toBeVisible();
 await expect(panel.getByText('Existencia alternativa 6',{exact:true})).toBeVisible();
 await expect(panel.getByText('Existencia vencida',{exact:true})).toHaveCount(0);
 await expect(panel.getByText('Composición diferente',{exact:true})).toHaveCount(0);
 await expect(panel).toContainText('No sustituir');
 expect(Math.abs((await page.locator('.cart-card').boundingBox()).y-cartBefore.y)).toBeLessThanOrEqual(2); // Independent checkout pane does not move when recommendations open.
 await toggle.press('Space');await expect(panel).not.toHaveAttribute('open','');
 expect(Math.abs((await page.locator('.cart-card').boundingBox()).y-cartBefore.y)).toBeLessThanOrEqual(2);
 await expect(page.getByRole('region',{name:'Próximos vencimientos'})).toBeVisible();
 await expect(page.locator('.cart-card .cart-row')).toHaveCount(1);
 expect(backend.commits()).toBe(0);
 await page.setViewportSize({width:390,height:844});
 await expect(toggle).toBeVisible();expect((await panel.boundingBox()).height).toBeLessThanOrEqual(76);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 await toggle.focus();await toggle.press('Enter');await expect(panel).toHaveAttribute('open','');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 await toggle.press('Enter');await expect(panel).not.toHaveAttribute('open','');
 await page.getByRole('button',{name:'Quitar '+target.name,exact:true}).click();
 await expect(panel).toHaveCount(0);expect(backend.commits()).toBe(0);
});
test('urgent expiry ticker scrolls continuously, allows configuration and only searches products',async({page})=>{
 const date=days=>{const d=new Date();d.setDate(d.getDate()+days);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
 const fixture={...empty,products:[{...product,id:3,code:'URG-12',name:'Segundo urgente',expiry:date(12)},{...product,id:2,code:'URG-03',name:'Primero urgente',expiry:date(3)},{...product,id:4,code:'LATER',name:'Vencimiento lejano',expiry:date(45)},{...product,id:5,code:'EXPIRED',name:'Vencido',expiry:date(-1)}]};
 const backend=await setup(page,{fixture});backend.release();
 await openPos(page);
 const ticker=page.getByRole('region',{name:'Próximos vencimientos'}),track=ticker.locator('.sales-expiry-ticker-track');
 const firstGroup=ticker.locator('.sales-expiry-ticker-group').first();
 await expect(firstGroup.getByRole('button')).toHaveCount(3);
 await expect(firstGroup.getByRole('button').first()).toHaveAccessibleName(/Localizar Primero urgente/);
 await expect(ticker.locator('.sales-expiry-ticker-copy')).toHaveAttribute('aria-hidden','true');
 await expect(ticker).not.toContainText('Vencido');
 await page.mouse.move(1,1);
 const time=()=>track.evaluate(el=>Number(el.getAnimations()[0]?.currentTime??0));
 const initial=await time();await expect.poll(time).toBeGreaterThan(initial+100);
 await ticker.locator('.sales-expiry-ticker-viewport').hover();await expect(track).toHaveCSS('animation-play-state','paused');
 await expect(ticker.getByRole('button',{name:'Pausar rotación'})).toHaveCount(0);
 await ticker.getByRole('button',{name:'Configurar banda de vencimientos'}).click();
 const config=page.getByRole('dialog',{name:'Configuración de banda'});
 await expect(config).toBeVisible();
 const fields=config.getByRole('combobox');
 await expect(fields).toHaveCount(3);
 for(const field of await fields.all()){
  const metrics=await field.evaluate(el=>({height:el.getBoundingClientRect().height,token:parseFloat(getComputedStyle(el).getPropertyValue('--farmi-control-height'))||36}));
  expect(metrics.height).toBeGreaterThanOrEqual(metrics.token-1);
 }
 const before=await config.boundingBox(),handle=await config.locator('.sales-expiry-config-drag').boundingBox();
 const viewport=page.viewportSize();
 const dx=before.x+before.width+60<viewport.width?60:-60,dy=before.y+before.height+40<viewport.height?40:-40;
 await page.mouse.move(handle.x+25,handle.y+handle.height/2);
 await page.mouse.down();await page.mouse.move(handle.x+25+dx,handle.y+handle.height/2+dy,{steps:5});await page.mouse.up();
 const moved=await config.boundingBox();
 expect(Math.abs(moved.x-before.x)).toBeGreaterThan(20);
 expect(moved.x).toBeGreaterThanOrEqual(0);expect(moved.y).toBeGreaterThanOrEqual(0);
 expect(moved.x+moved.width).toBeLessThanOrEqual(viewport.width+1);
 expect(moved.y+moved.height).toBeLessThanOrEqual(viewport.height+1);
 await expect(config).toBeVisible();
 await config.getByRole('combobox',{name:'Anticipación de vencimiento'}).selectOption('30');
 await config.getByRole('combobox',{name:'Velocidad de desplazamiento'}).selectOption('slow');
 await config.getByRole('button',{name:'Guardar cambios'}).click();
 await expect(config).not.toBeVisible();await expect(firstGroup.getByRole('button')).toHaveCount(2);
 await expect(ticker).not.toContainText('Vencimiento lejano');
 const configure=ticker.getByRole('button',{name:'Configurar banda de vencimientos'});
 const verifyResumed=async()=>{
  await expect(config).not.toBeVisible();await expect(ticker).toHaveAttribute('data-paused','false');
  await expect(configure).toBeFocused();
  await expect(track).toHaveCSS('animation-play-state','running');
  const start=await time();await expect.poll(time).toBeGreaterThan(start+100);
 };
 // Native focus restoration must not pause rotation. Do not click elsewhere.
 await verifyResumed();
 for(const closeLabel of ['Cancelar','Cerrar configuración de banda']){
  await configure.click();await expect(track).toHaveCSS('animation-play-state','paused');
  await config.getByRole('button',{name:closeLabel,exact:true}).click();
  await verifyResumed();
 }
 await configure.press('Enter');await expect(config).toBeVisible();
 await expect(track).toHaveCSS('animation-play-state','paused');
 await page.keyboard.press('Escape');await verifyResumed();
 await configure.click();await config.getByRole('checkbox',{name:'Pausar al colocar el cursor sobre la banda'}).uncheck();
 await config.getByRole('button',{name:'Guardar cambios'}).click();await verifyResumed();
 await ticker.locator('.sales-expiry-ticker-viewport').hover();await expect(track).toHaveCSS('animation-play-state','running');
 await ticker.getByRole('button',{name:'Siguiente vencimiento'}).click();
 await firstGroup.getByRole('button',{name:/Localizar Primero urgente/}).focus();
 await firstGroup.getByRole('button',{name:/Localizar Primero urgente/}).press('Enter');
 await expect(page.getByRole('textbox',{name:'Buscar o escanear código de producto'})).toHaveValue('URG-03');
 expect(backend.commits()).toBe(0);
 await page.setViewportSize({width:390,height:844});await expect(ticker).toBeVisible();
 const box=await ticker.boundingBox();expect(box.height).toBe(28);expect(box.x+box.width).toBeLessThanOrEqual(391);
 await page.emulateMedia({reducedMotion:'reduce'});await expect(track).toHaveCSS('animation-name','none');
 await expect(ticker.getByRole('button',{name:'Siguiente vencimiento'})).toBeVisible();
});

test('expiry ticker includes early warnings up to 120 days and retains full reminder',async({page})=>{
 const d=new Date();d.setDate(d.getDate()+45);const expiry=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const backend=await setup(page,{fixture:{...empty,products:[{...product,expiry,name:'Producto a 45 días'}]}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 for(const [parent,child,title] of visualRoutes.slice(1,5)){
  await visualNavigate(page,parent,child,title,false);
  const ticker=page.getByRole('region',{name:'Próximos vencimientos'});
  await expect(ticker).toBeVisible();
  await expect(ticker.getByRole('button',{name:/Localizar Producto a 45 días/})).toBeVisible();
  await page.getByRole('button',{name:/^Por vencer/}).click();
  const reminder=page.getByRole('dialog',{name:'Productos próximos a vencer'});
  await expect(reminder.getByText('Producto a 45 días',{exact:true})).toBeVisible();
  await reminder.getByRole('button',{name:'Cerrar recordatorio'}).click();
 }
 const ticker=page.getByRole('region',{name:'Próximos vencimientos'});
 await ticker.getByRole('button',{name:'Configurar banda de vencimientos'}).click();
 const config=page.getByRole('dialog',{name:'Configuración de banda'});
 await config.getByRole('combobox',{name:'Anticipación de vencimiento'}).selectOption('30');
 await config.getByRole('button',{name:'Guardar cambios'}).click();
 await expect(ticker).toContainText('próximos 30 días');
 for(const [parent,child,title] of visualRoutes.slice(1,5)){
  await visualNavigate(page,parent,child,title,false);
  await expect(ticker).toContainText('próximos 30 días');
  await expect(ticker.getByRole('button',{name:'Configurar banda de vencimientos'})).toBeVisible();
 }
 await page.reload();await openPos(page);
 await expect(ticker).toContainText('próximos 30 días');
 await ticker.getByRole('button',{name:'Configurar banda de vencimientos'}).click();
 await config.getByRole('checkbox',{name:'Mostrar productos en la banda'}).uncheck();
 await config.getByRole('button',{name:'Guardar cambios'}).click();await expect(ticker).toContainText('Banda desactivada');
 await ticker.getByRole('button',{name:'Configurar banda de vencimientos'}).click();
 await config.getByRole('button',{name:'Restablecer'}).click();
 await config.getByRole('button',{name:'Guardar cambios'}).click();await expect(ticker.getByRole('button',{name:/Localizar Producto a 45 días/})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('accounting prints every general tab and consolidated report without writes',async({page})=>{
 const date=new Date(),day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
 const accountingAccounts=[{id:'1101',code:'1101',name:'Caja prueba',type:'Activo',nature:'Deudora',active:true},{id:'4101',code:'4101',name:'Ingresos prueba',type:'Ingreso',nature:'Acreedora',active:true}];
 const accountingEntries=Array.from({length:35},(_,i)=>({id:'ASI-PRUEBA-'+String(i).padStart(2,'0'),date:day,description:'Concepto prueba '+i,reference:'REF-'+i,lines:[{accountId:'1101',description:'Caja',debit:20,credit:0},{accountId:'4101',description:'Ingreso',debit:0,credit:20}],status:'Contabilizado',createdAt:new Date().toISOString()}));
 const backend=await setup(page,{fixture:{...empty,accountingAccounts,accountingEntries},companyAccountingFixture:true});backend.release();
 await page.addInitScript(()=>{
  const descriptor=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'contentWindow');
  Object.defineProperty(HTMLIFrameElement.prototype,'contentWindow',{...descriptor,get(){const w=descriptor.get.call(this);if(w&&this.hasAttribute('data-farmi-accounting-print')){w.focus=()=>{};w.print=()=>{this.dataset.printCalled='yes'};}return w;}});
 });
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Contabilidad',null,'Contabilidad',false);
 const root=page.locator('.accounting-page'),tabs=root.locator(':scope > .accounting-tabs');
 const printFrame=page.locator('iframe[data-farmi-accounting-print]');
 const printDoc=page.frameLocator('iframe[data-farmi-accounting-print]');
 for(const [tab,heading] of [['Resumen','Resumen contable'],['Nuevo asiento','Nuevo asiento · Borrador no contabilizado'],['Libro diario','Libro diario'],['Libro mayor','Libro mayor'],['Balance de comprobación','Balance de comprobación'],['Estado de resultados','Estado de resultados'],['Catálogo de cuentas','Catálogo de cuentas']]){
  await tabs.getByRole('button',{name:tab,exact:true}).click();
  if(tab==='Libro diario')await root.getByRole('textbox',{name:'Buscar en libro diario'}).fill('ASI-PRUEBA-34');
  if(tab==='Libro mayor')await root.getByRole('textbox',{name:'Buscar en libro mayor'}).fill('ASI-PRUEBA-34');
  if(tab==='Catálogo de cuentas')await root.getByRole('textbox',{name:'Buscar en catálogo de cuentas'}).fill('caja');
  await root.getByRole('button',{name:tab==='Nuevo asiento'?'Imprimir borrador':'Imprimir informe',exact:true}).click();
  await expect(printFrame).toHaveAttribute('data-print-called','yes');
  await expect(printDoc.locator('h1')).toHaveText(heading);
  await expect(printDoc.locator('button,input,select')).toHaveCount(0);
  if(tab==='Libro diario'){await expect(printDoc.locator('tbody tr')).toHaveCount(70);await expect(printDoc.locator('body')).toContainText('ASI-PRUEBA-34');}
  if(tab==='Libro mayor')await expect(printDoc.locator('tbody tr')).toHaveCount(35);
  if(tab==='Nuevo asiento')await expect(printDoc.locator('body')).toContainText('BORRADOR NO CONTABILIZADO');
  if(tab==='Catálogo de cuentas')await expect(printDoc.locator('tbody tr')).toHaveCount(2);
 }
 const company=root.getByRole('region',{name:'Contabilidad empresarial consolidada'});
 for(const [tab,title] of [['Balance de comprobación','Balance de comprobación empresarial'],['Libro diario','Libro diario empresarial'],['Libro mayor','Libro mayor empresarial']]){
  await company.getByRole('button',{name:tab,exact:true}).click();
  await company.getByRole('button',{name:'Consultar contabilidad',exact:true}).click();
  await company.getByRole('button',{name:tab==='Balance de comprobación'?'Imprimir balance empresarial':'Imprimir página empresarial',exact:true}).click();
  await expect(printFrame).toHaveAttribute('data-print-called','yes');
  await expect(printDoc.locator('h1')).toHaveText(title);
  await expect(printDoc.locator('body')).toContainText('2 espacios incluidos');
  if(tab!=='Balance de comprobación')await expect(printDoc.locator('body')).toContainText('Página 1 de 2');
 }
 expect(backend.commits()).toBe(0);
});

test('Excel and PDF export actions align to the right of their listing',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 for(const mobile of [false,true]){
  await page.setViewportSize(mobile?{width:390,height:844}:{width:1440,height:900});
  for(const [parent,child,title] of [visualRoutes[6],visualRoutes[7],visualRoutes[9],visualRoutes[14]]){
   await visualNavigate(page,parent,child,title,mobile);
   const actions=page.locator('.list-export-actions,.report-actions').filter({visible:true});
   await expect(actions.first()).toBeVisible();
   for(const group of await actions.all()){
    const aligned=await group.evaluate(el=>{
     const b=el.getBoundingClientRect(),last=Array.from(el.querySelectorAll('button')).at(-1)?.getBoundingClientRect(),p=el.parentElement,style=getComputedStyle(p),r=p.getBoundingClientRect();
     const right=r.right-parseFloat(style.borderRightWidth||'0')-parseFloat(style.paddingRight||'0');
     return {justify:getComputedStyle(el).justifyContent,lastOffset:last?Math.abs(last.right-b.right):999,parentOffset:Math.abs(b.right-right),fits:b.left>=r.left-2};
    });
    expect(['flex-end','flow-end','end']).toContain(aligned.justify);expect(aligned.lastOffset).toBeLessThanOrEqual(2);expect(aligned.parentOffset).toBeLessThanOrEqual(2);expect(aligned.fits).toBe(true);
   }
  }
 }
 expect(backend.commits()).toBe(0);
});

test('document designer previews edited fields and restores design mode',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,...visualRoutes[16],false);
 await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Formatos de documentos',exact:true}).click();
 const designer=page.locator('.full-designer');
 await expect(designer).toBeVisible();
 await designer.getByRole('button',{name:'Vista previa',exact:true}).click();
 const frame=page.frameLocator('iframe[title="Vista previa de impresión"]');
 await expect(frame.locator('body')).toContainText('EJEMPLO-001');
 await expect(frame.locator('body')).toContainText('L 130.00');
 await designer.getByRole('button',{name:'Volver al diseño',exact:true}).click();
 const editingFrame=designer.locator('iframe[title="Diseño de impresión"]');
 const canvas=editingFrame.contentFrame();
 await canvas.locator('[data-layout-id="number"]').click();
 await expect(designer.getByRole('textbox',{name:'Etiqueta',exact:true})).toHaveValue('N.º: ');
 await canvas.locator('[data-layout-id="title"]').click();
 await designer.getByRole('textbox',{name:'Texto',exact:true}).fill('Factura personalizada');
 await designer.getByRole('button',{name:'Vista previa',exact:true}).click();
 await expect(frame.locator('body')).toContainText('Factura personalizada');
 // The current default thermal format is a receipt, not a table.
 await expect(frame.locator('.fl-ticket-lines .fl-ticket-line')).toHaveCount(2);
 await designer.getByRole('button',{name:'Volver al diseño',exact:true}).click();
 const initialWidth=(await editingFrame.boundingBox()).width;
 await designer.getByLabel('Zoom').selectOption('125');
 await expect.poll(async()=>(await editingFrame.boundingBox()).width).toBeGreaterThan(initialWidth);
 await designer.getByLabel('Zoom').selectOption('0');
 await designer.getByRole('combobox',{name:'Papel',exact:true}).selectOption('carta');
 await designer.getByRole('combobox',{name:'Orientación',exact:true}).selectOption('landscape');
 await page.setViewportSize({width:390,height:844});
 await designer.getByRole('button',{name:'Vista previa',exact:true}).click();
 const preview=designer.locator('iframe[title="Vista previa de impresión"]');
 await expect(frame.locator('.receipt')).toContainText('Factura personalizada');
 await expect(frame.locator('tbody tr')).toHaveCount(2);
 await expect.poll(()=>preview.evaluate(el=>{
  const viewport=el.parentElement;
  return el.getBoundingClientRect().width<=viewport.clientWidth;
 })).toBe(true);
 expect(backend.commits()).toBe(0);
});

test('receivables prints a saved credit note design with the recorded balances',async({page})=>{
 const customer='Cliente de nota';
 const date='2026-12-02T15:00:00Z';
 const fields=['title','number','date','customer','reference','balanceBefore','balanceAfter','total'].map(binding=>({
  id:binding,binding,label:binding==='balanceAfter'?'Saldo actualizado: ':'',text:binding==='title'?'NOTA PERSONALIZADA':'',
  visible:true,width:100,size:10,align:'left',bold:false,space:1,
 }));
 const snapshot={
  ...empty,
  settings:{
   businessName:'Empresa de prueba',businessSubtitle:'',rtn:'',phone:'',address:'',email:'',primaryColor:'#168568',currency:'HNL',templates:[],users:[],
   documentLayouts:{nota_credito:{fields,paper:'A4',margin:10,font:'Arial',orientation:'portrait',logoWidth:30,columns:{}}},
  },
  receivables:[{id:10,saleId:77,customer,total:100,paid:0,creditNotes:30,date,dueDate:'2026-12-31'}],
  paymentTransactions:[{id:20,accountId:10,type:'Nota de crédito',party:customer,amount:30,date,reference:'NC-TEST-20',balanceBefore:100,balanceAfter:70}],
 };
 const backend=await setup(page,{fixture:snapshot});backend.release();
 await openPos(page);
 await page.getByRole('button',{name:'Abrir cuentas por cobrar',exact:true}).click();
 const receivables=page.getByRole('dialog',{name:'Cuentas por cobrar'});
 await receivables.getByRole('textbox',{name:'Cliente',exact:true}).fill(customer);
 await receivables.getByRole('button',{name:new RegExp(customer)}).click();
 await receivables.getByRole('button',{name:'Imprimir nota',exact:true}).click();
 const printSelector='iframe[data-print-called="yes"]';
 await expect(page.locator(printSelector)).toBeAttached();
 const receipt=page.frameLocator(printSelector).locator('.receipt');
 await expect(receipt).toContainText('NOTA PERSONALIZADA');
 await expect(receipt).toContainText('NC-TEST-20');
 await expect(receipt).toContainText('#77');
 await expect(receipt).toContainText(/Saldo actualizado:.*70\.00/);
 expect(backend.commits()).toBe(0);
});

test('company logo stays out of the sidebar and formats can override it independently',async({page})=>{
 const backend=await setup(page);backend.release();
 const image=(name,color)=>({
  name,mimeType:'image/svg+xml',
  buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="'+color+'"/></svg>'),
 });
 const company=image('empresa.svg','#168568'),custom=image('formato.svg','#4169e1');
 const source=file=>'data:image/svg+xml;base64,'+file.buffer.toString('base64');
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,...visualRoutes[16],false);
 await page.getByRole('button',{name:'Datos de empresa',exact:true}).click();
 await page.getByLabel('Seleccionar logotipo de la empresa',{exact:true}).setInputFiles(company);
 await expect(page.getByRole('img',{name:'Vista previa del logotipo de la empresa'})).toHaveAttribute('src',source(company));
 await page.getByRole('button',{name:'Guardar datos',exact:true}).click();
 await expect(page.locator('.sidebar .brand img')).toHaveCount(0);
 await expect.poll(()=>backend.patches.some(p=>p.settings?.logoDataUrl===source(company))).toBe(true);

 await page.getByRole('button',{name:'Formatos de documentos',exact:true}).click();
 const designer=page.locator('.full-designer');
 const preview=page.frameLocator('iframe[title="Vista previa de impresión"]').getByRole('img',{name:'Logotipo',exact:true});
 const showPreview=()=>designer.getByRole('button',{name:'Vista previa',exact:true}).click();
 const edit=()=>designer.getByRole('button',{name:'Volver al diseño',exact:true}).click();
 const selectLogo=()=>designer.locator('.designer-fields').getByRole('button',{name:/Logotipo/}).click();
 await showPreview();
 await expect(preview).toHaveAttribute('src',source(company));
 await expect.poll(()=>preview.evaluate(img=>img.naturalWidth)).toBe(40);
 await edit();
 await selectLogo();
 await designer.getByLabel('Cambiar imagen en este formato',{exact:true}).setInputFiles(custom);
 await expect(designer.getByRole('button',{name:'Usar logotipo de la empresa',exact:true})).toBeVisible();
 await designer.getByRole('spinbutton',{name:'Ancho del logotipo (mm)',exact:true}).fill('42');
 await designer.getByRole('spinbutton',{name:'Altura máxima del logotipo (mm)',exact:true}).fill('18');
 await showPreview();
 await expect(preview).toHaveAttribute('src',source(custom));
 await expect(preview).toHaveAttribute('style',/width:42mm;.*max-height:18mm/);
 await designer.getByRole('button',{name:'Guardar formato',exact:true}).click();
 await expect.poll(()=>backend.patches.some(p=>p.settings?.documentLayouts?.standard?.logoDataUrl===source(custom))).toBe(true);
 await expect(page.locator('.sidebar .brand img')).toHaveCount(0);

 await designer.getByRole('button',{name:/Ticket POS/}).click();
 await showPreview();
 await expect(preview).toHaveAttribute('src',source(company));
 await designer.getByRole('button',{name:/Factura estándar/}).click();
 await selectLogo();
 await designer.getByRole('button',{name:'Usar logotipo de la empresa',exact:true}).click();
 await showPreview();
 await expect(preview).toHaveAttribute('src',source(company));
});


test('purchase opens a price review only for increases and applies approved prices',async({page})=>{
 const regular={...product,cost:50,stock:1,retail:84,wholesale:63};
 const automatic={...regular,id:2,code:'AUDIT-AUTO',name:'Producto con ajuste anterior',autoUpdatePurchasePrices:true};
 const lower={...regular,id:3,code:'AUDIT-LOW',name:'Producto con menor costo'};
 const backend=await setup(page,{fixture:{...empty,products:[regular,automatic,lower]}});
 backend.release();
 await enterPurchase(page,{submit:false});
 await page.getByRole('spinbutton',{name:'Costo unitario de Producto de auditoría',exact:true}).fill('60');
 await page.getByPlaceholder('Buscar producto para agregar...').fill('AUDIT-AUTO');
 await page.getByRole('button',{name:'Agregar Producto con ajuste anterior a la compra',exact:true}).click();
 await page.getByLabel('Fecha de vencimiento de Producto con ajuste anterior',{exact:true}).fill('2099-12-31');
 await page.getByRole('spinbutton',{name:'Costo unitario de Producto con ajuste anterior',exact:true}).fill('60');

 await page.getByPlaceholder('Buscar producto para agregar...').fill('AUDIT-LOW');
 await page.getByRole('button',{name:'Agregar Producto con menor costo a la compra',exact:true}).click();
 await page.getByLabel('Fecha de vencimiento de Producto con menor costo',{exact:true}).fill('2099-12-31');
 await page.getByRole('spinbutton',{name:'Costo unitario de Producto con menor costo',exact:true}).fill('40');
 const receive=page.getByRole('button',{name:'Recibir compra',exact:true});
 const dialog=page.getByRole('dialog',{name:'Confirmar precios ponderados',exact:true});
 await expect(dialog).toBeHidden();
 await receive.click();
 await expect(dialog).toBeVisible();
 expect(backend.commits()).toBe(0);
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(dialog).toBeHidden();
 expect(backend.commits()).toBe(0);
 await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('AUDIT-COMPRA-1');
 await receive.click();
 const review=dialog.getByRole('region',{name:'Precios sugeridos',exact:true});
 await expect(review.getByRole('row',{name:/Producto con menor costo/})).toHaveCount(0);
 const regularRow=review.getByRole('row',{name:/Producto de auditoría/});
 const manual=regularRow.getByRole('checkbox',{name:'Actualizar precios de Producto de auditoría',exact:true});
 const auto=review.getByRole('checkbox',{name:'Actualizar precios de Producto con ajuste anterior',exact:true});
 await expect(regularRow).toContainText('55.00 ponderado');
 await expect(regularRow).toContainText('60.00 de reposición');
 await expect(regularRow).toContainText('91.67');
 await expect(regularRow).toContainText('68.75');
 await expect(manual).not.toBeChecked();
 await expect(auto).not.toBeChecked();
 await manual.check();

 await dialog.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
 await expect.poll(backend.commits).toBe(1);
 const [patch]=backend.patches;
 expect(patch.products.find(entry=>entry.id===1)).toMatchObject({stock:2,cost:55,retail:91.67,wholesale:68.75});
 expect(patch.products.find(entry=>entry.id===2)).toMatchObject({stock:2,cost:55,retail:84,wholesale:63});
 expect(patch.products.find(entry=>entry.id===3)).toMatchObject({stock:2,cost:45,retail:84,wholesale:63});
 expect(patch.purchaseCostHistory.map(entry=>entry.unitCost)).toEqual([60,60,40]);
 await expect(dialog).toBeHidden();
 await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('');
});


test('a purchase at a lower cost is received without price review',async({page})=>{
 const backend=await setup(page);
 backend.release();
 await enterPurchase(page,{submit:false});
 await page.getByRole('spinbutton',{name:'Costo unitario de Producto de auditoría',exact:true}).fill('4');
 await page.getByRole('button',{name:'Recibir compra',exact:true}).click();
 await expect.poll(backend.commits).toBe(1);
 await expect(page.getByRole('dialog',{name:'Confirmar precios ponderados',exact:true})).toBeHidden();
 expect(backend.patches[0].products.find(entry=>entry.id===1)).toMatchObject({stock:6,cost:9,retail:20,wholesale:15});
 await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('');
});

for(const fefo of [false,true]){
 test(fefo?'purchase receives a FEFO lot expiring next month':'purchase receives a product with no expiry date',async({page})=>{
  const date=new Date();
  date.setDate(date.getDate()+30);
  const expiry=fefo?date.toISOString().slice(0,10):'';
  const fixture={...empty,products:[{...product,stock:0,expiry:''}],fefoProductIds:fefo?[product.id]:[]};
  const backend=await setup(page,{fixture});
  backend.release();
  await enterPurchase(page,{expiry});
  await expect.poll(backend.commits).toBe(1);
  expect(backend.patches[0].products).toEqual([expect.objectContaining({id:product.id,stock:1,expiry})]);
  if(fefo){
   expect(backend.patches[0].inventoryLots).toEqual([expect.objectContaining({
    productId:product.id,lotCode:'AUDIT-LOTE',expiry,quantityReceived:1,quantityRemaining:1,
   })]);
  }
  await expect(page.locator('.purchase-row-expiry')).toHaveCount(0);
 });
}

test('creates and selects a supplier from a new product without losing the draft',async({page})=>{
 const existing={id:1,name:'Distribuidora existente',contact:'',phone:'',email:'',rtn:'0801-9999-000123',address:'',paymentTerms:'Contado',notes:'',active:true};
 const backend=await setup(page,{fixture:{...empty,suppliers:[existing]}});
 await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();
 const productModal=page.locator('.product-edit-modal');
 const productName=productModal.getByRole('textbox',{name:'Nombre del producto',exact:true});
 await productName.fill('Producto con proveedor nuevo');
 const addSupplier=productModal.getByRole('button',{name:'Nuevo proveedor',exact:true});
 await addSupplier.click();
 const supplierModal=page.getByRole('dialog',{name:'Nuevo proveedor',exact:true});
 await expect(supplierModal.getByLabel('Nombre del proveedor *',{exact:true})).toBeFocused();
 await supplierModal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(supplierModal).toHaveCount(0);
 await expect(productName).toHaveValue('Producto con proveedor nuevo');

 await addSupplier.click();
 await supplierModal.getByLabel('Nombre del proveedor *',{exact:true}).fill('  DISTRIBUIDORA EXISTENTE  ');
 await supplierModal.getByRole('button',{name:'Guardar proveedor',exact:true}).click();
 await expect(supplierModal.getByRole('alert')).toHaveText('Ya existe un proveedor con ese nombre.');
 expect(backend.commits()).toBe(0);

 await supplierModal.getByLabel('Nombre del proveedor *',{exact:true}).fill('  Distribuidora nueva  ');
 await supplierModal.getByLabel('Teléfono',{exact:true}).fill('9999-0000');
 await supplierModal.getByRole('button',{name:'Guardar proveedor',exact:true}).click();
 try{
  await expect.poll(backend.commits).toBe(1);
  await expect(supplierModal.getByRole('button',{name:'Guardando…',exact:true})).toBeDisabled();
  expect(backend.patches[0].suppliers[0]).toMatchObject({name:'Distribuidora nueva',phone:'9999-0000',active:true});
 }finally{backend.release();}
 await expect(supplierModal).toHaveCount(0);
 await expect(productName).toHaveValue('Producto con proveedor nuevo');
 await expect(productModal.getByLabel('Proveedor',{exact:true})).toHaveValue('Distribuidora nueva');
 await productModal.getByRole('button',{name:'Guardar producto',exact:true}).click();
 await expect(productModal).toHaveCount(0);
 await expect.poll(backend.commits).toBe(2);
 expect(backend.patches[1].products).toEqual(expect.arrayContaining([expect.objectContaining({
  name:'Producto con proveedor nuevo',supplier:'Distribuidora nueva',
 })]));

 await page.getByRole('button',{name:'Editar '+product.name,exact:true}).click();
 await expect(productModal.getByRole('heading',{name:'Editar producto',exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await expect(addSupplier).toBeVisible();
 const field=await productModal.getByLabel('Proveedor',{exact:true}).boundingBox();
 const button=await addSupplier.boundingBox();
 expect(button.x).toBeGreaterThanOrEqual(field.x+field.width);
 expect(button.x+button.width).toBeLessThanOrEqual(390);
 await addSupplier.click();
 await expect(supplierModal).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(supplierModal).toHaveCount(0);
 await productModal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.setViewportSize({width:1440,height:900});

 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByRole('button',{name:'Agregar producto',exact:true}).click();
 await expect(addSupplier).toBeEnabled();
 await productModal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.locator('#purchases-panel').getByRole('button',{name:'Nuevo proveedor',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Crear proveedor',exact:true})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog',{name:'Crear proveedor',exact:true})).toHaveCount(0);
});

test('pending orders reprint the selected saved order without opening it for editing',async({page})=>{
 const order=(id,number,customer,itemName,price)=>({
  id,number,customer,customerRtn:'08019999000123',date:'2026-10-17',updatedAt:'2026-10-17',
  status:'Pendiente',total:price*2,items:[{...product,name:itemName,price,qty:2}],
 });
 const fixture={...empty,orders:[
  order(41,'PED-PRUEBA-41','Cliente uno','Producto uno',11),
  order(42,'PED-PRUEBA-42','Cliente dos','Producto dos',17),
 ]};
 const backend=await setup(page,{fixture});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await expect(page.locator('.orders-page')).not.toContainText('\\n');
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 const pending=page.getByRole('dialog',{name:'Pedidos pendientes',exact:true});
 await expect(pending).toBeVisible();

 await pending.getByRole('button',{name:'Reimprimir pedido PED-PRUEBA-42',exact:true}).click();
 await page.getByRole('dialog',{name:'Imprimir pedido',exact:true}).getByRole('button',{name:'Imprimir',exact:true}).click();
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 await pending.getByRole('button',{name:'Reimprimir pedido PED-PRUEBA-41',exact:true}).click();
 await page.getByRole('dialog',{name:'Imprimir pedido',exact:true}).getByRole('button',{name:'Imprimir',exact:true}).click();
 const frames=page.locator('iframe[data-print-called="yes"]');
 await expect(frames).toHaveCount(2);
 const second=await frames.first().contentFrame().locator('.receipt').textContent();
 const first=await frames.last().contentFrame().locator('.receipt').textContent();
 for(const value of ['PED-PRUEBA-42','Cliente dos','Producto dos','34.00','08019999000123','17/10/2026']){
  expect(second).toContain(value);
 }
 expect(second).not.toContain('PED-PRUEBA-41');
 expect(second).not.toContain('PED-AUDIT-1');
 expect(first).toContain('PED-PRUEBA-41');
 await expect(pending).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'Nombre de la pestaña del pedido PED-PRUEBA-42',exact:true})).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('closing order tabs keeps the active cart separate and opens an empty last draft',async({page})=>{
 const second={...product,id:2,code:'AUDIT-002',name:'Producto del segundo borrador'};
 const saved={
  id:44,number:'PED-PRUEBA-44',date:'2026-12-01',updatedAt:'2026-12-01',status:'Pendiente',total:20,
  items:[{...product,name:'Producto del pedido pendiente',qty:1,price:20}],
 };
 const backend=await setup(page,{fixture:{...empty,products:[product,second],orders:[saved]}});backend.release();
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 const tabs=page.getByRole('tablist',{name:'Pedidos abiertos'});
 const editor=page.locator('.orders-tab-panel:visible .order-editor');
 const lines=editor.locator('.invoice-product-detail-name');
 const addProduct=async item=>{
  await editor.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(item.code);
  await editor.locator('.invoice-product-add').click();
  await expect(lines).toHaveText([item.name]);
 };
 await tabs.getByRole('textbox').fill('Primer borrador');
 await addProduct(product);
 await tabs.getByRole('button',{name:'Nuevo',exact:true}).click();
 await tabs.getByRole('tab',{selected:true}).getByRole('textbox').fill('Segundo borrador');
 await addProduct(second);

 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 await page.getByRole('button',{name:'Abrir '+saved.number,exact:true}).click();
 await expect(lines).toHaveText(['Producto del pedido pendiente']);

 const firstTab=tabs.getByRole('tab').filter({has:page.locator('input[value="Primer borrador"]')});
 await firstTab.getByRole('button',{name:'Cerrar borrador',exact:true}).click();
 await expect(firstTab).toHaveCount(0);
 await expect(tabs.getByRole('tab',{selected:true}).getByRole('button',{name:'Cerrar '+saved.number})).toBeVisible();
 await expect(lines).toHaveText(['Producto del pedido pendiente']);

 await tabs.getByRole('button',{name:'Cerrar '+saved.number,exact:true}).click();
 await expect(lines).toHaveText([second.name]);
 await tabs.getByRole('tab',{selected:true}).getByRole('button',{name:'Cerrar borrador',exact:true}).click();
 await expect(tabs.getByRole('tab')).toHaveCount(1);
 await expect(editor).toBeVisible();
 await expect(lines).toHaveCount(0);
 await expect(editor.getByRole('textbox',{name:'Buscar producto',exact:true})).toHaveValue('');
 await expect(editor.getByRole('button',{name:'Guardar pedido',exact:true})).toBeDisabled();
 await expect.poll(()=>backend.workspaceSaved.filter(write=>write.scope==='order_drafts').at(-1)?.body.payload.drafts.map(draft=>draft.items)).toEqual([[]]);
 expect(backend.commits()).toBe(0);

 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 await page.getByRole('button',{name:'Abrir '+saved.number,exact:true}).click();
 await expect(lines).toHaveText(['Producto del pedido pendiente']);
});

test('opening and closing draft tabs leaves the next order number available',async({page})=>{
 const saved={
  id:44,number:'PED-000044',date:'2026-12-01',updatedAt:'2026-12-01',status:'Pendiente',total:20,
  items:[{...product,qty:1,price:20}],
 };
 const backend=await setup(page,{fixture:{...empty,orders:[saved]}});
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const tabs=page.getByRole('tablist',{name:'Pedidos abiertos'});
 const editor=page.locator('.orders-tab-panel:visible .order-editor');
 const closeDraft=()=>tabs.getByRole('tab',{selected:true}).getByRole('button',{name:'Cerrar borrador',exact:true}).click();
 const savedSequence=()=>page.evaluate(()=>localStorage.getItem('farmi_account_11111111-1111-4111-8111-111111111111_farmi_order_sequence'));

 await closeDraft();
 await expect(tabs.getByRole('tab')).toHaveCount(1);
 expect(await savedSequence()).toBe('44');
 await tabs.getByRole('button',{name:'Nuevo',exact:true}).click();
 await closeDraft();
 await closeDraft();
 await expect(editor.locator('.invoice-field-number input')).toHaveValue('');
 expect(await savedSequence()).toBe('44');
 expect(backend.commits()).toBe(0);

 await editor.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
 await editor.locator('.invoice-product-add').click();
 try{
  await editor.getByRole('button',{name:'Guardar pedido',exact:true}).click();
  await expect.poll(()=>backend.patches.some(patch=>patch.orders?.some(order=>order.number==='PED-000045'))).toBe(true);
  await expect(editor.locator('.invoice-field-number input')).toHaveValue('');
  await expect(editor.getByRole('button',{name:'Guardar pedido',exact:true})).toBeDisabled();
  expect(await savedSequence()).toBe('44');
 }finally{backend.release();}
 await expect.poll(savedSequence).toBe('45');
 expect(backend.commits()).toBe(1);
});

test('quote drafts use a number only after saving and edits keep that number',async({page})=>{
 const customer={id:90,name:'Cliente de cotizaciones',phone:'',creditLimit:0,active:true,notes:''};
 const saved={
  id:44,number:'COT-000044',client:customer.name,date:'2026-12-01',valid:'2099-12-31',discount:0,notes:'',
  lines:[{id:product.id,code:product.code,name:product.name,qty:1,price:20}],
 };
 const backend=await setup(page,{fixture:{...empty,customers:[customer],quotes:[saved]}});
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Facturación','Cotizaciones','Cotizaciones',false);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const tabs=page.getByRole('tablist',{name:'Pestañas de cotizaciones'});
 const number=page.getByRole('textbox',{name:'N.º de cotización',exact:true});
 const savedSequence=()=>page.evaluate(()=>localStorage.getItem('farmi_account_11111111-1111-4111-8111-111111111111_farmi_quote_sequence'));

 await tabs.getByRole('button',{name:'Cerrar Cotización 1',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Cotizaciones registradas'})).toBeVisible();
 expect(await savedSequence()).toBe('44');
 await page.getByRole('button',{name:'Cerrar cotizaciones',exact:true}).click();
 await expect(number).toHaveValue('');
 await tabs.getByRole('button',{name:'Nuevo',exact:true}).click();
 await tabs.getByRole('button',{name:'Cerrar Cotización 2',exact:true}).click();
 expect(await savedSequence()).toBe('44');
 expect(backend.commits()).toBe(0);

 await page.getByRole('combobox',{name:'Cliente',exact:true}).fill(customer.name);
 await page.getByRole('option',{name:new RegExp(customer.name)}).click();
 await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
 await page.locator('.invoice-product-add:visible').click();
 await page.getByRole('button',{name:'Imprimir cotización',exact:true}).click();
 const printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame();
 await expect(printed.locator('[data-layout-id="number"]')).toContainText('Borrador');
 await expect(printed.locator('.fl-product-lab')).toHaveText('Laboratorio: '+product.laboratory);

 const assigned='COT-000045';
 try{
  await page.getByRole('button',{name:'Guardar cotización',exact:true}).click();
  await expect.poll(()=>backend.patches.some(patch=>patch.quotes?.some(quote=>quote.number===assigned&&quote.lines[0].laboratory===product.laboratory))).toBe(true);
  expect(await savedSequence()).toBe('44');
  await expect(number).toHaveValue('');
 }finally{backend.release();}
 await expect.poll(savedSequence).toBe('45');
 const detail=page.getByRole('dialog',{name:'Detalle de cotización '+assigned});
 await detail.getByRole('button',{name:'Editar cotización',exact:true}).click();
 await expect(number).toHaveValue(assigned);
 await page.getByRole('textbox',{name:'Notas de la cotización',exact:true}).fill('Cotización actualizada');
 await page.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await expect.poll(()=>backend.patches.some(patch=>patch.quotes?.some(quote=>quote.number===assigned&&quote.notes==='Cotización actualizada'))).toBe(true);
 await expect(detail).toBeVisible();
 expect(await savedSequence()).toBe('45');
});

test('a compact reprint fits an order with one product and its totals on one page',async({page})=>{
 const bindings={
  business:'',rtn:'RTN: ',address:'',contact:'',title:'',number:'N.º: ',date:'Fecha: ',customer:'Cliente: ',
  customerRtn:'RTN: ',customerPhone:'Tel.: ',customerAddress:'Dirección: ',seller:'Vendedor: ',due:'Vence: ',items:'',
  subtotal:'Subtotal: ',tax:'ISV: ',total:'TOTAL: ',payment:'Forma de pago: ',notes:'Notas: ',
 };
 const fields=Object.entries(bindings).map(([binding,label])=>({
  id:binding,binding,label,text:binding==='title'?'PEDIDO DE VENTA':'',visible:true,width:100,size:16,
  align:['total','tax','subtotal'].includes(binding)?'right':'left',bold:binding==='total',space:1,
 }));
 const saved={
  id:2,number:'PED-000002',date:'2026-12-02',updatedAt:'2026-12-02',status:'Pendiente',total:5,
  items:[{...product,code:'PRDX55Q81W7JR',name:'Producto de ejemplo de nombre largo 750 mg x 1 capleta',presentation:'UNIDAD',qty:1,price:5}],
 };
 const fixture={...empty,orders:[saved],settings:{...printSettings,rtn:'00000000000000',phone:'0000-0000',email:'ventas@ejemplo.invalid',
  address:'Barrio El Benque, 10 avenida entre 8 y 9 calle',
  documentLayouts:{order:{...printFormatFixture('', 'A5'),paper:'A5',orientation:'portrait',margin:20,font:'Arial',fields}},
 }};
 const backend=await setup(page,{fixture});backend.release();
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 await page.getByRole('button',{name:'Reimprimir pedido '+saved.number,exact:true}).click();
 await page.getByRole('dialog',{name:'Imprimir pedido',exact:true}).getByRole('button',{name:'Imprimir',exact:true}).click();
 const printed=page.locator('iframe[data-print-called="yes"]');
 await expect(printed).toHaveCount(1);
 const receipt=printed.contentFrame().locator('.receipt');
 await expect(receipt.locator('.fl-summary [data-layout-id="total"]')).toContainText('5.00');
 const gap=await receipt.evaluate(el=>el.querySelector('.fl-table').getBoundingClientRect().top-
  el.querySelector('[data-layout-id="customer"]').getBoundingClientRect().bottom);
 expect(gap).toBeLessThan(2);

 const printPage=await page.context().newPage();
 try{
  await printPage.setContent(await printed.getAttribute('srcdoc'),{waitUntil:'load'});
  const pdf=await printPage.pdf({preferCSSPageSize:true});
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
 }finally{await printPage.close();}
});

test('the saved order format is used to print drafts and reprint pending orders',async({page})=>{
 const logo=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#168568"/></svg>').toString('base64');
 const fixture={...empty,settings:{...printSettings,logoDataUrl:'data:image/svg+xml;base64,'+logo},orders:[{
  id:43,number:'PED-FORMATO-43',customer:'Cliente de prueba',date:'2026-12-01',updatedAt:'2026-12-01',
  status:'Pendiente',total:51,items:[{...product,name:'Producto del pedido guardado',price:17,qty:3}],
 }]};
 const backend=await setup(page,{fixture});
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Formatos de documentos',exact:true}).click();
 const designer=page.locator('.full-designer');
 await designer.getByRole('button',{name:'Pedido de venta · formato habitual',exact:true}).click();
 await designer.getByRole('textbox',{name:'Texto',exact:true}).fill('Pedido personalizado');
 await designer.getByRole('combobox',{name:'Papel',exact:true}).selectOption('A5');
 await designer.getByRole('button',{name:'Vista previa',exact:true}).click();
 const preview=page.frameLocator('iframe[title="Vista previa de impresión"]').locator('.receipt');
 await expect(preview).toContainText('Pedido personalizado');
 await expect(preview).toContainText('PED-EJEMPLO-001');
 const formatFields=receipt=>receipt.locator('[data-layout-id]').evaluateAll(fields=>fields.map(field=>[field.dataset.layoutId,field.getAttribute('style')]));
 const previewFields=await formatFields(preview);
 const previewStyles=await page.frameLocator('iframe[title="Vista previa de impresión"]').locator('style').textContent();
 await designer.getByRole('button',{name:'Guardar formato',exact:true}).click();
 try{
  await expect.poll(()=>backend.patches.some(patch=>patch.settings?.documentLayouts?.order?.paper==='A5')).toBe(true);
  await expect(designer.getByRole('button',{name:'Guardando formato…',exact:true})).toBeDisabled();
  await expect(page.locator('.farmi-floating-toasts').getByRole('status').filter({hasText:'Formato guardado'})).toHaveCount(0);
 }finally{backend.release();}
 await expect(page.locator('.farmi-floating-toasts').getByRole('status').filter({hasText:'Formato guardado'})).toHaveCount(1);
 await expect(page.locator('.settings-notice').filter({hasText:'Formato guardado'})).toHaveCount(0);
 await designer.getByRole('combobox',{name:'Pedido para vista previa'}).selectOption({label:'PED-FORMATO-43'});
 await expect(preview).toContainText('Producto del pedido guardado');
 await expect(preview.getByRole('img',{name:'Logotipo'})).toBeVisible();
 const previewHtml=await page.locator('iframe[title="Vista previa de impresión"]').getAttribute('srcdoc');

 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 const pending=page.getByRole('dialog',{name:'Pedidos pendientes',exact:true});
 await page.evaluate(()=>{
  const prototype=HTMLIFrameElement.prototype;
  const descriptor=Object.getOwnPropertyDescriptor(prototype,'contentDocument');
  let release;
  const logoReady=new Promise(resolve=>{release=resolve;});
  Object.defineProperty(prototype,'contentDocument',{...descriptor,get(){
   const doc=descriptor.get.call(this);
   const logo=this.hasAttribute('data-farmi-document-print')&&doc?.images[0];
   if(logo&&!this.dataset.logoDecode){
    const decode=logo.decode.bind(logo);
    logo.decode=async()=>{
     this.dataset.logoDecode='waiting';
     await logoReady;
     return decode();
    };
   }
   return doc;
  }});
  window.__releaseOrderLogo=()=>{
   Object.defineProperty(prototype,'contentDocument',descriptor);
   release();
  };
 });
 await pending.getByRole('button',{name:'Reimprimir pedido PED-FORMATO-43',exact:true}).click();
 await page.getByRole('dialog',{name:'Imprimir pedido',exact:true}).getByRole('button',{name:'Imprimir',exact:true}).click();
 const printFrame=page.locator('iframe[data-farmi-document-print]');
 const frames=page.locator('iframe[data-print-called="yes"]');
 try{
  await expect(printFrame).toHaveAttribute('data-logo-decode','waiting');
  await expect(frames).toHaveCount(0);
  expect(await printFrame.getAttribute('srcdoc')).toBe(previewHtml);
 }finally{await page.evaluate(()=>window.__releaseOrderLogo());}
 await expect(frames).toHaveCount(1);
 const savedPrint=frames.first().contentFrame();
 await expect.poll(()=>savedPrint.getByRole('img',{name:'Logotipo'}).evaluate(image=>image.naturalWidth)).toBe(40);
 await expect(savedPrint.locator('.receipt')).toContainText('Pedido personalizado');
 await expect(savedPrint.locator('.receipt')).toContainText('PED-FORMATO-43');
 await expect(savedPrint.locator('.receipt')).toContainText('Producto del pedido guardado');
 await expect(savedPrint.locator('.receipt')).toContainText('51.00');
 const printedFields=await formatFields(savedPrint.locator('.receipt'));
 const printedIds=new Set(printedFields.map(([id])=>id));
 expect(printedFields).toEqual(previewFields.filter(([id])=>printedIds.has(id)));
 expect(previewStyles).toContain('@page{size:A5 portrait');
 expect(await savedPrint.locator('style').textContent()).toBe(previewStyles);
 await expect(pending).toHaveCount(0);

 const editor=page.locator('.order-editor:visible');
 await editor.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
 await editor.locator('.invoice-product-add:visible').first().click();
 await editor.getByRole('textbox',{name:'Notas del pedido',exact:true}).fill('Observación del borrador');
 await editor.getByRole('button',{name:'Imprimir pedido',exact:true}).click();
 await page.getByRole('dialog',{name:'Imprimir pedido',exact:true}).getByRole('button',{name:'Imprimir',exact:true}).click();
 const draftPrint=frames.last().contentFrame();
 await expect(frames).toHaveCount(2);
 await expect(draftPrint.locator('.receipt')).toContainText('Pedido personalizado');
 await expect(draftPrint.locator('.receipt')).toContainText(product.name);
 await expect(draftPrint.locator('.receipt')).toContainText('Observación del borrador');
 expect(backend.commits()).toBe(2);
 await expect(draftPrint.locator('[data-layout-id="number"]')).toHaveText(/PED-\d{6}/);

 await expect(page.getByRole('dialog',{name:'Imprimir pedido',exact:true})).toHaveCount(0);
 const tabs=page.getByRole('tablist',{name:'Pedidos abiertos'});
 await expect(editor.locator('.sales-document-line')).toHaveCount(0);
 await tabs.getByRole('tab',{selected:true}).getByRole('textbox').fill('Pedido para guardar');
 await editor.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
 await editor.locator('.invoice-product-add:visible').first().click();
 await editor.getByRole('textbox',{name:'Notas del pedido',exact:true}).fill('Entregar en recepción');
 await editor.locator('.invoice-payment-inline select').selectOption('Transferencia');
 await editor.locator('.invoice-field-max-date input').fill('2099-12-30');
 await editor.getByRole('button',{name:'Imprimir pedido',exact:true}).click();
 await page.getByRole('dialog',{name:'Imprimir pedido',exact:true}).getByRole('button',{name:'Imprimir',exact:true}).click();
 await expect(frames).toHaveCount(3);
 const draftReceipt=frames.last().contentFrame().locator('.receipt');
 await expect(draftReceipt.locator('[data-layout-id="number"]')).toContainText(/PED-\d{6}/);
 const layoutWithoutNumber=receipt=>receipt.evaluate(element=>{
  const copy=element.cloneNode(true);
  copy.querySelector('[data-layout-id="number"]').remove();
  return copy.innerHTML;
 });
 const beforeSaving=await layoutWithoutNumber(draftReceipt);
 await expect(page.getByRole('dialog',{name:'Imprimir pedido',exact:true})).toHaveCount(0);
 await expect(editor.locator('.sales-document-line')).toHaveCount(0);
 await expect(tabs.getByRole('tab').filter({has:page.locator('input[value="Pedido para guardar"]')})).toHaveCount(0);
 const savedOrder=()=>backend.patches.flatMap(patch=>patch.orders??[]).find(order=>order.printDetails?.notes==='Entregar en recepción');
 await expect.poll(()=>savedOrder()?.printDetails).toMatchObject({
  payment:'Transferencia',due:'2099-12-30',notes:'Entregar en recepción',includeNotes:true,
 });
 const number=savedOrder().number;
 expect(number).toMatch(/^PED-\d{6}$/);
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 await pending.getByRole('button',{name:'Reimprimir pedido '+number,exact:true}).click();
 await page.getByRole('dialog',{name:'Imprimir pedido',exact:true}).getByRole('button',{name:'Imprimir',exact:true}).click();
 await expect(frames).toHaveCount(4);
 const reprinted=frames.last().contentFrame().locator('.receipt');
 await expect(reprinted).toContainText('Entregar en recepción');
 await expect(reprinted).toContainText('Transferencia');
 await expect(reprinted.locator('[data-layout-id="number"]')).toContainText(number);
 expect(await layoutWithoutNumber(reprinted)).toBe(beforeSaving);
 expect(backend.commits()).toBe(3);
});

test('the base invoice, purchase order, delivery order and quote use their saved formats',async({page})=>{
 const date=new Date().toISOString();
 const fixture={
  ...empty,
  settings:{...printSettings,documentLayouts:{
   standard:printFormatFixture('Factura estándar personalizada','carta'),
   factura:printFormatFixture('Plantilla base personalizada'),
   orden_compra:printFormatFixture('Orden de compra personalizada'),
   orden_entrega:printFormatFixture('Orden de entrega personalizada'),
   quote:printFormatFixture('Cotización personalizada'),
  }},
  orders:[{id:40,number:'PED-ENTREGA-40',customer:'Cliente de entrega',date,updatedAt:date,status:'Pendiente',total:20,items:[{...product,qty:1,price:20}]}],
  sales:[{
   id:41,type:'factura_estandar',invoiceNumber:'EST-FORMATO-41',date,total:20,cost:10,profit:10,payment:'Efectivo',
   customer:'Cliente de factura',items:[{productId:1,productName:product.name,category:'Medicamentos',laboratory:'Prueba',qty:1,unitCost:10,unitPrice:20,revenue:20}],
  }],
 };
 const backend=await setup(page,{fixture});backend.release();
 await enterPurchase(page,{submit:false});
 const printed=page.locator('iframe[data-print-called="yes"]');
 async function assertPrint(count,title,value,css){
  await expect(printed).toHaveCount(count);
  const document=printed.last().contentFrame();
  const receipt=document.locator('.receipt');
  await expect(receipt).toContainText(title);
  await expect(receipt).toContainText(value);
  await expect(receipt).toContainText(product.name);
  await expect(receipt.locator('.fl-product-lab')).toHaveText('Laboratorio: '+product.laboratory);
  expect(await document.locator('style').textContent()).toContain(css);
 }
 await page.getByRole('button',{name:'Imprimir orden de compra',exact:true}).click();
 await assertPrint(1,'Orden de compra personalizada','Borrador','@page{size:A5 landscape;margin:13mm}');

 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 const history=page.getByRole('dialog',{name:'Historial de documentos'});
 await history.getByLabel('Tipo de documento').selectOption('standard');
 await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
 const invoiceRow=history.getByRole('row').filter({hasText:'EST-FORMATO-41'});
 await expect(invoiceRow).toHaveCount(1);
 await invoiceRow.getByRole('button',{name:'Reimprimir',exact:true}).click();
 await assertPrint(2,'Factura estándar personalizada','EST-FORMATO-41','@page{size:letter landscape;margin:13mm}');

 await invoiceRow.getByRole('button',{name:'Ver detalle',exact:true}).click();
 await page.getByRole('button',{name:'Imprimir con plantilla base',exact:true}).click();
 await assertPrint(3,'Plantilla base personalizada','EST-FORMATO-41','@page{size:A5 landscape;margin:13mm}');
 await page.getByRole('button',{name:'Volver al historial',exact:true}).click();
 await page.getByRole('button',{name:'Cerrar historial',exact:true}).click();

 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 await page.getByRole('button',{name:'Ver PED-ENTREGA-40',exact:true}).click();
 await page.getByRole('button',{name:'Imprimir orden de entrega',exact:true}).click();
 await assertPrint(4,'Orden de entrega personalizada','PED-ENTREGA-40','@page{size:A5 landscape;margin:13mm}');
 await expect(printed.last().contentFrame().locator('thead')).not.toContainText('Precio');
 await expect(page.getByRole('button',{name:'Cerrar detalle',exact:true})).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:'Pedidos pendientes',exact:true})).toHaveCount(0);
 await visualNavigate(page,'Facturación','Cotizaciones','Cotizaciones',false);
 await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
 await page.locator('.invoice-product-add:visible').first().click();
 await page.getByRole('button',{name:'Imprimir cotización',exact:true}).click();
 await assertPrint(5,'Cotización personalizada','Descripción','@page{size:A5 landscape;margin:13mm}');
 expect(backend.commits()).toBe(0);
});

test('seller commission report deducts adjustments and exports filtered estimates',async({page})=>{
 const dateParts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const date=['year','month','day'].map(k=>dateParts.find(p=>p.type===k).value).join('-');
 await setup(page,{fixture:{...empty,sales:[{id:12,date,seller:'Vendedor auditoría',total:115,taxTotal:15,cost:50,profit:50,payment:'Crédito',type:'Factura'}],saleAdjustments:[{id:22,saleId:12,date,invoiceNumber:'F-12',type:'Devolución parcial',reason:'Prueba',items:[],amount:23,netAmount:20,paymentMethod:'Efectivo',notes:''}]}});
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Inteligencia 360',exact:true}).click();
 await page.getByRole('navigation',{name:'Secciones de Inteligencia 360'}).getByRole('button',{name:'Comisiones',exact:true}).click();
 const panel=page.locator('section').filter({has:page.getByRole('heading',{name:'Comisiones y metas por vendedor',exact:true})});
 await expect(panel).toBeVisible();
 await panel.getByLabel('Comisión (%)').fill('5');
 await panel.getByLabel('Meta individual (L)').fill('100');
 const row=panel.getByRole('row').filter({hasText:'Vendedor auditoría'});
 await expect(row).toContainText('80.0');
 await expect(row).toContainText('4.0');
 await expect(row).toContainText('80.0%');
 await panel.getByRole('textbox',{name:'Buscar vendedor'}).fill('auditoría');
 const downloadPromise=page.waitForEvent('download');
 await panel.getByRole('button',{name:'Exportar CSV',exact:true}).click();
 expect((await downloadPromise).suggestedFilename()).toBe('farmi-comisiones-'+date.slice(0,7)+'.csv');
 await panel.getByRole('textbox',{name:'Buscar vendedor'}).fill('no coincide');
 await expect(row).toHaveCount(0);
});

test('store delivery zones and manual payment confirmations use server acknowledgements',async({page})=>{
 await setup(page);
 const calls=[];
 const zones=[];
 const payment={id:'11111111-2222-4333-8444-555555555555',created_at:'2026-12-01T10:00:00Z',status:'Atendida',logistics_status:'Entregado',fulfillment_mode:'Domicilio',delivery:'Zona prueba',subtotal:100,delivery_fee:25,erp_invoice_number:'FAC-AUDIT',event_id:null,payment_status:null,method:null,amount:null,external_reference:null,event_at:null};
 const methods=[{code:'transferencia',enabled:true},{code:'efectivo_retiro',enabled:true},{code:'efectivo_domicilio',enabled:true}];
 let history=[];
 await page.route(/farmi-e2e\.invalid\/rest\/v1\/rpc\/(farmi_delivery_zones_admin|farmi_delivery_zone_save|farmi_web_payment_methods_admin|farmi_web_payments_list|farmi_web_payment_history|farmi_web_payment_record|farmi_store_settings)$/,async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const name=new URL(route.request().url()).pathname.split('/').pop(),body=route.request().postDataJSON()??{};
  calls.push({name,body});
  let data;
  if(name==='farmi_store_settings')data={enabled:false,approvedIds:[]};
  if(name==='farmi_delivery_zones_admin')data=zones;
  if(name==='farmi_delivery_zone_save'){zones.push({id:'zone-audit',name:body.p_name,fee:body.p_fee,freeFrom:body.p_free_from,active:body.p_active,version:'v1'});data=zones;}
  if(name==='farmi_web_payment_methods_admin')data=methods;
  if(name==='farmi_web_payments_list')data={rows:[payment],total:1};
  if(name==='farmi_web_payment_history')data=history;
  if(name==='farmi_web_payment_record'){Object.assign(payment,{event_id:'event-audit',payment_status:'Confirmado',method:body.p_method,amount:body.p_amount});history=[{id:'event-audit',action:'Confirmado',method:body.p_method,amount:body.p_amount,reference:body.p_reference,reason:body.p_reason,createdAt:'2026-12-01T10:00:00Z'}];data='event-audit';}
  return route.fulfill({status:200,headers,json:data});
 });
 page.on('dialog',dialog=>dialog.accept());
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Tienda en línea',exact:true}).click();
 await page.getByRole('button',{name:'Entregas',exact:true}).click();
 const zoneHeading=page.getByRole('heading',{name:'Zonas de entrega y tarifas',exact:true});
 await expect(zoneHeading).toBeVisible();
 await page.getByRole('button',{name:'Nueva zona',exact:true}).click();
 await page.getByLabel('Nombre de zona').fill('Zona auditoría');
 await page.getByLabel('Tarifa de domicilio (L)',{exact:true}).fill('25');
 await page.getByLabel('Envío gratuito desde (L, opcional)',{exact:true}).fill('500');
 await page.getByLabel('Publicar zona').check();
 await page.getByRole('button',{name:'Guardar zona',exact:true}).click();
 await expect(page.getByRole('row').filter({hasText:'Zona auditoría'})).toContainText('25.00');
 expect(calls.find(c=>c.name==='farmi_delivery_zone_save').body).toMatchObject({p_name:'Zona auditoría',p_fee:25,p_free_from:500,p_active:true,p_expected:null});
 await expect(page.getByRole('heading',{name:'Pagos de la tienda',exact:true})).not.toBeVisible();
 await page.getByRole('button',{name:'Pagos',exact:true}).click();
 await expect(zoneHeading).not.toBeVisible();
 await expect(page.getByRole('heading',{name:'Pagos de la tienda',exact:true})).toBeVisible();
 const paymentRow=page.getByRole('row').filter({hasText:'FAC-AUDIT'});
 await paymentRow.getByRole('button',{name:'Detalle',exact:true}).click();
 const paymentPanel=page.locator('.card').filter({has:page.getByRole('heading',{name:'Solicitud 11111111',exact:true})}).last();
 const method=paymentPanel.getByRole('combobox').filter({has:page.locator('option[value="transferencia"]')});
 await expect(method).toBeVisible();
 await expect(method.locator('option[value="efectivo_retiro"]')).toHaveCount(0);
 await method.selectOption('transferencia');
 await paymentPanel.getByLabel('Importe realmente recibido (L)').fill('125');
 await paymentPanel.getByLabel('Referencia de operación (no incluyas cuentas ni datos de tarjeta)').fill('AUDIT-TRANSFER');
 await paymentPanel.getByLabel('Evidencia de verificación (sin datos sensibles)').fill('Transferencia ficticia verificada');
 await expect(paymentPanel.getByRole('button',{name:'Confirmar recepción del dinero',exact:true})).toBeEnabled();
 await paymentPanel.getByRole('button',{name:'Confirmar recepción del dinero',exact:true}).click();
 await expect(paymentRow).toContainText('Confirmado');
 expect(calls.find(c=>c.name==='farmi_web_payment_record').body).toMatchObject({p_action:'Confirmado',p_method:'transferencia',p_amount:125,p_expected:null});
});

test('web request handoff opens orders only after cloud draft acknowledgement',async({page})=>{
 const id='22222222-3333-4444-8555-666666666666',draftId='web-'+id;
 const customer={id:81,name:'Cliente web auditoría',phone:'00000000',rtn:'',creditLimit:0,active:true,notes:''};
 const backend=await setup(page,{fixture:{...empty,customers:[customer]},workspaceWriteDelay:1800});
 const request={id,created_at:'2026-12-01T10:00:00Z',customer_name:customer.name,phone:customer.phone,delivery:'Consultar retiro en farmacia',items:[{id:String(product.id),name:product.name,presentation:product.presentation,qty:1,price:20}],subtotal:20,status:'Atendida',note:'',logistics_status:'Sin iniciar',fulfillment_mode:null,courier:'',draft_prepared_at:null,draft_prepared_by:null,draft_customer_id:null};
 let preparations=0;
 const rpcCalls=[];
 await page.route(/farmi-e2e\.invalid\/rest\/v1\/rpc\/(farmi_store_settings|farmi_web_intake_settings|farmi_web_requests_list|farmi_web_order_link|farmi_web_logistics_history|farmi_web_prepare_draft)$/,async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const name=new URL(route.request().url()).pathname.split('/').pop(),body=route.request().postDataJSON()??{};
  rpcCalls.push({name,body});
  let data;
  if(name==='farmi_store_settings')data={enabled:false,approvedIds:[]};
  if(name==='farmi_web_intake_settings')data=true;
  if(name==='farmi_web_requests_list')data={rows:['Todos','Atendida'].includes(body.p_status)?[request]:[],total:['Todos','Atendida'].includes(body.p_status)?1:0};
  if(name==='farmi_web_order_link')data={number:null,status:null,invoiceNumber:null};
  if(name==='farmi_web_logistics_history')data=[];
  if(name==='farmi_web_prepare_draft'){preparations++;if(preparations!==1)return route.fulfill({status:409,headers,json:{message:'Solicitud ya preparada'}});Object.assign(request,{draft_prepared_at:'2026-12-01T10:30:00Z',draft_customer_id:String(customer.id)});data=draftId;}
  return route.fulfill({status:200,headers,json:data});
 });
 page.on('dialog',dialog=>dialog.accept());
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Tienda en línea',exact:true}).click();
 await page.getByRole('button',{name:'Solicitudes',exact:true}).click();
 await page.getByRole('combobox',{name:'Estado de solicitud',exact:true}).selectOption('Atendida');
 const row=page.getByRole('row').filter({hasText:customer.name});
 await row.getByRole('button',{name:'Ver detalle',exact:true}).click();
 await page.getByRole('combobox',{name:'Cliente del pedido',exact:true}).selectOption(String(customer.id));
 const prepare=page.getByRole('button',{name:'Preparar borrador de pedido',exact:true});
 await expect(prepare).toBeEnabled();
 await prepare.click();
 await expect.poll(()=>backend.workspaceWrites.some(w=>w.scope==='order_drafts'&&w.body.payload.drafts.some(d=>d.id===draftId))).toBe(true);
 await expect(page.getByRole('heading',{name:'Tienda en línea',level:1})).toBeVisible();
 await expect(page.getByRole('button',{name:'Abrir Pedidos',exact:true})).toBeDisabled();
 await expect(prepare).toHaveCount(0);
 await expect.poll(()=>backend.workspaceSaved.some(w=>w.scope==='order_drafts'&&w.body.payload.drafts.some(d=>d.id===draftId)),{timeout:10000}).toBe(true);
 await expect(page.locator('.topbar h1')).toHaveText('Pedidos guardados');
 expect(preparations).toBe(1);
 expect(rpcCalls.find(c=>c.name==='farmi_web_prepare_draft').body).toEqual({p_id:id,p_customer_id:String(customer.id)});
 const saved=backend.workspaceSaved.find(w=>w.scope==='order_drafts'&&w.body.payload.drafts.some(d=>d.id===draftId)).body.payload.drafts.find(d=>d.id===draftId);
 expect(saved).toMatchObject({customer:customer.name,items:[{id:product.id,qty:1,price:20}]});
 expect(backend.commits()).toBe(0);
});

test('web request handoff recovers a lost acknowledgement without a duplicate draft',async({page})=>{
 const id='22222222-3333-4444-8555-666666666666',draftId='web-'+id;
 const customer={id:81,name:'Cliente web auditoría',phone:'00000000',rtn:'',creditLimit:0,active:true,notes:''};
 const backend=await setup(page,{fixture:{...empty,customers:[customer]},workspaceLoseAckOnce:true});
 const request={id,created_at:'2026-12-01T10:00:00Z',customer_name:customer.name,phone:customer.phone,delivery:'Consultar retiro en farmacia',items:[{id:String(product.id),name:product.name,presentation:product.presentation,qty:1,price:20}],subtotal:20,status:'Atendida',note:'',logistics_status:'Sin iniciar',fulfillment_mode:null,courier:'',draft_prepared_at:null,draft_prepared_by:null,draft_customer_id:null};
 let preparations=0;
 const rpcCalls=[];
 await page.route(/farmi-e2e\.invalid\/rest\/v1\/rpc\/(farmi_store_settings|farmi_web_intake_settings|farmi_web_requests_list|farmi_web_order_link|farmi_web_logistics_history|farmi_web_prepare_draft)$/,async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const name=new URL(route.request().url()).pathname.split('/').pop(),body=route.request().postDataJSON()??{};
  rpcCalls.push({name,body});
  let data;
  if(name==='farmi_store_settings')data={enabled:false,approvedIds:[]};
  if(name==='farmi_web_intake_settings')data=true;
  if(name==='farmi_web_requests_list')data={rows:['Todos','Atendida'].includes(body.p_status)?[request]:[],total:['Todos','Atendida'].includes(body.p_status)?1:0};
  if(name==='farmi_web_order_link')data={number:null,status:null,invoiceNumber:null};
  if(name==='farmi_web_logistics_history')data=[];
  if(name==='farmi_web_prepare_draft'){preparations++;if(preparations!==1)return route.fulfill({status:409,headers,json:{message:'Solicitud ya preparada'}});Object.assign(request,{draft_prepared_at:'2026-12-01T10:30:00Z',draft_customer_id:String(customer.id)});data=draftId;}
  return route.fulfill({status:200,headers,json:data});
 });
 page.on('dialog',dialog=>dialog.accept());
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Tienda en línea',exact:true}).click();
 await page.getByRole('button',{name:'Solicitudes',exact:true}).click();
 await page.getByRole('combobox',{name:'Estado de solicitud',exact:true}).selectOption('Atendida');
 const row=page.getByRole('row').filter({hasText:customer.name});
 await row.getByRole('button',{name:'Ver detalle',exact:true}).click();
 await page.getByRole('combobox',{name:'Cliente del pedido',exact:true}).selectOption(String(customer.id));
 const prepare=page.getByRole('button',{name:'Preparar borrador de pedido',exact:true});
 await expect(prepare).toBeEnabled();
 await prepare.click();
 await expect.poll(()=>backend.workspaceWrites.some(w=>w.scope==='order_drafts'&&w.body.payload.drafts.some(d=>d.id===draftId))).toBe(true);
 await expect(page.getByRole('heading',{name:'Tienda en línea',level:1})).toBeVisible();
 await expect(page.getByRole('button',{name:'Reintentar guardado del pedido',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Abrir Pedidos',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Reintentar guardado del pedido',exact:true}).click();
 await expect(prepare).toHaveCount(0);
 await expect.poll(()=>backend.workspaceSaved.some(w=>w.scope==='order_drafts'&&w.body.payload.drafts.some(d=>d.id===draftId)),{timeout:10000}).toBe(true);
 await expect(page.locator('.topbar h1')).toHaveText('Pedidos guardados');
 expect(preparations).toBe(1);
 expect(rpcCalls.find(c=>c.name==='farmi_web_prepare_draft').body).toEqual({p_id:id,p_customer_id:String(customer.id)});
 const saved=backend.workspaceSaved.find(w=>w.scope==='order_drafts'&&w.body.payload.drafts.some(d=>d.id===draftId)).body.payload.drafts.find(d=>d.id===draftId);
 expect(saved).toMatchObject({customer:customer.name,items:[{id:product.id,qty:1,price:20}]});
 expect(backend.workspaceWrites.filter(w=>w.scope==='order_drafts'&&w.body.payload.drafts.some(d=>d.id===draftId))).toHaveLength(1);
 expect(backend.commits()).toBe(0);
});

test('store administration separates sections and preserves catalog filters on mobile and desktop',async({page})=>{
 await setup(page);
 await page.route(/farmi-e2e\.invalid\/rest\/v1\/rpc\/(farmi_store_settings|farmi_web_intake_settings|farmi_web_requests_list)$/,async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const name=new URL(route.request().url()).pathname.split('/').pop();
  return route.fulfill({status:200,headers,json:name==='farmi_store_settings'?{enabled:false,approvedIds:[]}:name==='farmi_web_intake_settings'?false:{rows:[],total:0}});
 });
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Tienda en línea',exact:true}).click();
 const storeLink=page.getByRole('link',{name:'Abrir tienda',exact:true});
 await expect(storeLink).toBeVisible();
 await expect(storeLink).toHaveAttribute('href',/^https:\/\//);
 await expect(storeLink).toHaveAttribute('target','_blank');
 await expect(storeLink).toHaveAttribute('rel','noopener noreferrer');
 const nav=page.getByRole('navigation',{name:'Secciones de tienda en línea'});
 await expect(nav.getByRole('button',{name:'Catálogo y publicación'})).toHaveAttribute('aria-pressed','true');
 await expect(nav).toHaveClass(/inventory-tabs-bar/);
 await expect(nav.getByRole('button',{name:'Catálogo y publicación'})).toHaveClass(/orders-pending-shortcut inventory-tab active/);
 await expect(page.locator('.store-admin-header')).toHaveCount(0);
 const search=page.getByRole('textbox',{name:'Buscar producto',exact:true});
 await search.fill('AUDIT-001');
 for(const [name,heading] of [['Solicitudes','Solicitudes de la tienda'],['Clientes web','Clientes de la tienda'],['Entregas','Zonas de entrega y tarifas'],['Pagos','Pagos de la tienda'],['Análisis comercial','Oportunidades comerciales'],['Configuración de tienda','Configuración de publicación']]){
  await nav.getByRole('button',{name,exact:true}).click();
  await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible();
  if(name==='Clientes web')await expect(page.locator('#store-panel-customers').getByRole('button',{name:'Actualizar',exact:true})).toBeVisible();
  if(name==='Entregas'){await expect(page.getByRole('button',{name:'Nueva zona',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Métodos publicados',exact:true})).not.toBeVisible();}
  if(name==='Pagos'){await expect(page.getByRole('heading',{name:'Métodos publicados',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Zonas de entrega y tarifas',exact:true})).not.toBeVisible();}
  if(name==='Análisis comercial'){await expect(page.getByRole('heading',{name:'Panel comercial de la tienda',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Reportes de comercio electrónico',exact:true})).toBeVisible();await expect(page.locator('#store-panel-analytics').getByLabel('Desde',{exact:true})).toBeVisible();}
  await expect(page.locator('.store-admin-panel:visible').getByRole('button',{name:/^(Abrir|Ocultar)( pagos| oportunidades| reportes)?$/})).toHaveCount(0);
  await expect(search).not.toBeVisible();
 }
 await nav.getByRole('button',{name:'Catálogo y publicación'}).click();
 await expect(search).toHaveValue('AUDIT-001');
 await expect(page.getByRole('row').filter({hasText:'Producto de auditoría'})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await expect(nav).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 await nav.getByRole('button',{name:'Solicitudes',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Solicitudes de la tienda',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
});

test('sanitary review opens in a compact dialog without shifting catalog and actions remain accessible',async({page})=>{
 await setup(page);
 await page.route(/farmi-e2e\.invalid\/rest\/v1\/rpc\/(farmi_store_settings|farmi_store_sanitary_history|farmi_web_intake_settings|farmi_web_requests_list)$/,async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const name=new URL(route.request().url()).pathname.split('/').pop();
  return route.fulfill({status:200,headers,json:name==='farmi_store_settings'?{enabled:false,approvedIds:[]}:name==='farmi_store_sanitary_history'?[]:name==='farmi_web_intake_settings'?false:{rows:[],total:0}});
 });
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Tienda en línea',exact:true}).click();
 const table=page.locator('.store-catalog-table');
 const row=table.getByRole('row').filter({hasText:product.name});
 await expect(row).toBeVisible();
 const review=row.getByRole('button',{name:'Revisar',exact:true});
 await review.scrollIntoViewIfNeeded();
 const top=await table.evaluate(e=>e.getBoundingClientRect().top+window.scrollY);
 await review.click();
 const modal=page.getByRole('dialog',{name:'Revisión sanitaria',exact:true});
 await expect(modal).toBeVisible();
 await expect(modal.getByText(product.name,{exact:true})).toBeVisible();
 await expect(modal.getByRole('button',{name:'Guardar revisión',exact:true})).toBeVisible();
 expect(Math.abs((await table.evaluate(e=>e.getBoundingClientRect().top+window.scrollY))-top)).toBeLessThan(3);
 await modal.getByRole('button',{name:/Historial de revisiones/}).click();
 await expect(modal.getByText('Sin revisiones registradas.')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(modal).toHaveCount(0);
 await expect(review).toBeFocused();
 await page.setViewportSize({width:390,height:844});
 await review.click();
 await expect(modal).toBeVisible();
 const rect=await modal.boundingBox();
 expect(rect.width).toBeLessThanOrEqual(390);
 expect(rect.height).toBeLessThanOrEqual(844);
 await modal.getByRole('button',{name:'Cerrar revisión sanitaria',exact:true}).click();
 await expect(modal).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 const action=row.getByRole('button',{name:'Autorizar '+product.name,exact:true});
 const box=await action.boundingBox();
 expect(box.x+box.width).toBeLessThanOrEqual(394);
});

test('manual catalog authorization needs no sanitary review and waits for server approval',async({page})=>{
 await setup(page);
 let approved=false;
 await page.route(/farmi-e2e\.invalid\/rest\/v1\/rpc\/(farmi_store_settings|farmi_store_set_product|farmi_web_intake_settings|farmi_web_requests_list)$/,async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const name=new URL(route.request().url()).pathname.split('/').pop();
  if(name==='farmi_store_set_product'){const body=route.request().postDataJSON();expect(body.p_product_id).toBe(String(product.id));approved=body.p_approved;}
  return route.fulfill({status:200,headers,json:name==='farmi_web_intake_settings'?false:name==='farmi_web_requests_list'?{rows:[],total:0}:{enabled:true,publicationMode:'manual',approvedIds:approved?[String(product.id)]:[],pendingConfirmationIds:[]}});
 });
 page.on('dialog',d=>d.accept());
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Tienda en línea',exact:true}).click();
 const row=page.locator('.store-catalog-table').getByRole('row').filter({hasText:product.name});
 await expect(row.getByRole('button',{name:'Autorizar '+product.name,exact:true})).toBeEnabled();
 await expect(page.getByRole('columnheader',{name:'Revisión sanitaria',exact:true})).toHaveCount(0);
 await row.getByRole('button',{name:'Autorizar '+product.name,exact:true}).click();
 await expect(row).toContainText('Publicación autorizada');
 await row.getByRole('button',{name:'Retirar '+product.name,exact:true}).click();
 await expect(row.getByRole('button',{name:'Autorizar '+product.name,exact:true})).toBeEnabled();
});

test('compact wholesale controls save only changed quantities and withdraw after acknowledgement',async({page})=>{
 await setup(page);
 let minimum=6;const writes=[];
 await page.route(/farmi-e2e\.invalid\/rest\/v1\/rpc\/(farmi_store_settings|farmi_store_wholesale_rule|farmi_web_intake_settings|farmi_web_requests_list)$/,async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const name=new URL(route.request().url()).pathname.split('/').pop();
  if(name==='farmi_store_wholesale_rule'){const body=route.request().postDataJSON();writes.push(body);minimum=body.p_min_qty;}
  return route.fulfill({status:200,headers,json:name==='farmi_web_intake_settings'?false:name==='farmi_web_requests_list'?{rows:[],total:0}:{enabled:true,publicationMode:'manual',approvedIds:[String(product.id)],pendingConfirmationIds:[],wholesaleEnabled:true,wholesaleRules:minimum===null?{}:{[String(product.id)]:minimum}}});
 });
 page.on('dialog',d=>d.accept());
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Tienda en línea',exact:true}).click();
 const row=page.locator('.store-catalog-table').getByRole('row').filter({hasText:product.name});
 const block=row.locator('.store-wholesale-cell');
 const input=block.getByRole('spinbutton',{name:'Mínimo mayorista '+product.name,exact:true});
 const save=block.getByRole('button',{name:'Guardar mayoreo de '+product.name,exact:true});
 const remove=block.getByRole('button',{name:'Retirar mayoreo de '+product.name,exact:true});
 await expect(input).toHaveValue('6');
 await expect(save).toBeDisabled();
 await input.fill('1');
 await expect(save).toBeDisabled();
 await input.fill('8');
 await expect(save).toBeEnabled();
 await save.click();
 await expect(save).toBeDisabled();
 expect(writes[0]).toEqual({p_product_id:String(product.id),p_min_qty:8});
 await expect(input).toHaveValue('8');
 const a=await save.boundingBox(),b=await remove.boundingBox();
 expect(Math.abs(a.y-b.y)).toBeLessThan(3);
 await remove.click();
 await expect(block.getByRole('button',{name:'Autorizar mayoreo de '+product.name,exact:true})).toBeVisible();
 await expect(input).toHaveValue('6');
 expect(writes[1]).toEqual({p_product_id:String(product.id),p_min_qty:null});
});

async function assertPageControlOrder(page,selectors){
 const locators=selectors.map(s=>page.locator(s).filter({visible:true}).first());
 for(const locator of locators)await expect(locator).toBeVisible();
 for(let i=1;i<locators.length;i++){
  const previous=await locators[i-1].boundingBox(),next=await locators[i].boundingBox();
  expect(next.y,selectors.join(' > ')).toBeGreaterThanOrEqual(previous.y+previous.height-1);
  const latter=await locators[i].elementHandle();expect(await locators[i-1].evaluate((el,next)=>Boolean(el.compareDocumentPosition(next)&Node.DOCUMENT_POSITION_FOLLOWING),latter)).toBe(true);
 }
}
test('inventory Products compact proposal A keeps KPIs, controls and archive access ordered',async({page},testInfo)=>{
 const active={...product,stock:1,minStock:10,expiry:'2020-01-01',cost:99,retail:100};
 const archived={...product,id:2,code:'ARCHIVED-A',name:'Producto archivado de prueba',stock:4,archivedAt:'2026-12-01T00:00:00Z'};
 const backend=await setup(page,{fixture:{...empty,products:[active,archived]}});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await selectInventoryPage(page,'Productos');
 const list=page.locator('.inventory-products-card:visible');
 const group=page.locator('.inventory-product-controls:visible');
 const search=page.getByPlaceholder('Buscar por código, producto, categoría...');
 const filters=page.getByRole('group',{name:'Filtros de inventario',exact:true});
 const kpis=page.locator('.inventory-alerts:visible');
 await expect(group).toBeVisible();await expect(group.locator('.farmi-inventory-search-row')).toHaveCount(1);await expect(group.locator('.inventory-default-filters')).toHaveCount(1);
 await expect(kpis.locator('.inventory-kpi-icon')).toHaveCount(3);
 await expect(kpis.getByText('Stock bajo',{exact:true})).toBeVisible();
 await expect(kpis.getByText('Vencidos',{exact:true})).toBeVisible();
 const archive=list.locator('.inventory-archived-trigger');
 await expect(archive).toHaveAccessibleName(/Ver productos eliminados/);
 await expect(archive).toBeVisible();await expect(archive).toContainText('1');
 const panel=page.getByRole('dialog',{name:'Productos eliminados'});
 await expect(panel).toBeHidden();
 await expect(page.getByRole('heading',{name:/Productos eliminados del catálogo activo/})).toHaveCount(0);
 for(const [width,height] of [[1440,900],[1280,800],[768,900],[390,844],[320,800]]){
  await page.setViewportSize({width,height});
  await assertPageControlOrder(page,['.inventory-alerts','.farmi-inventory-search-row','.inventory-default-filters','.inventory-products-card']);
  const geometry=await group.evaluate(el=>{const a=el.querySelector('.farmi-inventory-search-row').getBoundingClientRect(),b=el.querySelector('.inventory-default-filters').getBoundingClientRect(),w=el.getBoundingClientRect();return {gap:b.top-a.bottom,width:w.width,overflow:el.scrollWidth-el.clientWidth};});
  expect(geometry.gap).toBeLessThanOrEqual(2);expect(geometry.overflow).toBeLessThanOrEqual(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+4);
  const box=await archive.boundingBox(),pdf=await list.getByRole('button',{name:/Descargar PDF/}).first().boundingBox();
  if(width>=1280){expect(box.x+box.width).toBeLessThanOrEqual(pdf.x-4);expect(Math.abs(box.y-pdf.y)).toBeLessThan(3);}
 }
 await page.setViewportSize({width:1440,height:900});
 for(const notice of await page.locator('button.farmi-toast-close:visible').all())await notice.click().catch(()=>{});
 await page.screenshot({path:testInfo.outputPath('propuesta-a-desktop.png'),fullPage:false});
 await archive.focus();await archive.press('Enter');await expect(panel).toBeVisible();
 await expect(archive).toHaveAttribute('aria-haspopup','dialog');
 await expect(list.locator('#inventory-archived-products')).toHaveCount(0);
 expect(await panel.evaluate(el=>el.matches(':modal'))).toBe(true);
 await expect(panel.getByText(archived.name,{exact:true})).toBeVisible();await expect(panel.getByText('Se conservan sus existencias e historial.')).toBeVisible();
 await expect(panel.getByRole('button',{name:'Restaurar',exact:true})).toBeVisible();
 await page.keyboard.press('Escape');await expect(panel).toBeHidden();await expect(archive).toBeFocused();
 await search.fill(active.code);await expect(list.locator('.inventory-products-table tbody tr')).toHaveCount(1);
 await expect(filters.getByRole('button',{name:'Cargar desde Excel',exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:testInfo.outputPath('propuesta-a-mobile.png'),fullPage:false});
 expect(backend.commits()).toBe(0);
});

test('inventory eliminated products open a separate accessible window and restore only after confirmation',async({page},testInfo)=>{
 const archived={...product,id:2,code:'DELETED-MODAL',name:'Eliminado de prueba',stock:4,archivedAt:'2026-12-01T00:00:00Z'};
 const backend=await setup(page,{fixture:{...empty,products:[product,archived]},persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await selectInventoryPage(page,'Productos');
 const trigger=page.getByRole('button',{name:/Ver productos eliminados/});
 const search=page.getByPlaceholder('Buscar por código, producto, categoría...');
 await search.fill(product.code);
 await trigger.click();
 const modal=page.getByRole('dialog',{name:'Productos eliminados'});
 await expect(modal).toBeVisible();await expect(modal.getByText(archived.name,{exact:true})).toBeVisible();
 const close=modal.getByRole('button',{name:'Cerrar productos eliminados'});
 await expect(close).toBeFocused();
 for(const [width,height] of [[1440,900],[390,844],[320,800]]){
  await page.setViewportSize({width,height});
  const box=await modal.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width+1);
  expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(height+1);
  expect(box.height).toBeLessThan(440);
  await expect(modal.getByRole('navigation',{name:'Paginación de eliminados'})).toHaveCount(0);
  if(width===1440)expect(box.width).toBeLessThan(820);
 }
 await page.screenshot({path:testInfo.outputPath('eliminados-mobile.png')});
 for(let i=0;i<3;i++){await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.querySelector('dialog[open]')?.contains(document.activeElement)||document.activeElement===document.body)).toBe(true);}
 const restore=modal.getByRole('button',{name:'Restaurar',exact:true});
 page.once('dialog',d=>d.dismiss());await restore.click();expect(backend.commits()).toBe(0);
 await close.click();await expect(modal).toBeHidden();await expect(trigger).toBeFocused();await expect(search).toHaveValue(product.code);
 await page.setViewportSize({width:1440,height:900});await trigger.click();
 page.once('dialog',d=>d.accept());await restore.click();await expect.poll(backend.commits).toBe(1);
 await expect(modal).toBeVisible();await expect(modal.getByText('No hay productos eliminados.')).toBeVisible();
 expect(backend.patches[0].products.find(p=>p.id===archived.id)).toMatchObject({stock:4,cost:archived.cost});
 expect(backend.patches[0].products.find(p=>p.id===archived.id).archivedAt).toBeFalsy();
 expect(backend.patches[0].inventoryMovements??[]).toEqual([]);
 await close.click();await expect(trigger).toBeFocused();await expect(trigger).toContainText('0');
 await expect(search).toHaveValue(product.code);
});

test('inventory eliminated window fits long descriptions and pages without nested scroll',async({page},testInfo)=>{
 const archived=Array.from({length:17},(_,i)=>({...product,id:20+i,code:'ELIM-'+(i+1),name:i===1?'Producto eliminado con descripción extensa para comprobar que el texto completo se adapta a la ventana sin recortarse':i===2?'Producto '+('XYZ'.repeat(28)):'Eliminado '+(i+1),stock:4,archivedAt:'2026-12-01T00:00:00Z'}));
 const backend=await setup(page,{fixture:{...empty,products:[product,...archived]}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await selectInventoryPage(page,'Productos');
 const trigger=page.getByRole('button',{name:/Ver productos eliminados/});
 const modal=page.getByRole('dialog',{name:'Productos eliminados'});
 for(const [width,height] of [[1440,900],[390,844],[768,480],[320,800]]){
  await page.setViewportSize({width,height});await trigger.click();await expect(modal).toBeVisible();
  const pager=modal.getByRole('navigation',{name:'Paginación de eliminados'});
  await expect(pager).toBeVisible();
  const next=pager.getByRole('button',{name:'Siguiente',exact:true});
  const observed=[];
  for(let n=0;n<archived.length;n++){
   await expect.poll(()=>modal.evaluate(el=>{
    const list=el.querySelector('.inventory-archived-scroll');
    return !!list&&el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1&&list.scrollHeight<=list.clientHeight+1&&list.scrollWidth<=list.clientWidth+1;
   })).toBe(true);
   const names=await modal.locator('tbody tr td:first-child').allTextContents();
   expect(names.length).toBeGreaterThan(0);observed.push(...names);
   const box=await modal.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width+1);
   if(n===0&&width===390)await page.screenshot({path:testInfo.outputPath('eliminados-sin-scroll-mobile.png')});
   if(await next.isDisabled())break;
   await next.click();await expect(modal.locator('tbody tr td:first-child').first()).not.toHaveText(names[0]);
  }
  expect(observed).toEqual(archived.map(p=>p.name));
  await modal.getByRole('button',{name:'Cerrar productos eliminados'}).click();await expect(modal).toBeHidden();
 }
 expect(backend.commits()).toBe(0);
});

test('KPI search filters hierarchy in inventory pages',async({page})=>{
 await setup(page,{fixture:{...empty,products:[{...product,minStock:10,expiry:'2020-01-01'}]}});
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 const pages=[
  ['Productos',['.inventory-page .inventory-alerts','.farmi-inventory-search-row','.inventory-default-filters']],
  ['Control de vencimientos',['.expiry-summary','.inventory-tab-panel .inventory-toolbar','.expiry-filter-row']],
  ['Inventario físico',['.physical-metrics','.physical-controls']],
  ...(process.env.VITE_FARMI_INVENTORY_LOSSES==='true'?[['Pérdidas y bajas',['.losses-metrics','.losses-search-row','.losses-filters']]]:[])
 ];
 for(const [width,height] of [[1440,900],[390,844]]){await page.setViewportSize({width,height});for(const [name,selectors] of pages){await selectInventoryPage(page,name);await assertPageControlOrder(page,selectors);}}
});
test('KPI search filters hierarchy in customer and purchase directories',async({page})=>{
 await setup(page);await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 const pages=[
  ['Clientes','Registros de clientes','Clientes',['.customers-page .directory-metrics','.customers-page .directory-search-toolbar','.customers-page [aria-label="Filtros de clientes"]']],
  ['Compras','Registros de proveedores','Proveedores',['.suppliers-page .directory-metrics','.suppliers-page .directory-search-toolbar','.suppliers-page [aria-label="Filtros de proveedores"]']],
  ['Compras','Lista de compras','Lista de compras',['#purchases-panel .farmi-filter-search-row','#purchases-panel [aria-label="Filtros de compras"]']],
  ['Finanzas','Compras recibidas','Compras recibidas',['.grid.metrics[aria-label="Indicadores de compras filtradas"]','.farmi-filter-search-row:has(input[aria-label="Buscar compras recibidas"])','[aria-label="Filtros de compras recibidas"]']]
 ];
 for(const [parent,child,title,selectors] of pages){await visualNavigate(page,parent,child,title,false);await assertPageControlOrder(page,selectors);}
});
test('KPI search filters hierarchy in reports and procurement history',async({page})=>{
 const backend=await setup(page);backend.release();await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Reportes e impresión',null,'Reportes e impresión',false);
 const toolbar=page.locator('.report-compact-toolbar:visible');
 await toolbar.getByLabel('Tipo de reporte').selectOption('resumen');
 await assertPageControlOrder(page,['.farmi-screen-report-kpis','.report-compact-fields .farmi-report-search-field','.report-compact-fields>label']);
 await expect(page.locator('.report-print .farmi-print-report-kpis')).toBeHidden();
 await page.emulateMedia({media:'print'});
 await expect(page.locator('.report-print .farmi-print-report-kpis')).toHaveCSS('display','block');
 await expect(page.locator('.farmi-screen-report-kpis')).toBeHidden();
 await page.emulateMedia({media:'screen'});
 await visualNavigate(page,'Compras','Lista de compras','Lista de compras',false);
 await page.getByRole('button',{name:'Historial de órdenes',exact:true}).click();
 const history=page.getByRole('dialog',{name:'Historial de órdenes de compra',exact:true});await expect(history).toBeVisible();
 await assertPageControlOrder(page,['.procurement-shortcuts','.procurement-content .farmi-filter-search-row','.procurement-toolbar']);
 await page.setViewportSize({width:390,height:844});
 await assertPageControlOrder(page,['.procurement-shortcuts','.procurement-content .farmi-filter-search-row','.procurement-toolbar']);
 expect(backend.commits()).toBe(0);
});
test('physical inventory count has aligned inputs, filterable metrics and no stock write before confirmation',async({page})=>{
 const backend=await setup(page);
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await selectInventoryPage(page);
 await selectInventoryPage(page,'Inventario físico');
 const panel=page.locator('.physical-count-page');
 await expect(panel.getByRole('heading',{name:'Inventario físico inteligente',exact:true})).toBeVisible();
 const scan=panel.locator('.physical-input-icon input');
 await expect(panel.getByRole('heading',{name:'Selección manual',exact:true})).toHaveCount(0);
 await expect(panel.getByPlaceholder('Nombre o código',{exact:true})).toHaveCount(0);
 const assertIconClearance=async input=>{
  const geometry=await input.evaluate(el=>{
   const icon=el.parentElement.querySelector(':scope > svg');
   const field=el.getBoundingClientRect(),glyph=icon.getBoundingClientRect(),style=getComputedStyle(el);
   return {gap:field.left+parseFloat(style.borderLeftWidth)+parseFloat(style.paddingLeft)-glyph.right,iconLeft:glyph.left-field.left,iconRight:field.right-glyph.right,center:Math.abs((field.top+field.bottom-glyph.top-glyph.bottom)/2),padding:style.paddingLeft};
  });
  expect(geometry.gap,JSON.stringify(geometry)).toBeGreaterThanOrEqual(6);
  expect(geometry.iconLeft).toBeGreaterThanOrEqual(6);
  expect(geometry.iconRight).toBeGreaterThanOrEqual(6);
  expect(geometry.center).toBeLessThanOrEqual(1);
 };
 await assertIconClearance(scan);
 expect((await scan.boundingBox()).height).toBeGreaterThanOrEqual(36);
 await scan.fill(product.code);
 await panel.getByRole('button',{name:'Contar',exact:true}).click();
 const row=panel.getByRole('row').filter({hasText:product.name});
 await expect(row).toBeVisible();
 const quantity=row.getByRole('spinbutton',{name:'Conteo de '+product.name,exact:true});
 await expect(quantity).toHaveValue('1');
 await expect(row).toContainText('Faltante');
 await panel.getByRole('button',{name:/Faltantes/}).click();
 await expect(row).toBeVisible();
 await quantity.fill('5');
 await expect(row).toHaveCount(0);
 await panel.getByRole('button',{name:/Conciliados/}).click();
 await expect(row).toContainText('Conciliado');
 await expect(panel.getByRole('button',{name:/Aplicar diferencias/})).toBeDisabled();
 expect(backend.commits()).toBe(0);
 await page.setViewportSize({width:390,height:844});
 await expect(panel.getByRole('heading',{name:'Inventario físico inteligente',exact:true})).toBeVisible();
 await assertIconClearance(scan);
 await expect(panel.getByRole('heading',{name:'Selección manual',exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
});

test('physical inventory resolves scanned lot and ambiguous codes only when necessary',async({page})=>{
 const lotProduct={...product,id:2,code:'LOT-002',name:'Producto con lote ficticio'};
 const duplicate={...product,id:3,code:'DUP-003',name:'Producto duplicado A'};
 const duplicate2={...product,id:4,code:'DUP-003',name:'Producto duplicado B'};
 const lot={id:'physical-test-lot',productId:2,lotCode:'LOTE-FISICO',expiry:'2099-12-31',receivedAt:'2026-01-01',supplier:'CI',unitCost:10,quantityReceived:5,quantityRemaining:5,opening:true,sourceReference:'CI'};
 const backend=await setup(page,{fixture:{...empty,products:[product,lotProduct,duplicate,duplicate2],inventoryLots:[lot],fefoProductIds:[2]}});
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();await selectInventoryPage(page);await selectInventoryPage(page,'Inventario físico');
 const panel=page.locator('.physical-count-page'),scan=panel.locator('.physical-input-icon input');
 await expect(panel.getByRole('combobox',{name:'Producto',exact:true})).toHaveCount(0);
 await scan.fill('NO-EXISTE');await scan.press('Enter');await expect(panel.getByRole('alert')).toContainText('Código no encontrado');
 await scan.fill(lotProduct.code);await scan.press('Enter');
 await expect(panel.getByRole('combobox',{name:'Producto',exact:true})).toHaveCount(0);
 await expect(panel.getByRole('button',{name:'Agregar al conteo'})).toBeDisabled();
 await panel.getByRole('combobox',{name:'Lote',exact:true}).selectOption(lot.id);
 await panel.getByRole('button',{name:'Agregar al conteo'}).click();
 const lotRow=panel.getByRole('row').filter({hasText:'LOTE-FISICO'});
 await expect(lotRow).toContainText('Conciliar por lote FEFO');
 await expect(lotRow.getByRole('spinbutton')).toHaveValue('1');
 await expect(scan).toBeFocused();await expect(scan).toHaveValue('');
 await scan.fill('DUP-003');await scan.press('Enter');
 const choices=panel.getByRole('combobox',{name:'Producto',exact:true});
 await expect(choices.locator('option')).toHaveCount(3);
 await choices.selectOption({label:'Producto duplicado B · DUP-003 · Unidad base'});
 await panel.getByRole('button',{name:'Agregar al conteo'}).click();
 await expect(panel.getByRole('row').filter({hasText:duplicate2.name}).getByRole('spinbutton')).toHaveValue('1');
 await expect(panel.getByRole('row').filter({hasText:duplicate.name})).toHaveCount(0);
 await expect(choices).toHaveCount(0);await expect(scan).toBeFocused();
 // Search uses the same field; typing does not count anything until selected.
 await scan.fill('AUDITORIA PRODUCTO');
 const results=panel.getByRole('listbox',{name:'Productos encontrados'});
 await expect(results.getByRole('option')).toHaveCount(1);
 await expect(panel.getByRole('row').filter({hasText:product.name})).toHaveCount(0);
 await scan.press('ArrowDown');await expect(scan).toHaveAttribute('aria-activedescendant',/.+/);
 await scan.press('Enter');
 await expect(panel.getByRole('row').filter({hasText:product.name}).getByRole('spinbutton')).toHaveValue('1');
 await expect(scan).toBeFocused();await expect(scan).toHaveValue('');
 await scan.fill('producto duplicado');
 await expect(results.getByRole('option')).toHaveCount(2);
 await scan.press('Enter');await expect(panel.getByRole('row').filter({hasText:duplicate.name})).toHaveCount(0);
 await results.getByRole('option',{name:/Producto duplicado A/}).click();
 await expect(panel.getByRole('row').filter({hasText:duplicate.name}).getByRole('spinbutton')).toHaveValue('1');
 await expect(scan).toBeFocused();
 await scan.fill('lote ficticio');await results.getByRole('option',{name:/Producto con lote ficticio/}).click();
 await expect(panel.getByRole('combobox',{name:'Lote',exact:true})).toBeVisible();
 await panel.getByRole('combobox',{name:'Lote',exact:true}).selectOption(lot.id);
 await panel.getByRole('button',{name:'Agregar al conteo'}).click();
 await expect(lotRow.getByRole('spinbutton')).toHaveValue('2');
 await page.setViewportSize({width:390,height:844});await scan.fill('producto');
 await expect(results.getByRole('option')).toHaveCount(4);
 const layout=await results.getByRole('option').first().evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,align:getComputedStyle(el.querySelector('.pos-result-copy')).textAlign,border:getComputedStyle(el).borderTopWidth}));
 expect(layout.scroll).toBeLessThanOrEqual(layout.width+1);expect(layout.align).toBe('left');expect(layout.border).toBe('0px');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 expect(backend.commits()).toBe(0);
});

test('physical inventory lists all count rows without pagination and preserves filters',async({page})=>{
 const products=Array.from({length:125},(_,i)=>({...product,id:i+1,code:'FIS-'+String(i+1).padStart(3,'0'),name:'Conteo ficticio '+String(i+1).padStart(3,'0')}));
 const rows=products.map((p,i)=>({key:'product:'+p.id,productId:p.id,expected:5,counted:i%2?5:4,movementToken:'',name:p.name,code:p.code,unit:'Unidad',cost:p.cost}));
 const backend=await setup(page,{fixture:{...empty,products}});
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await page.evaluate(data=>localStorage.setItem('farmi-physical-count:11111111-1111-4111-8111-111111111111',JSON.stringify(data)),rows);
 await selectInventoryPage(page);await selectInventoryPage(page,'Inventario físico');
 const panel=page.locator('.physical-count-page'),table=panel.locator('.physical-count-table tbody');
 await expect(table.getByRole('row')).toHaveCount(125);
 await expect(panel.locator('[data-pagination-position]')).toHaveCount(0);
 const header=panel.locator('.physical-page-header');
 const fresh=header.getByRole('button',{name:'Nuevo conteo',exact:true});
 const downloads=header.getByRole('group',{name:'Descargas de Conteo físico'});
 const pdf=downloads.getByRole('button',{name:'Descargar PDF',exact:true});
 await expect(pdf).toBeEnabled();
 await expect(panel.locator('.physical-table-heading').getByRole('button',{name:'Descargar PDF',exact:true})).toHaveCount(0);
 const assertAdjacent=async()=>{
  const first=await fresh.boundingBox(),second=await downloads.boundingBox();
  expect(Math.abs(first.y+first.height/2-second.y-second.height/2)).toBeLessThanOrEqual(2);
  expect(second.x-(first.x+first.width)).toBeGreaterThanOrEqual(6);
  expect(second.x-(first.x+first.width)).toBeLessThanOrEqual(16);
 };
 await assertAdjacent();
 const last=table.getByRole('row').filter({hasText:products[124].name});
 await expect(last.getByRole('spinbutton')).toHaveValue('4');
 await panel.getByRole('button',{name:/Faltantes/}).click();await expect(table.getByRole('row')).toHaveCount(63);
 await last.getByRole('spinbutton').fill('5');await expect(table.getByRole('row')).toHaveCount(62);
 const opened=page.waitForEvent('popup');await pdf.click();const popup=await opened;
 await expect(popup.locator('tbody tr')).toHaveCount(62);await popup.close();
 await downloads.getByRole('button',{name:'Más formatos de descarga'}).click();
 const pending=page.waitForEvent('download');
 await downloads.getByRole('menuitem',{name:'Excel'}).click();
 expect((await pending).suggestedFilename()).toBe('conteo-fisico.xls');
 await panel.getByRole('button',{name:/Conciliados/}).click();await expect(table.getByRole('row')).toHaveCount(63);
 await expect(last.getByRole('spinbutton')).toHaveValue('5');
 await panel.getByRole('button',{name:/Contados/}).click();await expect(table.getByRole('row')).toHaveCount(125);
 await last.getByRole('button',{name:'Quitar '+products[124].name}).click();await expect(table.getByRole('row')).toHaveCount(124);
 await page.setViewportSize({width:390,height:844});await header.scrollIntoViewIfNeeded();
 await header.screenshot({path:test.info().outputPath('physical-header-mobile.png')});
 await assertAdjacent();
 await expect(table.getByRole('row')).toHaveCount(124);
 await expect(panel.locator('[data-pagination-position]')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 expect(backend.commits()).toBe(0);
});

test('store settings are separate from catalog and publication toggles require acknowledgement',async({page})=>{
 await setup(page);
 let enabled=false;const writes=[];
 await page.route(/farmi-e2e\.invalid\/rest\/v1\/rpc\/(farmi_store_settings|farmi_store_set_enabled|farmi_web_intake_settings|farmi_web_requests_list)$/,async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  const name=new URL(route.request().url()).pathname.split('/').pop();
  if(name==='farmi_store_set_enabled'){const body=route.request().postDataJSON();writes.push(body);enabled=body.p_enabled;}
  return route.fulfill({status:200,headers,json:name==='farmi_web_intake_settings'?false:name==='farmi_web_requests_list'?{rows:[],total:0}:{enabled,publicationMode:'manual',approvedIds:[String(product.id)],pendingConfirmationIds:[]}});
 });
 page.on('dialog',d=>d.accept());
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await page.getByRole('button',{name:'Tienda en línea',exact:true}).click();
 const catalog=page.locator('#store-panel-catalog');
 await expect(catalog.getByRole('heading',{name:'Productos del catálogo',exact:true})).toBeVisible();
 await expect(catalog.locator('.store-summary-strip')).toContainText('Visibles en tienda');
 await expect(page.getByRole('button',{name:'Activar publicación',exact:true})).not.toBeVisible();
 await catalog.getByRole('textbox',{name:'Buscar producto',exact:true}).fill('AUDIT-001');
 await catalog.getByRole('button',{name:'Configurar publicación',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Configuración de publicación',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Activar publicación',exact:true}).click();
 await expect(page.getByRole('button',{name:'Desactivar',exact:true})).toBeVisible();
 expect(writes).toEqual([{p_enabled:true}]);
 await page.getByRole('navigation',{name:'Secciones de tienda en línea'}).getByRole('button',{name:'Catálogo y publicación',exact:true}).click();
 await expect(catalog.getByRole('textbox',{name:'Buscar producto',exact:true})).toHaveValue('AUDIT-001');
 await catalog.getByRole('button',{name:'Limpiar',exact:true}).click();
 await expect(catalog.getByRole('textbox',{name:'Buscar producto',exact:true})).toHaveValue('');
});

test('intelligent purchasing shortcut replaces priority restock and ranks out of stock demand without receiving a purchase',async({page})=>{
 const d=new Date();d.setDate(d.getDate()-10);const date=d.toISOString();
 const products=[{...product,id:1,name:'Agotado popular',stock:0},{...product,id:2,code:'AG-2',name:'Agotado menor',stock:0},{...product,id:3,code:'AG-3',name:'Agotado sin ventas',stock:0,minStock:0},{...product,id:4,code:'AG-4',name:'Disponible',stock:10}];
 const sales=[{id:1,date,total:500,payment:'Efectivo',type:'Factura',items:[{productId:1,qty:20,unitCost:10,unitPrice:20},{productId:2,qty:5,unitCost:10,unitPrice:20},{productId:4,qty:10,unitCost:10,unitPrice:20}]}];
 const backend=await setup(page,{fixture:{...empty,products,sales}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const shortcut=page.getByRole('button',{name:'Compras inteligentes',exact:true});
 await expect(shortcut).toHaveCount(1);await expect(shortcut).toBeEnabled();
 await expect(page.getByRole('button',{name:'Reposición prioritaria',exact:true})).toHaveCount(0);
 await page.getByPlaceholder('N.º de factura',{exact:true}).fill('BORRADOR-123');
 await shortcut.click();
 const modal=page.getByRole('dialog',{name:'Compras inteligentes',exact:true});
 await expect(modal).toBeVisible();
 const planner=modal.locator('.farmi-simple-planner');
 await expect(planner).toBeVisible();
 await planner.getByLabel('Ver',{exact:true}).selectOption('agotados');
 await expect(planner.locator('tbody tr')).toHaveCount(2);
 await expect(planner.locator('tbody tr').first()).toContainText('Agotado popular');
 await planner.getByRole('checkbox',{name:'Seleccionar Agotado popular',exact:true}).check();
 await planner.getByRole('spinbutton',{name:'Comprar Agotado popular',exact:true}).fill('2');
 await planner.getByRole('checkbox',{name:'Seleccionar Agotado menor',exact:true}).check();
 await planner.getByRole('spinbutton',{name:'Comprar Agotado menor',exact:true}).fill('1');
 await planner.getByRole('button',{name:'Agregar a la compra',exact:true}).click();
 await expect(modal.locator('.farmi-floating-toasts').getByRole('status').filter({hasText:'Productos en borrador'})).toBeVisible();
 await expect(planner.locator('.settings-notice')).toHaveCount(0);
 await planner.getByRole('button',{name:/Ver borrador/}).click();
 await expect(page.getByRole('button',{name:'Quitar Agotado popular de la compra',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Quitar Agotado menor de la compra',exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
 await shortcut.click();
 await expect(planner.getByRole('button',{name:'Ver borrador (2)',exact:true})).toBeVisible();
 await modal.getByRole('button',{name:'Cerrar compras inteligentes',exact:true}).click();
 await expect(modal).toBeHidden();
 await expect(shortcut).toBeFocused();
 await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('BORRADOR-123');
 await shortcut.click();await expect(modal).toBeVisible();
 await page.keyboard.press('Escape');await expect(modal).toBeHidden();
 await expect(page.getByRole('button',{name:'Quitar Agotado popular de la compra',exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('simple intelligent purchasing supports bulk selection, optional settings and preserves the draft',async({page})=>{
 const d=new Date();d.setDate(d.getDate()-10);const date=d.toISOString();
 const products=[{...product,id:1,name:'Agotado popular',stock:0},{...product,id:2,code:'AG-2',name:'Agotado menor',stock:0}];
 const sales=[{id:1,date,total:500,payment:'Efectivo',type:'Factura',items:[{productId:1,qty:20,unitCost:10,unitPrice:20},{productId:2,qty:5,unitCost:10,unitPrice:20}]}];
 const backend=await setup(page,{fixture:{...empty,products,sales}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByRole('button',{name:'Compras inteligentes',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Compras inteligentes',exact:true});
 const planner=modal.locator('.farmi-simple-planner');
 await expect(modal).toBeVisible();await expect(planner).toBeVisible();await expect(planner.getByLabel('Historial de ventas')).toHaveCount(0);
 await expect(modal.getByRole('button',{name:'Simulación histórica · Pruebas',exact:true})).toHaveCount(0);
 await expect(modal.getByRole('button',{name:'Plan de compras',exact:true})).toHaveCount(0);
 await expect(planner.getByRole('button',{name:'Descargar PDF',exact:true})).toHaveCount(0);
 await planner.getByRole('checkbox',{name:'Seleccionar página',exact:true}).check();
 await expect(planner.getByRole('checkbox',{name:'Seleccionar Agotado popular',exact:true})).toBeChecked();
 await planner.getByRole('checkbox',{name:'Seleccionar página',exact:true}).uncheck();
 await expect(planner.getByRole('checkbox',{name:'Seleccionar Agotado popular',exact:true})).not.toBeChecked();
 await planner.getByRole('button',{name:'Ajustes',exact:true}).click();
 const settings=page.getByRole('dialog',{name:'Ajustes de compras inteligentes'});
 await expect(settings.getByLabel('Historial de ventas')).toHaveValue('60');
 await expect(settings.getByLabel('Presupuesto total (L)')).toBeVisible();
 await settings.getByRole('button',{name:'Listo',exact:true}).click();
 await planner.getByRole('checkbox',{name:'Seleccionar Agotado popular',exact:true}).check();
 await planner.getByRole('spinbutton',{name:'Comprar Agotado popular',exact:true}).fill('2');
 await planner.getByRole('checkbox',{name:'Seleccionar Agotado menor',exact:true}).check();
 await planner.getByRole('spinbutton',{name:'Comprar Agotado menor',exact:true}).fill('1');
 await planner.getByRole('button',{name:'Agregar a la compra',exact:true}).click();
 await expect(modal.locator('.farmi-floating-toasts').getByRole('status').filter({hasText:'Productos en borrador'})).toBeVisible();
 await expect(planner.locator('.settings-notice')).toHaveCount(0);
 await planner.getByRole('button',{name:/Ver borrador/}).click();
 await expect(page.getByRole('button',{name:'Quitar Agotado popular de la compra',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Quitar Agotado menor de la compra',exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('Farmi Mobile catalog paginates filtered products without changing the order draft',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const products=Array.from({length:53},(_,i)=>({...product,id:i+1,code:'MOV-'+String(i+1).padStart(3,'0'),name:'Móvil producto '+String(i+1).padStart(3,'0'),category:i<27?'Medicamentos':'Cuidado personal'}));
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Farmi Móvil',null,'Farmi Móvil',true);
 const catalog=page.locator('.mobile-product-grid');
 const productName=n=>products[n-1].name;
 const expectPage=async(first,last)=>{
  const cards=catalog.locator('.mobile-product');
  await expect(cards).toHaveCount(last-first+1);
  for(let n=first;n<=last;n++)await expect(cards.nth(n-first).getByText(productName(n),{exact:true})).toBeVisible();
  await expect(pager).toContainText(`Mostrando ${first}–${last} de 53`);
 };
 const pager=page.getByRole('navigation',{name:'Paginación inferior',exact:true});
 const next=pager.getByRole('button',{name:'Siguiente',exact:true}),prev=pager.getByRole('button',{name:'Anterior',exact:true});
 await expectPage(1,25);
 await expect(pager).toContainText('Página 1 de 3');
 await expect(prev).toBeDisabled();
 await expect(page.getByRole('button',{name:/Ver más/})).toHaveCount(0);
 await catalog.locator('.mobile-product').first().getByRole('button',{name:/Agregar/}).first().click();
 await next.click();await expect(pager).toContainText('Página 2 de 3');
 await expectPage(26,50);
 await expect(catalog.getByText(productName(1),{exact:true})).toHaveCount(0);
 await expect(prev).toBeEnabled();
 await next.click();await expectPage(51,53);
 await expect(next).toBeDisabled();
 await expect(pager).toContainText('Página 3 de 3');
 await prev.click();await expectPage(26,50);
 await expect(pager).toContainText('Página 2 de 3');
 await page.getByPlaceholder('Nombre, código, laboratorio…').fill('MOV-001');
 await expect(catalog.locator('.mobile-product')).toHaveCount(1);
 await expect(catalog.getByText(productName(1),{exact:true})).toBeVisible();
 await expect(pager).toContainText('Página 1 de 1');
 await expect(prev).toBeDisabled();await expect(next).toBeDisabled();
 await page.getByPlaceholder('Nombre, código, laboratorio…').fill('');
 await next.click();await expect(pager).toContainText('Página 2 de 3');
 await page.locator('.mobile-search select').selectOption('Cuidado personal');
 await expect(pager).toContainText('Página 1 de 2');
 await expect(catalog.locator('.mobile-product')).toHaveCount(25);
 await expect(catalog.getByText(productName(28),{exact:true})).toBeVisible();
 await expect(catalog.getByText(productName(27),{exact:true})).toHaveCount(0);
 await next.click();await expect(pager).toContainText('Página 2 de 2');
 await expect(catalog.locator('.mobile-product')).toHaveCount(1);
 await expect(catalog.getByText(productName(53),{exact:true})).toBeVisible();
 await expect(next).toBeDisabled();
 await page.getByRole('button',{name:'Pedido (1)',exact:true}).click();
 await expect(page.locator('.mobile-cart').getByText(productName(1),{exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('POS compact sale summary keeps line and invoice discounts combined correctly',async({page})=>{
 const backend=await setup(page);backend.release();
 await openPos(page);
 const summary=page.locator('.pos-sale-summary');
 await expect(summary).toBeVisible();
 await expect(summary.getByText('Descuento por productos',{exact:true})).toHaveCount(0);
 await expect(summary.locator('.summary-line')).toHaveCount(4);
 await expect(summary.locator('.pos-summary-tax strong')).toContainText('0.00');
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill('AUDIT-001');await search.press('Enter');
 await page.getByRole('spinbutton',{name:'Porcentaje de descuento para Producto de auditoría',exact:true}).fill('10');
 await summary.getByRole('spinbutton',{name:'Porcentaje de descuento al total de la factura',exact:true}).fill('20');
 await expect(summary.locator('.summary-line').filter({hasText:'Subtotal'}).locator('strong')).toContainText('20.00');
 await expect(summary.locator('.summary-line').filter({hasText:'Descuento total'}).locator('strong')).toContainText('5.60');
 await expect(page.locator('.checkout-grand-total strong')).toContainText('14.40');
 await expect(summary.locator('.summary-line').filter({hasText:'Utilidad estimada'}).locator('strong')).toContainText('4.40');
 await page.setViewportSize({width:390,height:844});
 await expect(summary).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 expect(backend.commits()).toBe(0);
});

test('compact inventory loads photos only in product views without changing stored references',async({page})=>{
 const reference='farmi-image:v1:'+'b'.repeat(64);
 const backend=await setup(page,{fixture:{...empty,products:[{...product,imageUrl:reference}]}});
 backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 expect(backend.imageReads).toHaveLength(0);
 await selectInventoryPage(page);
 await expect.poll(()=>backend.imageReads.length).toBeGreaterThan(0);
 const photo=page.locator('.inventory-product-row .product-cell img').first();
 await expect(photo).toHaveAttribute('src',/^data:image\/gif;base64,/);
 expect(backend.imageReads[0]).toEqual({p_product_id:1,p_reference:reference});
 await page.locator('.inventory-product-row .product-cell').first().click();
 await expect(page.locator('.inventory-detail-image img')).toHaveAttribute('src',/^data:image\/gif;base64,/);
 expect(backend.commits()).toBe(0);
});

test('synthetic large history measures startup payload and bounded POS history',async({page})=>{
 const sales=Array.from({length:2500},(_,i)=>({id:i+1,date:new Date(Date.UTC(2026,0,1,12,0,i)).toISOString(),type:'minorista',invoiceNumber:'PERF-'+String(i+1).padStart(5,'0'),customer:'Cliente de prueba '+(i+1),payment:'Efectivo',total:20,cost:10,profit:10,items:[]}));
 const backend=await setup(page,{fixture:{...empty,sales}});backend.release();
 const snapshotPromise=page.waitForResponse(r=>r.url().includes('/rest/v1/rpc/farmi_shared_inventory_read_compact')&&r.status()===200);
 const start=performance.now();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const startupMs=Math.round(performance.now()-start);
 const snapshot=await snapshotPromise;
 const initialBytes=(await snapshot.body()).length;
 expect(backend.historyReads).toHaveLength(0);
 await page.getByRole('button',{name:'POS Venta',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'Buscar o escanear código de producto'})).toBeVisible();
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 const dialog=page.getByRole('dialog',{name:'Historial de documentos'});
 await dialog.getByLabel('Tipo de documento').selectOption('pos');
 const pagePromise=page.waitForResponse(r=>r.url().includes('/rest/v1/rpc/farmi_pos_history_page')&&r.status()===200&&!r.request().postDataJSON()?.p_from&&!r.request().postDataJSON()?.p_to&&r.request().postDataJSON()?.p_page===1);
 const historyStart=performance.now();
 await dialog.getByRole('button',{name:'Todo el historial',exact:true}).click();
 for(const position of ['superior','inferior'])await expect(dialog.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('1–25 de 2500',{exact:true})).toBeVisible();
 const historyMs=Math.round(performance.now()-historyStart);
 const historyResponse=await pagePromise;
 const pageBytes=(await historyResponse.body()).length;
 await expect(dialog.locator('tbody tr')).toHaveCount(25);
 expect(pageBytes).toBeLessThan(initialBytes);
 expect(backend.commits()).toBe(0);
 console.log('FARMI_PERFORMANCE '+JSON.stringify({synthetic:true,sales:2500,startupMs,initialBytes,historyMs,pageBytes,historyRows:25}));
});

test('POS invoice history requests bounded pages and filters from the server',async({page})=>{
 const sales=Array.from({length:61},(_,i)=>({id:i+1,date:new Date(Date.UTC(2026,0,1,12,0,i)).toISOString(),type:'minorista',invoiceNumber:'PAGE-'+String(i+1).padStart(3,'0'),customer:'Cliente '+(i+1),payment:'Efectivo',total:20,cost:10,profit:10,items:[]}));
 const backend=await setup(page,{fixture:{...empty,sales}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 const dialog=page.getByRole('dialog',{name:'Historial de documentos'});
 await dialog.getByLabel('Tipo de documento').selectOption('pos');
 await dialog.getByRole('button',{name:'Todo el historial',exact:true}).click();
 for(const position of ['superior','inferior'])await expect(dialog.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('1–25 de 61',{exact:true})).toBeVisible();
 await expect(dialog.locator('tbody tr')).toHaveCount(25);
 await dialog.getByRole('navigation',{name:'Paginación inferior',exact:true}).getByRole('button',{name:'Siguiente',exact:true}).click();
 for(const position of ['superior','inferior'])await expect(dialog.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('26–50 de 61',{exact:true})).toBeVisible();
 await dialog.getByRole('navigation',{name:'Paginación inferior',exact:true}).getByRole('button',{name:'Siguiente',exact:true}).click();
 for(const position of ['superior','inferior'])await expect(dialog.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('51–61 de 61',{exact:true})).toBeVisible();
 await expect(dialog.locator('tbody tr')).toHaveCount(11);
 await dialog.getByRole('navigation',{name:'Paginación inferior',exact:true}).getByRole('button',{name:'Anterior',exact:true}).click();
 for(const position of ['superior','inferior'])await expect(dialog.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('26–50 de 61',{exact:true})).toBeVisible();
 await dialog.getByRole('textbox',{name:'Buscar documento'}).fill('PAGE-001');
 for(const position of ['superior','inferior'])await expect(dialog.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('1–1 de 1',{exact:true})).toBeVisible();
 await dialog.getByRole('button',{name:'Ver detalle',exact:true}).click();
 await expect(dialog.locator('strong:visible').filter({hasText:/^PAGE-001$/})).toBeVisible();
 expect(backend.historyReads.map(x=>x.p_page)).toContain(3);expect(backend.commits()).toBe(0);
});

test('inventory movement history compact proposal A shows accurate indicators and ordered controls',async({page},testInfo)=>{
 const movements=[
  {...{id:1,productId:1,productName:'Compra de prueba',type:'Compra',quantity:12,stockBefore:8,stockAfter:20,unitCost:10,date:'2026-12-28T15:00:00Z'}},
  {id:2,productId:1,productName:'Venta de prueba',type:'Venta',quantity:2,stockBefore:18,stockAfter:16,unitCost:10,date:'2026-12-28T16:00:00Z'},
  {id:3,productId:1,productName:'Ajuste de prueba',type:'Ajuste',quantity:1,stockBefore:7,stockAfter:6,unitCost:10,date:'2026-12-28T17:00:00Z'}
 ];
 const backend=await setup(page,{fixture:{...empty,inventoryMovements:movements}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await selectInventoryPage(page,'Historial de movimientos');
 const history=page.getByRole('region',{name:'Historial de movimientos',exact:true});
 const indicators=history.getByRole('group',{name:'Indicadores de movimientos'});
 await expect(indicators).toBeVisible();
 const value=name=>indicators.getByTestId('movement-kpi-'+name);
 await expect(value('total')).toHaveText('3');await expect(value('entries')).toHaveText('12');await expect(value('exits')).toHaveText('3');
 await expect(history.locator('tbody tr')).toHaveCount(3);
 for(const [width,height] of [[1440,900],[768,900],[390,844],[320,800]]){
  await page.setViewportSize({width,height});
  await assertPageControlOrder(page,['.inventory-movement-kpis','.inventory-movement-search-row','.inventory-movement-filters','.inventory-movement-list']);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+4);
  const exp=history.getByRole('button',{name:'Descargar PDF',exact:false}).first();
  await expect(exp).toBeVisible();
  if(width===1440){const date=await history.getByLabel('Desde',{exact:true}).boundingBox(),pdf=await exp.boundingBox();expect(Math.abs(date.y+date.height-pdf.y-pdf.height)).toBeLessThan(5);expect(pdf.x).toBeGreaterThan(date.x+date.width+10);}
  if(width===390){const all=await history.getByRole('button',{name:'Todo el historial',exact:true}).boundingBox(),month=await history.getByRole('button',{name:'Este mes',exact:true}).boundingBox();expect(Math.abs(all.y-month.y)).toBeLessThan(3);expect(month.x).toBeGreaterThan(all.x+all.width);}
  if(width===1440||width===390)await page.screenshot({path:testInfo.outputPath('movimientos-A-'+width+'.png')});
 }
 const search=history.getByRole('textbox',{name:'Buscar movimientos',exact:true});await search.fill('Venta de prueba');
 await expect(value('total')).toHaveText('1');await expect(value('entries')).toHaveText('0');await expect(value('exits')).toHaveText('2');
 await expect(history.locator('tbody tr')).toHaveCount(1);await expect(history.locator('tbody tr')).toContainText('Venta');
 await history.getByLabel('Desde',{exact:true}).fill('2027-01-01');await expect(value('total')).toHaveText('0');
 await expect(value('entries')).toHaveText('0');await expect(value('exits')).toHaveText('0');
 await expect(history.locator('tbody tr')).toContainText('No hay movimientos');
 await history.getByRole('button',{name:'Todo el historial',exact:true}).click();await expect(search).toHaveValue('Venta de prueba');await expect(value('total')).toHaveText('1');
 expect(backend.commits()).toBe(0);
});

test('movement history fetches all pages for Excel independently of the visible page',async({page})=>{
 const movements=Array.from({length:61},(_,i)=>({id:i+1,date:new Date(Date.UTC(2026,0,1,12,0,i)).toISOString(),productId:1,productName:'Movimiento prueba '+String(i+1).padStart(3,'0'),type:'Compra',quantity:1,stockBefore:i,stockAfter:i+1,unitCost:10,referenceId:'REF-'+i}));
 const backend=await setup(page,{fixture:{...empty,inventoryMovements:movements}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await selectInventoryPage(page,'Historial de movimientos');
 const history=page.getByRole('region',{name:'Historial de movimientos',exact:true});
 for(const position of ['superior','inferior'])await expect(history.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('Mostrando 1–25 de 61',{exact:true})).toBeVisible();
 await expect(history.getByTestId('movement-kpi-total')).toHaveText('61');
 await expect(history.getByTestId('movement-kpi-entries')).toHaveText('25');
 await expect(history.getByText('Unidades incorporadas en esta página',{exact:true})).toBeVisible();
 expect(backend.historyReads.filter(r=>r.p_scope==='inventoryMovements').map(r=>r.p_page)).not.toContain(3);
 await history.getByRole('navigation',{name:'Paginación inferior',exact:true}).getByRole('button',{name:'Siguiente',exact:true}).click();
 for(const position of ['superior','inferior'])await expect(history.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('Mostrando 26–50 de 61',{exact:true})).toBeVisible();
 const downloadPromise=page.waitForEvent('download');
 await history.getByRole('button',{name:'Más formatos de descarga',exact:true}).click();
 await history.getByRole('menuitem',{name:'Excel'}).click();
 const download=await downloadPromise;
 const stream=await download.createReadStream();
 let text='';for await(const chunk of stream)text+=chunk.toString();
 expect(text).toContain('Registros: 61');
 expect(text).toContain('Movimiento prueba 001');
 expect(text).toContain('Movimiento prueba 061');
 expect(backend.historyReads.filter(r=>r.p_scope==='inventoryMovements').map(r=>r.p_page)).toContain(3);
 expect(backend.commits()).toBe(0);
});

test.describe('selective opt-in synthetic browser',()=>{
 test.skip(process.env.FARMI_SELECTIVE_E2E!=='true','Requires the isolated selective build');
 const sales=Array.from({length:251},(_,i)=>({id:i+1000,invoiceNumber:'HIST-'+(i+1),type:'minorista',date:'2026-01-01T12:00:00Z',customer:'Cliente histórico',payment:'Efectivo',total:20,cost:10,profit:10,items:[]}));
 async function selectiveBackend(page,{conflict=false,ledger=[],costs=[],reportPurchases=[]}={}){
  const fixture={...empty,sales,accountingEntries:ledger,purchaseCostHistory:costs,purchases:reportPurchases};
  const backend=await setup(page,{fixture});
  backend.release();
  const revision={inventory_revision:'audit-rev-1',personal_revision:null};
  const {sales:_sales,purchases:_purchases,inventoryMovements:_movements,accountingEntries:_ledger,purchaseCostHistory:_costs,...state}=fixture;
  let releasePage;const gate=new Promise(resolve=>{releasePage=resolve;});
  const requests=[],reportReads=[];
  const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
  await page.route('**/rest/v1/rpc/farmi_candidate_*',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
   const respond=(json,status=200)=>route.fulfill({status,headers:cors,json});
   if(/farmi_candidate_(?:core|bootstrap|bootstrap_catalog)$/.test(route.request().url()))return respond({...revision,complete:false,state,history_counts:{sales:251,purchases:reportPurchases.length,inventoryMovements:0,accountingEntries:ledger.length,purchaseCostHistory:costs.length}});
   const args=route.request().postDataJSON();
   if(route.request().url().endsWith('farmi_candidate_report_period')){
    reportReads.push(args);
    const day=row=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(row.date));
    const selected=reportPurchases.filter(row=>(!args.p_from||day(row)>=args.p_from)&&(!args.p_to||day(row)<=args.p_to));
    await new Promise(resolve=>setTimeout(resolve,300));
    return respond({...revision,scope:args.p_scope,offset:args.p_offset,total:selected.length,rows:selected.slice(args.p_offset,args.p_offset+args.p_limit)});
   }
   requests.push(args);
   if(args.p_scope==='purchases')return respond({...revision,scope:args.p_scope,offset:args.p_offset,total:reportPurchases.length,rows:reportPurchases.slice(args.p_offset,args.p_offset+args.p_limit)});
   if(args.p_scope==='purchaseCostHistory')return respond({...revision,scope:args.p_scope,offset:args.p_offset,total:costs.length,rows:costs.slice(args.p_offset,args.p_offset+args.p_limit)});
   if(args.p_scope==='accountingEntries')return respond({...revision,scope:args.p_scope,offset:args.p_offset,total:ledger.length,rows:ledger.slice(args.p_offset,args.p_offset+args.p_limit)});
   if(args.p_offset===250)await gate;
   if(conflict&&args.p_offset===250)return respond({code:'40001',message:'Snapshot revision conflict'},409);
   return respond({...revision,scope:args.p_scope,offset:args.p_offset,total:sales.length,rows:sales.slice(args.p_offset,args.p_offset+args.p_limit)});
  });
  return {...backend,requests,reportReads,releasePage};
 }
 test('waits for complete history before enabling a commercial write',async({page})=>{
  const backend=await selectiveBackend(page);
  try{
   await page.goto('/');
   await expect.poll(()=>backend.requests.length).toBe(2);
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toHaveCount(0);
   expect(backend.commits()).toBe(0);
   backend.releasePage();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   expect(backend.requests.map(r=>r.p_offset).sort((a,b)=>a-b)).toEqual([0,250]);
   await page.getByRole('button',{name:'POS Venta',exact:true}).click();
   await expect(page.getByRole('textbox',{name:'Buscar o escanear código de producto'})).toBeVisible();
   await checkout(page);
   await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
   expect(backend.commits()).toBe(1);
   expect(backend.patches[0].sales).toHaveLength(252);
   expect(backend.patches[0].sales.slice(0,251)).toEqual(sales);
  }finally{backend.releasePage();}
 });
 test('keeps commercial writes blocked after a history revision conflict',async({page})=>{
  const backend=await selectiveBackend(page,{conflict:true});
  try{
   await page.goto('/');
   await expect.poll(()=>backend.requests.length).toBe(2);
   backend.releasePage();
   await expect(page.getByText('Error de sincronización',{exact:true}).first()).toBeVisible();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toHaveCount(0);
   expect(backend.commits()).toBe(0);
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
  }finally{backend.releasePage();}
 });
 test('defers a large accounting ledger and preserves it during a POS sale',async({page})=>{
  const ledger=Array.from({length:501},(_,i)=>({id:'LEDGER-'+i,date:'2026-01-01',description:'Asiento de prueba '+i,reference:'REF-'+i,lines:[]}));
  const backend=await selectiveBackend(page,{ledger});
  try{
   await page.goto('/');
   await expect.poll(()=>backend.requests.length).toBe(2);
   backend.releasePage();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   expect(backend.requests.filter(r=>r.p_scope==='accountingEntries')).toHaveLength(0);
   await page.getByRole('button',{name:'POS Venta',exact:true}).click();
   await checkout(page);
   await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
   expect(backend.commits()).toBe(1);
   expect(backend.patches[0]).not.toHaveProperty('accountingEntries');
   expect(backend.requests.filter(r=>r.p_scope==='accountingEntries')).toHaveLength(0);
   console.log('FARMI_DEFERRED_LEDGER '+JSON.stringify({rowsDeferred:ledger.length,bytesDeferred:Buffer.byteLength(JSON.stringify(ledger)),ledgerRequestsBeforeSale:0}));
  }finally{backend.releasePage();}
 });

 test('loads deferred ledger pages only when opening Accounting',async({page})=>{
  const ledger=Array.from({length:501},(_,i)=>({id:'LEDGER-'+i,date:'2026-01-01',description:'Asiento de prueba '+i,reference:'REF-'+i,lines:[]}));
  const backend=await selectiveBackend(page,{ledger});
  try{
   await page.goto('/');
   await expect.poll(()=>backend.requests.length).toBe(2);
   backend.releasePage();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   expect(backend.requests.filter(r=>r.p_scope==='accountingEntries')).toHaveLength(0);
   const started=performance.now();
   await page.getByRole('button',{name:'Contabilidad',exact:true}).click();
   await expect.poll(()=>backend.requests.filter(r=>r.p_scope==='accountingEntries').length).toBe(3);
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   expect(backend.requests.filter(r=>r.p_scope==='accountingEntries').map(r=>r.p_offset).sort((a,b)=>a-b)).toEqual([0,250,500]);
   expect(backend.commits()).toBe(0);
   console.log('FARMI_LEDGER_ON_DEMAND '+JSON.stringify({rows:501,pages:3,elapsedMs:Math.round(performance.now()-started)}));
  }finally{backend.releasePage();}
 });


 test('does not download or overwrite purchase costs during a POS sale',async({page})=>{
  const costs=Array.from({length:501},(_,i)=>({id:i+1,purchaseId:i+1,productId:1,productName:'Producto de prueba',productCode:'TEST',supplier:'Proveedor de prueba',quantity:1,unitCost:10,date:'2026-01-01'}));
  const backend=await selectiveBackend(page,{costs});
  try{
   await page.goto('/');
   await expect.poll(()=>backend.requests.length).toBe(2);
   backend.releasePage();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   expect(backend.requests.filter(r=>r.p_scope==='purchaseCostHistory')).toHaveLength(0);
   await page.getByRole('button',{name:'POS Venta',exact:true}).click();
   await checkout(page);
   await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
   expect(backend.commits()).toBe(1);
   expect(backend.patches[0]).not.toHaveProperty('purchaseCostHistory');
   expect(backend.requests.filter(r=>r.p_scope==='purchaseCostHistory')).toHaveLength(0);
   console.log('FARMI_COST_DEFERRED_BROWSER '+JSON.stringify({rows:costs.length,bytes:Buffer.byteLength(JSON.stringify(costs))}));
  }finally{backend.releasePage();}
 });
 test('loads purchase costs on module entry without writing history',async({page})=>{
  const costs=Array.from({length:501},(_,i)=>({id:i+1,purchaseId:i+1,productId:1,productName:'Producto de prueba',productCode:'TEST',supplier:'Proveedor de prueba',quantity:1,unitCost:10,date:'2026-01-01'}));
  const backend=await selectiveBackend(page,{costs});
  try{
   await page.goto('/');
   await expect.poll(()=>backend.requests.length).toBe(2);
   backend.releasePage();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   expect(backend.requests.filter(r=>r.p_scope==='purchaseCostHistory')).toHaveLength(0);
   const started=performance.now();
   await page.getByRole('button',{name:/^Compras(?:\s|$)/}).click();
   await page.getByRole('button',{name:'Nueva compra',exact:true}).click();
   await expect.poll(()=>backend.requests.filter(r=>r.p_scope==='purchaseCostHistory').length).toBe(3);
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   expect(backend.requests.filter(r=>r.p_scope==='purchaseCostHistory').map(r=>r.p_offset).sort((a,b)=>a-b)).toEqual([0,250,500]);
   expect(backend.commits()).toBe(0);
   console.log('FARMI_COST_ON_DEMAND '+JSON.stringify({rows:costs.length,pages:3,elapsedMs:Math.round(performance.now()-started)}));
  }finally{backend.releasePage();}
 });

 test('reports request the selected business period and keep exports blocked until ready',async({page})=>{
  const reportPurchases=[
   {id:101,date:'2026-12-02T03:00:00Z',supplier:'Compra del período',paymentMethod:'Efectivo',total:10},
   {id:102,date:'2026-12-02T06:00:00Z',supplier:'Compra posterior',paymentMethod:'Efectivo',total:20},
   {id:103,date:'2026-11-30T12:00:00Z',supplier:'Compra anterior',paymentMethod:'Efectivo',total:30}
  ];
  const backend=await selectiveBackend(page,{reportPurchases});
  try{
   await page.goto('/');
   await expect.poll(()=>backend.requests.filter(r=>r.p_scope==='sales').length).toBe(2);
   backend.releasePage();
   await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
   await page.getByRole('button',{name:'Reportes e impresión',exact:true}).click();
   await page.getByLabel('Tipo de reporte').selectOption('compras');
   await page.getByLabel('Desde',{exact:true}).fill('2026-12-01');
   await page.getByLabel('Hasta',{exact:true}).fill('2026-12-01');
   await expect(page.getByRole('button',{name:/Descargar PDF/})).toBeDisabled();
   await expect.poll(()=>backend.reportReads.some(r=>r.p_from==='2026-12-01'&&r.p_to==='2026-12-01')).toBe(true);
   await expect(page.getByRole('cell',{name:'Compra del período',exact:true})).toBeVisible();
   await expect(page.getByRole('cell',{name:'Compra posterior',exact:true})).toHaveCount(0);
   await expect(page.getByRole('cell',{name:'Compra anterior',exact:true})).toHaveCount(0);
   await expect(page.getByRole('button',{name:/Descargar PDF/})).toBeEnabled();
   expect(backend.commits()).toBe(0);
  }finally{backend.releasePage();}
 });

 test('verified cached company logo retains the exact document preview image',async({page})=>{
  const logo='data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#168568"/></svg>').toString('base64');
  const hash=createHash('sha256').update(logo,'utf8').digest('hex');
  const settings={...printSettings,logoDataUrl:logo};
  const fixture={...empty,settings};
  const backend=await setup(page,{fixture});
  backend.release();
  await page.addInitScript(settings=>{localStorage.setItem('farmi_account_11111111-1111-4111-8111-111111111111_difarmas_settings',JSON.stringify(settings));},settings);
  const reads=[];
  await page.route('**/rest/v1/rpc/farmi_candidate_bootstrap_catalog',async route=>{
   const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
   reads.push(route.request().postDataJSON());
   const {logoDataUrl,...without}=settings;
   return route.fulfill({status:200,headers:cors,json:{inventory_revision:'audit-rev-1',personal_revision:null,complete:true,state:{...fixture,settings:without},cached_logo_sha256:hash}});
  });
  await page.goto('/');
  await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  expect(reads).toEqual([{p_catalog_sha256:null,p_logo_sha256:hash}]);
  await visualNavigate(page,'Configuración',null,'Configuración',false);
  await page.getByRole('button',{name:'Formatos de documentos',exact:true}).click();
  const designer=page.locator('.full-designer');
  await designer.getByRole('button',{name:'Vista previa',exact:true}).click();
  const preview=page.frameLocator('iframe[title="Vista previa de impresión"]').getByRole('img',{name:'Logotipo',exact:true});
  await expect(preview).toHaveAttribute('src',logo);
  await expect.poll(()=>preview.evaluate(img=>img.naturalWidth)).toBe(40);
  expect(backend.commits()).toBe(0);
  console.log('FARMI_LOGO_BROWSER '+JSON.stringify({cached:true,originalWidth:40,requests:reads.length}));
 });

 test('verified catalog survives reload and rejects stale stock and deleted products',async({page})=>{
  const second={...product,id:2,code:'AUDIT-002',name:'Producto eliminado de prueba'};
  const initial=[product,second];
  let rows=initial;
  let revision='audit-rev-1';
  const backend=await setup(page,{fixture:{...empty,products:initial}});
  backend.release();
  const reads=[];
  const pgJson=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(pgJson).join(', ')+']':'{'+Object.keys(value).sort((a,b)=>Buffer.byteLength(a)-Buffer.byteLength(b)||Buffer.compare(Buffer.from(a),Buffer.from(b))).map(key=>JSON.stringify(key)+': '+pgJson(value[key])).join(', ')+'}';
  const raw=()=>pgJson(rows);
  const digest=()=>createHash('sha256').update(raw(),'utf8').digest('hex');
  const key='farmi_account_11111111-1111-4111-8111-111111111111_farmi_shared_catalog_cache_v1';
  await page.route('**/rest/v1/rpc/farmi_candidate_bootstrap_catalog',async route=>{
   const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
   const args=route.request().postDataJSON();reads.push(args);
   const {products,...state}=empty;
   const hit=args.p_catalog_sha256===digest();
   const catalog=hit?{cached_catalog_sha256:digest()}:{catalog_sha256:digest()};
   return route.fulfill({status:200,headers:cors,json:{inventory_revision:revision,personal_revision:null,complete:true,state:hit?state:{...state,products:rows},...catalog}});
  });
  const synced=async()=>await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await page.goto('/');await synced();
  expect(reads[0].p_catalog_sha256).toBeNull();
  await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),key)).toBe(raw());
  await page.reload();await synced();
  expect(reads[1].p_catalog_sha256).toBe(digest());
  const oldHash=digest();
  rows=[{...product,stock:3,retail:22,expiry:'2028-01-01',name:'Producto actualizado de prueba'}];revision='audit-rev-2';
  await page.reload();await synced();
  expect(reads[2].p_catalog_sha256).toBe(oldHash);
  await visualNavigate(page,'Inventario',null,'Inventario',false);
  const updated=page.getByRole('button',{name:/Ver información de Producto actualizado de prueba/});
  await expect(updated).toBeVisible();
  await expect(updated.locator('td').nth(5).locator('.stock')).toHaveText('3');
  await expect(page.getByRole('button',{name:/Ver información de Producto eliminado de prueba/})).toHaveCount(0);
  await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),key)).toBe(raw());
  expect(backend.commits()).toBe(0);
  console.log('FARMI_CATALOG_BROWSER '+JSON.stringify({cold:true,warm:true,changed:true,requests:reads.length}));
 });
});

test.describe('performance comparison isolated browser',()=>{
 test.skip(!['baseline','optimized','optimized-incremental'].includes(process.env.FARMI_PERF_MODE),'Requires dedicated performance workflow');
 const mode=process.env.FARMI_PERF_MODE;
 const optimized=mode!=='baseline';
 const writeLatencyMs=35,writeBandwidthBytesPerMs=1250;
 async function measureClick(button){
  await button.evaluate(element=>element.addEventListener('click',()=>{window.__farmiPerfClickAt=Date.now();},{capture:true,once:true}));
  return Date.now();
 }
 async function confirmedWrite(page,backend,started,finished){
  expect(backend.writeMetrics).toHaveLength(1);
  const {rpc,requestBytes,requestAt,responseReadyAt}=backend.writeMetrics[0];
  const click=await page.evaluate(()=>window.__farmiPerfClickAt);
  expect(click).toBeGreaterThanOrEqual(started);
  expect(requestAt).toBeGreaterThanOrEqual(click);
  expect(finished).toBeGreaterThanOrEqual(responseReadyAt);
  return {rpc,requestBytes,totalMs:finished-click,clickWaitMs:click-started,beforeRequestMs:requestAt-click,mockWriteMs:responseReadyAt-requestAt,afterResponseReadyMs:finished-responseReadyAt,writeLatencyMs,writeBandwidthBytesPerMs};
 }
 const products=Array.from({length:1754},(_,i)=>({...product,id:i+1,code:'AUDIT-'+String(i+1).padStart(3,'0'),name:i===0?product.name:'Producto de rendimiento '+(i+1),laboratory:'Laboratorio de prueba',imageUrl:'https://example.invalid/'+(i+1)+'.webp'}));
 const logo='data:image/png;base64,'+'AAAA'.repeat(83800);
 const settings={...printSettings,logoDataUrl:logo};
 const fixture={...empty,products,settings};
 const priorPurchases=Array.from({length:2500},(_,i)=>({id:i+10000,supplier:'Proveedor histórico',total:10,paymentMethod:'Efectivo',date:new Date(Date.UTC(2025,0,1,12,i)).toISOString(),invoiceNumber:`HIST-${i}`}));
 const largeFixture={...fixture,
  purchases:[...priorPurchases].reverse(),
  purchaseCostHistory:[...priorPurchases].reverse().map(row=>({id:row.id,purchaseId:row.id,productId:1,productCode:product.code,productName:product.name,supplier:row.supplier,unitCost:10,quantity:1,date:row.date})),
  inventoryMovements:priorPurchases.flatMap(row=>[
   {id:row.id*2,productId:1,productName:product.name,type:'Compra',quantity:1,stockBefore:5,stockAfter:6,unitCost:10,referenceId:row.id,date:row.date},
   {id:row.id*2+1,productId:1,productName:product.name,type:'Ajuste',quantity:1,stockBefore:6,stockAfter:5,unitCost:10,note:'Ajuste sintético de salida',date:row.date},
  ]),
 };
 const pgJson=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(pgJson).join(', ')+']':'{'+Object.keys(value).sort((a,b)=>Buffer.byteLength(a)-Buffer.byteLength(b)||Buffer.compare(Buffer.from(a),Buffer.from(b))).map(key=>JSON.stringify(key)+': '+pgJson(value[key])).join(', ')+'}';
 const raw=pgJson(products),hash=createHash('sha256').update(raw).digest('hex'),logoHash=createHash('sha256').update(logo).digest('hex');
 const key='farmi_account_11111111-1111-4111-8111-111111111111_farmi_shared_catalog_cache_v1';
 async function backendFor(page,{deny=false,stateFixture=fixture}={}){
  const backend=await setup(page,{fixture:stateFixture,deny,writeLatencyMs,writeBandwidthBytesPerMs});
  backend.release();
  const reads=[];
  await page.route(/\/rest\/v1\/rpc\/(?:farmi_shared_inventory_read_compact|farmi_candidate_bootstrap_catalog)$/,async route=>{
   const cors={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'*'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
   const candidate=route.request().url().endsWith('farmi_candidate_bootstrap_catalog');
   const args=route.request().postDataJSON()||{};
   const state={...stateFixture,settings:{...settings}};
   const response={inventory_revision:'audit-rev-1',personal_revision:null,state};
   if(candidate){
    response.complete=true;
    const currentHash=stateFixture.products===products?hash:createHash('sha256').update(pgJson(stateFixture.products)).digest('hex');
    if(args.p_catalog_sha256===currentHash){delete state.products;response.cached_catalog_sha256=currentHash;}
    else response.catalog_sha256=currentHash;
    if(args.p_logo_sha256===logoHash){delete state.settings.logoDataUrl;response.cached_logo_sha256=logoHash;}
   }
   const body=JSON.stringify(response);
   reads.push({bytes:Buffer.byteLength(body),catalogHit:!state.products,logoHit:!state.settings.logoDataUrl});
   // Deterministic simulated bandwidth: 10 Mbps, plus 35 ms latency.
   await new Promise(resolve=>setTimeout(resolve,35+Math.ceil(Buffer.byteLength(body)/1250)));
   return route.fulfill({status:200,headers:{...cors,'content-type':'application/json'},body});
  });
  return {...backend,reads};
 }
 const synced=async(page)=>await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 test('measures cold and warm startup with identical 1754-product fixtures',async({page})=>{
  const backend=await backendFor(page);
  const samples=[];
  for(let i=0;i<4;i++){
   const start=performance.now();
   if(i===0)await page.goto('/');else await page.reload();
   await synced(page);
   samples.push({ms:Math.round(performance.now()-start),...backend.reads[i]});
   if(optimized)await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),key)).toBe(raw);
   else await expect.poll(()=>page.evaluate(k=>Boolean(localStorage.getItem(k)),key)).toBe(true);
  }
  expect(backend.reads).toHaveLength(4);
  expect(samples[0].catalogHit).toBe(false);
  if(optimized){
   expect(samples.slice(1).every(s=>s.catalogHit&&s.logoHit)).toBe(true);
   expect(samples[1].bytes).toBeLessThan(samples[0].bytes/5);
  }
  expect(backend.commits()).toBe(0);
  console.log('FARMI_PERF_STARTUP '+JSON.stringify({mode,synthetic:true,products:products.length,bandwidthMbps:10,latencyMs:35,samples}));
 });
 test('measures inventory navigation and confirmed product edit',async({page})=>{
  const backend=await backendFor(page);
  await page.goto('/');await synced(page);
  const start=performance.now();
  await selectInventoryPage(page);
  await expect(page.getByRole('button',{name:'Editar '+product.name,exact:true})).toBeVisible();
  const navigationMs=Math.round(performance.now()-start);
  await page.getByRole('button',{name:'Editar '+product.name,exact:true}).click();
  const modal=page.locator('.product-edit-modal');
  await modal.getByRole('textbox',{name:'Nombre del producto',exact:true}).fill('Producto editado para rendimiento');
  const saveStart=performance.now();
  await modal.getByRole('button',{name:'Guardar producto',exact:true}).click();
  await expect(modal).toHaveCount(0);
  await synced(page);
  await expect.poll(backend.commits).toBe(1);
  expect(backend.patches[0].products.find(p=>p.id===1).name).toBe('Producto editado para rendimiento');
  console.log('FARMI_PERF_PRODUCT '+JSON.stringify({mode,synthetic:true,navigationMs,saveMs:Math.round(performance.now()-saveStart)}));
 });
 test('measures confirmed POS payment',async({page})=>{
  const backend=await backendFor(page);
  await openPos(page);await synced(page);
  let start;
  await checkout(page,{beforeConfirm:async button=>{start=await measureClick(button);}});
  await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
  const finished=Date.now();
  await expect.poll(backend.commits).toBe(1);
  expect(backend.patches[0].products.find(p=>p.id===1).stock).toBe(4);
  expect(backend.patches[0].sales).toHaveLength(1);
  console.log('FARMI_PERF_PAYMENT '+JSON.stringify({mode,dataset:'empty',synthetic:true,...await confirmedWrite(page,backend,start,finished)}));
 });
 for(const [dataset,stateFixture] of [['empty',fixture],['large',largeFixture]]){
  test(`measures confirmed purchase receipt with ${dataset} history`,async({page})=>{
   const backend=await backendFor(page,{stateFixture});
   await enterPurchase(page,{submit:false});
   const receive=page.getByRole('button',{name:'Recibir compra',exact:true});
   const start=await measureClick(receive);
   await receive.click();
   await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('');
   await synced(page);
   const finished=Date.now();
   await expect.poll(backend.commits).toBe(1);
   const patch=backend.patches[0];
   const purchase=patch.purchases[0];
   expect(patch.products.find(p=>p.id===1).stock).toBe(6);
   expect(purchase.invoiceNumber).toBe('AUDIT-COMPRA-1');
   expect(patch.purchases.slice(1)).toEqual(stateFixture.purchases);
   expect(patch.inventoryMovements.slice(0,-1)).toEqual(stateFixture.inventoryMovements);
   expect(patch.inventoryMovements.at(-1).referenceId).toBe(purchase.id);
   expect(patch.purchaseCostHistory.slice(1)).toEqual(stateFixture.purchaseCostHistory??[]);
   expect(patch.purchaseCostHistory[0].purchaseId).toBe(purchase.id);
   expect(patch.payables).toHaveLength(1);
   expect(patch.payables[0].purchaseId).toBe(purchase.id);
   expect(patch.payables[0].total).toBe(purchase.total);
   const metrics=await confirmedWrite(page,backend,start,finished);
   expect(metrics.rpc).toBe(mode==='optimized-incremental'?'farmi_candidate_purchase_incremental':'farmi_save_purchase_delta');
   console.log('FARMI_PERF_PURCHASE '+JSON.stringify({mode,dataset,synthetic:true,...metrics}));
  });
 }
 test('incremental purchase rejects a revision conflict without retrying or clearing the cart',async({page})=>{
  test.skip(mode!=='optimized-incremental','Incremental variant only');
  const backend=await backendFor(page,{deny:true});
  await enterPurchase(page);
  await expect(page.getByText(/No se confirmó la compra/)).toBeVisible();
  await expect(page.getByPlaceholder('N.º de factura',{exact:true})).toHaveValue('AUDIT-COMPRA-1');
  await expect(page.locator('.purchase-row-expiry')).toHaveCount(1);
  expect(backend.commits()).toBe(1);
  expect(backend.writeMetrics.map(m=>m.rpc)).toEqual(['farmi_candidate_purchase_incremental']);
 });
});

test('Nueva compra quotes an unregistered product without creating an inventory record',async({page})=>{
 const supplier={id:11,name:'Proveedor A',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const fixture={...empty,products:[{...product}],suppliers:[supplier],purchaseLogistics:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await expect(page.getByRole('button',{name:'Agregar producto no registrado',exact:true})).toHaveCount(0);
 await page.getByRole('combobox',{name:'Tipo de documento'}).selectOption('orden');
 await page.getByPlaceholder('Buscar producto para agregar...').fill('Medicamento sin registrar');
 await page.getByRole('button',{name:'Agregar producto no registrado',exact:true}).click();
 const manual=page.getByRole('dialog',{name:'Producto no registrado'});
 await expect(manual.getByLabel('Nombre del producto *')).toHaveValue('Medicamento sin registrar');
 await manual.getByLabel('Cantidad *').fill('2');
 await manual.getByRole('button',{name:'Agregar a la solicitud'}).click();
 await expect(page.locator('#purchase-detail')).toContainText('No registrado');
 await expect(page.locator('#purchase-reception')).toContainText('Pendiente');
 await page.getByRole('button',{name:'Guardar solicitud de cotización',exact:true}).click();
 await expect(page.locator('.farmi-toast--success').getByRole('status').filter({hasText:/Solicitud de cotización.*guardada/})).toBeVisible();
 expect(fixture.purchaseLogistics).toHaveLength(1);
 expect(fixture.purchaseLogistics[0].procurement.kind).toBe('solicitud');
 expect(fixture.purchaseLogistics[0].procurement.lines[0]).toMatchObject({name:'Medicamento sin registrar',quantity:2,estimatedCost:null});
 expect(fixture.purchaseLogistics[0].procurement.lines[0].productId).toBeUndefined();
 expect(fixture.products).toHaveLength(1);expect(fixture.products[0].stock).toBe(5);expect(fixture.purchases).toHaveLength(0);expect(fixture.payables??[]).toHaveLength(0);
 await page.getByRole('button',{name:'Historial de órdenes',exact:true}).click();
 const history=page.getByRole('dialog',{name:'Historial de órdenes de compra',exact:true});
 await history.getByRole('button',{name:'Ver '+fixture.purchaseLogistics[0].procurement.requestNumber,exact:true}).click();
 await expect(history.getByRole('button',{name:'Ofertas de proveedores',exact:true})).toBeVisible();
 await expect(history.getByRole('button',{name:'Imprimir / PDF',exact:true})).toBeEnabled();
});

test('Nueva compra saves an order without stock or debt and receives it once from history',async({page})=>{
 const supplier={id:11,name:'Proveedor A',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const fixture={...empty,products:[{...product}],suppliers:[supplier],purchaseLogistics:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const type=page.getByRole('combobox',{name:'Tipo de documento'});
 await expect(type).toHaveValue('directa');
 await type.selectOption('orden');
 await expect(page.getByRole('button',{name:'Recibir compra',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Guardar orden de compra',exact:true})).toBeDisabled();
 await page.getByRole('combobox',{name:'Buscar proveedor'}).fill('Proveedor A');
 await page.getByRole('option',{name:'Proveedor A'}).click();
 await page.getByPlaceholder('Buscar producto para agregar...').fill(product.name);
 await page.getByRole('button',{name:'Agregar '+product.name+' a la compra'}).click();
 await page.getByLabel('Fecha prevista de entrega',{exact:true}).fill('2026-12-15');
 await page.getByRole('button',{name:'Guardar orden de compra',exact:true}).click();
 await expect(page.locator('.farmi-floating-toasts').getByRole('status').filter({hasText:'Operación guardada'})).toBeVisible();
 expect(fixture.purchaseLogistics).toHaveLength(1);
 expect(fixture.purchaseLogistics[0]).toMatchObject({status:'Confirmada',supplier:'Proveedor A',total:10,invoiceNumber:''});
 expect(fixture.products[0].stock).toBe(5);expect(fixture.purchases).toHaveLength(0);expect(fixture.payables??[]).toHaveLength(0);
 await expect(type).toHaveValue('directa');
 await page.getByRole('button',{name:'Historial de órdenes',exact:true}).click();
 const history=page.getByRole('dialog',{name:'Historial de órdenes de compra',exact:true});
 await history.getByRole('button',{name:'Ver '+fixture.purchaseLogistics[0].procurement.orderNumber,exact:true}).click();
 await expect(history.getByRole('button',{name:'Recibir mercancía',exact:true})).toBeDisabled();
 await history.getByLabel('N.º de factura del proveedor',{exact:true}).fill('AUDIT-OC-INTEGRADA');
 await history.getByLabel('Fecha de factura',{exact:true}).fill('2026-12-15');
 await history.getByRole('button',{name:'Guardar',exact:true}).click();
 await expect(history.locator('.farmi-floating-toasts').getByRole('status').filter({hasText:'Operación guardada'})).toBeVisible();
 await history.getByRole('button',{name:'Recibir mercancía',exact:true}).click();
 await history.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
 await expect(history.locator('.farmi-floating-toasts').getByRole('status').filter({hasText:'Operación guardada'})).toBeVisible();
 expect(fixture.purchaseLogistics[0].status).toBe('Recibida');expect(fixture.products[0].stock).toBe(6);expect(fixture.purchases).toHaveLength(1);
 await history.getByRole('button',{name:'Ver '+fixture.purchaseLogistics[0].procurement.orderNumber,exact:true}).click();
 await expect(history.getByRole('button',{name:'Recibir mercancía',exact:true})).toBeDisabled();
});

test('integrated procurement awards distinct products in one confirmed write',async({page})=>{
 test.setTimeout(90000);
 const supplier=(id,name)=>({id,name,contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true});
 const second={...product,id:2,code:'AUDIT-002',name:'Segundo medicamento',stock:3};
 const fixture={...empty,products:[{...product},second],suppliers:[supplier(11,'Proveedor A'),supplier(12,'Proveedor B')],purchaseLogistics:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByRole('combobox',{name:'Tipo de documento'}).selectOption('solicitud');
 const search=page.getByPlaceholder('Buscar producto para agregar...');
 for(const p of [product,second]){
  await search.fill(p.name);await page.getByRole('button',{name:'Agregar '+p.name+' a la compra',exact:true}).click();
 }
 await page.getByRole('button',{name:'Guardar solicitud de cotización',exact:true}).click();
 await expect.poll(backend.commits).toBe(1);
 const requestId=fixture.purchaseLogistics[0].id,requestNumber=fixture.purchaseLogistics[0].procurement.requestNumber;
 expect(fixture.purchaseLogistics[0].items).toEqual([]);
 await page.getByRole('button',{name:'Historial de órdenes',exact:true}).click();
 const history=page.getByRole('dialog',{name:'Historial de órdenes de compra',exact:true});
 await history.getByRole('button',{name:'Ver '+requestNumber,exact:true}).click();
 await history.getByRole('button',{name:'Ofertas de proveedores',exact:true}).click();
 const offers=page.getByRole('dialog',{name:'Ofertas de proveedores',exact:true});
 for(const [id,name,costs] of [[11,'Proveedor A',[8,12]],[12,'Proveedor B',[11,7]]]){
  await offers.getByLabel('Proveedor para cotizar').selectOption(String(id));
  await offers.getByRole('button',{name:'Agregar proveedor'}).click();
  for(const [index,p] of [product,second].entries()){
   await offers.getByLabel('Precio '+p.name+' '+name,{exact:true}).fill(String(costs[index]));
   await offers.getByLabel('Disponibilidad '+p.name+' '+name,{exact:true}).fill('1');
   await offers.getByLabel('Cotizado '+p.name+' '+name,{exact:true}).check();
  }
 }
 await offers.getByRole('button',{name:'Seleccionar mejores precios'}).click();
 const generate=offers.getByRole('button',{name:'Generar órdenes por proveedor'});
 await expect(generate).toBeDisabled();
 await offers.getByRole('button',{name:'Guardar ofertas',exact:true}).click();
 await expect.poll(backend.commits).toBe(2);
 await expect(generate).toBeEnabled();
 page.once('dialog',d=>d.accept());await generate.click();
 await expect.poll(backend.commits).toBe(3);
 await expect(offers).toHaveCount(0);
 const source=fixture.purchaseLogistics.find(r=>r.id===requestId),orders=fixture.purchaseLogistics.filter(r=>r.id!==requestId);
 expect(orders).toHaveLength(2);expect(source.procurement.generatedOrderIds).toEqual(orders.map(o=>o.id));
 expect(orders.find(o=>o.supplier==='Proveedor A').items[0]).toMatchObject({id:product.id,qty:1,unitCost:8});
 expect(orders.find(o=>o.supplier==='Proveedor B').items[0]).toMatchObject({id:second.id,qty:1,unitCost:7});
 expect(orders.every(o=>o.procurement.sourceRequestId===requestId&&!o.purchaseRegistered)).toBe(true);
 expect(fixture.products.map(p=>p.stock)).toEqual([5,3]);expect(fixture.purchases).toHaveLength(0);expect(fixture.payables).toHaveLength(0);
 await history.getByRole('button',{name:'Ver '+requestNumber,exact:true}).click();
 await expect(history.getByRole('heading',{name:'Órdenes generadas',exact:true})).toBeVisible();
 await history.getByRole('button',{name:'Ofertas de proveedores',exact:true}).click();
 await expect(offers.getByRole('button',{name:'Generar órdenes por proveedor'})).toHaveCount(0);
 expect(backend.commits()).toBe(3);
});

test('integrated procurement receives multiple FEFO lots on credit without duplicate debt',async({page})=>{
 test.setTimeout(90000);
 const supplier={id:91,name:'Proveedor lotes a crédito',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Crédito',notes:'',active:true};
 const line={id:'credit-line-1',productId:product.id,name:product.name,strength:'',presentation:'Unidad',laboratory:product.laboratory,quantity:6,unit:'Unidad',estimatedCost:10,purchaseTaxRate:15,notes:''};
 const offer={id:'credit-offer-1',supplierId:supplier.id,supplier:supplier.name,date:'2026-12-20',notes:'',paymentMethod:'Crédito',paymentTerms:'30 días',lines:[{lineId:line.id,quoted:true,unitCost:10,availableQty:6}]};
 const ref='OC-20261220-CREDITLOTS01';
 const order={id:'credit-order-1',supplier:supplier.name,createdAt:'2026-12-20T12:00:00Z',expectedDate:'2026-12-21',carrier:'',trackingNumber:'',status:'Confirmada',items:[{...product,purchaseLineId:line.id,qty:6,unitCost:10,purchaseUnit:'Unidad',baseUnitsPerPurchase:1,purchaseTaxRate:15,lot:'',expiry:''}],paymentMethod:'Crédito',dueDate:'2027-01-19',invoiceNumber:'CI-CREDIT-LOT-001',invoiceDate:'2026-12-20',notes:'Prueba sintética',total:69,paymentTerms:'30 días',incident:'',procurement:{kind:'orden',requestNumber:'SC-20261220-CREDITLOTS01',orderNumber:ref,selectedOfferId:offer.id,lines:[line],offers:[offer]}};
 const opening={id:'credit-opening',productId:product.id,lotCode:'AUDIT-OPEN',expiry:'2099-12-31',receivedAt:'2026-12-01T12:00:00Z',supplier:'CI',unitCost:10,quantityReceived:5,quantityRemaining:5,sourceReference:'CI-OPEN',opening:true};
 const movement={id:'credit-opening-kardex',lotId:opening.id,productId:product.id,productName:product.name,lotCode:opening.lotCode,expiry:opening.expiry,type:'Apertura',quantity:5,stockBefore:0,stockAfter:5,unitCost:10,reference:'CI-OPEN',date:opening.receivedAt};
 const fixture=structuredClone({...empty,products:[{...product}],suppliers:[supplier],purchaseLogistics:[order],inventoryLots:[opening],lotKardex:[movement],fefoProductIds:[product.id],purchaseCostHistory:[],settings:printSettings});
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByRole('button',{name:'Historial de órdenes',exact:true}).click();
 const history=page.getByRole('dialog',{name:'Historial de órdenes de compra',exact:true});
 const open=()=>history.getByRole('button',{name:'Ver '+ref,exact:true}).click();
 const receive=()=>history.getByRole('button',{name:'Recibir mercancía',exact:true}).click();
 const confirm=history.getByRole('button',{name:'Confirmar recepción',exact:true});
 const field=(name,n=1)=>history.getByLabel(name+' '+product.name+(n===1?'':' lote '+n),{exact:true});
 await open();await receive();
 await history.getByRole('button',{name:'Agregar lote '+product.name,exact:true}).click();
 await field('qty').fill('2');await field('qty',2).fill('5');
 await expect(confirm).toBeDisabled();expect(backend.commits()).toBe(0);
 await field('qty',2).fill('3');
 await field('lot').fill('CI-LOT-A');await field('lot',2).fill('CI-LOT-B');
 await field('expiry').fill('2098-01-31');
 // A positive FEFO row with no expiration date must not be saved.
 await confirm.click();
 await expect(history.getByRole('alert').filter({hasText:'Revisa las cantidades, costos, lotes y vencimientos FEFO.'})).toBeVisible();
 expect(backend.commits()).toBe(0);
 await field('expiry',2).fill('2098-06-30');await confirm.click();
 await expect.poll(backend.commits).toBe(1);
 await expect.poll(()=>fixture.purchaseLogistics[0].status).toBe('Recepción parcial');
 expect(fixture.purchaseLogistics[0].receivedItems.map(i=>[i.lot,i.qty,i.expiry])).toEqual([['CI-LOT-A',2,'2098-01-31'],['CI-LOT-B',3,'2098-06-30']]);
 expect(fixture.products[0].stock).toBe(10);
 expect(fixture.inventoryLots.filter(l=>!l.opening).map(l=>[l.lotCode,l.quantityRemaining,l.expiry])).toEqual([['CI-LOT-A',2,'2098-01-31'],['CI-LOT-B',3,'2098-06-30']]);
 expect(fixture.lotKardex.filter(m=>m.type==='Compra')).toHaveLength(2);
 expect(fixture.purchases).toHaveLength(1);expect(fixture.payables).toHaveLength(1);
 const purchaseId=fixture.purchases[0].id;
 expect(fixture.purchases[0]).toMatchObject({invoiceNumber:order.invoiceNumber,total:69,paymentMethod:'Crédito'});
 expect(fixture.payables[0]).toMatchObject({purchaseId,supplier:supplier.name,total:69,paid:0,dueDate:order.dueDate});
 await open();await receive();
 await expect(field('qty')).toHaveValue('1');
 await field('lot').fill('CI-LOT-C');await field('expiry').fill('2098-12-31');await confirm.click();
 await expect.poll(backend.commits).toBe(2);
 await expect.poll(()=>fixture.purchaseLogistics[0].status).toBe('Recibida');
 expect(fixture.products[0].stock).toBe(11);
 expect(fixture.inventoryLots.filter(l=>!l.opening)).toHaveLength(3);
 expect(fixture.lotKardex.filter(m=>m.type==='Compra')).toHaveLength(3);
 expect(fixture.purchases).toHaveLength(1);expect(fixture.purchases[0].id).toBe(purchaseId);
 expect(fixture.payables).toHaveLength(1);expect(fixture.payables[0].total).toBe(69);
 await open();await expect(history.getByRole('button',{name:'Recibir mercancía',exact:true})).toBeDisabled();
 expect(backend.commits()).toBe(2);
 console.log('FARMI_PROCUREMENT: credit and three distinct FEFO lots; overreceipt rejected, two atomic receipts, one invoice and one payable.');
});

test('integrated procurement compares suppliers and receives a linked new product in two batches without duplication',async({page})=>{
 test.setTimeout(90000);
 const supplier=(id,name)=>({id,name,contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true});
 const fixture={...empty,products:[{...product}],suppliers:[supplier(11,'Proveedor A'),supplier(12,'Proveedor B')],purchaseLogistics:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByRole('combobox',{name:'Tipo de documento'}).selectOption('orden');
 const search=page.getByPlaceholder('Buscar producto para agregar...');
 await search.fill(product.name);
 await page.getByRole('button',{name:'Agregar '+product.name+' a la compra'}).click();
 await search.fill('Medicamento sin registrar');
 await page.getByRole('button',{name:'Agregar producto no registrado',exact:true}).click();
 const manual=page.getByRole('dialog',{name:'Producto no registrado'});
 await manual.getByLabel('Concentración',{exact:true}).fill('500 mg');
 await manual.getByLabel('Cantidad *').fill('2');
 await manual.getByRole('button',{name:'Agregar a la solicitud'}).click();
 await page.getByRole('button',{name:'Guardar solicitud de cotización',exact:true}).click();
 await expect.poll(backend.commits).toBe(1);
 expect(fixture.purchaseLogistics[0].items).toEqual([]);
 expect(fixture.purchaseLogistics[0].procurement.lines.find(l=>l.name==='Medicamento sin registrar').productId).toBeUndefined();
 expect(fixture.products).toHaveLength(1);expect(fixture.products[0].stock).toBe(5);
 expect(fixture.purchases).toHaveLength(0);expect(fixture.payables).toHaveLength(0);
 const history=page.getByRole('dialog',{name:'Historial de órdenes de compra',exact:true});
 const openHistory=async()=>{await page.getByRole('button',{name:'Historial de órdenes',exact:true}).click();await expect(history).toBeVisible();};
 const openRecord=async()=>{const d=fixture.purchaseLogistics[0].procurement;await history.getByRole('button',{name:'Ver '+(d.orderNumber||d.requestNumber),exact:true}).click();};
 await openHistory();await openRecord();
 await history.getByRole('button',{name:'Ofertas de proveedores',exact:true}).click();
 const offers=page.getByRole('dialog',{name:'Ofertas de proveedores',exact:true});
 await expect(offers).toBeVisible();
 for(const [id,name,cost] of [[11,'Proveedor A',12],[12,'Proveedor B',9]]){
  await offers.getByLabel('Proveedor para cotizar').selectOption(String(id));
  await offers.getByRole('button',{name:'Agregar proveedor'}).click();
  for(const [nameProduct,quantity] of [[product.name,1],['Medicamento sin registrar',2]]){
   await offers.getByLabel('Precio '+nameProduct+' '+name,{exact:true}).fill(String(cost));
   await offers.getByLabel('Disponibilidad '+nameProduct+' '+name,{exact:true}).fill(String(quantity));
   await offers.getByLabel('Cotizado '+nameProduct+' '+name,{exact:true}).check();
  }
 }
 await offers.locator('.procurement-offer').filter({hasText:'Proveedor B'}).getByRole('button',{name:'Crear orden con este proveedor'}).click();
 await expect(offers).toHaveCount(0);await expect.poll(backend.commits).toBe(2);
 expect(fixture.purchaseLogistics[0]).toMatchObject({supplier:'Proveedor B',total:27,status:'Confirmada'});
 expect(fixture.products[0].stock).toBe(5);expect(fixture.purchases).toHaveLength(0);expect(fixture.payables).toHaveLength(0);
 await expect(history.getByRole('button',{name:'Recibir mercancía',exact:true})).toBeDisabled();
 // The integrated history intentionally sends registration to Inventario;
 // do not revive the removed standalone procurement page.
 await history.getByRole('button',{name:'Cerrar historial de órdenes'}).click();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();
 const modal=page.locator('.product-edit-modal');
 await modal.getByRole('textbox',{name:'Nombre del producto',exact:true}).fill('Medicamento sin registrar 500 mg');
 await modal.getByRole('button',{name:'Guardar producto',exact:true}).click();
 await expect(modal).toHaveCount(0);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await expect.poll(()=>fixture.products.find(p=>p.name==='Medicamento sin registrar 500 mg')?.stock).toBe(0);
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await openHistory();await openRecord();
 await history.getByRole('button',{name:'Vincular',exact:true}).click();
 await history.getByRole('textbox',{name:'Buscar producto para cotizar'}).fill('Medicamento sin registrar');
 await history.getByRole('button',{name:/Medicamento sin registrar 500 mg.*Stock:/}).click();
 await history.getByLabel('N.º de factura del proveedor',{exact:true}).fill('AUDIT-OC-001');
 await history.getByLabel('Fecha de factura',{exact:true}).fill('2026-12-08');
 await history.getByRole('button',{name:'Guardar',exact:true}).click();
 await expect(history.getByRole('button',{name:'Guardar',exact:true})).toBeDisabled();
 expect(fixture.purchases).toHaveLength(0);expect(fixture.payables).toHaveLength(0);
 await history.getByRole('button',{name:'Recibir mercancía',exact:true}).click();
 await history.getByLabel('qty '+product.name,{exact:true}).fill('0');
 await history.getByLabel('qty Medicamento sin registrar 500 mg',{exact:true}).fill('1');
 await history.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
 await expect.poll(()=>fixture.purchaseLogistics[0].status).toBe('Recepción parcial');
 expect(fixture.purchases).toHaveLength(1);
 expect(fixture.products.find(p=>p.name==='Medicamento sin registrar 500 mg').stock).toBe(1);
 expect(fixture.products.find(p=>p.id===1).stock).toBe(5);
 await openRecord();
 await history.getByRole('button',{name:'Recibir mercancía',exact:true}).click();
 await history.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
 await expect.poll(()=>fixture.purchaseLogistics[0].status).toBe('Recibida');
 expect(fixture.purchases).toHaveLength(1);
 expect(fixture.products.find(p=>p.name==='Medicamento sin registrar 500 mg').stock).toBe(2);
 expect(fixture.products.find(p=>p.id===1).stock).toBe(6);
 await openRecord();await expect(history.getByRole('button',{name:'Recibir mercancía',exact:true})).toBeDisabled();
});

for(const dark of [false,true]){
 test('integrated procurement visual '+(dark?'dark':'light'),async({page},testInfo)=>{
  test.setTimeout(90000);
  const supplier={id:71,name:'Distribuidora farmacéutica de auditoría con nombre extenso',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
  const line={id:'line-visual',productId:product.id,name:product.name,strength:'500 mg',presentation:'Caja de 30 tabletas',laboratory:'Laboratorio de auditoría',quantity:24,unit:'Unidad',estimatedCost:10,notes:''};
  const offer={id:'offer-visual',supplierId:supplier.id,supplier:supplier.name,date:'2026-12-08',notes:'',lines:[{lineId:line.id,quoted:true,unitCost:9,availableQty:24}]};
  const ref='OC-20261208-ABCDEF123456',requestRef='SC-20261208-FEDCBA654321';
  const base={id:'visual-order',supplier:supplier.name,createdAt:'2026-12-08T14:00:00Z',expectedDate:'2026-12-10',carrier:'',trackingNumber:'',status:'Confirmada',items:[{...product,purchaseLineId:line.id,qty:24,unitCost:9,purchaseUnit:'Unidad',baseUnitsPerPurchase:1}],paymentMethod:'Efectivo',dueDate:'',invoiceNumber:'',invoiceDate:'',notes:'Entrega de prueba',total:216,paymentTerms:'Contado - Efectivo',incident:'',procurement:{kind:'orden',requestNumber:'SC-20261208-ABCDEF123456',orderNumber:ref,selectedOfferId:offer.id,lines:[line],offers:[offer]}};
  const request={...base,id:'visual-request',supplier:'',status:'Solicitada',items:[],total:0,procurement:{kind:'solicitud',requestNumber:requestRef,lines:[line],offers:[]}};
  const backend=await setup(page,{fixture:{...empty,products:[{...product}],suppliers:[supplier],purchaseLogistics:[base,request]}});backend.release();
  await page.setViewportSize({width:1440,height:900});await page.goto('/');
  await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  if(dark){await page.getByRole('switch').click();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');}
  await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
  await page.getByRole('combobox',{name:'Tipo de documento'}).selectOption('orden');
  const notes=page.getByPlaceholder('Observaciones opcionales...');
  await notes.fill('Borrador conservado');
  const history=page.getByRole('dialog',{name:'Historial de órdenes de compra',exact:true});
  const verifyLayout=async(dialog,slug)=>{
   await expect(dialog).toBeVisible();
   const metrics=await dialog.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const outside=[...el.querySelectorAll('.procurement-toolbar,.procurement-shortcuts,.procurement-data-card,.procurement-section,.table-wrap,.procurement-offer,.procurement-summary')].filter(n=>{const b=n.getBoundingClientRect();return b.width>0&&(b.left<r.left-2||b.right>r.right+2);}).map(n=>n.className);
    return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,outside,width:document.documentElement.scrollWidth,viewport:innerWidth,height:innerHeight};
   });
   expect(metrics.left,slug).toBeGreaterThanOrEqual(-1);expect(metrics.right,slug).toBeLessThanOrEqual(metrics.viewport+1);
   expect(metrics.top,slug).toBeGreaterThanOrEqual(-1);expect(metrics.bottom,slug).toBeLessThanOrEqual(metrics.height+1);
   expect(metrics.outside,slug).toEqual([]);expect(metrics.width).toBeLessThanOrEqual(metrics.viewport+4);
   await visualCapture(page,testInfo,slug,{emit:!dark});
  };
  const theme=dark?'dark':'light';
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:width===1440?900:844});
   const size=width===1440?'desktop':'mobile';
   await page.getByRole('button',{name:'Historial de órdenes',exact:true}).click();
   await expect(history.locator('.procurement-list-table tbody tr')).toHaveCount(2);
   await history.getByLabel('Filtrar órdenes por estado').selectOption('Confirmada');
   await expect(history.locator('.procurement-list-table tbody tr')).toHaveCount(1);
   await history.getByLabel('Filtrar órdenes por estado').selectOption('');
   await expect(history.locator('.procurement-list-table tbody tr')).toHaveCount(2);
   await verifyLayout(history,'integrated-procurement-'+theme+'-'+size+'-list');
   await history.getByRole('button',{name:'Ver '+ref,exact:true}).click();
   await expect(history.getByRole('heading',{name:'Orden de compra',exact:true})).toBeVisible();
   await expect(history.getByRole('button',{name:'Recibir mercancía',exact:true})).toBeDisabled();
   await verifyLayout(history,'integrated-procurement-'+theme+'-'+size+'-order');
   await history.getByRole('button',{name:'Historial de órdenes',exact:true}).click();
   await history.getByRole('button',{name:'Ver '+requestRef,exact:true}).click();
   await history.getByRole('button',{name:'Ofertas de proveedores',exact:true}).click();
   const offers=page.getByRole('dialog',{name:'Ofertas de proveedores',exact:true});
   await verifyLayout(offers,'integrated-procurement-'+theme+'-'+size+'-offers');
   if(width===1440){
    const geometry=await offers.locator('.procurement-supplier-row').evaluate(el=>{const s=el.querySelector('select').getBoundingClientRect(),b=el.querySelector('button').getBoundingClientRect();return {sh:s.height,bh:b.height,sb:s.bottom,bb:b.bottom};});
    expect(geometry.sh).toBeGreaterThanOrEqual(34);expect(Math.abs(geometry.sh-geometry.bh)).toBeLessThanOrEqual(1);expect(Math.abs(geometry.sb-geometry.bb)).toBeLessThanOrEqual(1);
   }
   await offers.getByRole('button',{name:'Cerrar',exact:true}).click();
   await history.getByRole('button',{name:'Cerrar historial de órdenes'}).click();
   await expect(notes).toHaveValue('Borrador conservado');
  }
  await page.getByPlaceholder('Buscar producto para agregar...').fill('Producto no registrado de auditoría');
  await page.getByRole('button',{name:'Agregar producto no registrado',exact:true}).click();
  const manual=page.getByRole('dialog',{name:'Producto no registrado',exact:true});
  await verifyLayout(manual,'integrated-procurement-'+theme+'-mobile-manual');
  await manual.getByRole('button',{name:'Cancelar',exact:true}).click();
  expect(backend.commits()).toBe(0);
 });
}

test('sidebar prioritizes daily operations in the requested order on desktop and mobile',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const labels=async()=>page.locator('.sidebar > .nav, .sidebar > .nav-group > .nav-parent').evaluateAll(nodes=>nodes.map(node=>node.classList.contains('nav-parent')?node.querySelector('span').textContent.trim():node.textContent.trim()));
 const expected=['Dashboard','Notificaciones','POS Venta','Facturación','Inventario','Clientes','Compras'];
 const desktop=await labels();
 expect(desktop.slice(0,7)).toEqual(expected);
 expect(desktop.slice(7,11)).toEqual(['Inteligencia 360','Auditoría de operaciones','Farmi Móvil','Tienda en línea']);
 expect(new Set(desktop).size).toBe(desktop.length);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Abrir menú',exact:true}).click();
 const purchaseMenu=page.locator('.sidebar > .nav-group > button[aria-controls="purchases-subnav"]');
 expect(await labels()).toEqual(desktop);
 if(await purchaseMenu.getAttribute('aria-expanded')!=='true')await purchaseMenu.click();
 const subnav=page.locator('#purchases-subnav');
 await expect(subnav.getByRole('button',{name:'Órdenes de compra',exact:true})).toHaveCount(0);
 for(const label of ['Nueva compra','Lista de compras','Registros de proveedores'])await expect(subnav.getByRole('button',{name:label,exact:true})).toBeVisible();
 await subnav.getByRole('button',{name:'Nueva compra',exact:true}).click();
 await expect(page.locator('#purchase-order')).toBeVisible();
 await expect(page.getByRole('button',{name:'Cotizar carrito',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Recibir compra',exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('POS omits AI assistants while standard billing and general assistant remain accessible',async({page})=>{
 const backend=await setup(page);backend.release();
 await openPos(page);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await expect(page.locator('.pharmacy-ai-card,.farmi-floating-assistant')).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'Buscar o escanear código de producto'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Abrir devoluciones',exact:true})).toBeVisible();
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 await expect(page.locator('.farmi-floating-assistant')).toBeVisible();
 await expect(page.locator('button[aria-controls="ai-subnav"]')).toBeVisible();
 await page.getByRole('button',{name:/^Asistente IA Consultar al asistente farmacéutico/}).click();
 const assistant=page.getByRole('dialog',{name:'Asistente IA',exact:true});
 await expect(assistant.locator('.pharmacy-ai-card')).toBeVisible();
 await assistant.getByRole('button',{name:'Cerrar asistente IA'}).click();
 await expect(assistant).toHaveCount(0);
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 await expect(page.locator('.pharmacy-ai-card,.farmi-floating-assistant')).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('shared desktop dialog dragging preserves dimensions, controls, screen bounds and resets on reopen',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 async function dragTitle(modal,heading,dx,dy){
  await expect(modal).toBeVisible();const before=await modal.boundingBox(),handle=await heading.boundingBox();
  expect(before).not.toBeNull();expect(handle).not.toBeNull();
  const x=handle.x+Math.min(handle.width/2,80),y=handle.y+handle.height/2;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:10});await page.mouse.up();
  const after=await modal.boundingBox();expect(after.width).toBeCloseTo(before.width,0);expect(after.height).toBeCloseTo(before.height,0);
  expect(after.left??after.x).toBeGreaterThanOrEqual(-1);expect(after.x+after.width).toBeLessThanOrEqual(1441);
  expect(after.y).toBeGreaterThanOrEqual(-1);expect(after.y+after.height).toBeLessThanOrEqual(901);
  return {before,after};
 }
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 const openHistory=page.getByRole('button',{name:/Historial de documentos/});
 await openHistory.click();const history=page.locator('.invoice-history-modal');
 const title=history.getByRole('heading',{name:'Historial de documentos',exact:true});
 const moved=await dragTitle(history,title,80,40);
 expect(moved.after.x-moved.before.x).toBeCloseTo(80,0);expect(moved.after.y-moved.before.y).toBeCloseTo(40,0);
 await history.getByPlaceholder('Buscar por número, cliente o producto').fill('prueba de arrastre');
 await expect(history.getByPlaceholder('Buscar por número, cliente o producto')).toHaveValue('prueba de arrastre');
 const clamped=await dragTitle(history,title,-1000,-1000);
 expect(clamped.after.x).toBeGreaterThanOrEqual(0);expect(clamped.after.y).toBeGreaterThanOrEqual(0);
 await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();await expect(history).toHaveCount(0);
 await openHistory.click();const reopened=await history.boundingBox();
 expect(reopened.x).toBeCloseTo(moved.before.x,0);
 await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const shortcut=page.getByRole('button',{name:'Compras inteligentes',exact:true});await shortcut.click();
 const planner=page.getByRole('dialog',{name:'Compras inteligentes',exact:true});
 const plannerTitle=planner.getByRole('heading',{name:'Compras inteligentes',exact:true});
 const native=await dragTitle(planner,plannerTitle,50,25);expect(native.after.x-native.before.x).toBeCloseTo(50,0);
 await planner.getByRole('button',{name:'Cerrar compras inteligentes',exact:true}).click();await expect(planner).toBeHidden();
 await shortcut.click();await expect(planner).toBeVisible();
 expect((await planner.boundingBox()).x).toBeCloseTo(native.before.x,0);
 await page.keyboard.press('Escape');await expect(planner).toBeHidden();expect(backend.commits()).toBe(0);
});

test('POS history stays stable during slow reads and safely revalidates cached rows on reopen',async({page})=>{
 const sales=Array.from({length:30},(_,i)=>({id:i+1,date:new Date().toISOString(),type:'minorista',invoiceNumber:'LOAD-'+String(i+1).padStart(3,'0'),customer:'Cliente prueba',payment:'Efectivo',total:20,cost:10,profit:10,items:[]}));
 const backend=await setup(page,{fixture:{...empty,sales},posHistoryDelay:1200});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const opener=page.getByRole('button',{name:/Historial de documentos/});await opener.click();
 const modal=page.getByRole('dialog',{name:'Historial de documentos'});
 await modal.getByLabel('Tipo de documento').selectOption('pos');
 await expect(modal).toHaveAttribute('aria-busy','true');await expect(modal.getByText('Consultando documentos…')).toBeVisible();
 const initial=await modal.boundingBox();
 for(const position of ['superior','inferior'])await expect(modal.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('1–25 de 30',{exact:true})).toBeVisible();
 const loaded=await modal.boundingBox();
 expect(loaded.height).toBeCloseTo(initial.height,0);expect(loaded.y).toBeCloseTo(initial.y,0);
 await modal.getByRole('button',{name:'Cerrar historial',exact:true}).click();
 await opener.click();await modal.getByLabel('Tipo de documento').selectOption('pos');await expect(modal).toHaveAttribute('aria-busy','true');
 await expect(modal.locator('tbody tr')).toHaveCount(25);
 await expect(modal.getByRole('button',{name:'Ver detalle',exact:true}).first()).toBeDisabled();
 for(const position of ['superior','inferior'])await expect(modal.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('1–25 de 30',{exact:true})).toBeVisible();
 await expect(modal.getByRole('button',{name:'Ver detalle',exact:true}).first()).toBeEnabled();
 expect(backend.historyReads.length).toBe(2);
 await modal.getByRole('navigation',{name:'Paginación inferior',exact:true}).getByRole('button',{name:'Siguiente',exact:true}).click();
 for(const position of ['superior','inferior'])await expect(modal.getByRole('navigation',{name:'Paginación '+position,exact:true}).getByText('26–30 de 30',{exact:true})).toBeVisible();
 expect((await modal.boundingBox()).height).toBeCloseTo(initial.height,0);
 expect(backend.commits()).toBe(0);
});

test('notification preview groups alerts by priority with category icons and retains reading actions',async({page})=>{
 const products=[
  {...product,id:101,code:'NOT-CRIT',name:'Vencido de prueba',stock:5,expiry:'2000-01-01'},
  {...product,id:102,code:'NOT-HIGH',name:'Agotado de prueba',stock:0,minStock:1},
  {...product,id:103,code:'NOT-MED',name:'Existencia de prueba',stock:1,minStock:2}
 ];
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const bell=page.locator('.farmi-notifications-trigger'),preview=page.getByRole('dialog',{name:'Notificaciones',exact:true});
 await bell.click();
 const groups=preview.locator('.notification-preview-group');
 await expect(groups).toHaveCount(3);
 await expect(groups.nth(0)).toContainText('Críticas');
 await expect(groups.nth(0)).toContainText('Vencido de prueba');
 await expect(groups.nth(1)).toContainText('Prioridad alta');
 await expect(groups.nth(1)).toContainText('Agotado de prueba');
 await expect(groups.nth(2)).toContainText('Otras alertas');
 await expect(groups.nth(2)).toContainText('Existencia de prueba');
 await expect(groups.nth(0).locator('svg.lucide-triangle-alert')).toHaveCount(1);
 await expect(groups.nth(1).locator('svg.lucide-package')).toHaveCount(1);
 for(const [width,height] of [[1440,900],[390,844],[320,568]]){
  await page.setViewportSize({width,height});
  await expect.poll(async()=>{const box=await preview.boundingBox();return Boolean(box&&box.x>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1);}).toBe(true);
  expect(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 }
 await preview.getByRole('button',{name:'Marcar leídas',exact:true}).click();
 await expect(preview.locator('.notification-unread-dot')).toHaveCount(0);
 await expect(groups).toHaveCount(3);
 await page.keyboard.press('Escape');await expect(preview).toHaveCount(0);await expect(bell).toBeFocused();
 await bell.click();await preview.getByRole('button',{name:/Ver todas/}).click();
 await expect(page.locator('.farmi-notification-center')).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('notification preview icons remain uniform despite long descriptions and unread state',async({page})=>{
 const products=Array.from({length:6},(_,i)=>({...product,id:i+100,code:'NOTIFY-'+i,stock:0,minStock:1,name:i%2?'Medicamento de auditoría con descripción extensa y presentación de treinta tabletas para comprobar que el texto no reduzca el icono':'Producto '+i}));
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const trigger=page.locator('.farmi-notifications-trigger');
 await trigger.click();
 const preview=page.getByRole('dialog',{name:'Notificaciones',exact:true});
 const items=preview.locator('.farmi-notification-item');
 await expect(items).toHaveCount(6);
 const check=async()=>{
  for(const item of await items.all()){
   const icon=item.locator('.notification-item-icon>svg');
   await expect(icon).toHaveCSS('width','16px');await expect(icon).toHaveCSS('height','16px');
   const geometry=await item.evaluate(el=>{const a=el.querySelector('.notification-item-icon').getBoundingClientRect(),b=el.querySelector('.notification-item-copy').getBoundingClientRect(),s=el.querySelector('svg').getBoundingClientRect();return {width:s.width,height:s.height,slot:a.width,gap:b.left-a.right,top:b.top-a.top};});
   expect(geometry.width).toBeCloseTo(16,0);expect(geometry.height).toBeCloseTo(16,0);expect(geometry.slot).toBeCloseTo(30,0);expect(geometry.gap).toBeGreaterThanOrEqual(7);expect(Math.abs(geometry.top)).toBeLessThanOrEqual(1);
  }
 };
 await check();
 await page.setViewportSize({width:390,height:844});await check();
 await preview.getByRole('button',{name:'Marcar leídas',exact:true}).click();
 await expect(preview.locator('.notification-unread-dot')).toHaveCount(0);await check();
 await page.setViewportSize({width:1280,height:800});
 await preview.getByRole('button',{name:/Ver todas/}).click();
 await expect(page.locator('.farmi-notification-center')).toBeVisible();
 await expect(page.locator('.farmi-notification-center').getByText("Alertas activas según los datos y permisos de esta sesión. El estado de lectura se guarda en este navegador por usuario. Marcar como leída no resuelve la causa de la alerta.",{exact:true})).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('inventory pagination uses the document scroll and retains horizontal table scrolling',async({page})=>{
 const products=Array.from({length:51},(_,i)=>({...product,id:i+1,code:'STABLE-'+String(i+1).padStart(3,'0'),name:i<25?'Producto '+(i+1):'Producto con descripción larga, concentración y presentación para verificar altura de fila '+(i+1)}));
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 const list=page.locator('.inventory-products-scroll'),pager=page.locator('.inventory-products-card > .inventory-movement-pagination[data-pagination-position="bottom"]');
 const next=pager.getByRole('button',{name:'Siguiente',exact:true}),prev=pager.getByRole('button',{name:'Anterior',exact:true});
 const rows=list.locator('tbody tr');
 const read=()=>list.evaluate(el=>({height:el.clientHeight,scrollHeight:el.scrollHeight,width:el.clientWidth,scrollWidth:el.scrollWidth,y:el.scrollTop,documentHeight:document.documentElement.scrollHeight,viewport:innerHeight,pageWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth}));
 const check=async(count)=>{
  await expect(rows).toHaveCount(count);
  await expect(list).toHaveCSS('overflow-y','hidden');
  await expect(list).toHaveCSS('overflow-x','auto');
  await list.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const m=await read();
  expect(m.scrollHeight-m.height).toBeLessThanOrEqual(1);
  expect(m.y).toBe(0);
  expect(m.pageWidth).toBeLessThanOrEqual(m.viewportWidth+4);
  return m;
 };
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:800});
  const first=await check(25);
  expect(first.documentHeight).toBeGreaterThan(first.viewport);
  if(width===390){
   expect(first.scrollWidth).toBeGreaterThan(first.width);
   await list.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
   expect(await list.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
  }
  await next.click();await expect(pager).toContainText('Página 2 de 3');await check(25);
  await next.click();await expect(pager).toContainText('Página 3 de 3');
  const last=await check(1);expect(last.height).toBeGreaterThanOrEqual(first.height-1);
  await prev.click();await check(25);await prev.click();await expect(pager).toContainText('Página 1 de 3');await check(25);
 }
 expect(backend.commits()).toBe(0);
});

test('Intelligence 360 shows one compact section at a time and preserves commission parameters',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inteligencia 360',null,'Inteligencia 360',false);
 const nav=page.getByRole('navigation',{name:'Secciones de Inteligencia 360'});
 const overview=page.getByRole('region',{name:'Resumen de Inteligencia 360'});
 await expect(overview).toBeVisible();await expect(nav.getByRole('button',{name:'Resumen',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.getByRole('heading',{name:'Comisiones y metas por vendedor',exact:true})).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'Buscar registro'})).toHaveCount(0);
 await overview.getByRole('button',{name:/productos sin venta neta/}).click();
 await expect(nav.getByRole('button',{name:'Rotación',exact:true})).toHaveAttribute('aria-pressed','true');
 for(const name of ['Rentabilidad','Rotación','Vencimientos','Márgenes','Clientes inactivos']){
  const tab=nav.getByRole('button',{name,exact:true});await tab.click();await expect(tab).toHaveAttribute('aria-pressed','true');await expect(overview).toHaveCount(0);
  const detail=page.locator('.farmi-module-panel:not([data-workspace-inactive="true"]) .intelligence360-detail');
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading',{name:name==='Márgenes'?'Márgenes de precios':name,exact:true})).toBeVisible();
  await expect(detail).toHaveAttribute('aria-labelledby','intelligence360-detail-title');
  await expect(page.getByRole('textbox',{name:'Buscar registro'})).toBeVisible();
  await expect(nav.locator('button[aria-pressed="true"]')).toHaveCount(1);
 }
 await nav.getByRole('button',{name:'Comisiones',exact:true}).click();
 await page.getByLabel('Comisión (%)').fill('5');
 await nav.getByRole('button',{name:'Resumen',exact:true}).click();
 await expect(overview).toBeVisible();await expect(page.getByLabel('Comisión (%)')).toBeHidden();
 await nav.getByRole('button',{name:'Comisiones',exact:true}).click();
 await expect(page.getByLabel('Comisión (%)')).toHaveValue('5');
 await page.setViewportSize({width:390,height:844});
 await nav.getByRole('button',{name:'Resumen',exact:true}).click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 await expect(nav.getByRole('button',{name:'Clientes inactivos',exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('enterprise management retains its original seven-card layout inside Intelligence 360',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await expect(page.locator('.company-dashboard')).toHaveCount(0);
 await visualNavigate(page,'Inteligencia 360',null,'Inteligencia 360',false);
 const nav=page.getByRole('navigation',{name:'Secciones de Inteligencia 360'});
 await nav.getByRole('button',{name:'Gestión empresarial',exact:true}).click();
 const company=page.locator('.company-dashboard');
 await expect(company).toBeVisible();
 await expect(company.locator('.company-management-nav')).toHaveCount(0);
 const cards=company.locator('.company-dashboard-grid > .card');
 await expect(cards).toHaveCount(7);
 for(const card of await cards.all())await expect(card).toBeVisible();
 await nav.getByRole('button',{name:'Resumen',exact:true}).click();await expect(company).toBeHidden();
 await nav.getByRole('button',{name:'Gestión empresarial',exact:true}).click();await expect(cards).toHaveCount(7);
 expect(backend.commits()).toBe(0);
});

test('dashboard goal configuration drafts both amounts and commits only on explicit save',async({page})=>{
 const backend=await setup(page,{fixture:{...empty},persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const form=page.locator('.goal-settings');
 const goal=form.locator('#dashboard-monthly-goal'),expenses=form.locator('#dashboard-fixed-expenses');
 const save=form.getByRole('button',{name:'Guardar cambios',exact:true});
 await expect(goal).toHaveValue('100000');await expect(expenses).toHaveValue('25000');await expect(save).toBeDisabled();
 await goal.fill('');await goal.pressSequentially('150000',{delay:120});
 await expenses.fill('39000');await page.waitForTimeout(1100);
 expect(backend.commits()).toBe(0);
 await expect(goal).toHaveValue('150000');await expect(expenses).toHaveValue('39000');
 await form.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(goal).toHaveValue('100000');await expect(expenses).toHaveValue('25000');
 expect(backend.commits()).toBe(0);
 await goal.fill('150000');await expenses.fill('39000');await save.click();
 await expect.poll(()=>backend.commits()).toBe(1);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 expect(backend.patches[0]).toMatchObject({monthlyGoal:150000,fixedExpenses:39000});
 await expect(save).toBeDisabled();
 await page.reload();await expect(goal).toHaveValue('150000');await expect(expenses).toHaveValue('39000');
});

test('seller creation displays validation and keeps successful Auth result when list refresh fails',async({page})=>{
 const backend=await setup(page);backend.release();
 let creates=0,lists=0;
 const seller={id:'11111111-2222-4333-8444-555555555555',email:'vendedor-prueba@users.farmi.invalid',username:'vendedor-prueba',name:'Vendedor prueba',role:'Ventas',permissions:['ventas'],active:true,createdAt:'2026-12-01',lastSignInAt:null,emailConfirmed:true,isAdmin:false};
 await page.route('**/api/admin-users',async route=>{
  const body=route.request().postDataJSON();
  if(body.action==='status')return route.fulfill({json:{isAdmin:true}});
  if(body.action==='list'){lists++;return lists===1?route.fulfill({json:{users:[]}}):route.fulfill({status:503,json:{error:'Lista temporalmente no disponible'}});}
  if(body.action==='create-username'){creates++;expect(body.role).toBe('Ventas');expect(body.username).toBe(seller.username);return route.fulfill({status:201,json:{user:seller}});}
  return route.fulfill({status:400,json:{error:'Unexpected operation'}});
 });
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('button',{name:'Usuarios y permisos',exact:true}).click();
 const create=page.locator('.settings-editor').filter({has:page.getByRole('heading',{name:'Crear cuenta de acceso'})});
 await create.getByRole('button',{name:'Crear vendedor',exact:true}).click();await expect(create.getByRole('alert')).toBeVisible();expect(creates).toBe(0);
 await create.getByPlaceholder('Nombre del vendedor').fill(seller.name);await create.getByPlaceholder('Ej. vendedor01').fill(seller.username);await create.getByPlaceholder('Mínimo 12 caracteres').fill('Test-only-Secret-123!');
 await create.getByRole('button',{name:'Crear vendedor',exact:true}).click();
 await expect(page.locator('.farmi-toast--success').getByRole('status').filter({hasText:'Vendedor creado correctamente'})).toBeVisible();
 await expect(create.getByRole('alert')).toContainText('No se pudo actualizar la lista completa');
 await expect(page.getByText('Usuario de acceso: '+seller.username,{exact:true})).toBeVisible();expect(creates).toBe(1);
});

test('Farmi Mobile header and filters align at desktop and mobile widths',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Farmi Móvil',null,'Farmi Móvil',false);
 const mobile=page.locator('.farmi-mobile-page');
 await expect(mobile.getByRole('combobox',{name:'Cliente',exact:true})).toBeVisible();
 await expect(mobile.getByLabel('RTN del cliente',{exact:true})).toBeVisible();
 await expect(mobile.getByLabel('Lista de precios',{exact:true})).toBeVisible();
 const geometry=()=>mobile.evaluate(el=>{const box=s=>el.querySelector(s).getBoundingClientRect().toJSON();return {header:box('.mobile-page-heading h2'),orders:box('.mobile-page-heading button'),customer:box('.mobile-customer .customer-search-control'),client:box('#mobile-customer-rtn'),price:box('#mobile-price-list'),search:box('.mobile-search .search'),category:box('#mobile-category')};});
 // DOMRect properties need explicit serialization.
 const desktop=await geometry();
 expect(Math.abs(desktop.customer.top-desktop.client.top)).toBeLessThan(2);
 expect(Math.abs(desktop.client.top-desktop.price.top)).toBeLessThan(2);
 expect(desktop.category.top).toBeGreaterThanOrEqual(desktop.search.bottom);
 expect(Math.abs(desktop.search.height-desktop.category.height)).toBeLessThan(2);
 expect(desktop.orders.left).toBeGreaterThan(desktop.header.left);
 await page.setViewportSize({width:390,height:844});
 const phone=await geometry();
 expect(phone.client.top).toBeGreaterThanOrEqual(phone.customer.bottom);
 expect(phone.price.top).toBeGreaterThanOrEqual(phone.client.bottom);
 expect(phone.category.top).toBeGreaterThanOrEqual(phone.search.bottom);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 await mobile.getByRole('button',{name:'Pedido (0)',exact:true}).click();
 await expect(mobile.getByRole('heading',{name:'Detalle del pedido'})).toBeVisible();
 await mobile.getByRole('button',{name:'Catálogo',exact:true}).click();
 await expect(mobile.getByLabel('Buscar producto',{exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('Farmi Mobile explains blocked preparation, aligns cart and enables valid customer order',async({page})=>{
 const customer={id:90,name:'Cliente móvil de prueba',rtn:'08011990000000',phone:'',creditLimit:0,active:true,notes:'',priceList:'Precio de venta mayoreo'};
 const backend=await setup(page,{fixture:{...empty,customers:[customer]}});backend.release();
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Farmi Móvil',null,'Farmi Móvil',false);
 const mobile=page.locator('.farmi-mobile-page');
 await mobile.locator('.mobile-product').first().getByRole('button',{name:/Agregar/}).first().click();
 await mobile.getByRole('button',{name:'Pedido (1)',exact:true}).click();
 const prepare=mobile.getByRole('button',{name:'Preparar pedido',exact:true});
 await expect(prepare).toBeDisabled();
 await expect(mobile.locator('#mobile-prepare-reason')).toHaveText('Selecciona un cliente activo para preparar el pedido.');
 const line=mobile.locator('.mobile-cart-line').first();
 await expect(line.locator('.mobile-cart-product strong')).toHaveCSS('text-align','left');
 await expect(line.locator('.mobile-cart-product small')).toHaveCSS('text-align','left');
 await expect(line.locator('.mobile-line-total')).toHaveCSS('text-align','right');
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 const lookup=mobile.getByRole('combobox',{name:'Cliente',exact:true});
 await lookup.fill('08011990000000');
 await mobile.getByRole('option',{name:/Cliente móvil de prueba/}).click();
 await expect(lookup).toHaveValue(customer.name);
 await expect(mobile.getByLabel('RTN del cliente',{exact:true})).toHaveValue(customer.rtn);
 await expect(prepare).toBeEnabled();
 await lookup.fill('sin coincidencia');
 await expect(mobile.getByLabel('RTN del cliente',{exact:true})).toHaveValue('');
 await expect(prepare).toBeDisabled();
 await lookup.fill('Cliente móvil');
 await mobile.getByRole('option',{name:/Cliente móvil de prueba/}).click();
 await expect(prepare).toBeEnabled();
 await expect(mobile.locator('#mobile-prepare-reason')).toHaveCount(0);
 await prepare.click();
 await expect(page.locator('.topbar')).toContainText('Pedidos');
 expect(backend.commits()).toBe(0);
});

test('Summary indicators share Customers card styling across primary modules',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const cases=[
  ['Clientes','Registros de clientes','Clientes','.directory-metrics>.alert-card'],
  ['Compras','Registros de proveedores','Proveedores','.directory-metrics>.alert-card'],
  ['Dashboard',null,'Panel de control','.dashboard-kpis>.metric'],
  ['Finanzas','Resumen financiero','Resumen financiero','.grid.metrics>.metric'],
  ['Facturación','Redes sociales','Redes sociales / Ventas','.social-metrics>.metric'],
  ['Contabilidad',null,'Contabilidad','.accounting-metrics>article'],
  ['Recursos Humanos',null,'Recursos Humanos','.hr-metrics>.hr-metric'],
  ['Inteligencia 360',null,'Inteligencia 360','.intelligence360-summary-metrics>.metric'],
  ['Notificaciones',null,'Notificaciones','.farmi-shared-metrics>.metric'],
 ];
 for(const [parent,child,title,selector] of cases){
  await visualNavigate(page,parent,child,title,false);
  const card=page.locator('.farmi-page .farmi-module-panel:not([data-workspace-inactive="true"]) '+selector).filter({visible:true}).first();
  await expect(card).toBeVisible();
  // The approved Dashboard intentionally has a larger editorial hierarchy.
  // Ordinary operational summaries retain the previous strict compact contract.
  if(parent==='Dashboard'){
   await expect(card).toHaveCSS('min-height','112px');
   await expect(card).toHaveCSS('padding-top','14px');
   const figureSize=await card.locator('strong').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
   expect(figureSize).toBeCloseTo(21.12,1);
   const hierarchy=await card.evaluate(el=>({label:el.querySelector('.metric-top span').getBoundingClientRect().bottom,figure:el.querySelector('strong').getBoundingClientRect().top}));
   expect(hierarchy.figure).toBeGreaterThanOrEqual(hierarchy.label);
  }else{
   await expect(card).toHaveCSS('min-height','64px');
   await expect(card).toHaveCSS('padding-top','10px');
   await expect(card.locator('strong').first()).toHaveCSS('font-size','14px');
  }
  await expect(card.locator('strong').first()).toHaveCSS('text-align','left');
  const metrics=await card.evaluate(el=>({width:el.getBoundingClientRect().width,scrollWidth:el.scrollWidth,height:el.getBoundingClientRect().height}));
  expect(metrics.height).toBeGreaterThanOrEqual(64);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.width+2);
 }
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 await page.setViewportSize({width:390,height:844});
 const card=page.locator('.farmi-page .directory-metrics>.alert-card:visible').first();
 await expect(card).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 expect(backend.commits()).toBe(0);
});

test('Dashboard goals have distinct semantic indicator icons',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const labels=['Meta mensual','Meta diaria','Punto de equilibrio','Equilibrio diario'];
 const shapes=[];
 for(const label of labels){
  const card=page.locator('.dashboard-goals .metric').filter({has:page.getByText(label,{exact:true})});
  const icon=card.locator('svg.summary-indicator-icon');await expect(icon).toBeVisible();
  shapes.push(await icon.evaluate(el=>el.innerHTML));
  await expect(icon).toHaveAttribute('aria-hidden','true');
 }
 expect(new Set(shapes).size).toBe(4);
 expect(backend.commits()).toBe(0);
});

test('Customers and CRM share one entry and open the same client commercial profile',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 await expect(page.locator('.sidebar').getByRole('button',{name:'CRM comercial',exact:true})).toHaveCount(0);
 const directory=page.locator('.customers-page:visible');
 await expect(directory.getByRole('combobox',{name:'Segmento comercial',exact:true})).toBeVisible();
 const customer=visualFixture.customers[0];
 await page.getByRole('button',{name:'Ver información de '+customer.name+'. Doble clic para editar.',exact:true}).click();
 const profile=page.getByRole('dialog',{name:'Información de '+customer.name});
 await profile.getByRole('button',{name:'Seguimiento comercial',exact:true}).click();
 await expect(page.locator('.topbar h1')).toHaveText('Registros de clientes');
 await expect(profile).toHaveCount(0);
 const detail=page.locator('.crm-detail-modal');await expect(detail).toBeVisible();
 await expect(detail.getByRole('heading',{name:customer.name,exact:true})).toBeVisible();
 await detail.getByRole('button',{name:'Cerrar',exact:true}).click();
 await expect(directory).toBeVisible();
 await expect(directory.getByRole('button',{name:'Seguimiento de '+customer.name,exact:true})).toBeVisible();
 await expect(page.locator('.commercial-crm')).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('Integrated customer CRM uses segment filter and resets it with shared controls',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Clientes','CRM comercial','CRM comercial',false);
 const crm=page.locator('.customers-page:visible');
 await expect(crm.locator('.crm-metrics,.crm-metric')).toHaveCount(0);
 const segment=crm.getByRole('combobox',{name:'Segmento comercial',exact:true});
 await expect(segment).toBeVisible();
 await expect(segment.locator('option')).toHaveCount(6);
 const options=await segment.locator('option').evaluateAll(nodes=>nodes.map(el=>el.value));
 expect(options).toEqual(['all','wholesale','inactive','opportunity','due','new']);
 const name=visualFixture.customers[0].name;
 await expect(crm.getByText(name,{exact:true})).toBeVisible();
 await segment.selectOption('wholesale');
 await expect(crm.getByText(name,{exact:true})).toHaveCount(0);
 await crm.getByRole('button',{name:'Limpiar filtros',exact:true}).click();
 await expect(segment).toHaveValue('all');
 await expect(crm.getByText(name,{exact:true})).toBeVisible();
 await expect(crm.getByRole('button',{name:'Seguimiento de '+name,exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('Dashboard goal cards align with KPI columns and remove redundant heading',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const dashboard=page.locator('.dashboard-content');
 await expect(dashboard.getByRole('heading',{name:'Metas y punto de equilibrio',exact:true})).toHaveCount(0);
 await expect(dashboard.getByText('Inventario compartido · No son totales consolidados de la empresa.',{exact:true})).toHaveCount(0);
 await expect(dashboard.getByRole('heading',{name:'Resumen de esta cuenta',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Historial importado',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Ver historial de ventas',exact:true})).toHaveCount(0);
 await expect(dashboard.locator('.dashboard-goals .metric')).toHaveCount(4);
 const geometry=()=>dashboard.evaluate(el=>{
  const rects=s=>[...el.querySelectorAll(s)].map(n=>n.getBoundingClientRect().toJSON());
  return {kpis:rects('.dashboard-kpis>.metric'),goals:rects('.dashboard-goals .metric'),gap:parseFloat(getComputedStyle(el).rowGap),width:el.getBoundingClientRect().width,scrollWidth:el.scrollWidth};
 });
 const desktop=await geometry();
 expect(desktop.gap).toBe(10);
 for(let i=0;i<4;i++){expect(Math.abs(desktop.kpis[i].left-desktop.goals[i].left)).toBeLessThan(2);expect(Math.abs(desktop.kpis[i].width-desktop.goals[i].width)).toBeLessThan(2);}
 expect(desktop.goals[0].top-desktop.kpis[0].bottom).toBeGreaterThanOrEqual(8);
 await expect(dashboard.locator('.dashboard-progress h3')).toHaveCSS('text-align','left');
 await expect(dashboard.locator('.alert strong').first()).toHaveCSS('text-align','left');
 await page.setViewportSize({width:390,height:844});
 const phone=await geometry();expect(phone.scrollWidth).toBeLessThanOrEqual(phone.width+2);
 expect(phone.goals[1].top).toBeGreaterThan(phone.goals[0].top);
 expect(backend.commits()).toBe(0);
});

test('POS registers missing products in a compact modal',async({page})=>{
 const fixture={...empty,products:[{...product}],missingProductRequests:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await openPos(page);
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill('Producto solicitado de auditoría');
 const trigger=page.getByRole('button',{name:'Registrar producto solicitado',exact:true});
 await trigger.click();
 const modal=page.getByRole('dialog',{name:'Registrar producto solicitado',exact:true});
 await expect(modal).toBeVisible();
 expect(await modal.evaluate(el=>el.matches(':modal'))).toBe(true);
 await expect(modal.getByLabel('Nombre del producto *')).toHaveValue('Producto solicitado de auditoría');
 await page.keyboard.press('Escape');
 await expect(modal).toHaveCount(0);
 await expect(trigger).toBeFocused();
 await expect.poll(()=>fixture.missingProductRequests.length).toBe(0);
 await page.getByRole('button',{name:'Registrar producto no disponible',exact:true}).click();
 await expect(modal).toBeVisible();
 await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Registrar producto no disponible',exact:true})).toBeFocused();
 await page.setViewportSize({width:390,height:844});
 await trigger.click();
 await expect(modal).toBeVisible();
 const bounds=await modal.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(390);
 await modal.getByLabel('Cantidad solicitada').fill('2');
 await modal.getByRole('button',{name:'Guardar solicitud',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect(page.locator('.farmi-floating-toasts').getByRole('status').filter({hasText:'Cambios guardados'})).toBeVisible();
 await expect(page.locator('.pos-missing-success')).toHaveCount(0);
 await expect.poll(()=>fixture.missingProductRequests.length).toBe(1);
 expect(fixture.missingProductRequests[0]).toMatchObject({name:'Producto solicitado de auditoría',quantity:2,status:'Pendiente'});
 expect(fixture.products[0].stock).toBe(5);
});

test('Finance receivables opens complete customer ledger and aligned shared controls',async({page})=>{
 const fixture={...empty,receivables:[{id:101,saleId:201,customer:'Cliente de auditoría',total:225.4,paid:0,date:'2026-12-01',dueDate:'2026-12-05'}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await visualNavigate(page,'Finanzas','Cuentas por cobrar','Cuentas por cobrar',false);
 const module=page.locator('.farmi-receivables-page');await expect(module).toBeVisible();
 await expect(module.getByText('Saldo pendiente',{exact:true})).toBeVisible();
 await expect(module.getByRole('button',{name:'Descargar PDF',exact:true})).toBeEnabled();await expect(module.getByRole('button',{name:'Más formatos de descarga',exact:true})).toBeEnabled();
 const search=module.getByLabel('Cliente',{exact:true});await search.fill('cliente de auditoría');
 await module.getByRole('button',{name:/Cliente de auditoría/}).click();
 await expect(module.getByRole('heading',{name:'Facturas del cliente'})).toBeVisible();
 await expect(module.getByRole('button',{name:'Estado de cuenta'})).toBeVisible();
 await module.getByRole('button',{name:'Nuevo abono'}).click();
 const dialog=page.getByRole('dialog',{name:'Nuevo abono'});await expect(dialog).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Registrar e imprimir recibo'})).toBeDisabled();
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(dialog).toHaveCount(0);
 const dimensions=await module.locator('.receivables-search-control').evaluate(el=>({height:el.getBoundingClientRect().height,token:parseFloat(getComputedStyle(el).getPropertyValue('--farmi-control-height'))||36}));expect(dimensions.height).toBeGreaterThanOrEqual(dimensions.token-1);
 expect(backend.commits()).toBe(0);
});

test('Finance payables uses the shared receivables layout and supplier payment modal',async({page})=>{
 const fixture={...empty,payables:[{id:101,purchaseId:201,invoiceNumber:'F-201',supplier:'Proveedor de auditoría',total:225.4,paid:0,date:'2026-12-01',dueDate:'2026-12-05'}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await visualNavigate(page,'Finanzas','Cuentas por pagar','Cuentas por pagar',false);
 const module=page.locator('.farmi-payables-page');await expect(module).toBeVisible();
 await expect(module.getByText('Saldo pendiente',{exact:true})).toBeVisible();
 await expect(module.getByRole('button',{name:'Descargar PDF',exact:true})).toBeEnabled();await expect(module.getByRole('button',{name:'Más formatos de descarga',exact:true})).toBeEnabled();
 await module.getByLabel('Proveedor',{exact:true}).fill('proveedor de auditoria');
 await module.getByRole('button',{name:/Proveedor de auditoría/}).click();
 await expect(module.getByRole('heading',{name:'Facturas del proveedor'})).toBeVisible();
 await expect(module.getByRole('button',{name:'Estado de cuenta'})).toBeVisible();
 await module.getByRole('button',{name:'Nuevo pago'}).click();
 const dialog=page.getByRole('dialog',{name:'Nuevo pago'});await expect(dialog).toBeVisible();
 const register=dialog.getByRole('button',{name:'Registrar pago',exact:true});await expect(register).toBeDisabled();
 await dialog.getByLabel('Monto del pago').fill('226');await expect(register).toBeDisabled();
 await dialog.getByLabel('Monto del pago').fill('25');await expect(register).toBeEnabled();
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(dialog).toHaveCount(0);
 await module.getByRole('button',{name:/Historial de pagos/}).click();await expect(module.locator('#payables-payment-history')).toBeVisible();
 const dimensions=await module.locator('.receivables-search-control').evaluate(el=>({height:el.getBoundingClientRect().height,token:parseFloat(getComputedStyle(el).getPropertyValue('--farmi-control-height'))||36}));expect(dimensions.height).toBeGreaterThanOrEqual(dimensions.token-1);
 expect(backend.commits()).toBe(0);
});

test('Management analysis renders only the selected tool',async({page})=>{
 const backend=await setup(page,{fixture:empty});backend.release();await openPos(page);
 await visualNavigate(page,'Finanzas','Gestión y análisis','Gestión y análisis',false);
 const module=page.locator('.farmi-management-page'),nav=module.getByRole('navigation',{name:'Secciones de Gestión y análisis'});
 await expect(nav.getByRole('button')).toHaveCount(6);
 const content=module.locator('#management-section-content');
 await expect(content.locator(':scope > section')).toHaveCount(1);
 await expect(content.getByRole('heading',{name:'Reportes gerenciales',exact:true})).toBeVisible();
 for(const [label,heading] of [['Rentabilidad','Rentabilidad por producto'],['Compras inteligentes','Compras inteligentes'],['Riesgos financieros','Control de riesgos financieros'],['Punto de equilibrio','Punto de equilibrio dinámico'],['Clientes / CRM','Clientes / CRM'],['Reportes gerenciales','Reportes gerenciales']]){
  const button=nav.getByRole('button',{name:label,exact:true});
  await button.click();await expect(button).toHaveAttribute('aria-pressed','true');
  await expect(content.locator(':scope > section')).toHaveCount(1);
  await expect(content.getByRole('heading',{name:heading,exact:true})).toBeVisible();
 }
 await expect(page.getByText('Alcance: finanzas de esta cuenta, no consolidado empresarial.',{exact:true})).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});await expect(nav).toBeVisible();
 const overflow=await module.evaluate(el=>el.scrollWidth-el.clientWidth);expect(overflow).toBeLessThanOrEqual(1);
 expect(backend.commits()).toBe(0);
});

test('Nueva compra imports multiple pending POS requests as quotation lines',async({page})=>{
 const request={id:201,name:'Producto solicitado A',presentation:'Caja x 20',quantity:3,notes:'Marca indicada',requestedAt:'2026-12-09T12:00:00Z',status:'Pendiente'};
 const fixture={...empty,products:[{...product}],missingProductRequests:[request,{...request,id:202,name:'Producto solicitado B',quantity:2},{...request,id:203,name:'Producto ya comprado',status:'Comprado'}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByRole('button',{name:'Productos solicitados',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Productos solicitados',exact:true});
 await expect(modal.getByRole('checkbox',{name:'Seleccionar Producto ya comprado',exact:true})).toBeDisabled();
 await modal.getByRole('checkbox',{name:'Seleccionar pendientes de esta página'}).check();
 await modal.getByRole('button',{name:'Agregar a la orden (2)',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect(page.getByRole('combobox',{name:'Tipo de documento'})).toHaveValue('orden');
 await expect(page.locator('#purchase-detail')).toContainText('Producto solicitado A');
 await expect(page.locator('#purchase-detail')).toContainText('Producto solicitado B');
 await expect(page.getByRole('button',{name:'Guardar solicitud de cotización',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Productos solicitados',exact:true}).click();
 await expect(modal.getByRole('checkbox',{name:'Seleccionar Producto solicitado A',exact:true})).toBeDisabled();
 await modal.getByRole('button',{name:'Cerrar productos solicitados'}).click();
 expect(backend.commits()).toBe(0);
});

test('Finance summary opens refunds only from its shortcut',async({page})=>{const backend=await setup(page,{fixture:empty});backend.release();await openPos(page);await visualNavigate(page,'Finanzas','Resumen financiero','Resumen financiero',false);const trigger=page.getByRole('button',{name:/Reembolsos a clientes/});await expect(trigger).toBeVisible();await expect(page.getByText('No hay obligaciones registradas.',{exact:true})).toHaveCount(0);await trigger.click();const dialog=page.getByRole('dialog',{name:'Reembolsos a clientes'});await expect(dialog).toBeVisible();await expect(dialog.getByText('No hay obligaciones registradas.',{exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);expect(backend.commits()).toBe(0);});

test('Finance received purchases uses shared filters, summaries, exports and pagination',async({page})=>{
 const purchases=Array.from({length:27},(_,i)=>({id:100+i,supplier:i===26?'Droguería de auditoría':'Proveedor general',total:100+i,paymentMethod:i===26?'Crédito':'Efectivo',date:new Date(Date.UTC(2026,11,i+1,12)).toISOString(),invoiceNumber:'F-'+i}));
 const fixture={...empty,purchases};const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await visualNavigate(page,'Finanzas','Compras recibidas','Compras recibidas',false);
 const module=page.locator('.farmi-received-purchases-page');await expect(module).toBeVisible();
 await expect(module.locator('.metric')).toHaveCount(4);await expect(module.locator('tbody tr')).toHaveCount(25);
 await expect(module.locator('tbody tr').first()).toContainText('F-26');
 await module.getByRole('navigation',{name:'Paginación inferior',exact:true}).getByRole('button',{name:'Siguiente',exact:true}).click();await expect(module.locator('tbody tr')).toHaveCount(2);
 await module.getByLabel('Buscar compras recibidas').fill('drogueria de auditoria');await expect(module.locator('tbody tr')).toHaveCount(1);await expect(module.locator('tbody')).toContainText('F-26');
 await expect(module.getByRole('button',{name:'Más formatos de descarga',exact:true})).toBeEnabled();await expect(module.getByRole('button',{name:'Descargar PDF',exact:true})).toBeEnabled();
 await module.getByLabel('Forma de pago',{exact:true}).selectOption('Efectivo');await expect(module.getByText('No hay compras que coincidan con los filtros.')).toBeVisible();
 await module.getByRole('button',{name:'Limpiar filtros'}).click();await expect(module.locator('tbody tr')).toHaveCount(25);
 await module.getByLabel('Desde',{exact:true}).fill('2026-12-27');await expect(module.locator('tbody tr')).toHaveCount(1);
 await page.setViewportSize({width:390,height:844});await expect(module).toBeVisible();
 expect(await module.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
 expect(backend.commits()).toBe(0);
});

test('physical product locations persist and appear in inventory and POS without stock movements',async({page})=>{
 const fixture={...empty,products:[{...product},{...product,id:2,code:'AUDIT-002',name:'Segundo producto'}],settings:printSettings};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Editar '+product.name,exact:true}).click();
 const modal=page.locator('.product-edit-modal');
 await modal.getByRole('button',{name:'Agregar ubicación',exact:true}).click();
 await modal.getByLabel('Contenedor 1',{exact:true}).fill('Estante 03');
 await modal.getByLabel('Nivel 1',{exact:true}).fill('02');
 await modal.getByLabel('Compartimento 1',{exact:true}).fill('B');
 await modal.getByRole('button',{name:'Guardar producto',exact:true}).click();
 await expect(modal).toHaveCount(0);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await expect.poll(backend.commits).toBe(1);
 expect(backend.patches[0].products.find(p=>p.id===1)).toMatchObject({stock:5,physicalLocations:[{container:'Estante 03',level:'02',compartment:'B'}]});
 expect(backend.patches[0].inventoryMovements??[]).toEqual([]);
 await selectInventoryPage(page,'Ubicaciones');
 const section=page.getByRole('region',{name:'Ubicaciones físicas de inventario'});
 await expect(section.getByText('Estante 03',{exact:true})).toBeVisible();
 await expect(section.getByText(product.name,{exact:false})).toHaveCount(0);
 await selectInventoryPage(page,'Productos');
 await page.getByLabel('Seleccionar todos los productos visibles').check();
 await page.getByRole('button',{name:'Asignar ubicación (2)',exact:true}).click();
 const batch=page.getByRole('dialog',{name:'Asignar ubicación',exact:true});
 await batch.getByLabel('Contenedor para asignar').fill('Vitrina 02');
 await batch.getByRole('button',{name:'Asignar ubicación',exact:true}).click();
 await expect(batch).toHaveCount(0);
 await expect(page.locator('.farmi-toast--success').getByText('Ubicación asignada a los productos seleccionados.',{exact:true})).toBeVisible();
 await expect.poll(backend.commits).toBe(2);
 expect(backend.patches[1].products.map(p=>p.stock)).toEqual([5,5]);
 expect(backend.patches[1].inventoryMovements??[]).toEqual([]);
 expect(backend.patches[1].products.every(p=>p.physicalLocations.some(l=>l.container==='Vitrina 02'))).toBe(true);
 await page.getByLabel('Contenedor de inventario').selectOption('Vitrina 02');
 await expect(page.locator('.inventory-products-table tbody tr')).toHaveCount(2);
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 const input=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await input.fill('AUDIT-001');
 await expect(page.locator('.pos-result-copy').getByText(/Ubicación: Estante 03/)).toBeVisible();
});

for(const outcome of ['confirmed','wholesale','rejected','lost'])test('standard invoice order '+(outcome==='wholesale'?'preserves wholesale level':outcome==='rejected'?'keeps draft after rejected save':outcome==='lost'?'blocks retry after lost acknowledgement':'keeps discounts and taxes through confirmed save'),async({page})=>{
 const taxed={...product,taxEnabled:true,taxRate:15,priceIncludesTax:false};
 const fixture=structuredClone({...empty,settings:printSettings,products:[taxed]});
 const wholesale=outcome==='wholesale',base=wholesale?15:20,net=base*.9,total=wholesale?31.05:41.4,priceLevel=wholesale?'Precio de venta mayoreo':'Precio de venta 1';
 const backend=await setup(page,{fixture,persistFixture:true,deny:outcome==='rejected',orderLoseAck:outcome==='lost'});
 try{
  await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
  if(wholesale)await page.locator('#standard-invoice-price-list').selectOption(priceLevel);
  await page.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(product.code);
  await page.locator('.invoice-product-add').filter({hasText:product.name}).click();
  await page.getByLabel('Cantidad de '+product.name,{exact:true}).fill('2');
  await page.getByLabel('Descuento de '+product.name,{exact:true}).fill('10');
  await expect(page.locator('.invoice-total').filter({hasText:'Total de la factura'})).toContainText(total.toFixed(2));
  const save=page.getByRole('button',{name:'Guardar pedido',exact:true});
  await save.click();await expect.poll(()=>backend.patches.some(p=>p.orders?.length===1)).toBe(true);
  await expect(page.getByLabel('Cantidad de '+product.name,{exact:true})).toHaveValue('2');
  await expect(page.getByLabel('Descuento de '+product.name,{exact:true})).toHaveValue('10');
  await expect(save).toBeDisabled();
  const saved=backend.patches.flatMap(p=>p.orders??[])[0];
  expect(saved.total).toBeCloseTo(total,8);expect(saved.items[0]).toMatchObject({price:net,qty:2,originalUnitPrice:base,effectiveDiscountPercent:10,taxRate:15});
  expect(saved.printDetails?.priceList).toBe(priceLevel);
  backend.release();
  if(outcome==='rejected'||outcome==='lost'){
   await expect(page.getByText('Error de sincronización',{exact:true}).first()).toBeVisible();
   await expect(page.getByLabel('Descuento de '+product.name,{exact:true})).toHaveValue('10');
   await expect(save).toBeDisabled();
   expect(fixture.orders??[]).toHaveLength(outcome==='lost'?1:0);
   expect(backend.commits()).toBe(1);
   if(outcome==='lost'){
    await page.reload();await expect(page.locator('.topbar')).toBeVisible();
    await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
    await expect(page.getByText('Pedido pendiente de revisión.',{exact:true})).toBeVisible();
    expect(backend.commits()).toBe(1);expect(fixture.products[0].stock).toBe(3);
   }
  }else{
   await expect(page.getByText('Busca un producto arriba y selecciónalo para agregarlo a la factura.')).toBeVisible();
   expect(fixture.orders).toHaveLength(1);expect(fixture.products[0].stock).toBe(3);expect(backend.commits()).toBe(1);
   await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
   await page.getByRole('button',{name:/Pedidos pendientes/}).click();
   page.once('dialog',dialog=>dialog.accept());
   await page.getByRole('button',{name:'Facturar '+saved.number,exact:true}).click();
   await expect(page.getByLabel('Descuento de '+product.name,{exact:true})).toHaveValue('10');
   await expect(page.locator('#standard-invoice-price-list')).toHaveValue(priceLevel);
   await expect(page.locator('.invoice-total').filter({hasText:'Total de la factura'})).toContainText(total.toFixed(2));
   await page.getByRole('button',{name:'Facturar pedido',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
   await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
   await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('50');
   await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   await expect.poll(()=>fixture.sales?.length).toBe(1);
   expect(fixture.sales[0].total).toBeCloseTo(total,8);expect(fixture.sales[0].taxTotal).toBeCloseTo(net*2*.15,8);expect(fixture.sales[0].discountTotal).toBeCloseTo(base*.2,8);expect(fixture.sales[0].priceList).toBe(priceLevel);
   expect(fixture.products[0].stock).toBe(3);expect(fixture.orders[0].status).toBe('Facturado');
  }
 }finally{backend.release();}
});

test('POS restores order actions beneath the summary and confirms before printing without duplicate inventory movements',async({page})=>{
 const backend=await setup(page,{fixture:empty});await openPos(page);
 const toolbar=page.getByRole('group',{name:'Acciones de venta'});
 await expect(toolbar.getByRole('button',{name:'Guardar pedido',exact:true})).toHaveCount(0);
 await expect(toolbar.getByRole('button',{name:'Imprimir pedido',exact:true})).toHaveCount(0);
 const actions=page.locator('.pos-checkout-footer .pos-order-actions');
 const total=page.locator('.checkout-grand-total'),pay=page.getByRole('button',{name:'Cobrar',exact:true});
 await expect(actions).toBeVisible();await expect(pay).toBeVisible();
 const [t,r,c]=await Promise.all([total.boundingBox(),actions.boundingBox(),pay.boundingBox()]);
 expect(r.y).toBeGreaterThanOrEqual(t.y+t.height);expect(c.y).toBeGreaterThanOrEqual(r.y+r.height);expect(Math.abs(c.width-r.width)).toBeLessThanOrEqual(2);
 const save=actions.getByRole('button',{name:'Guardar pedido',exact:true});
 const print=actions.getByRole('button',{name:'Imprimir pedido',exact:true});
 await expect(print).toBeDisabled();
 await page.locator('.search-pos input').first().fill(product.code);
 await page.locator('.pos-result-add').first().click();
 await expect(save).toBeEnabled();await expect(print).toBeEnabled();
 const a=await save.boundingBox(),b=await print.boundingBox();
 expect(Math.abs(a.y-b.y)).toBeLessThanOrEqual(1);expect(b.x).toBeGreaterThanOrEqual(a.x+a.width);
 const dialog=page.getByRole('dialog',{name:'Imprimir pedido',exact:true});
 try{
  await print.click();
  await expect.poll(()=>backend.patches.some(p=>p.orders?.length===1)).toBe(true);
  await expect(dialog).toHaveCount(0);
  await expect(print).toBeDisabled();
 }finally{backend.release();}
 await expect(dialog).toBeVisible();
 const saved=backend.patches.flatMap(p=>p.orders??[])[0];
 expect(saved.number).toMatch(/^PED-\d{6}$/);
 expect(backend.commits()).toBe(1);
 expect(backend.patches[0].products.find(p=>p.id===product.id).stock).toBe(product.stock-1);
 await dialog.getByRole('button',{name:'Imprimir',exact:true}).click();
 await expect(dialog).toHaveCount(0);
 const frame=page.locator('iframe[data-farmi-document-print]').last().contentFrame();
 await expect(frame.locator('.receipt')).toContainText(product.name);
 await expect(frame.locator('.receipt')).toContainText(saved.number);
 await expect(frame.locator('.receipt')).not.toContainText('Borrador');
 await expect(save).toBeDisabled();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 await page.getByRole('button',{name:'Reimprimir pedido '+saved.number,exact:true}).click();
 await dialog.getByRole('button',{name:'Imprimir',exact:true}).click();
 await expect(page.locator('iframe[data-farmi-document-print]').last().contentFrame().locator('.receipt')).toContainText(saved.number);
 expect(backend.commits()).toBe(1);
});

test('product location and ingredient panels share identical controls and responsive layout',async({page})=>{
 const backend=await setup(page,{fixture:empty});backend.release();await openPos(page);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Editar '+product.name,exact:true}).click();
 const modal=page.locator('.product-edit-modal'),panels=modal.locator('.product-data-section');
 await expect(panels).toHaveCount(2);
 await panels.first().getByRole('button',{name:'Agregar ubicación',exact:true}).click();
 await panels.last().getByRole('button',{name:'Agregar principio activo',exact:true}).click();
 await expect(panels.first().getByLabel('Contenedor 1',{exact:true})).toBeVisible();
 const metrics=()=>panels.evaluateAll(elements=>elements.map(el=>{const b=el.querySelector('.active-ingredient-add-btn'),r=el.querySelector('.active-ingredient-row'),title=el.querySelector('.active-ingredients-title>div');return {buttonHeight:b.getBoundingClientRect().height,buttonWidth:b.getBoundingClientRect().width,columns:getComputedStyle(r).gridTemplateColumns,stacked:getComputedStyle(title.querySelector('small')).display,overflow:el.scrollWidth-el.clientWidth};}));
 const desktop=await metrics();expect(desktop[0].buttonHeight).toBe(desktop[1].buttonHeight);expect(desktop[0].buttonWidth).toBe(desktop[1].buttonWidth);expect(desktop[0].columns).toBe(desktop[1].columns);expect(desktop.every(m=>m.stacked==='block')).toBe(true);
 await page.setViewportSize({width:390,height:844});const mobile=await metrics();expect(mobile.every(m=>m.overflow<=1)).toBe(true);
 expect(backend.commits()).toBe(0);
});

test('physical locations lists only containers and registers them separately',async({page})=>{
 const fixture={...empty,products:[{...product,physicalLocations:[{container:'Estante 03',level:'2',compartment:'B'}]},{...product,id:2,code:'AUDIT-002',name:'Segundo producto'}],settings:{...printSettings,physicalContainers:['Estante 03','Vitrina 01']}};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await selectInventoryPage(page,'Ubicaciones');
 const section=page.getByRole('region',{name:'Ubicaciones físicas de inventario'});
 await expect(section.locator('tbody tr')).toHaveCount(2);
 await expect(section.locator('tbody')).toContainText('Estante 03');
 await expect(section.locator('tbody')).toContainText('Vitrina 01');
 await expect(section.locator('tbody')).not.toContainText(product.name);
 await expect(section.getByLabel('Contenedor para asignar')).toHaveCount(0);
 await section.getByRole('button',{name:'Registrar contenedor',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Registrar contenedor'});await expect(dialog).toBeVisible();
 await dialog.getByLabel('Nombre del contenedor').fill('Estante 03');
 await expect(dialog.getByRole('button',{name:'Registrar contenedor',exact:true})).toBeDisabled();
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await expect(dialog).toHaveCount(0);
 await section.getByLabel('Buscar contenedor').fill('estante 03');
 await expect(section.locator('tbody tr')).toHaveCount(1);
 await page.setViewportSize({width:390,height:844});await expect(section).toBeVisible();
 expect(await section.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
 expect(backend.commits()).toBe(0);
});

test('inventory has a dedicated location column with multiple assignments and empty state',async({page})=>{
 const fixture={...empty,products:[{...product,physicalLocations:[{container:'Estante 03',level:'2',compartment:'B'},{container:'Vitrina 02',level:'',compartment:''}]},{...product,id:2,code:'AUDIT-002',name:'Producto sin ubicación'}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 const table=page.locator('.inventory-products-table');
 await expect(table.getByRole('columnheader',{name:'Ubicación',exact:true})).toHaveCount(1);
 const first=table.locator('tbody tr').first().locator('.inventory-location-cell');
 await expect(first).toContainText('Estante 03');await expect(first).toContainText('Nivel 2 · Compartimento B');await expect(first).toContainText('Vitrina 02');
 await expect(table.locator('tbody tr').nth(1).locator('.inventory-location-cell')).toHaveText('Sin asignar');
 await expect(table.locator('tbody tr').first().locator('.product-cell')).not.toContainText('Estante 03');
 await page.getByLabel('Contenedor de inventario').selectOption('Vitrina 02');
 await expect(table.locator('tbody tr')).toHaveCount(1);
 expect(backend.commits()).toBe(0);
});

test('core operational lists use the same FarmiTable typography and header across modules',async({page})=>{
 const supplier={id:71,name:'Proveedor de diseño',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const fixture={...visualFixture,suppliers:[supplier],purchases:[{id:1,supplier:supplier.name,total:100,paymentMethod:'Efectivo',date:'2026-12-01T12:00:00Z',invoiceNumber:'F-1'}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 const snapshots=[];
 for(const [parent,child,title,selector] of [
  ['Inventario',null,'Inventario','.inventory-products-table'],
  ['Clientes','Registros de clientes','Clientes','.customer-table-wrap table'],
  ['Compras','Registros de proveedores','Proveedores','.customer-table-wrap table'],
  ['Finanzas','Compras recibidas','Compras recibidas','.farmi-received-purchases-page table'],
 ]){
  await visualNavigate(page,parent,child,title,false);
  const table=page.locator('.farmi-module-panel:not([data-workspace-inactive="true"]) '+selector).filter({visible:true}).first();
  await expect(table).toBeVisible();await expect(table).toHaveAttribute('data-farmi-list','true');
  snapshots.push(await table.evaluate(el=>{const h=getComputedStyle(el.querySelector('thead th')),d=getComputedStyle(el.querySelector('tbody td'));return {headerBackground:h.backgroundColor,headerColor:h.color,headerSize:h.fontSize,headerWeight:h.fontWeight,headerPadding:h.padding,bodySize:d.fontSize,bodyLineHeight:d.lineHeight,bodyPadding:d.padding};}));
 }
 expect(snapshots.every(s=>s.headerBackground===snapshots[0].headerBackground&&s.headerColor===snapshots[0].headerColor&&s.headerSize==='12px'&&s.headerWeight==='700'&&s.bodySize==='13px'&&s.bodyLineHeight===snapshots[0].bodyLineHeight&&s.bodyPadding===snapshots[0].bodyPadding),JSON.stringify(snapshots)).toBe(true);
 expect(backend.commits()).toBe(0);
});

test('default inventory filters are compact below the search and preserve filtering',async({page})=>{
 const fixture={...empty,products:[{...product,physicalLocations:[{container:'Estante 03',level:'2',compartment:'B'}]},{...product,id:2,code:'AUDIT-002',name:'Producto sin ubicación'}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await page.setViewportSize({width:1440,height:900});
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 const filters=page.getByRole('group',{name:'Filtros de inventario',exact:true});
 const search=page.getByPlaceholder('Buscar por código, producto, categoría...');
 await expect(filters).toBeVisible();await expect(search).toBeVisible();
 const sizes=await filters.evaluate(el=>({top:el.getBoundingClientRect().top,width:el.clientWidth,scrollWidth:el.scrollWidth,heights:[...el.querySelectorAll('select')].map(e=>e.getBoundingClientRect().height),icons:el.querySelectorAll('.farmi-default-filter-label svg').length}));
 expect(sizes.icons).toBe(2);expect(sizes.heights[0]).toBe(sizes.heights[1]);expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.width+1);
 const searchBox=await search.boundingBox();
 expect(sizes.top).toBeGreaterThanOrEqual(searchBox.y+searchBox.height);
 await filters.getByText('Contenedor',{exact:true}).click({force:true});
 await expect(filters.getByLabel('Contenedor de inventario')).not.toBeFocused();
 await filters.getByLabel('Contenedor de inventario').selectOption('Estante 03');
 await expect(page.locator('.inventory-products-table tbody tr')).toHaveCount(1);
 await filters.getByLabel('Sin ubicación').check();
 await expect(page.locator('.inventory-products-table tbody')).toContainText('Producto sin ubicación');
 await page.setViewportSize({width:390,height:844});await expect(filters).toBeVisible();
 expect(await filters.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
 expect(backend.commits()).toBe(0);
});

test('upper and lower inventory pagination share state and stay outside table scrolling',async({page})=>{
 const products=Array.from({length:53},(_,i)=>({...product,id:i+1,code:'DUAL-'+String(i+1).padStart(3,'0'),name:'Producto '+(i+1)}));
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();await openPos(page);
 await page.setViewportSize({width:1440,height:900});await visualNavigate(page,'Inventario',null,'Inventario',false);
 const card=page.locator('.inventory-products-card'),table=card.locator('.inventory-products-scroll');
 const top=card.getByRole('navigation',{name:'Paginación superior',exact:true}),bottom=card.getByRole('navigation',{name:'Paginación inferior',exact:true});
 await expect(top).toContainText('Página 1 de 3');await expect(bottom).toContainText('Página 1 de 3');
 const geometry=await card.evaluate(el=>{const a=el.querySelector('[data-pagination-position="top"]').getBoundingClientRect(),b=el.querySelector('.inventory-products-scroll').getBoundingClientRect(),c=el.querySelector('[data-pagination-position="bottom"]').getBoundingClientRect();return {before:a.bottom<=b.top+1,after:c.top>=b.bottom-1};});
 expect(geometry.before&&geometry.after).toBe(true);
 const headerWidths=()=>table.locator('thead th').evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().width));
 const initialWidths=await headerWidths();
 await top.getByRole('button',{name:'Ir a página 2',exact:true}).click();await expect(bottom).toContainText('Página 2 de 3');await expect(table.locator('tbody tr')).toHaveCount(25);
 await expect(bottom.getByRole('button',{name:'Ir a página 2',exact:true})).toHaveAttribute('aria-current','page');
 expect((await headerWidths()).every((width,i)=>Math.abs(width-initialWidths[i])<=1)).toBe(true);
 await bottom.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(top).toContainText('Página 3 de 3');await expect(table.locator('tbody tr')).toHaveCount(3);
 expect((await headerWidths()).every((width,i)=>Math.abs(width-initialWidths[i])<=1)).toBe(true);
 await expect(top.getByRole('button',{name:'Siguiente',exact:true})).toBeDisabled();await expect(bottom.getByRole('button',{name:'Siguiente',exact:true})).toBeDisabled();
 await bottom.getByRole('button',{name:'Anterior',exact:true}).click();await expect(top).toContainText('Página 2 de 3');
 await page.getByPlaceholder('Buscar por código, producto, categoría...').fill('DUAL-001');await expect(top).toContainText('Página 1 de 1');await expect(bottom).toContainText('Página 1 de 1');
 await page.setViewportSize({width:390,height:844});await expect(top).toBeVisible();await expect(bottom).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('product editor keeps footer outside scroll body and supplier uses identical catalog select',async({page})=>{
 const supplierA={id:71,name:'Droguería Fonseca',code:'PRO-71',contact:'',phone:'9999-0000',email:'',rtn:'08011999000123',address:'',paymentTerms:'Contado',notes:'',active:true};
 const supplierB={...supplierA,id:72,name:'Distribuidora Central',code:'PRO-72',rtn:'08011999000124'};
 const inactive={...supplierA,id:73,name:'Proveedor inactivo',active:false};
 const backend=await setup(page,{fixture:{...empty,products:[{...product,supplier:supplierA.name}],suppliers:[supplierA,supplierB,inactive]}});backend.release();await openPos(page);
 await page.setViewportSize({width:1440,height:900});await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Editar '+product.name,exact:true}).click();
 const modal=page.locator('.product-edit-modal'),body=modal.locator('.product-edit-scroll-body'),footer=modal.locator('.product-edit-footer'),input=modal.getByRole('combobox',{name:'Proveedor',exact:true});
 await expect(input).toHaveValue(supplierA.name);
 await expect(input.locator('option')).toHaveText(['Seleccionar proveedor',supplierB.name,supplierA.name]);
 await expect(input.locator('option',{hasText:inactive.name})).toHaveCount(0);
 const control=modal.locator('.product-supplier-control');
 const geometry=await control.evaluateAll(nodes=>nodes.map(el=>{const select=el.querySelector('select'),b=el.querySelector('button');const cs=getComputedStyle(select),rect=select.getBoundingClientRect();return {fieldWidth:el.parentElement.getBoundingClientRect().width,height:rect.height,width:rect.width,border:cs.borderRadius,font:cs.fontSize,appearance:cs.appearance,buttonWidth:b.getBoundingClientRect().width,buttonHeight:b.getBoundingClientRect().height};}));
 expect(geometry).toHaveLength(4);expect(geometry.every(g=>JSON.stringify(g)===JSON.stringify(geometry[0]))).toBe(true);
 const location=modal.getByRole('region',{name:'Ubicación física del producto'});
 const beforeLocation=await location.boundingBox();
 await input.selectOption(supplierB.name);await expect(input).toHaveValue(supplierB.name);
 expect((await location.boundingBox()).y).toBeCloseTo(beforeLocation.y,0);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:800});
  await body.evaluate(el=>{el.scrollTop=0;});
  const read=()=>modal.evaluate(el=>{const b=el.querySelector('.product-edit-scroll-body'),f=el.querySelector('.product-edit-footer');return {bodyBottom:b.getBoundingClientRect().bottom,footerTop:f.getBoundingClientRect().top,footerBottom:f.getBoundingClientRect().bottom,modalBottom:el.getBoundingClientRect().bottom,scrollHeight:b.scrollHeight,clientHeight:b.clientHeight,outerScroll:el.scrollTop};});
  const before=await read();expect(before.bodyBottom).toBeLessThanOrEqual(before.footerTop+1);expect(before.footerBottom).toBeLessThanOrEqual(before.modalBottom+1);
  await body.evaluate(el=>{el.scrollTop=el.scrollHeight;});const after=await read();expect(after.outerScroll).toBe(0);expect(after.footerTop).toBeCloseTo(before.footerTop,0);
  await expect(footer.getByRole('button',{name:'Guardar producto',exact:true})).toBeVisible();
 }
 await footer.getByRole('button',{name:'Cancelar',exact:true}).click();expect(backend.commits()).toBe(0);
});

test('product report catalog paginates both ends and downloads all filtered products',async({page})=>{
 const products=Array.from({length:53},(_,i)=>({...product,id:i+1,code:'CAT-'+String(i+1).padStart(3,'0'),name:'Catálogo '+String(i+1).padStart(3,'0'),laboratory:i<30?'Laboratorio A':'Laboratorio B',imageUrl:''}));
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();await openPos(page);
 await visualNavigate(page,'Reportes e impresión',null,'Reportes e impresión',false);
 await page.getByLabel('Tipo de reporte').selectOption('catalogo');
 const report=page.locator('.report-print'),top=report.getByRole('navigation',{name:'Paginación superior',exact:true}),bottom=report.getByRole('navigation',{name:'Paginación inferior',exact:true});
 await expect(top).toContainText('Página 1 de 3');await expect(bottom).toContainText('Mostrando 1–24 de 53');
 await expect(report.locator('.catalog-product')).toHaveCount(24);
 await top.getByRole('button',{name:'Siguiente',exact:true}).click();
 await expect(bottom).toContainText('Página 2 de 3');await expect(report.locator('.catalog-product').first()).toContainText('Catálogo 025');
 await bottom.getByRole('button',{name:'Siguiente',exact:true}).click();
 await expect(top).toContainText('Página 3 de 3');await expect(report.locator('.catalog-product')).toHaveCount(5);
 await page.getByRole('button',{name:'Más formatos de descarga'}).click();
 await page.getByRole('menuitem',{name:'Opciones de descarga'}).click();
 const download=page.getByRole('dialog',{name:'Descargar catálogo',exact:true});await expect(download).toContainText('53 productos');
 await download.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('button',{name:'Configurar catálogo',exact:true}).click();
 const config=page.getByRole('dialog',{name:'Configurar catálogo de productos'});
 await config.getByLabel('Ordenar por').selectOption('laboratory');await config.getByRole('button',{name:'Aplicar configuración'}).click();
 await expect(top).toContainText('Página 1 de 3');await expect(report.locator('.catalog-product')).toHaveCount(24);
 await expect(report.locator('.catalog-laboratory-heading')).toHaveText(['Laboratorio A']);
 await top.getByRole('button',{name:'Siguiente',exact:true}).click();
 await expect(report.locator('.catalog-laboratory-heading')).toHaveText(['Laboratorio A','Laboratorio B']);
 await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));await expect(report.locator('.catalog-product')).toHaveCount(53);
 await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));await expect(report.locator('.catalog-product')).toHaveCount(24);
 await page.getByLabel('Buscar producto',{exact:true}).fill('CAT-053');await expect(top).toContainText('Página 1 de 1');await expect(bottom).toContainText('Página 1 de 1');await expect(report.locator('.catalog-product')).toHaveCount(1);
 expect(backend.commits()).toBe(0);
});


test('mobile dialog contract fits portrait, narrow and landscape screens and preserves nested drafts',async({page})=>{
 const backend=await setup(page,{fixture:{...empty,products:[{...product}],settings:printSettings}});backend.release();
 await page.setViewportSize({width:390,height:844});await openPos(page);
 async function checkBounds(dialog,width,height){
  await expect(dialog).toBeVisible();
  const bounds=await dialog.boundingBox();expect(bounds).not.toBeNull();
  expect(bounds.x).toBeGreaterThanOrEqual(-1);expect(bounds.y).toBeGreaterThanOrEqual(-1);
  expect(bounds.x+bounds.width).toBeLessThanOrEqual(width+1);
  expect(bounds.y+bounds.height).toBeLessThanOrEqual(height+1);
 }
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();
 const editor=page.locator('.product-edit-modal');
 const name=editor.getByRole('textbox',{name:'Nombre del producto',exact:true});
 await name.fill('Borrador móvil');
 for(const [width,height] of [[390,844],[320,568],[844,390],[390,420]]){
  await page.setViewportSize({width,height});
  await checkBounds(editor,width,height);
  await expect(name).toHaveValue('Borrador móvil');
  const cancel=editor.getByRole('button',{name:'Cancelar',exact:true});
  await cancel.scrollIntoViewIfNeeded();
  expect((await cancel.boundingBox()).height).toBeGreaterThanOrEqual(43);
  const fieldFont=await name.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));expect(fieldFont).toBeGreaterThanOrEqual(16);
 }
 await page.setViewportSize({width:320,height:568});
 await editor.getByRole('button',{name:'Nuevo proveedor',exact:true}).click();
 const supplier=page.getByRole('dialog',{name:'Nuevo proveedor',exact:true});
 await checkBounds(supplier,320,568);
 await supplier.getByLabel('Nombre del proveedor *',{exact:true}).fill('Proveedor móvil');
 await supplier.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(supplier).toHaveCount(0);await expect(name).toHaveValue('Borrador móvil');
 await editor.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(editor).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 const history=page.getByRole('dialog',{name:'Historial de documentos'});
 await checkBounds(history,390,844);
 await page.setViewportSize({width:844,height:390});await checkBounds(history,844,390);
 await page.setViewportSize({width:390,height:420});await checkBounds(history,390,420);
 await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();
 await expect(history).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});


test('mobile product editor uses intrinsic rows without blank vertical gaps',async({page})=>{
 const backend=await setup(page,{fixture:{...empty,products:[{...product}],settings:printSettings}});backend.release();
 await page.setViewportSize({width:390,height:844});await openPos(page);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Editar '+product.name,exact:true}).click();
 const modal=page.locator('.product-edit-modal'),body=modal.locator('.product-edit-scroll-body');
 const name=modal.getByRole('textbox',{name:'Nombre del producto',exact:true});
 const sku=modal.getByLabel('Código de barras / SKU',{exact:true});
 await expect(name).toHaveValue(product.name);await expect(sku).toHaveValue(product.code);
 for(const [width,height] of [[390,844],[320,568],[844,390],[390,420]]){
  await page.setViewportSize({width,height});await body.evaluate(el=>{el.scrollTop=0;});
  const geometry=await body.evaluate(el=>{
   const rect=node=>node.getBoundingClientRect();
   const [type,code,generate]=el.querySelector('.barcode-field').children;
   const [name,image]=el.querySelector('.product-name-image-row').children;
   const gap=(first,next)=>rect(next).top-rect(first).bottom;
   return {typeHeight:rect(type).height,codeHeight:rect(code).height,nameHeight:rect(name).height,
    codeGap:gap(type,code),generateGap:gap(code,generate),imageGap:gap(name,image),
    barcodeHeight:rect(el.querySelector('.barcode-field')).height,bodyWidth:el.clientWidth,scrollWidth:el.scrollWidth};
  });
  for(const height of [geometry.typeHeight,geometry.codeHeight,geometry.nameHeight])expect(height).toBeLessThan(100);
  for(const gap of [geometry.codeGap,geometry.generateGap,geometry.imageGap]){expect(gap).toBeGreaterThanOrEqual(-1);expect(gap).toBeLessThanOrEqual(16);}
  expect(geometry.barcodeHeight).toBeLessThan(250);
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.bodyWidth+1);
  await name.scrollIntoViewIfNeeded();await expect(name).toBeInViewport();
  await modal.getByRole('region',{name:'Ubicación física del producto'}).scrollIntoViewIfNeeded();
  await expect(modal.getByRole('button',{name:'Agregar ubicación',exact:true})).toBeInViewport();
 }
 await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(modal).toHaveCount(0);expect(backend.commits()).toBe(0);
});




test('Farmi appearance optional descriptions across pages and windows',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.setViewportSize({width:1440,height:900});
 await openPos(page);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const app=page.locator('.app');
 const setting=page.getByRole('checkbox',{name:'Mostrar descripciones de páginas y ventanas',exact:true});
 const config=async()=>{
  await page.locator('.sidebar').getByRole('button',{name:'Configuración',exact:true}).click();
  const nav=page.getByRole('navigation',{name:'Secciones de configuración',exact:true});
  await nav.getByRole('button',{name:'Apariencia',exact:true}).click();
  await expect(setting).toBeVisible();
  return nav;
 };
 const register=async(show,checkError=false)=>{
  const input=page.getByRole('combobox',{name:'Cliente',exact:true});
  await input.fill('Cliente de prueba');
  await page.locator('.customer-create-option:visible').click();
  const modal=page.getByRole('dialog',{name:'Registrar cliente desde el punto de venta',exact:true});
  await expect(modal.getByRole('heading',{name:'Nuevo cliente',exact:true})).toBeVisible();
  const description=modal.locator('[data-farmi-description]').filter({hasText:'Regístralo sin salir del punto de venta'});
  await expect(description).toHaveCount(1);
  if(show)await expect(description).toBeVisible();else await expect(description).toBeHidden();
  const name=modal.getByLabel('Nombre completo / Razón social *',{exact:true});
  await expect(name).toBeVisible();
  await expect(modal.getByRole('button',{name:'Guardar y seleccionar',exact:true})).toBeVisible();
  if(checkError){
   await name.fill('');
   await modal.getByRole('button',{name:'Guardar y seleccionar',exact:true}).click();
   await expect(modal.getByRole('alert')).toHaveText('Escribe el nombre del cliente o razón social.');
  }
  await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
 };
 await expect(app).toHaveAttribute('data-show-descriptions','false');
 await register(false,true);
 const nav=await config();await expect(setting).not.toBeChecked();await setting.check();
 await expect(app).toHaveAttribute('data-show-descriptions','true');
 await nav.getByRole('button',{name:'Datos de empresa',exact:true}).click();
 const companyDescription=page.getByText('Estos datos se mostrarán en los documentos que utilicen la plantilla.',{exact:true});
 const fiscal=page.getByText('Registra los datos de la autorización para control interno de numeración. FARMI no acredita su validez ante el SAR ni emite documentos fiscales oficiales en esta versión.',{exact:true});
 await expect(companyDescription).toBeVisible();await expect(fiscal).toBeVisible();
 await visualNavigate(page,'Compras','Lista de compras','Lista de compras',false);
 const purchaseDescription=page.getByText('Busca y filtra los registros sin cargar todo el historial en pantalla.',{exact:true});
 await expect(purchaseDescription).toBeVisible();
 await page.getByRole('button',{name:'Ir a pestaña POS Venta',exact:true}).click();
 await register(true);
 // The appearance choice is restored after loading the app again.
 await page.reload();await expect(app).toHaveAttribute('data-show-descriptions','true');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const restoredNav=await config();await expect(setting).toBeChecked();
 await setting.uncheck();await expect(app).toHaveAttribute('data-show-descriptions','false');
 await restoredNav.getByRole('button',{name:'Datos de empresa',exact:true}).click();
 await expect(companyDescription).toBeHidden();await expect(fiscal).toBeVisible();
 await visualNavigate(page,'Compras','Lista de compras','Lista de compras',false);
 await expect(purchaseDescription).toHaveCount(1);await expect(purchaseDescription).toBeHidden();
 await page.locator('.sidebar').getByRole('button',{name:'POS Venta',exact:true}).click();
 await register(false);
 expect(backend.commits()).toBe(0);
});

test('POS customer registration keeps notifications behind the modal',async({page})=>{
 const backend=await setup(page,{fixture:{...empty,settings:{...printSettings,floatingAlertPreferences:{warning:false,info:false}},products:[{...product,stock:0}]}});
 backend.release();
 await page.setViewportSize({width:1440,height:900});
 await openPos(page);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const bell=page.locator('.farmi-notifications-trigger');
 const badge=bell.locator('.farmi-notification-badge');
 const preview=page.getByRole('dialog',{name:'Notificaciones',exact:true});
 const customer=page.getByRole('combobox',{name:'Cliente',exact:true});
 const modal=page.getByRole('dialog',{name:'Registrar cliente desde el punto de venta',exact:true});
 const overlay=page.locator('.pos-new-customer-backdrop:visible');
 const toastHost=page.locator('.farmi-floating-toasts');
 await expect(badge).toBeVisible();
 await bell.click();await expect(preview).toBeVisible();
 await bell.click();await expect(preview).toHaveCount(0);
 await customer.fill('Cliente eventual de auditoría');
 await page.locator('.customer-create-option:visible').click();
 await expect(preview).toHaveCount(0);
 await expect(modal).toBeVisible();
 await expect(modal.getByRole('heading',{name:'Nuevo cliente',exact:true})).toBeVisible();
 await expect(modal.locator('.modal-head [data-farmi-description]')).toHaveCount(1);
 await expect(modal.locator('.modal-head [data-farmi-description]')).toBeHidden();
 expect(await modal.evaluate(el=>Boolean(el.closest('.checkout')))).toBe(false);
 for(const control of [bell,badge]){
  expect(await control.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return Boolean(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.pos-new-customer-backdrop'));
  })).toBe(true);
 }
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('farmi:operation-feedback',{detail:{id:'pos-modal-layer-audit',kind:'error',title:'Aviso sintético',description:'Prueba de capas de la ventana'}})));
 await expect(toastHost.getByText('Aviso sintético',{exact:true})).toBeVisible();
 expect(Number(await toastHost.evaluate(el=>getComputedStyle(el).zIndex))).toBeLessThan(Number(await overlay.evaluate(el=>getComputedStyle(el).zIndex)));
 await expect(modal.getByPlaceholder('Nombre del cliente o empresa')).toHaveValue('Cliente eventual de auditoría');
 await page.setViewportSize({width:390,height:844});
 await expect(modal).toBeVisible();
 await expect(modal.getByRole('button',{name:'Cancelar',exact:true})).toBeVisible();
 await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect(toastHost).toHaveCSS('z-index','2100');
 await toastHost.getByRole('button',{name:'Cerrar aviso: Aviso sintético',exact:true}).click();
 await page.setViewportSize({width:1440,height:900});
 await bell.click();await expect(preview).toBeVisible();
 await bell.click();await expect(preview).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('POS returns and notification preview remain independently clickable on desktop and phones',async({page})=>{
 const sales=[{id:92,date:'2026-12-01T12:00:00Z',type:'minorista',invoiceNumber:'RETURN-MOBILE-92',customer:'Cliente de auditoría',payment:'Efectivo',total:20,cost:10,profit:10,items:[{productId:product.id,productName:product.name,qty:1,unitPrice:20,unitCost:10,revenue:20,cost:10}]}];
 const backend=await setup(page,{fixture:{...empty,products:[{...product,stock:0}],sales}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const trigger=page.getByRole('button',{name:'Abrir devoluciones',exact:true});
 const bell=page.locator('.farmi-notifications-trigger'),preview=page.getByRole('dialog',{name:'Notificaciones',exact:true});
 const returns=page.getByRole('dialog',{name:'Devoluciones y anulaciones de facturas',exact:true});
 for(const [width,height] of [[1440,900],[390,844],[320,568],[844,390]]){
  await page.setViewportSize({width,height});
  await bell.click();await expect(preview).toBeVisible();
  const bounds=await preview.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(-1);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width+1);expect(bounds.y+bounds.height).toBeLessThanOrEqual(height+1);
  // A wider grouped popover can cover this button on narrow screens.
  // Exposed controls remain directly clickable; when covered, a real outside
  // click on the heading must dismiss the popover before opening returns.
  const covered=await trigger.evaluate(el=>{const r=el.getBoundingClientRect();return Boolean(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.farmi-notification-preview'));});
  if(covered){await page.locator('.topbar').getByRole('heading',{name:'POS Venta',exact:true}).click();await expect(preview).toHaveCount(0);}
  await trigger.click();await expect(preview).toHaveCount(0);await expect(returns).toBeVisible();
  expect(await returns.evaluate(el=>Boolean(el.closest('.checkout')))).toBe(false);
  const frame=await returns.boundingBox();expect(frame.x).toBeGreaterThanOrEqual(-1);expect(frame.y).toBeGreaterThanOrEqual(-1);expect(frame.x+frame.width).toBeLessThanOrEqual(width+1);expect(frame.y+frame.height).toBeLessThanOrEqual(height+1);
  await returns.locator('#invoice-return-search').fill('RETURN-MOBILE-92');
  await returns.getByRole('button',{name:/RETURN-MOBILE-92/}).click();
  await expect(returns.getByText('Factura seleccionada',{exact:true})).toBeVisible();
  await returns.getByRole('button',{name:'Cancelar',exact:true}).click();
  await returns.getByRole('button',{name:'Cerrar devoluciones y anulaciones',exact:true}).click();
  await expect(returns).toHaveCount(0);
  await bell.click();await expect(preview).toBeVisible();await bell.click();await expect(preview).toHaveCount(0);
 }
 expect(backend.commits()).toBe(0);
});

test('POS returns compact workspace keeps the total and actions visible while long invoices scroll',async({page})=>{
 const items=Array.from({length:14},(_,i)=>({productId:100+i,productName:'Producto de devolución '+(i+1),qty:2,unitPrice:20,unitCost:10,revenue:40,cost:20}));
 const sales=[{id:92,date:'2026-12-01T12:00:00Z',type:'minorista',invoiceNumber:'RETURN-COMPACT-92',customer:'Cliente de auditoría',payment:'Efectivo',total:560,cost:280,profit:280,items}];
 const backend=await setup(page,{fixture:{...empty,products:[],sales}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const returns=page.getByRole('dialog',{name:'Devoluciones y anulaciones de facturas',exact:true});
 const trigger=page.getByRole('button',{name:'Abrir devoluciones',exact:true});
 await trigger.click();
 await returns.locator('#invoice-return-search').fill('RETURN-COMPACT-92');
 await returns.getByRole('button',{name:/RETURN-COMPACT-92/}).click();
 await expect(returns.getByText('Factura seleccionada',{exact:true})).toBeVisible();
 await expect(returns.locator('#invoice-return-search')).toHaveCount(0);
 await expect(returns.getByRole('table',{name:'Productos de la factura'}).locator('tbody tr')).toHaveCount(14);
 const amount=returns.getByRole('spinbutton',{name:'Cantidad a devolver de Producto de devolución 1',exact:true});
 await amount.fill('1');
 await returns.getByPlaceholder('Motivo obligatorio').fill('Prueba sintética');
 const scroll=returns.locator('.returns-scroll-region'),footer=returns.locator('.returns-fixed-footer');
 for(const [width,height] of [[1440,900],[1024,768],[390,844],[320,568],[844,390]]){
  await page.setViewportSize({width,height});
  await scroll.evaluate(el=>el.scrollTop=0);
  await expect(footer.getByRole('button',{name:'Registrar operación',exact:true})).toBeVisible();
  // visualViewport resize updates the mobile dialog's CSS height on the next frame.
  await expect.poll(async()=>{const box=await footer.boundingBox();return Boolean(box&&box.y+box.height<=height+1);}).toBe(true);
  const before=await footer.boundingBox(),frame=await returns.boundingBox();
  expect(before.y+before.height).toBeLessThanOrEqual(frame.y+frame.height+1);
  expect(before.y+before.height).toBeLessThanOrEqual(height+1);
  expect(before.x).toBeGreaterThanOrEqual(0);expect(before.x+before.width).toBeLessThanOrEqual(width+1);
  expect(await returns.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(await scroll.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
  expect(await scroll.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  const after=await footer.boundingBox();expect(Math.abs(after.y-before.y)).toBeLessThanOrEqual(1);
 }
 await returns.getByRole('combobox',{name:'Operación',exact:true}).selectOption('Anulación');
 await expect(footer.getByText(/Una anulación fiscal oficial puede requerir nota de crédito/)).toBeVisible();
 const fiscal=await footer.getByText(/Una anulación fiscal oficial puede requerir nota de crédito/).boundingBox();
 expect(fiscal.y+fiscal.height).toBeLessThanOrEqual(391);
 await footer.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(returns.locator('#invoice-return-search')).toBeVisible();
 await returns.getByRole('button',{name:'Cerrar devoluciones y anulaciones',exact:true}).click();
 expect(backend.commits()).toBe(0);
});

test('inventory deactivation retains the colored row in the main table and excludes it from sales',async({page})=>{
 const removed={...product,id:2,code:'DELETED-002',name:'Producto eliminado',archivedAt:'2026-12-01T00:00:00Z'};
 const fixture={...empty,products:[{...product},removed]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 page.on('dialog',dialog=>dialog.accept());
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Desactivar '+product.name,exact:true}).click();
 const row=page.locator('.inventory-products-table tbody tr').filter({has:page.getByRole('button',{name:'Reactivar '+product.name,exact:true})});
 await expect(row).toBeVisible();await expect(row).toHaveAttribute('data-product-status','inactive');
 await expect(row.locator('td').nth(1)).toHaveCSS('background-color','rgb(241, 243, 245)');
 await expect(page.getByRole('button',{name:'Ver productos inactivos',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Desactivar '+product.name,exact:true})).toHaveCount(0);
 await expect.poll(backend.commits).toBe(1);
 expect(backend.patches[0].products.find(p=>p.id===product.id)).toMatchObject({archiveReason:'inactive',stock:product.stock,cost:product.cost});
 expect(backend.patches[0].products.find(p=>p.id===product.id).archivedAt).toBeTruthy();
 expect(backend.patches[0].inventoryMovements??[]).toEqual([]);
 await page.getByPlaceholder('Buscar por código, producto, categoría...').fill(product.code);
 await expect(row).toBeVisible();await expect(row.locator('td').nth(5).locator('.stock')).toHaveText(String(product.stock));
 await expect(page.locator('.inventory-products-table').getByText('Producto eliminado',{exact:true})).toHaveCount(0);
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 await page.getByRole('textbox',{name:'Buscar o escanear código de producto'}).fill(product.code);
 await expect(page.locator('.pos-result-copy').getByText(product.name,{exact:false})).toHaveCount(0);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Reactivar '+product.name,exact:true}).click();
 await expect(page.getByRole('button',{name:'Desactivar '+product.name,exact:true})).toBeVisible();
 await expect.poll(backend.commits).toBe(2);
 await expect(page.locator('.inventory-products-table tbody tr').filter({has:page.getByRole('button',{name:'Desactivar '+product.name,exact:true})})).toHaveAttribute('data-product-status','active');
 const restored=backend.patches[1].products.find(p=>p.id===product.id);
 expect(restored.archivedAt).toBeFalsy();expect(restored.archiveReason).toBeFalsy();expect(restored.stock).toBe(product.stock);
 expect(backend.patches[1].inventoryMovements??[]).toEqual([]);
 await expect(page.getByRole('button',{name:/Ver productos eliminados/})).toBeVisible();
});

test('registered account rows align role, access and action columns without mobile overflow',async({page})=>{
 const backend=await setup(page);backend.release();
 const base={email:'test@users.farmi.invalid',username:'test-user',name:'Cuenta de prueba',role:'Ventas',permissions:['ventas'],active:true,createdAt:'2026-12-01',lastSignInAt:null,emailConfirmed:true,isAdmin:false};
 const users=[{...base,id:'11111111-2222-4333-8444-555555555555'},{...base,id:'22222222-2222-4333-8444-555555555555',name:'Administrador de prueba',role:'Administrador',isAdmin:true,username:undefined,email:'admin@example.invalid'}];
 await page.route('**/api/admin-users',async route=>{
  const body=route.request().postDataJSON();
  if(body.action==='status')return route.fulfill({json:{isAdmin:true}});
  if(body.action==='list')return route.fulfill({json:{users}});
  return route.fulfill({status:400,json:{error:'Unexpected write'}});
 });
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('button',{name:'Usuarios y permisos',exact:true}).click();
 const list=page.locator('.managed-accounts-card');await expect(list.locator('.admin-managed-user')).toHaveCount(2);
 for(const width of [1440,1280,768,390,320]){
  await page.setViewportSize({width,height:900});
  const rows=await list.locator('.admin-managed-user').evaluateAll(nodes=>nodes.map(row=>{
   const rect=node=>node.getBoundingClientRect().toJSON();
   const controls=row.querySelector('.access-user-controls');
   return {frame:rect(row),identity:getComputedStyle(row.querySelector('.access-user-identity')).textAlign,items:[...controls.children].map(node=>rect(node.matches('label.managed-account-role')?node.querySelector('select'):node))};
  }));
  for(const row of rows){
   expect(row.identity).toBe('left');expect(row.items).toHaveLength(4);
   for(const item of row.items){expect(item.left).toBeGreaterThanOrEqual(row.frame.left-1);expect(item.right).toBeLessThanOrEqual(row.frame.right+1);}
   if(width>=1280)for(const item of row.items)expect(item.bottom).toBeCloseTo(row.items[0].bottom,0);
  }
  for(let index=0;index<4;index++){
   expect(rows[0].items[index].left).toBeCloseTo(rows[1].items[index].left,0);
   expect(rows[0].items[index].width).toBeCloseTo(rows[1].items[index].width,0);
  }
 }
 expect(backend.commits()).toBe(0);
});

test('column filters use the entire inventory before pagination and keep exports consistent',async({page})=>{
 const products=Array.from({length:60},(_,i)=>({...product,id:i+100,code:'COLUMN-'+i,name:'Producto columna '+i,stock:i+1}));
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Filtrar columna Stock',exact:true}).click();
 const menu=page.getByRole('dialog',{name:'Filtro de Stock',exact:true});
 await menu.getByRole('button',{name:'Descendente',exact:true}).click();
 await menu.getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(page.locator('.inventory-products-table tbody tr').first()).toContainText('Producto columna 59');
 await page.getByRole('button',{name:'Filtrar columna Stock',exact:true}).click();
 await menu.getByRole('checkbox',{name:'Todos los valores',exact:true}).uncheck();
 await menu.getByRole('textbox',{name:'Buscar valores de Stock',exact:true}).fill('60');
 await menu.getByRole('checkbox',{name:'60',exact:true}).check();
 await menu.getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(page.locator('.inventory-products-table tbody tr')).toHaveCount(1);
 await expect(page.locator('.inventory-products-table tbody tr')).toContainText('Producto columna 59');
 await expect(page.getByRole('navigation',{name:'Paginación superior',exact:true})).toContainText('1–1 de 1');
 await page.getByRole('button',{name:'Filtrar columna Stock',exact:true}).click();
 await menu.getByRole('button',{name:'Limpiar',exact:true}).click();
 await expect(page.locator('.inventory-products-table tbody tr')).toHaveCount(25);
 expect(backend.commits()).toBe(0);
});

test('unavailable demand uses one grouped list and edits individual requests independently',async({page})=>{
 const a={id:201,name:'Producto demanda A',presentation:'Caja x 10',quantity:2,notes:'Primera solicitud',requestedAt:'2026-12-09T12:00:00Z',status:'Pendiente'};
 const fixture={...empty,missingProductRequests:[a,{...a,id:202,quantity:3,notes:'Segunda solicitud',requestedAt:'2026-12-10T12:00:00Z',status:'Comprado'},{...a,id:203,name:'Producto demanda B',quantity:1,notes:'Nota única'}]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();await openPos(page);
 await visualNavigate(page,'Reportes e impresión',null,'Reportes e impresión',false);
 await page.getByLabel('Tipo de reporte').selectOption('demanda');
 const table=page.locator('.demand-unified-table');
 await expect(table.locator('.demand-group-row')).toHaveCount(2);
 await expect(page.getByRole('heading',{name:'Solicitudes y seguimiento de compras',exact:true})).toHaveCount(0);
 const group=table.locator('.demand-group-row').filter({hasText:'Producto demanda A'});
 await expect(group.locator('td').nth(2)).toHaveText('2');await expect(group.locator('td').nth(3)).toHaveText('5');await expect(group.locator('td').nth(5)).toHaveText('1');await expect(group).toContainText('Estados mixtos');
 await group.getByRole('button',{name:'Ver solicitudes de Producto demanda A',exact:true}).click();
 await expect(table.locator('.demand-request-row')).toHaveCount(2);
 await table.getByRole('combobox',{name:'Estado de Producto demanda A · solicitud 201',exact:true}).selectOption('Comprado');
 await expect(group.locator('td').nth(5)).toHaveText('0');await expect(group).toContainText('Comprado');
 await expect.poll(()=>fixture.missingProductRequests.find(r=>r.id===201)?.status).toBe('Comprado');
 expect(fixture.missingProductRequests.find(r=>r.id===203)?.status).toBe('Pendiente');
 await group.getByRole('button',{name:'Ocultar solicitudes de Producto demanda A',exact:true}).click();
 await expect(table.locator('.demand-request-row')).toHaveCount(0);
 await table.getByRole('button',{name:'Filtrar columna Estado',exact:true}).click();
 const filter=page.getByRole('dialog',{name:'Filtro de Estado',exact:true});
 await filter.getByRole('checkbox',{name:'Todos los valores',exact:true}).uncheck();
 await filter.getByRole('checkbox',{name:'Comprado',exact:true}).check();
 await filter.getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(table.locator('.demand-group-row')).toHaveCount(1);
 await expect(table.locator('.demand-group-row')).toContainText('Producto demanda A');
});

test('Weekly dashboard keeps returns below zero and shows the chosen day without saving',async({page})=>{
 const date=new Date().toISOString();
 const yesterday=new Date(Date.now()-86400000).toISOString();
 const fixture={...empty,sales:[{id:12,date:yesterday,total:115,taxTotal:15,cost:50,profit:50,payment:'Efectivo',type:'minorista',items:[]}],
  saleAdjustments:[{id:22,saleId:12,date,invoiceNumber:'F-12',type:'Devolución parcial',reason:'Prueba',items:[],amount:23,netAmount:20,paymentMethod:'Efectivo'}]};
 const backend=await setup(page,{fixture});backend.release();
 await page.goto('/');
 await page.getByRole('combobox',{name:'Tipo de gráfico'}).selectOption('bars');
 const plot=page.getByRole('group',{name:'Consultar ventas por día'});
 const days=plot.getByRole('button');
 await expect(days).toHaveCount(7);
 await expect(page.locator('.weekly-amount strong')).toContainText('20.00');
 const base=await plot.locator('.weekly-baseline').boundingBox();
 const negative=await plot.locator('.negative').boundingBox();
 expect(Math.abs(negative.y-base.y)).toBeLessThan(2);
 await days.nth(5).focus();await page.keyboard.press('Enter');
 await expect(page.locator('.weekly-amount strong')).toContainText('100.00');
 await page.setViewportSize({width:390,height:844});
 await days.nth(4).click();
 await expect(page.locator('.weekly-amount strong')).toContainText('0.00');
 expect(backend.commits()).toBe(0);
});

test('Inventory product actions sit beside PDF download with responsive spacing',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.goto('/');
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 const heading=page.locator('.inventory-list-heading');
 const pdf=heading.locator('.download-split');
 const labels=heading.getByRole('button',{name:/^Imprimir etiquetas/});
 const add=heading.getByRole('button',{name:'Nuevo producto',exact:true});
 await expect(labels).toBeDisabled();
 await expect(add).toBeVisible();
 await expect(page.getByRole('button',{name:'Nuevo producto',exact:true})).toHaveCount(1);
 for(const width of [1440,1280,768,390,320]){
  await page.setViewportSize({width,height:844});
  const cards=await Promise.all([pdf.boundingBox(),labels.boundingBox(),add.boundingBox()]);
  const bounds=await heading.boundingBox();
  for(const box of cards){
   expect(box.x).toBeGreaterThanOrEqual(bounds.x-1);
   expect(box.x+box.width).toBeLessThanOrEqual(bounds.x+bounds.width+1);
  }
  if(width>=1280){
   for(let i=1;i<cards.length;i++){
    expect(Math.abs(cards[i].y+cards[i].height/2-cards[0].y-cards[0].height/2)).toBeLessThan(3);
    expect(cards[i].x-(cards[i-1].x+cards[i-1].width)).toBeGreaterThanOrEqual(6);
   }
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
 }
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('checkbox',{name:'Seleccionar '+product.name,exact:true}).check();
 await expect(labels).toHaveText(/Imprimir etiquetas \(1\)/);
 await expect(labels).toBeEnabled();
 await labels.click();
 await expect(page.locator('.labels-modal')).toBeVisible();
 await page.keyboard.press('Escape');
 if(await page.locator('.labels-modal').isVisible())await page.locator('.labels-modal').getByRole('button',{name:'Cerrar ventana',exact:true}).click();
 await add.click();
 await expect(page.locator('.product-edit-modal')).toBeVisible();
 await page.locator('.product-edit-modal').getByRole('button',{name:'Cancelar',exact:true}).click();
 expect(backend.commits()).toBe(0);
});

test('Inventory sidebar removes in-page navigation and export actions fit the heading',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.goto('/');
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 for(const width of [1440,1280,768,390,320]){
  await page.setViewportSize({width,height:844});
  await expect(page.locator('.inventory-page .inventory-tabs-bar')).toHaveCount(0);
  await expect(page.getByRole('textbox',{name:'Buscar en inventario',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
  if(width>=1280){
   const title=await page.locator('.inventory-list-heading-copy').boundingBox();
   const actions=await page.locator('.inventory-list-heading .list-export-actions').boundingBox();
   expect(actions.x).toBeGreaterThanOrEqual(title.x+title.width);
   expect(Math.abs(actions.y+actions.height/2-title.y-title.height/2)).toBeLessThan(3);
  }
 }
 expect(backend.commits()).toBe(0);
});

test('POS and standard invoice share the unified history and reprint an existing order without writes',async({page})=>{
 const date=new Date().toISOString();
 const base={date,payment:'Efectivo',total:20,cost:10,profit:10,items:[]};
 const orders=[{id:1,number:'PED-UNIFICADO-01',date,updatedAt:date,status:'Facturado',invoiceId:2,customer:'Cliente de pedido',total:20,items:[{...product,qty:1,price:20}]}];
 const sales=[{...base,id:1,type:'minorista',invoiceNumber:'POS-UNIFICADO-01'},{...base,id:2,type:'factura_estandar',invoiceNumber:'EST-UNIFICADO-02'}];
 const backend=await setup(page,{fixture:{...empty,orders,sales}});backend.release();
 await openPos(page);
 for(const [parent,child,title] of [['POS Venta',null,'POS Venta'],['Facturación','Facturación estándar','Facturación estándar']]){
  if(child)await visualNavigate(page,parent,child,title,false);
  await page.getByRole('button',{name:/Historial de documentos/}).click();
  const dialog=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
  await expect(dialog.locator('tbody tr')).toHaveCount(3);
  await expect(dialog.getByText('PED-UNIFICADO-01',{exact:true})).toBeVisible();
  await expect(dialog.getByText('POS-UNIFICADO-01',{exact:true})).toBeVisible();
  await expect(dialog.getByText('EST-UNIFICADO-02',{exact:true})).toBeVisible();
  await dialog.getByLabel('Tipo de documento').selectOption('order');
  await expect(dialog.locator('tbody tr')).toHaveCount(1);
  await dialog.getByRole('button',{name:'Ver detalle',exact:true}).click();
  await expect(dialog.getByText('Factura asociada: EST-UNIFICADO-02')).toBeVisible();
  await dialog.getByRole('button',{name:'Reimprimir pedido',exact:true}).click();
  await page.getByRole('dialog',{name:'Imprimir pedido',exact:true}).getByRole('button',{name:'Imprimir',exact:true}).click();
  await expect(page.locator('iframe[data-print-called="yes"]').last().contentFrame().locator('.receipt')).toContainText('PED-UNIFICADO-01');
  await dialog.getByRole('button',{name:'Cerrar historial',exact:true}).click();
 }
 expect(backend.commits()).toBe(0);
});

test('Farmi calendar preserves native date values, bounds and form handlers',async({page})=>{
 const backend=await setup(page,{fixture:empty});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 const date=page.locator('#standard-invoice-date');
 const due=page.locator('#standard-invoice-max-date');
 await date.fill('2026-12-12');
 await due.fill('2026-12-15');
 await due.press('Alt+ArrowDown');
 const calendar=page.locator('.farmi-calendar-popup:popover-open');
 await expect(calendar).toBeVisible();
 await expect(calendar.getByLabel('Mes',{exact:true})).toHaveValue('11');
 await expect(calendar.getByLabel('Año',{exact:true})).toHaveValue('2026');
 await expect(calendar.getByRole('button',{name:'11/12/2026',exact:true})).toBeDisabled();
 await calendar.getByRole('button',{name:'18/12/2026',exact:true}).click();
 await expect(due).toHaveValue('2026-12-18');
 await expect(calendar).toHaveCount(0);
 await due.press('Alt+ArrowDown');
 await expect(calendar.getByRole('button',{name:'18/12/2026',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.keyboard.press('Escape');
 await expect(calendar).toHaveCount(0);
 await date.click({position:{x:Math.max(1,(await date.boundingBox()).width-12),y:12}});
 await expect(calendar).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(date).toHaveValue('2026-12-12');
 expect(backend.commits()).toBe(0);
});


test('product multiple lots persist independently and active edits reconcile inventory',async({page})=>{
 const fixture={...structuredClone(empty),inventoryLots:[],lotKardex:[],fefoProductIds:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();
 const modal=page.locator('.product-edit-modal');
 await modal.getByRole('textbox',{name:'Nombre del producto',exact:true}).fill('Producto varios lotes');
 const fillLot=async(i,code,date,qty)=>{await modal.getByLabel('Número de lote '+i,{exact:true}).fill(code);await modal.getByLabel('Vencimiento del lote '+i,{exact:true}).fill(date);await modal.getByLabel('Cantidad del lote '+i,{exact:true}).fill(String(qty));};
 await modal.getByRole('button',{name:'Agregar lote',exact:true}).click();await fillLot(1,'L-01','2099-08-01',12);
 await modal.getByRole('button',{name:'Agregar lote',exact:true}).click();await fillLot(2,'L-02','2099-06-01',8);
 await modal.getByRole('button',{name:'Agregar lote',exact:true}).click();await modal.getByRole('button',{name:'Eliminar lote 3',exact:true}).click();
 await expect(modal.getByText('Existencia total: 20',{exact:true})).toBeVisible();
 await modal.getByRole('button',{name:'Guardar producto',exact:true}).click();await expect(modal).toHaveCount(0);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const p=fixture.products.find(p=>p.name==='Producto varios lotes');expect(p).toMatchObject({stock:20,lot:'L-02',expiry:'2099-06-01'});
 const original=structuredClone(fixture.inventoryLots.filter(l=>l.productId===p.id));expect(original.map(l=>[l.lotCode,l.expiry,l.quantityRemaining])).toEqual([['L-01','2099-08-01',12],['L-02','2099-06-01',8]]);
 expect(fixture.fefoProductIds).toContain(p.id);expect(fixture.lotKardex.filter(m=>m.productId===p.id)).toHaveLength(2);
 await page.getByRole('button',{name:'Editar Producto varios lotes',exact:true}).click();
 await modal.getByRole('button',{name:'Agregar lote',exact:true}).click();await fillLot(1,'L-03','2099-09-01',5);
 await modal.getByLabel('Motivo de entrada de los lotes',{exact:true}).fill('Conteo de prueba');
 await expect(modal.getByText('Existencia total: 25',{exact:true})).toBeVisible();
 await modal.getByRole('button',{name:'Guardar producto',exact:true}).click();await expect(modal).toHaveCount(0);
 await expect.poll(()=>fixture.products.find(x=>x.id===p.id)?.stock).toBe(25);
 expect(fixture.inventoryLots.filter(l=>l.productId===p.id).slice(0,2)).toEqual(original);
 expect(fixture.inventoryLots.find(l=>l.lotCode==='L-03')).toMatchObject({quantityRemaining:5,opening:false});
 expect(fixture.inventoryMovements.at(-1)).toMatchObject({productId:p.id,stockBefore:20,stockAfter:25,quantity:5,type:'Ajuste'});
});


test('Farmi UX navigation searches authorized modules and preserves workspace navigation',async({page})=>{
 const backend=await setup(page,{fixture:structuredClone(empty)});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible({timeout:20000});
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 const quick=page.getByRole('region',{name:'Accesos rápidos del Dashboard'});
 await expect(quick.getByRole('button',{name:'Abrir Inventario',exact:true})).toBeVisible();
 await quick.getByRole('button',{name:'Abrir Inventario',exact:true}).click();
 await expect(page.locator('.topbar h1')).toHaveText('Inventario');
 await expect(page.locator('#inventory-subnav').getByRole('button',{name:'Productos',exact:true})).toHaveAttribute('aria-current','page');
 await page.keyboard.press('Control+k');
 const dialog=page.getByRole('dialog',{name:'Buscar en Farmi',exact:true});
 await expect(dialog).toBeVisible();
 const search=dialog.getByRole('combobox',{name:'Buscar módulo o registro'});
 await expect(search).toBeFocused();
 await search.fill('facturacion estandar');
 await expect(dialog.getByRole('option')).toHaveCount(1);
 await search.press('Enter');
 await expect(dialog).not.toBeVisible();
 await expect(page.locator('.topbar h1')).toHaveText('Facturación estándar');
 await expect(page.getByRole('button',{name:'Ir a pestaña Productos',exact:true})).toBeVisible();
 await page.getByRole('switch').click();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await page.setViewportSize({width:390,height:844});
 const trigger=page.getByRole('button',{name:'Buscar en Farmi',exact:true});
 await trigger.click();await expect(dialog).toBeVisible();
 await search.fill('nombre que no existe');await expect(dialog.getByText('No hay coincidencias. Prueba con otro nombre o código.')).toBeVisible();
 await search.fill('lotes');await expect(dialog.getByRole('option',{name:/Inventario/})).toBeVisible();
 const bounds=await dialog.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(390);
 await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(trigger).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 expect(backend.commits()).toBe(0);
});

test('Testing local encrypted backup downloads ciphertext and checks saved file without upload',async({page},testInfo)=>{
 test.skip(process.env.VITE_FARMI_CURRENT_BACKUP_EXPORT!=='true','Local export flag required');
 const backend=await setup(page,{fixture:structuredClone(empty)});backend.release();
 const payloadText=JSON.stringify({format:'farmi-logical-backup-v1',erp_state:[],shared_inventory:[],account_workspaces:[],invoice_registry:[],inventory_audit:[],commercial_audit:[],collection_receipts:[],hr_employees:[],hr_attendance:[],hr_leave_requests:[],account_roles:[],marker:'SINTETICO-NO-REAL'});
 const checksum=createHash('sha256').update(payloadText).digest('hex'),password='Frase ficticia para archivo 2026!';
 const cors={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'};
 let exports=0;
 await page.route('**/rest/v1/rpc/farmi_backup_history',route=>route.fulfill({status:route.request().method()==='OPTIONS'?204:200,headers:cors, ...(route.request().method()==='OPTIONS'?{body:''}:{json:{backups:[],scheduled:false,lastAutomaticStatus:'failed',storedBytes:0,limitBytes:400*1024*1024}})}));
 await page.route('**/rest/v1/rpc/farmi_export_current_backup_verified',route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
  exports++;expect(route.request().postData()??'').not.toContain(password);
  return route.fulfill({status:200,headers:cors,json:{format:'farmi-verified-export-v1',id:'11111111-1111-4111-8111-111111111111',checksum,payloadText,payloadFormat:'farmi-logical-backup-v1',createdAt:'2026-12-29T00:00:00Z',invoiceCount:0}});
 });
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Copias de seguridad',exact:true}).click();
 const area=page.locator('.farmi-backup-settings');
 await area.getByRole('button',{name:'Descargar copia cifrada'}).click();
 await area.getByLabel('Frase de cifrado',{exact:true}).fill(password);
 await area.getByLabel('Repetir frase',{exact:true}).fill(password);
 const downloading=page.waitForEvent('download');await area.getByRole('button',{name:'Cifrar y descargar'}).click();const download=await downloading;
 const dest=testInfo.outputPath('synthetic-encrypted.farmi.json');await download.saveAs(dest);
 const {readFile}=await import('node:fs/promises'),raw=await readFile(dest,'utf8');
 expect(raw).not.toContain('SINTETICO-NO-REAL');expect(raw).not.toContain(password);expect(JSON.parse(raw).format).toBe('farmi-local-encrypted-backup-v1');
 await area.getByRole('button',{name:'Verificar copia cifrada'}).click();await area.getByLabel('Archivo cifrado').setInputFiles(dest);await area.getByLabel('Frase de cifrado',{exact:true}).fill(password);await area.getByRole('button',{name:'Comprobar archivo'}).click();
 await expect(page.getByText('Copia cifrada verificada',{exact:true})).toBeVisible();expect(exports).toBe(1);expect(backend.commits()).toBe(0);
 // Cross-language verification is performed separately on this synthetic file.
});

test('POS Venta label is consistent in sidebar, workspace, search and module settings',async({page})=>{
 const backend=await setup(page,{fixture:structuredClone(empty)});backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 const side=page.locator('.sidebar');await expect(side.getByRole('button',{name:'POS Venta',exact:true})).toBeVisible();
 await expect(side.getByRole('button',{name:'Ventas / POS',exact:true})).toHaveCount(0);
 await page.getByRole('region',{name:'Accesos rápidos del Dashboard'}).getByRole('button',{name:'Abrir POS Venta',exact:true}).click();
 await expect(page.locator('.topbar h1')).toHaveText('POS Venta');
 await expect(page.getByRole('textbox',{name:'Buscar o escanear código de producto'})).toBeVisible();
 await page.getByRole('button',{name:'Buscar en Farmi',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Buscar en Farmi',exact:true});
 const search=dialog.getByRole('combobox',{name:'Buscar módulo o registro'});
 await search.fill('Ventas / POS');await expect(dialog.getByRole('option',{name:/POS Venta/})).toBeVisible();await search.press('Enter');
 await expect(page.locator('.topbar h1')).toHaveText('POS Venta');
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Módulos',exact:true}).click();
 await expect(page.getByRole('navigation',{name:'Módulos configurables'}).getByRole('button',{name:'Configurar POS Venta',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Ir a pestaña POS Venta',exact:true}).click();
 await expect(page.locator('.topbar h1')).toHaveText('POS Venta');expect(backend.commits()).toBe(0);
});

test('Farmi UX navigation only indexes authorized HR modules',async({page})=>{
 const backend=await setup(page,{hr:true});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'Buscar en Farmi',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Buscar en Farmi',exact:true});await expect(dialog).toBeVisible();
 await expect(dialog.getByRole('option',{name:/Recursos Humanos/})).toBeVisible();
 await dialog.getByRole('combobox').fill('inventario');await expect(dialog.getByRole('option')).toHaveCount(0);
 await expect(dialog.getByRole('status')).toHaveText('0 coincidencias');
 expect(backend.commits()).toBe(0);
});


test('Farmi operational UX: POS search and quantity actions preserve the draft',async({page})=>{
 const fixture=structuredClone({...empty,products:[product,{...product,id:2,code:'AUDIT-TAX',name:'Producto gravado de prueba',taxEnabled:true,taxRate:15,priceIncludesTax:false}]});
 const backend=await setup(page,{fixture});backend.release();
 await page.setViewportSize({width:1440,height:900});
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto',exact:true});
 await search.fill(product.code);await search.press('Enter');
 const row=page.locator('.cart-row').filter({hasText:product.name});
 await expect(row).toBeVisible();
 await row.getByRole('button',{name:'Aumentar cantidad de '+product.name,exact:true}).click();
 await expect(row.locator('.qty b')).toHaveText('2');
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill('sin coincidencia');await search.press('Escape');await expect(search).toHaveValue('');
 await search.fill('otra búsqueda');await page.getByRole('button',{name:'Limpiar búsqueda de ventas',exact:true}).click();
 await expect(search).toBeFocused();await expect(search).toHaveValue('');await expect(row.locator('.qty b')).toHaveText('2');
 await page.keyboard.press('Control+k');
 const dialog=page.getByRole('dialog',{name:'Buscar en Farmi',exact:true});await expect(dialog).toBeVisible();
 const command=dialog.getByRole('combobox',{name:'Buscar módulo o registro'});await expect(command).toBeFocused();
 await page.keyboard.press('F2');await expect(command).toBeFocused();await page.keyboard.press('Escape');
 await search.fill('AUDIT-TAX');await search.press('Enter');
 await expect(page.locator('#pos-tax-review')).toHaveCount(0);
 await expect(page.locator('.pos-summary-tax strong')).toContainText('3.00');
 await expect(page.locator('.checkout-grand-total strong')).toContainText('63.00');
 await page.getByRole('button',{name:'Quitar Producto gravado de prueba',exact:true}).click();
 await expect(page.locator('#pos-tax-review')).toHaveCount(0);
 await expect(row.locator('.qty b')).toHaveText('2');
 expect(backend.commits()).toBe(0);
});

test('Farmi operational UX: invoice FEFO display and inventory filter reset',async({page})=>{
 const lot={id:'ux-lot',productId:product.id,lotCode:'UX-LOT',expiry:'2099-10-31',receivedAt:'2026-12-01T12:00:00Z',supplier:'Prueba',unitCost:10,quantityReceived:5,quantityRemaining:5,sourceReference:'UX-AUDIT',opening:true};
 const opening={id:'ux-opening',lotId:lot.id,productId:product.id,productName:product.name,lotCode:lot.lotCode,expiry:lot.expiry,type:'Apertura',quantity:5,stockBefore:0,stockAfter:5,unitCost:10,reference:'UX-AUDIT',date:'2026-12-01T12:00:00Z'};
 const backend=await setup(page,{fixture:structuredClone({...empty,inventoryLots:[lot],lotKardex:[opening],fefoProductIds:[product.id]})});backend.release();
 await page.setViewportSize({width:1440,height:900});
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 const search=page.getByRole('textbox',{name:'Buscar producto',exact:true});
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill(product.code);
 const result=page.locator('.invoice-product-add').filter({hasText:product.name});
 await expect(result).toContainText('Vencimiento: controlado por lotes FEFO');
 await result.click();
 const line=page.locator('.sales-document-line').filter({hasText:product.name});
 await expect(line).toContainText('Vencimiento: controlado por lotes FEFO');
 await search.fill('sin coincidencia');await search.press('Escape');
 await expect(search).toHaveValue('');await expect(line).toBeVisible();
 await page.getByRole('spinbutton',{name:'Cantidad de '+product.name,exact:true}).focus();
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 const inventorySearch=page.getByRole('textbox',{name:'Buscar en inventario',exact:true});
 await page.keyboard.press('F2');await expect(inventorySearch).toBeFocused();
 await inventorySearch.fill('sin coincidencia');
 await expect(page.locator('.farmi-inventory-search-row .count')).toHaveText('0 productos');
 await page.getByRole('checkbox',{name:'Sin ubicación',exact:true}).check();
 const reset=page.getByRole('button',{name:'Restablecer filtros',exact:true});
 await expect(reset).toBeVisible();await reset.click();
 await expect(inventorySearch).toHaveValue('');await expect(page.getByRole('checkbox',{name:'Sin ubicación',exact:true})).not.toBeChecked();
 await expect(page.locator('.farmi-inventory-search-row .count')).toHaveText('1 productos');
 await expect(reset).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});
 await inventorySearch.fill(product.name);await expect(reset).toBeVisible();
 const rect=await reset.boundingBox();expect(rect.x+rect.width).toBeLessThanOrEqual(391);
 await page.getByRole('button',{name:'Limpiar búsqueda de inventario',exact:true}).click();
 await expect(inventorySearch).toHaveValue('');await expect(reset).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('Farmi directory UX: shared search, keyboard, supplier form and draft safety',async({page})=>{
 test.setTimeout(90000);
 const supplier={id:71,code:'PROV-071',name:'Droguería José',contact:'Ana Núñez',phone:'00000000',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const customer={id:90,code:'CLI-090',name:'María Núñez',phone:'00000000',documentNumber:'0801199900001',creditLimit:0,active:true,notes:''};
 const fixture=structuredClone({...empty,customers:[customer,{...customer,id:91,code:'CLI-091',name:'Otro cliente',documentNumber:'',active:false}],suppliers:[supplier,{...supplier,id:72,code:'PROV-072',name:'Otro proveedor',contact:'',active:false}]});
 const backend=await setup(page,{fixture});backend.release();
 await page.setViewportSize({width:1440,height:900});
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 const customers=page.locator('.customers-page:visible');
 const search=customers.getByRole('textbox',{name:'Buscar clientes',exact:true});
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill('nunez maria');await expect(customers.locator('.directory-search-toolbar .count')).toHaveText('1 de 2 clientes');
 await search.fill(customer.documentNumber);await expect(customers.getByText(customer.name,{exact:true})).toBeVisible();
 await search.press('Escape');await expect(search).toHaveValue('');
 const stateFilter=customers.getByRole('combobox',{name:'Filtrar clientes por estado'});
 const stateCaption=await customers.locator('.farmi-default-filter-label').filter({hasText:/^Estado$/}).boundingBox();
 expect(stateCaption).not.toBeNull();await page.mouse.click(stateCaption.x+stateCaption.width/2,stateCaption.y+stateCaption.height/2);
 await expect(stateFilter).not.toBeFocused();await expect(stateFilter).toHaveValue('Todos');
 await stateFilter.selectOption('Inactivo');
 await search.fill('maria');await expect(customers.getByText('No se encontraron clientes')).toBeVisible();
 await customers.getByRole('button',{name:'Limpiar filtros',exact:true}).click();await expect(search).toHaveValue('');
 await expect(customers.locator('.directory-search-toolbar .count')).toHaveText('2 de 2 clientes');
 const customerRow=customers.getByRole('button',{name:'Ver información de '+customer.name+'. Doble clic para editar.',exact:true});
 await customerRow.focus();await page.keyboard.press('Space');
 await page.getByRole('dialog',{name:'Información de '+customer.name,exact:true}).getByRole('button',{name:'Cerrar',exact:true}).click();
 await customers.getByRole('button',{name:'Nuevo cliente',exact:true}).click();
 const customerModal=page.getByRole('dialog',{name:'Registrar nuevo cliente',exact:true});
 const customerName=customerModal.getByPlaceholder('Nombre de cliente o razón social');
 await expect(customerName).toBeFocused();await page.keyboard.press('F2');await expect(customerName).toBeFocused();
 await customerModal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await visualNavigate(page,'Compras','Registros de proveedores','Proveedores',false);
 const suppliers=page.locator('.suppliers-page:visible');
 const vendorSearch=suppliers.getByRole('textbox',{name:'Buscar proveedores',exact:true});
 await page.keyboard.press('F2');await expect(vendorSearch).toBeFocused();
 await vendorSearch.fill('jose nunez');await expect(suppliers.locator('.directory-search-toolbar .count')).toHaveText('1 de 2 proveedores');
 const vendorRow=suppliers.getByRole('row',{name:'Ver información de '+supplier.name+'. Doble clic para editar.',exact:true});
 await vendorRow.focus();await page.keyboard.press('Enter');
 await page.getByRole('dialog',{name:supplier.name,exact:true}).getByRole('button',{name:'Cerrar',exact:true}).click();
 // The row still opens details by keyboard; double-click opens the edit form directly.
 await vendorRow.dblclick();
 await expect(page.getByRole('dialog',{name:'Editar proveedor',exact:true})).toBeVisible();
 await page.getByRole('dialog',{name:'Editar proveedor',exact:true}).getByRole('button',{name:'Cancelar',exact:true}).click();
 await suppliers.getByRole('button',{name:'Limpiar búsqueda de proveedores',exact:true}).click();
 await expect(vendorSearch).toBeFocused();await expect(vendorSearch).toHaveValue('');
 await suppliers.getByRole('button',{name:'Nuevo proveedor',exact:true}).click();
 const supplierModal=page.getByRole('dialog',{name:'Nuevo proveedor',exact:true});
 await expect(supplierModal).toHaveClass(/customer-form-modal/);
 const vendorName=supplierModal.getByPlaceholder('Nombre de la droguería o distribuidora');
 await expect(vendorName).toBeFocused();
 await page.keyboard.press('F2');await expect(vendorName).toBeFocused();
 await supplierModal.getByLabel('Condiciones de pago',{exact:true}).selectOption('Crédito a 30 días');
 await expect(supplierModal.getByLabel('Condiciones de pago',{exact:true})).toHaveValue('Crédito a 30 días');
 await page.setViewportSize({width:390,height:844});
 const footer=supplierModal.locator('.customer-form-footer');await footer.scrollIntoViewIfNeeded();
 const box=await footer.boundingBox();expect(box.x).toBeGreaterThanOrEqual(-1);expect(box.x+box.width).toBeLessThanOrEqual(391);expect(box.y+box.height).toBeLessThanOrEqual(846);
 await supplierModal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.setViewportSize({width:1440,height:900});
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const panel=page.locator('#purchases-panel:visible');
 const supplierPicker=panel.getByRole('combobox',{name:'Buscar proveedor',exact:true});
 await supplierPicker.fill('drogueria jose');await panel.getByRole('option',{name:/Droguería José/}).click();await expect(supplierPicker).toHaveValue(supplier.name);
 const purchaseSearch=panel.getByRole('textbox',{name:'Buscar producto para compra',exact:true});
 await page.keyboard.press('F2');await expect(purchaseSearch).toBeFocused();
 await purchaseSearch.fill(product.code);await panel.getByRole('button',{name:'Agregar '+product.name+' a la compra',exact:true}).click();
 const line=panel.locator('.purchase-row').filter({hasText:product.name});await expect(line).toBeVisible();
 await purchaseSearch.fill('sin coincidencia');await purchaseSearch.press('Escape');await expect(purchaseSearch).toHaveValue('');await expect(line).toBeVisible();
 await visualNavigate(page,'Compras','Lista de compras','Lista de compras',false);
 const history=page.locator('#purchases-panel:visible');
 const historySearch=history.getByRole('textbox',{name:'Buscar compras',exact:true});
 await page.keyboard.press('F2');await expect(historySearch).toBeFocused();
 await historySearch.fill('sin coincidencia');await history.getByRole('button',{name:'Limpiar filtros',exact:true}).click();await expect(historySearch).toHaveValue('');
 expect(backend.commits()).toBe(0);
});

test('Farmi finance UX: accounts search, status and safe estimated payment balances',async({page})=>{
 test.setTimeout(90000);
 const customer='María Núñez',supplier='Droguería José';
 const fixture=structuredClone({...empty,receivables:[{id:101,saleId:201,customer,total:225.4,paid:0,date:'2026-12-01',dueDate:'2000-01-01'},{id:102,saleId:202,customer,total:30,paid:30,date:'2026-12-01',dueDate:'2000-01-01'}],payables:[{id:301,purchaseId:401,invoiceNumber:'F-401',supplier,total:225.4,paid:0,date:'2026-12-01',dueDate:'2000-01-01'}]});
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 const money=n=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
 await visualNavigate(page,'Finanzas','Cuentas por cobrar','Cuentas por cobrar',false);
 const c=page.locator('.farmi-receivables-page:visible'),search=c.getByRole('textbox',{name:'Cliente',exact:true});
 await page.keyboard.press('F2');await expect(search).toBeFocused();await search.fill('nunez maria');
 await c.getByRole('button',{name:/María Núñez/}).click();
 const invoices=c.locator('.receivables-invoices').first();
 await expect(invoices.locator('[data-state="overdue"]')).toHaveText('Vencida');
 await expect(invoices.locator('[data-state="paid"]')).toHaveText('Pagada');
 await invoices.getByRole('combobox',{name:'Estado de las facturas'}).selectOption('pagada');
 await expect(invoices.locator('tbody tr')).toHaveCount(1);await expect(invoices.locator('tbody')).toContainText('#202');
 await c.getByRole('button',{name:'Nuevo abono',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Nuevo abono',exact:true});
 const preview=dialog.getByRole('status',{name:'Saldo estimado después del movimiento'});
 await expect(preview).toContainText('—');
 const amount=dialog.getByLabel('Monto del abono',{exact:true});
 await amount.fill('25');await expect(preview).toContainText(money(200.4));
 await page.keyboard.press('F2');await expect(amount).toBeFocused();
 await dialog.getByRole('combobox',{name:'Medio de pago',exact:true}).selectOption('Transferencia');
 await expect(dialog.getByLabel('Referencia de transferencia *',{exact:true})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Registrar e imprimir recibo'})).toBeDisabled();
 await dialog.getByRole('combobox',{name:'Tipo de movimiento',exact:true}).selectOption('Nota de débito');
 await dialog.getByLabel('Monto de la nota de débito',{exact:true}).fill('300');
 await expect(preview).toContainText(money(525.4));
 await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.keyboard.press('F2');await search.press('Escape');await expect(search).toHaveValue('');
 await expect(c.locator('.receivables-customer-ledger')).toHaveCount(0);
 await visualNavigate(page,'Finanzas','Cuentas por pagar','Cuentas por pagar',false);
 const p=page.locator('.farmi-payables-page:visible'),vendor=p.getByRole('textbox',{name:'Proveedor',exact:true});
 await page.keyboard.press('F2');await expect(vendor).toBeFocused();await vendor.fill('jose drogueria');
 await p.getByRole('button',{name:/Droguería José/}).click();
 await p.getByRole('button',{name:'Nuevo pago',exact:true}).click();
 const pay=page.getByRole('dialog',{name:'Nuevo pago',exact:true});
 await pay.getByLabel('Monto del pago').fill('226');
 await expect(pay.getByRole('status',{name:'Saldo estimado después del movimiento'})).toContainText('—');
 await expect(pay.getByRole('button',{name:'Registrar pago',exact:true})).toBeDisabled();
 await pay.getByLabel('Monto del pago').fill('25');
 await expect(pay.getByRole('status',{name:'Saldo estimado después del movimiento'})).toContainText(money(200.4));
 await expect(pay.getByRole('button',{name:'Registrar pago',exact:true})).toBeEnabled();
 await page.setViewportSize({width:390,height:844});
 const footer=pay.locator('.modal-actions');await footer.scrollIntoViewIfNeeded();
 const box=await footer.boundingBox();expect(box.x).toBeGreaterThanOrEqual(-1);expect(box.x+box.width).toBeLessThanOrEqual(391);
 await pay.getByRole('button',{name:'Cancelar',exact:true}).click();
 expect(backend.commits()).toBe(0);
});

test('cash movement accepts lempiras and cents, corrects through immutable history, blocks closed and automatic rows',async({page})=>{
 const now=new Date().toISOString(),past=new Date(Date.now()-86400000).toISOString();
 const fixture=structuredClone({...empty,cashMovements:[{id:71,type:'Entrada',description:'Aporte inicial ficticio',category:'Aporte',amount:100.25,date:now},{id:72,type:'Salida',description:'Reembolso automático ficticio',category:'Banco',amount:8,date:now,refundAdjustmentId:4,refundPaymentMethod:'Transferencia'},{id:73,type:'Entrada',description:'Movimiento anterior ficticio',category:'Otros',amount:20,date:past}]});
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 await page.getByRole('button',{name:'Abrir movimiento de caja',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'Movimiento de caja',exact:true});
 const desc=panel.getByLabel('Descripción del movimiento',{exact:true}),amount=panel.getByLabel('Monto del movimiento',{exact:true});
 await desc.fill('Entrada nueva ficticia');await amount.fill('L 1,234.56');await panel.getByRole('button',{name:'Registrar',exact:true}).click();
 await expect(panel.getByText('Movimiento registrado.',{exact:true})).toBeVisible();
 expect(backend.patches.at(-1).cashMovements[0].amount).toBe(1234.56);
 await panel.getByRole('button',{name:'Editar movimiento Aporte inicial ficticio',exact:true}).click();
 await expect(amount).toHaveValue('100.25');await desc.fill('Aporte corregido ficticio');await amount.fill('L. 99,50');
 await panel.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await expect(panel.getByText('Movimiento corregido. El original queda en el historial.',{exact:true})).toBeVisible();
 const cash=backend.patches.at(-1).cashMovements;
 expect(cash.find(x=>x.id===71)).toEqual(fixture.cashMovements[0]);
 expect(cash.find(x=>x.cashCorrectionOf===71&&x.cashCorrectionKind==='reversal')).toMatchObject({amount:100.25,type:'Salida',category:'Aporte'});
 expect(cash.find(x=>x.cashCorrectionOf===71&&x.cashCorrectionKind==='replacement')).toMatchObject({amount:99.5,type:'Entrada',description:'Aporte corregido ficticio'});
 expect(cash).toHaveLength(6);await expect(panel.getByRole('button',{name:'Editar movimiento Aporte inicial ficticio',exact:true})).toHaveCount(0);
 await expect(panel.getByRole('button',{name:'Editar movimiento Reembolso automático ficticio',exact:true})).toHaveCount(0);
 await expect(panel.getByRole('button',{name:'Editar movimiento Movimiento anterior ficticio',exact:true})).toHaveCount(0);
 await expect(panel.getByRole('button',{name:'Editar movimiento Aporte corregido ficticio',exact:true})).toBeVisible();
 expect(backend.commits()).toBe(2);
 await page.getByRole('button',{name:'Cerrar movimiento de caja',exact:true}).click();
 await visualNavigate(page,'Finanzas','Movimientos de caja','Movimientos de caja',false);
 await expect(page.getByRole('button',{name:'Editar movimiento Aporte corregido ficticio',exact:true}).filter({visible:true})).toBeVisible();
});

test('cash shift correction scope protects prior shifts and fails closed on recheck',async({page})=>{
 test.skip(process.env.VITE_FARMI_CASH_SHIFTS!=='true','Isolated cash shift build');
 const date=new Date().toISOString();
 const fixture=structuredClone({...empty,cashMovements:[{id:71,type:'Entrada',description:'Turno anterior ficticio',category:'Aporte',amount:100,date},{id:72,type:'Entrada',description:'Turno actual ficticio',category:'Aporte',amount:50,date}]});
 const backend=await setup(page,{fixture});backend.release();
 let scope={enabled:true,eligibleIds:[72]},missing=false;
 await page.route('**/rest/v1/rpc/farmi_cash_movement_correction_scope',async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
  return route.fulfill({status:missing?404:200,headers,json:missing?{message:'RPC missing'}:scope});
 });
 await openPos(page);
 await page.getByRole('button',{name:'Abrir movimiento de caja',exact:true}).click();
 const panel=page.getByRole('dialog',{name:'Movimiento de caja',exact:true});
 const old=panel.getByRole('button',{name:'Editar movimiento Turno anterior ficticio',exact:true});
 const current=panel.getByRole('button',{name:'Editar movimiento Turno actual ficticio',exact:true});
 await expect(current).toBeEnabled();await expect(old).toHaveCount(0);
 await current.click(); await panel.getByLabel('Monto del movimiento',{exact:true}).fill('40');
 scope={enabled:true,eligibleIds:[]};
 await panel.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await expect(panel.getByText(/No se puede corregir: el turno original está cerrado/)).toBeVisible();
 expect(backend.commits()).toBe(0);
 await panel.getByRole('button',{name:'Cancelar edición',exact:true}).click();
 await expect(current).toHaveCount(0);
 missing=true;
 await page.getByRole('button',{name:'Cerrar movimiento de caja',exact:true}).click();
 await page.getByRole('button',{name:'Abrir movimiento de caja',exact:true}).click();
 await expect(panel.getByText(/No se pudo verificar el turno original/)).toBeVisible();
 await expect(current).toHaveCount(0);
 await expect(panel.getByRole('button',{name:'Registrar',exact:true})).toBeEnabled();
 expect(backend.commits()).toBe(0);
});

test('Farmi finance UX: closed cash uses saved amounts and searches preserve the draft',async({page})=>{
 test.setTimeout(90000);
 const date=new Date().toISOString(),closure={id:31,date,opening:200,cashSales:400,collections:50,expenses:100,supplierPayments:50,purchasesCash:0,expected:500,counted:480,difference:-20,note:'Arqueo de prueba'};
 const fixture=structuredClone({...empty,cashClosures:[closure],cashMovements:[{id:71,type:'Entrada',description:'Aporte de María',category:'Aporte',amount:999,date},{id:72,type:'Salida',description:'Retiro de prueba',category:'Retiro',amount:30,date}],expenses:[{id:91,description:'Alquiler de prueba',amount:100,category:'Alquiler',date,paymentMethod:'Efectivo'}]});
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 const money=n=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
 await visualNavigate(page,'Finanzas','Cierre de caja diario','Cierre de caja diario',false);
 const close=page.locator('.cash-closing-page:visible');await expect(close.locator('.cash-closing-metrics')).toContainText(money(500));
 await expect(close.getByLabel('Saldo inicial de caja',{exact:true})).toHaveValue('200');
 await expect(close.getByLabel('Efectivo contado',{exact:true})).toHaveValue('480');
 await expect(close.getByLabel('Efectivo contado',{exact:true})).toBeDisabled();
 await expect(close.locator('.cash-difference strong')).toHaveText(money(-20));
 await expect(close.getByLabel('Observaciones',{exact:true})).toHaveValue(closure.note);
 await expect(close.getByRole('button',{name:'Caja cerrada hoy'})).toBeDisabled();
 await expect(close.getByRole('button',{name:'Imprimir cierre'})).toBeEnabled();
 await visualNavigate(page,'Finanzas','Movimientos de caja','Movimientos de caja',false);
 const module=page.locator('.farmi-module-panel:not([data-workspace-inactive="true"])').filter({visible:true});
 const description=module.getByRole('textbox',{name:'Descripción del movimiento',exact:true});await description.fill('Borrador de caja');
 await expect(module.getByRole('button',{name:'Registrar',exact:true})).toBeDisabled();await expect(module.getByRole('button',{name:/Editar movimiento/})).toHaveCount(0);
 const search=module.getByRole('textbox',{name:'Buscar movimientos de caja',exact:true});
 await page.keyboard.press('F2');await expect(search).toBeFocused();await search.fill('maria aporte');
 await expect(module.locator('.farmi-finance-history-search .count')).toHaveText('1 de 2 registros');
 await expect(module.locator('.expense-row')).toHaveCount(1);
 await search.press('Escape');await expect(module.locator('.expense-row')).toHaveCount(2);await expect(description).toHaveValue('Borrador de caja');
 await visualNavigate(page,'Finanzas','Historial de cierres','Historial de cierres',false);
 const history=page.getByRole('textbox',{name:'Buscar cierres de caja',exact:true});await page.keyboard.press('F2');await expect(history).toBeFocused();
 await history.fill('sin coincidencias');await expect(page.getByText('No hay registros que coincidan con la búsqueda.',{exact:true})).toBeVisible();
 await history.press('Escape');await expect(page.getByText(/Arqueo de prueba/).filter({visible:true})).toBeVisible();
 await visualNavigate(page,'Reportes e impresión',null,'Reportes e impresión',false);
 const report=page.locator('.report-compact-toolbar:visible');
 await report.getByLabel('Tipo de reporte').selectOption('resumen');
 const reportSearch=report.getByRole('textbox',{name:'Cliente/proveedor (solo saldos)',exact:true});
 await page.keyboard.press('F2');await expect(reportSearch).toBeFocused();
 await reportSearch.fill('cliente');await expect(report.getByText(/La búsqueda solo filtra los saldos/)).toBeVisible();
 await report.getByRole('button',{name:'Limpiar filtros',exact:true}).click();await expect(reportSearch).toHaveValue('');
 expect(backend.commits()).toBe(0);
});


test('Farmi accounting UX filters and draft balance keep ledger and printing independent',async({page})=>{
 const date=new Date(),day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
 const accountingAccounts=[{id:'1101',code:'1101',name:'Caja prueba',type:'Activo',nature:'Deudora',active:true},{id:'4101',code:'4101',name:'Ingresos prueba',type:'Ingreso',nature:'Acreedora',active:true}];
 const accountingEntries=['Compra María','Venta Luis'].map((description,i)=>({id:'ASI-UX-'+i,date:day,description,reference:'REF-'+i,lines:[{accountId:'1101',description:'Caja',debit:20+i,credit:0},{accountId:'4101',description:'Ingreso',debit:0,credit:20+i}],status:'Contabilizado',createdAt:new Date().toISOString()}));
 const backend=await setup(page,{fixture:{...empty,accountingAccounts,accountingEntries}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Contabilidad',null,'Contabilidad',false);
 const root=page.locator('.accounting-page:visible'),tabs=root.locator(':scope > .accounting-tabs');
 await tabs.getByRole('button',{name:'Libro diario',exact:true}).click();
 await expect(tabs.getByRole('button',{name:'Libro diario',exact:true})).toHaveAttribute('aria-pressed','true');
 const search=root.getByRole('textbox',{name:'Buscar en libro diario'});
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill('maria compra');
 await expect(root.getByText('1 de 2 registros',{exact:true})).toBeVisible();
 await expect(root.locator('tbody tr').filter({hasText:'Compra María'})).toHaveCount(1);
 await expect(root.locator('tbody tr').filter({hasText:'Venta Luis'})).toHaveCount(0);
 await search.press('Escape');await expect(root.getByText('2 de 2 registros',{exact:true})).toBeVisible();
 await tabs.getByRole('button',{name:'Nuevo asiento',exact:true}).click();
 const state=root.getByRole('status',{name:'Estado del cuadre'});
 await expect(state).toContainText('Sin importes');
 await root.getByRole('spinbutton',{name:'Debe línea 1'}).fill('30');
 await root.getByRole('spinbutton',{name:'Haber línea 2'}).fill('20');
 await expect(state).toContainText('Debe y haber no cuadran');
 await root.getByRole('spinbutton',{name:'Haber línea 2'}).fill('30');
 await expect(state).toContainText('Debe y haber cuadrados');
 await tabs.getByRole('button',{name:'Catálogo de cuentas',exact:true}).click();
 await root.getByRole('textbox',{name:'Buscar en catálogo de cuentas'}).fill('caja');
 await expect(root.getByText('1 de 2 registros',{exact:true})).toBeVisible();
 await expect(root.getByText('Caja prueba',{exact:true})).toBeVisible();
 await tabs.getByRole('button',{name:'Nuevo asiento',exact:true}).click();
 await expect(state).toContainText('Debe y haber cuadrados');
 await page.setViewportSize({width:390,height:844});
 await expect(root.getByRole('spinbutton',{name:'Debe línea 1'})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('Farmi settings UX preserves unsaved formats and filters registered accounts without writes',async({page})=>{
 const backend=await setup(page);backend.release();let writes=0;
 const base={email:'test@users.farmi.invalid',username:'test-user',name:'María Núñez',role:'Ventas',permissions:['ventas'],active:true,createdAt:'2026-12-01',lastSignInAt:null,emailConfirmed:true,isAdmin:false};
 const users=[{...base,id:'11111111-2222-4333-8444-555555555555'},{...base,id:'22222222-2222-4333-8444-555555555555',name:'Otro administrador',role:'Administrador',active:false,isAdmin:true,username:undefined,email:'admin@example.invalid'}];
 await page.route('**/api/admin-users',async route=>{
  const body=route.request().postDataJSON();
  if(body.action==='status')return route.fulfill({json:{isAdmin:true}});
  if(body.action==='list')return route.fulfill({json:{users}});
  writes++;return route.fulfill({status:400,json:{error:'Unexpected write'}});
 });
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 const nav=page.getByRole('navigation',{name:'Secciones de configuración'});
 await nav.getByRole('button',{name:'Formatos de documentos',exact:true}).click();
 const designer=page.locator('.full-designer');
 await designer.getByRole('button',{name:'+ Agregar a la hoja',exact:true}).click();
 await expect(designer.getByRole('status').filter({hasText:'Cambios sin guardar'})).toBeVisible();
 page.once('dialog',dialog=>dialog.dismiss());
 await nav.getByRole('button',{name:'Usuarios y permisos'}).click();
 await expect(designer).toBeVisible();
 page.once('dialog',dialog=>dialog.accept());
 await nav.getByRole('button',{name:'Usuarios y permisos'}).click();
 await expect(nav.getByRole('button',{name:'Usuarios y permisos'})).toHaveAttribute('aria-pressed','true');
 const list=page.locator('.managed-accounts-card'),search=list.getByRole('textbox',{name:'Buscar cuentas registradas'});
 await expect(list.locator('.admin-managed-user')).toHaveCount(2);
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill('nunez maria');await expect(list.locator('.admin-managed-user')).toHaveCount(1);
 await list.getByRole('button',{name:'Editar permisos'}).click();
 await search.fill('no coincide');
 await expect(list.locator('.admin-managed-user')).toHaveCount(1);
 await expect(list.getByText('Se mantiene visible la cuenta con una edición abierta.')).toBeVisible();
 await list.getByRole('button',{name:'Ocultar permisos'}).click();
 await expect(list.getByText('No hay cuentas que coincidan con los filtros.')).toBeVisible();
 await list.getByRole('button',{name:'Limpiar filtros'}).click();await expect(list.locator('.admin-managed-user')).toHaveCount(2);
 await list.getByLabel('Filtrar por estado').selectOption('inactive');
 await expect(list.locator('.admin-managed-user')).toHaveCount(1);
 await expect(list.getByText('Otro administrador',{exact:true})).toBeVisible();
 await list.getByRole('button',{name:'Limpiar filtros'}).click();
 await list.getByLabel('Filtrar por rol').selectOption('Ventas');
 await expect(list.locator('.admin-managed-user')).toHaveCount(1);
 await page.setViewportSize({width:390,height:844});await expect(search).toBeVisible();
 expect(writes).toBe(0);expect(backend.commits()).toBe(0);
});


async function checkPhase10Actions(page,selector,expectCount,expectedIcons){
 const group=page.locator(selector+':visible').first();
 await expect(group).toBeVisible();
 const result=await group.evaluate((el,{rowbtn})=>{
  const rect=n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
  const s=getComputedStyle(el),root=getComputedStyle(document.documentElement),bounds=rect(el);
  return {bounds,gap:s.gap,expectedGap:root.getPropertyValue('--farmi-list-action-gap').trim(),expectedSize:parseFloat(root.getPropertyValue('--farmi-list-action-size')),expectedGlyph:parseFloat(root.getPropertyValue('--farmi-action-icon-size')),expectedRadius:root.getPropertyValue('--farmi-control-radius').trim(),buttons:Array.from(el.querySelectorAll(':scope > '+rowbtn)).map(n=>({label:n.getAttribute('aria-label'),bounds:rect(n),glyph:rect(n.querySelector('svg')),icon:n.querySelector('svg').getAttribute('class'),radius:getComputedStyle(n).borderTopLeftRadius,align:getComputedStyle(n).alignItems,justify:getComputedStyle(n).justifyContent}))};
 },{rowbtn:"button:is(.icon-btn,.icon-button):has(>svg:only-child):not(:has(span))"});
 expect(result.buttons.length).toBe(expectCount);
 expect(result.gap).toBe(result.expectedGap);
 for(const [i,button] of result.buttons.entries()){
  expect(button.label).toBeTruthy();
  expect(button.bounds.width).toBeCloseTo(result.expectedSize,0);expect(button.bounds.height).toBeCloseTo(result.expectedSize,0);
  expect(button.glyph.width).toBeCloseTo(result.expectedGlyph,0);expect(button.glyph.height).toBeCloseTo(result.expectedGlyph,0);
  expect(button.radius).toBe(result.expectedRadius);
  expect(button.align).toBe('center');expect(button.justify).toBe('center');
  expect(button.bounds.left).toBeGreaterThanOrEqual(result.bounds.left-1);expect(button.bounds.right).toBeLessThanOrEqual(result.bounds.right+1);
  expect(button.bounds.top).toBeGreaterThanOrEqual(result.bounds.top-1);expect(button.bounds.bottom).toBeLessThanOrEqual(result.bounds.bottom+1);
  if(expectedIcons[i])expect(button.icon).toContain('lucide-'+expectedIcons[i]);
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(4);
 console.log('FARMI_ACTION_CONTRACT '+selector+' '+JSON.stringify(result));
}
async function checkPhase10Toolbar(page,selector){
 const group=page.locator(selector+':visible').first();
 await expect(group).toBeVisible();
 const result=await group.evaluate(el=>{
  const s=getComputedStyle(el),root=getComputedStyle(document.documentElement);
  const expectedGap=root.getPropertyValue('--farmi-action-group-gap').trim(),expectedHeight=parseFloat(root.getPropertyValue('--farmi-page-control-height')),expectedGlyph=parseFloat(root.getPropertyValue('--farmi-action-icon-size'));
  return {gap:s.gap,expectedGap,justify:s.justifyContent,expectedHeight,expectedGlyph,buttons:[...el.querySelectorAll(':scope > button.primary,:scope > button.secondary,:scope > button.outline,:scope > .download-split > button')].map(n=>({height:n.getBoundingClientRect().height,glyph:n.querySelector('svg')?.getBoundingClientRect().width??null}))};
 });
 expect(result.gap).toBe(result.expectedGap);expect(['flex-end','flow-end','end']).toContain(result.justify);expect(result.buttons.length).toBeGreaterThan(0);
 for(const b of result.buttons){expect(b.height).toBeGreaterThanOrEqual(result.expectedHeight-1);if(b.glyph!==null)expect(b.glyph).toBeCloseTo(result.expectedGlyph,0);}
}
test('Farmi phase 10 common row actions keep size and semantics across inventory and directories',async({page})=>{
 test.setTimeout(120000);
 const supplier={id:71,name:'Proveedor de diseño visual con nombre extenso',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const backend=await setup(page,{fixture:{...visualFixture,products:[{...product,name:'Producto de prueba visual con nombre extenso'}],suppliers:[supplier]}});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 for(const [route,selector,count,icons] of [
  [['Inventario',null,'Inventario'],'.inventory-row-actions',4,['package','pencil','ban','trash-2']],
  [['Clientes','Registros de clientes','Clientes'],'.customer-actions',3,['history','pencil','ban']],
  [['Clientes','CRM comercial','CRM comercial'],'.customer-actions',3,['history','pencil','ban']],
  [['Compras','Registros de proveedores','Proveedores'],'.supplier-actions',2,['pencil','ban']]
 ]){
  await page.setViewportSize({width:1440,height:900});await visualNavigate(page,...route,false);
  for(const width of [1440,1024,390]){
   await page.setViewportSize({width,height:844});
   await checkPhase10Actions(page,selector,count,icons);
   if(await page.locator('.list-export-actions:visible').count())await checkPhase10Toolbar(page,'.list-export-actions');
  }
 }
 expect(backend.commits()).toBe(0);
});
test('Farmi phase 10 personnel deactivation uses ban rather than destructive delete and shared row geometry',async({page})=>{
 const day='2026-12-20',now=day+'T12:00:00Z';
 const employee={id:'emp-a',employee_code:'EMP-001',full_name:'Colaborador de prueba visual',position:'Auxiliar',department:'Ventas',phone:'',email:'',hire_date:day,contract_type:'Permanente',status:'Activo',emergency_contact:'',notes:'',created_at:now,updated_at:now};
 const backend=await setup(page,{hr:true,hrRecords:{hr_employees:[employee],hr_attendance:[],hr_leave_requests:[]}});backend.release();await page.goto('/');
 await expect(page.locator('.hr-page:visible .hr-row-actions')).toHaveCount(1);
 for(const width of [1440,390]){await page.setViewportSize({width,height:844});await checkPhase10Actions(page,'.hr-row-actions',2,['pencil','ban']);}
 await page.locator('.hr-row-actions:visible').first().getByRole('button',{name:'Editar Colaborador de prueba visual'}).click();
 const modal=page.locator('.hr-employee-modal');await expect(modal).toBeVisible();
 await checkPhase10Toolbar(page,'.hr-employee-modal .modal-actions');
 await expect(modal.getByRole('button',{name:'Guardar expediente'}).locator('svg')).toHaveClass(/lucide-save/);
 await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
 expect(backend.commits()).toBe(0);
});
test('Farmi phase 6 HR UX filters all three directories without writes',async({page})=>{
 const date=new Date(),day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
 const base={employee_code:'EMP-001',full_name:'María Núñez',position:'Auxiliar de farmacia',department:'Ventas',phone:'',email:'',hire_date:day,contract_type:'Permanente',status:'Activo',emergency_contact:'',notes:'',created_at:date.toISOString(),updated_at:date.toISOString()};
 const hrRecords={hr_employees:[{...base,id:'emp-a'},{...base,id:'emp-b',employee_code:'EMP-002',full_name:'Luis Pérez',status:'Inactivo'}],hr_attendance:[{id:'att-a',employee_id:'emp-a',attendance_date:day,status:'Presente',check_in:'08:00',check_out:'17:00',notes:'',created_at:date.toISOString(),updated_at:date.toISOString()},{id:'att-b',employee_id:'emp-b',attendance_date:day,status:'Ausente',check_in:null,check_out:null,notes:'',created_at:date.toISOString(),updated_at:date.toISOString()}],hr_leave_requests:[{id:'leave-a',employee_id:'emp-a',request_type:'Vacaciones',start_date:day,end_date:day,days:1,reason:'',status:'Pendiente',requested_at:date.toISOString()},{id:'leave-b',employee_id:'emp-b',request_type:'Permiso personal',start_date:day,end_date:day,days:1,reason:'',status:'Aprobado',requested_at:date.toISOString()}]};
 const backend=await setup(page,{hr:true,hrRecords});backend.release();
 await page.goto('/');const root=page.locator('.hr-page:visible');await expect(root.locator('tbody tr')).toHaveCount(2);
 const search=root.getByRole('textbox',{name:'Buscar colaboradores'});
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill('nunez maria');await expect(root.locator('tbody tr')).toHaveCount(1);
 await expect(root.locator('tbody tr')).toContainText('María Núñez');
 await search.press('Escape');await expect(root.locator('tbody tr')).toHaveCount(2);
 await root.getByLabel('Estado del colaborador').selectOption('Inactivo');await expect(root.locator('tbody tr')).toContainText('Luis Pérez');
 await root.getByRole('tab',{name:'Asistencia'}).click();
 await root.getByRole('textbox',{name:'Buscar asistencia'}).fill('maria presente');await expect(root.locator('tbody tr')).toHaveCount(1);
 const leaveTab=root.getByRole('tab',{name:/Permisos y vacaciones/});
 await expect(leaveTab.locator('.farmi-button-count')).toHaveText('1');
 await expect(leaveTab.locator('.farmi-button-count')).toHaveCSS('border-top-left-radius','999px');
 await leaveTab.click();
 const leaveSearch=root.getByRole('textbox',{name:'Buscar permisos y vacaciones'});
 await page.keyboard.press('F2');await expect(leaveSearch).toBeFocused();await leaveSearch.fill('nunez vacaciones');
 await expect(root.locator('.hr-leave-row')).toHaveCount(1);
 await root.getByLabel('Estado de solicitud').selectOption('Aprobado');await expect(root.locator('.hr-leave-row')).toHaveCount(0);
 await root.getByRole('button',{name:'Limpiar filtros'}).click();await expect(root.locator('.hr-leave-row')).toHaveCount(2);
 await page.setViewportSize({width:390,height:844});await expect(leaveSearch).toBeVisible();expect(backend.commits()).toBe(0);
});

test('Farmi phase 6 social UX filters conversations and searches complete available catalog without workspace writes',async({page})=>{
 const now=new Date().toISOString();
 const socialLeads=[{id:1,customerName:'María Núñez',phone:'50400000000',channel:'WhatsApp',topic:'Consulta producto',status:'Nuevo',notes:'',productIds:[],createdAt:now,updatedAt:now},{id:2,customerName:'Luis Pérez',phone:'50400000001',channel:'Instagram',topic:'Precio',status:'En atención',notes:'',productIds:[],createdAt:now,updatedAt:now}];
 const products=Array.from({length:36},(_,i)=>({...product,id:100+i,code:'SOC-'+i,name:'Producto social '+i}));
 const backend=await setup(page,{fixture:{...empty,products},socialLeads});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Facturación','Redes sociales','Redes sociales / Ventas',false);
 const root=page.locator('.social-sales:visible'),search=root.getByRole('textbox',{name:'Buscar conversaciones'});
 await expect(root.locator('.social-lead')).toHaveCount(2);
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill('nunez maria');await expect(root.locator('.social-lead')).toHaveCount(1);
 await root.locator('.social-lead').first().click();await expect(root.locator('.social-lead')).toHaveAttribute('aria-pressed','true');
 await search.press('Escape');await root.getByLabel('Filtrar por canal').selectOption('Instagram');
 await expect(root.locator('.social-lead')).toContainText('Luis Pérez');
 await expect(root.getByText('La conversación seleccionada no coincide con los filtros de la bandeja.')).toBeVisible();
 await root.getByLabel('Buscar productos disponibles').fill('SOC-35');
 await expect(root.locator('.social-product')).toHaveCount(1);await expect(root.locator('.social-product')).toContainText('Producto social 35');
 await root.getByRole('button',{name:'Limpiar filtros'}).click();await expect(root.locator('.social-lead')).toHaveCount(2);
 await root.getByRole('button',{name:'Nueva conversación',exact:true}).click();await expect(root.getByRole('dialog',{name:'Nueva conversación'})).toBeVisible();
 await root.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.setViewportSize({width:390,height:844});await expect(search).toBeVisible();
 expect(backend.commits()).toBe(0);expect(backend.workspaceWrites).toHaveLength(0);
});

test('Farmi phase 6 notifications UX filters alerts and marks only the chosen notification',async({page})=>{
 const products=[{...product,id:100,code:'NOT-M',name:'Medicamento María',stock:0},{...product,id:101,code:'NOT-L',name:'Medicamento Luis',stock:0}];
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Notificaciones',null,'Notificaciones',false);
 const root=page.locator('.farmi-notification-center:visible'),search=root.getByRole('textbox',{name:'Buscar notificaciones'});
 const filterBar=root.getByRole('group',{name:'Filtros de notificaciones'}),markAll=filterBar.getByRole('button',{name:'Marcar todas como leídas',exact:true}),clear=filterBar.getByRole('button',{name:'Limpiar',exact:true});
 await expect(markAll).toBeVisible();await expect(root.locator('.card-title').getByRole('button',{name:'Marcar todas como leídas',exact:true})).toHaveCount(0);
 const desktopMark=await markAll.boundingBox(),desktopClear=await clear.boundingBox(),desktopFilters=await filterBar.boundingBox();
 expect(desktopMark.x).toBeGreaterThan(desktopClear.x+desktopClear.width);
 expect(Math.abs(desktopMark.y-desktopClear.y)).toBeLessThanOrEqual(2);
 const desktopState=await filterBar.getByRole('combobox',{name:'Estado de lectura',exact:true}).boundingBox();expect(Math.abs(desktopMark.y-desktopState.y)).toBeLessThanOrEqual(2);
 expect(desktopMark.x+desktopMark.width).toBeLessThanOrEqual(desktopFilters.x+desktopFilters.width);
 expect(desktopMark.y).toBeGreaterThanOrEqual(desktopFilters.y);
 expect(desktopMark.width).toBeLessThanOrEqual(155);
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill('maria medicamento');
 const row=root.locator('tbody tr').filter({hasText:'Medicamento María'});
 await expect(row).toHaveCount(1);await expect(root.locator('tbody tr').filter({hasText:'Medicamento Luis'})).toHaveCount(0);
 await expect(root.getByText(/Marcar todas como leídas incluye las alertas fuera de los filtros/)).toBeVisible();
 await row.getByRole('button',{name:/Marcar como leída:/}).click();await expect(row).toHaveCount(0);
 await root.getByRole('combobox',{name:'Estado de lectura',exact:true}).selectOption('read');await expect(row).toBeVisible();
 await root.getByRole('button',{name:'Limpiar',exact:true}).click();
 await expect(root.locator('tbody tr').filter({hasText:'Medicamento Luis'})).toContainText('Sin leer');
 await page.setViewportSize({width:390,height:844});await expect(search).toBeVisible();
 const mobile=await markAll.boundingBox();expect(mobile.x).toBeGreaterThanOrEqual(0);expect(mobile.x+mobile.width).toBeLessThanOrEqual(391);
 await search.fill('maria medicamento');await markAll.click();await expect(markAll).toBeDisabled();
 await root.getByRole('button',{name:'Limpiar',exact:true}).click();
 await expect(root.locator('tbody tr').filter({hasText:'Medicamento Luis'})).toContainText('Leída');
 expect(backend.commits()).toBe(0);

});

test('Farmi phase 6 report UX paginates viewed rows while PDF and CSV contain all matching records',async({page})=>{
 const customers=Array.from({length:33},(_,i)=>({id:100+i,name:'Cliente Núñez '+String(i).padStart(2,'0'),phone:'00000000',creditLimit:200,active:true,notes:''}));
 const backend=await setup(page,{fixture:{...empty,customers}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Reportes e impresión',null,'Reportes e impresión',false);
 const toolbar=page.locator('.report-compact-toolbar:visible');
 await toolbar.getByLabel('Tipo de reporte').selectOption('clientes');
 await expect(toolbar.getByLabel('Desde',{exact:true})).toHaveCount(0);
 const search=toolbar.getByRole('textbox',{name:'Buscar cliente',exact:true});
 await page.keyboard.press('F2');await expect(search).toBeFocused();await search.fill('nunez cliente');
 const report=page.locator('.report-print:visible'),rows=report.locator('tbody tr');
 await expect(rows).toHaveCount(25);
 const top=report.getByRole('navigation',{name:'Paginación superior'}),bottom=report.getByRole('navigation',{name:'Paginación inferior'});
 await top.getByRole('button',{name:'Siguiente'}).click();await expect(bottom).toContainText('Página 2 de 2');
 await expect(rows).toHaveCount(8);
 await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));await expect(rows).toHaveCount(33);
 await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));await expect(rows).toHaveCount(8);
 const toggle=toolbar.getByRole('button',{name:'Más formatos de descarga'});
 await toggle.click();
 await expect(toolbar.getByRole('menuitem')).toHaveCount(5);
 await page.screenshot({path:test.info().outputPath('reporte.png')});
 const direct=page.waitForEvent('download');
 await toolbar.getByRole('menuitem',{name:'CSV',exact:true}).click();
 const directCsv=await (await import('node:fs/promises')).readFile(await (await direct).path(),'utf8');
 expect(directCsv).toContain('Cliente Núñez 00');expect(directCsv).toContain('Cliente Núñez 32');
 await toggle.click();
 await page.getByRole('menuitem',{name:'Opciones de descarga'}).click();
 const dialog=page.getByRole('dialog',{name:'Descargar reporte'});await expect(dialog).toContainText('33 registros');
 await dialog.getByRole('radio',{name:/CSV/}).check();const event=page.waitForEvent('download');await dialog.getByRole('button',{name:'Descargar archivo'}).click();
 const download=await event,stream=await download.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();
 expect(csv).toContain('Cliente Núñez 00');expect(csv).toContain('Cliente Núñez 32');
 await search.fill('nunez 32');await expect(rows).toHaveCount(1);await expect(rows).toContainText('Cliente Núñez 32');
 expect(backend.commits()).toBe(0);
});


test('Farmi phase 7 pagination resets to first page when filtering sharply reduces page count',async({page})=>{
 const customers=Array.from({length:65},(_,i)=>({id:100+i,name:(i<35?'Cliente Núñez ':'Otro cliente ')+String(i).padStart(2,'0'),phone:'00000000',creditLimit:200,active:true,notes:''}));
 const backend=await setup(page,{fixture:{...empty,customers}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Reportes e impresión',null,'Reportes e impresión',false);
 const toolbar=page.locator('.report-compact-toolbar:visible');
 await toolbar.getByLabel('Tipo de reporte').selectOption('clientes');
 const search=toolbar.getByRole('textbox',{name:'Buscar cliente',exact:true});
 const report=page.locator('.report-print:visible'),rows=report.locator('tbody tr');
 const top=report.getByRole('navigation',{name:'Paginación superior'}),bottom=report.getByRole('navigation',{name:'Paginación inferior'});
 await expect(top).toContainText('Página 1 de 3');
 await top.getByRole('button',{name:'Siguiente'}).click();await bottom.getByRole('button',{name:'Siguiente'}).click();
 await expect(top).toContainText('Página 3 de 3');await expect(rows).toHaveCount(15);
 await search.fill('nunez');
 await expect(top).toContainText('Página 1 de 2');await expect(bottom).toContainText('Página 1 de 2');
 await expect(rows).toHaveCount(25);await expect(top).toContainText('1–25 de 35');
 await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));await expect(rows).toHaveCount(35);
 await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));await expect(rows).toHaveCount(25);
 await search.fill('');await expect(top).toContainText('Página 1 de 3');
 await page.setViewportSize({width:320,height:568});
 const next=top.getByRole('button',{name:'Siguiente'});await expect(next).toBeVisible();
 const bounds=await next.boundingBox();expect(bounds.height).toBeGreaterThanOrEqual(44);expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(321);
 expect(backend.commits()).toBe(0);
});

test('Farmi phase 7 column filters support keyboard, accent tolerant search and narrow viewport',async({page})=>{
 const products=[{...product,id:101,code:'FOL-101',name:'Ácido fólico',stock:12},{...product,id:102,code:'OTR-102',name:'Otro medicamento',stock:24}];
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 const trigger=page.getByRole('button',{name:'Filtrar columna Producto',exact:true});
 const menu=page.getByRole('dialog',{name:'Filtro de Producto',exact:true});
 const search=menu.getByRole('textbox',{name:'Buscar valores de Producto',exact:true});
 const rows=page.locator('.inventory-products-table tbody tr');
 await page.locator('.inventory-products-table thead .farmi-column-heading > span[title="Producto"]').click();
 await expect(trigger).toHaveAttribute('aria-expanded','false');await expect(menu).toHaveCount(0);
 await trigger.focus();await page.keyboard.press('Enter');
 await expect(search).toBeFocused();await expect(trigger).toHaveAttribute('aria-expanded','true');
 await search.fill('folico acido');await expect(menu.getByRole('checkbox',{name:/Ácido fólico/i})).toBeVisible();
 await expect(menu.getByRole('checkbox',{name:/Otro medicamento/i})).toHaveCount(0);
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await page.keyboard.press('Escape');await expect(menu).toHaveCount(0);await expect(trigger).toBeFocused();await expect(rows).toHaveCount(2);
 await page.keyboard.press('Enter');await expect(search).toBeFocused();
 await search.fill('folico acido');await menu.getByRole('button',{name:'Seleccionar solo coincidencias (1)',exact:true}).click();
 await menu.getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(rows).toHaveCount(1);await expect(rows).toContainText('Ácido fólico');await expect(trigger).toBeFocused();
 await trigger.click();await menu.getByRole('button',{name:'Limpiar',exact:true}).click();await expect(rows).toHaveCount(2);
 await page.setViewportSize({width:320,height:568});await trigger.click();await expect(menu).toBeVisible();
 const bounds=await menu.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.y).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(321);expect(bounds.y+bounds.height).toBeLessThanOrEqual(569);
 expect((await menu.getByRole('button',{name:'Aplicar',exact:true}).boundingBox()).height).toBeGreaterThanOrEqual(44);
 await page.keyboard.press('Escape');await expect(menu).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});


test('Farmi phase 11 personal table density and text keep inventory actions inside their cell',async({page})=>{
 test.setTimeout(120000);
 const backend=await setup(page,{fixture:overlapFixture});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 const preferencesKey='farmi-personal-preferences:11111111-1111-4111-8111-111111111111';
 for(const [density,tableText,size] of [['compact','small',30],['standard','standard',34],['comfortable','large',38]]){
  await page.evaluate(({key,density,tableText})=>localStorage.setItem(key,JSON.stringify({density,tableText})),{key:preferencesKey,density,tableText});
  await page.setViewportSize({width:1440,height:900});await page.reload();
  await expect(page.locator('.app')).toHaveAttribute('data-table-density',density);
  await expect(page.locator('.app')).toHaveAttribute('data-table-text',tableText);
  await visualNavigate(page,'Inventario',null,'Inventario',false);
  const table=page.locator('.inventory-products-table:visible');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:900});
   for(const end of [false,true]){
    await table.evaluate((el,end)=>{el.parentElement.scrollLeft=end?el.parentElement.scrollWidth:0;},end);
    const result=await table.evaluate(el=>{
     const bounds=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
     const tokens=getComputedStyle(el);
     return {density:tokens.getPropertyValue('--farmi-list-action-size').trim(),font:tokens.getPropertyValue('--farmi-list-cell-font').trim(),productFont:getComputedStyle(el.querySelector('.product-cell strong')).fontSize,viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,rows:[...el.tBodies[0].rows].map(row=>{
      const cell=row.querySelector('.inventory-actions-cell'),expiry=row.querySelector('.inventory-expiry-cell');
      return {cell:bounds(cell),expiry:bounds(expiry),badge:bounds(expiry.querySelector('.stock')),buttons:[...cell.querySelectorAll('button')].map(bounds)};
     })};
    });
    expect(parseFloat(result.density)).toBe(size);
    if(tableText!=='standard')expect(parseFloat(result.productFont)).toBe(parseFloat(result.font)+1);
    expect(result.pageWidth).toBeLessThanOrEqual(width+4);
    for(const row of result.rows){
     expect(row.badge.right).toBeLessThanOrEqual(row.expiry.right+1);
     expect(row.buttons).toHaveLength(4);
     for(const [index,button] of row.buttons.entries()){
      expect(button.width).toBeCloseTo(size,0);expect(button.height).toBeCloseTo(size,0);
      expect(button.left).toBeGreaterThanOrEqual(row.cell.left-1);expect(button.right).toBeLessThanOrEqual(row.cell.right+1);
      expect(button.top).toBeGreaterThanOrEqual(row.cell.top-1);expect(button.bottom).toBeLessThanOrEqual(row.cell.bottom+1);
      if(index)expect(button.left-row.buttons[index-1].right).toBeGreaterThanOrEqual(5);
     }
    }
    console.log('FARMI_PHASE11_DENSITY '+density+' '+width+' '+(end?'end':'start'));
   }
  }
 }
 expect(backend.commits()).toBe(0);
});

test('Farmi phase 11 active mobile workspace stays in the tab strip without changing focus',async({page})=>{
 test.setTimeout(120000);
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.setViewportSize({width:390,height:844});await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 const routes=[['Inventario',null,'Inventario'],['Clientes','Registros de clientes','Clientes'],['Compras','Registros de proveedores','Proveedores'],['Reportes e impresión',null,'Reportes e impresión']];
 const track=page.locator('.farmi-workspace-track'),active=track.locator('.farmi-workspace-tab.is-active');
 const visible=()=>active.evaluate(tab=>{const t=tab.getBoundingClientRect(),v=tab.parentElement.getBoundingClientRect();return t.left>=v.left-1&&t.right<=v.right+1;});
 for(const route of routes){
  await visualNavigate(page,...route,true);
  await expect(active.locator('.farmi-workspace-select')).toHaveAttribute('aria-current','page');
  await expect.poll(visible).toBe(true);
  for(const selector of ['.farmi-workspace-select','.farmi-workspace-close']){
   const b=await active.locator(selector).boundingBox();
   expect(b.height).toBeGreaterThanOrEqual(44);
   if(selector.endsWith('close'))expect(b.width).toBeGreaterThanOrEqual(44);
  }
 }
 await expect.poll(()=>track.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
 await expect(page.getByLabel('Cantidad de módulos abiertos')).toHaveText('4/5');
 await page.setViewportSize({width:320,height:740});await expect.poll(visible).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(324);
 await visualNavigate(page,...routes[0],true);
 await expect.poll(visible).toBe(true);await expect.poll(()=>track.evaluate(el=>el.scrollLeft)).toBeLessThanOrEqual(2);
 await page.setViewportSize({width:1440,height:900});await expect.poll(visible).toBe(true);
 expect(backend.commits()).toBe(0);
});


async function checkUniversalButtonContract(page,context,scope=".app"){
 // Resolve variables in each button's actual themed context rather than
 // comparing hardcoded RGB colors or assuming the default personal density.
 const result=await page.evaluate(async scope=>{
  const selector=scope+" button.farmi-button[data-farmi-button]";
  // Measure the settled state; the prior clicked control can be fading out of hover.
  await new Promise(requestAnimationFrame);
  const transitions=[...document.querySelectorAll(selector)].flatMap(el=>el.getAnimations()).filter(animation=>animation instanceof CSSTransition);
  await Promise.all(transitions.map(animation=>animation.finished.catch(()=>{})));
  const visible=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden'};
  const resolve=(button,property,variable)=>{
   const probe=document.createElement('i');
   probe.style.setProperty(property,'var('+variable+')');
   probe.style.position='absolute';probe.style.visibility='hidden';probe.style.pointerEvents='none';
   button.append(probe);const value=getComputedStyle(probe).getPropertyValue(property);probe.remove();return value;
  };
  return [...document.querySelectorAll(selector)].filter(visible).map(button=>{
   const s=getComputedStyle(button),r=button.getBoundingClientRect();
   const pressed=button.getAttribute('aria-pressed')==='true'&&!button.dataset.farmiAction&&['secondary','outline'].includes(button.dataset.farmiButton);
   const glyphs=[...button.querySelectorAll(':scope > svg')].map(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}));
   return {label:button.getAttribute('aria-label')||button.textContent.trim(),variant:button.dataset.farmiButton,size:button.dataset.farmiButtonSize,
    font:s.fontSize,expectedFont:s.getPropertyValue('--farmi-ui-font').trim(),radius:button.matches('.download-toggle')?s.borderTopRightRadius:s.borderTopLeftRadius,expectedRadius:s.getPropertyValue('--farmi-control-radius').trim(),
    minimum:s.minHeight,expectedHeight:parseFloat(s.getPropertyValue('--farmi-button-effective-height')),height:r.height,width:r.width,
    background:s.backgroundColor,expectedBackground:resolve(button,'background-color',pressed?'--farmi-pro-head':'--farmi-button-bg'),
    color:s.color,expectedColor:resolve(button,'color','--farmi-button-ink'),align:s.alignItems,justify:s.justifyContent,
    glyphs,expectedGlyph:parseFloat(s.getPropertyValue('--farmi-button-icon-size')),disabled:button.disabled,opacity:s.opacity};
  });
 },scope);
 expect(result.length,context+' must use the shared action component').toBeGreaterThan(0);
 for(const b of result){
  const label=context+' / '+b.label;
  expect(b.font,label+' font').toBe(b.expectedFont);
  expect(b.radius,label+' radius').toBe(b.expectedRadius);
  expect(b.background,label+' background').toBe(b.expectedBackground);
  expect(b.color,label+' text color').toBe(b.expectedColor);
  expect(b.align,label+' align').toBe('center');expect(b.justify,label+' justify').toBe('center');
  expect(parseFloat(b.minimum),label+' minimum').toBeCloseTo(b.expectedHeight,0);
  expect(b.height,label+' height').toBeGreaterThanOrEqual(b.expectedHeight-1);
  if(b.size==='icon'){expect(b.width,label+' icon width').toBeCloseTo(b.expectedHeight,0);expect(b.height,label+' icon height').toBeCloseTo(b.expectedHeight,0);}
  if(b.disabled)expect(b.opacity,label+' disabled opacity').toBe('0.55');
  for(const glyph of b.glyphs){expect(glyph.width,label+' glyph width').toBeCloseTo(b.expectedGlyph,0);expect(glyph.height,label+' glyph height').toBeCloseTo(b.expectedGlyph,0);}
 }
 console.log('FARMI_BUTTON_CONTRACT '+context+' '+result.length+' '+JSON.stringify([...new Set(result.map(b=>b.variant+'/'+b.size))]));
}
test('Farmi phase 13 consistent fields searches and lists in light desktop and dark mobile',async({page})=>{
 test.setTimeout(120000);
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 for(const [width,height,theme] of [[1440,900,'light'],[390,844,'dark']]){
  await page.setViewportSize({width,height});
  if(await page.locator('html').getAttribute('data-theme')!==theme){
   await page.locator('.topbar').getByRole('switch').click();
   await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
  }
  const seen=new Set();
  for(const route of [['Inventario',null,'Inventario'],['Clientes','Registros de clientes','Clientes'],['Compras','Registros de proveedores','Proveedores'],['Compras','Lista de compras','Lista de compras'],['Compras','Nueva compra','Nueva compra'],['Finanzas','Cuentas por cobrar','Cuentas por cobrar'],['Configuración',null,'Configuración']]){
   await visualNavigate(page,...route,width<761);await page.mouse.move(0,0);
   const metrics=await page.evaluate(()=>{
    const result=[];
    for(const [kind,selector] of [['search','.farmi-operational-search:not(.search-pos)'],['filter','.farmi-default-filter-field > :is(input:not([type=checkbox],[type=radio]),select)'],['heading','table[data-farmi-list=true] > thead > tr > th']]){
     for(const el of document.querySelectorAll('.app '+selector)){
      const r=el.getBoundingClientRect(),s=getComputedStyle(el);
      if(!r.width||!r.height||s.visibility==='hidden'||el.closest('[hidden],[inert],[data-workspace-inactive=true]'))continue;
      const token=name=>s.getPropertyValue('--farmi-'+name).trim();
      result.push({kind,radius:s.borderTopLeftRadius,expectedRadius:token('control-radius'),height:r.height,expectedHeight:parseFloat(token('field-height')),font:s.fontSize,expectedFont:token(kind==='heading'?'list-heading-font':'entry-font'),weight:s.fontWeight});
     }
    }
    return result;
   });
   for(const field of metrics){
    seen.add(field.kind);const context=[route[2],width,field.kind].join(' ');
    expect(field.font,context).toBe(field.expectedFont);
    if(field.kind==='heading'){expect(field.weight,context).toBe('700');continue;}
    expect(field.radius,context).toBe(field.expectedRadius);
    expect(field.height,context).toBeCloseTo(field.expectedHeight,0);
   }
  }
  expect([...seen].sort()).toEqual(['filter','heading','search']);
 }
 expect(backend.commits()).toBe(0);
});

test('POS ribbon has five uniform executive green shortcuts and payment stays in checkout',async({page},testInfo)=>{
 const sale={id:92,date:'2026-12-01T12:00:00Z',type:'minorista',invoiceNumber:'GREEN-POS-92',customer:'Cliente de auditoría',payment:'Efectivo',total:20,cost:10,profit:10,items:[{productId:product.id,productName:product.name,qty:1,unitPrice:20,unitCost:10,revenue:20,cost:10}]};
 const backend=await setup(page,{fixture:{...empty,products:[product],sales:[sale]}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const toolbar=page.getByRole('group',{name:'Acciones de venta',exact:true});
 const buttons=toolbar.getByRole('button');await expect(buttons).toHaveCount(5);
 await expect(buttons).toHaveText(['Devoluciones','Historial','Cierre diario','Mov. de caja','Cuentas por cobrar']);
 await expect(page.getByRole('group',{name:'Filtrar por laboratorio'})).toHaveCount(0);
 await expect(toolbar.locator('[data-farmi-action=confirm]')).toHaveCount(1);
 const scan=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});await scan.fill(product.code);await scan.press('Enter');await expect(page.locator('.cart-row')).toHaveCount(1);
 await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toBeEnabled();
 await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toHaveCSS('background-color','rgb(12, 81, 68)');
 for(const [width,height,theme] of [[1440,900,'light'],[846,608,'light'],[390,844,'dark']]){
  await page.setViewportSize({width,height});if(await page.locator('html').getAttribute('data-theme')!==theme)await page.locator('.topbar').getByRole('switch').click();
  await page.mouse.move(0,0);
  for(const button of await buttons.all()){
   await expect(button).toHaveCSS('background-color','rgb(12, 81, 68)');
   await expect(button).toHaveCSS('color','rgb(255, 255, 255)');
  }
  const boxes=await toolbar.evaluate(el=>{const r=el.getBoundingClientRect();return [...el.querySelectorAll('button')].map(b=>{const a=b.getBoundingClientRect();return a.left>=r.left-1&&a.right<=r.right+1;});});
  expect(boxes.every(Boolean)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('pos-toolbar-'+width+'.png'),timeout:30000});
 }
 await page.setViewportSize({width:1440,height:900});
 await toolbar.getByRole('button',{name:'Abrir devoluciones',exact:true}).click();
 const returns=page.getByRole('dialog',{name:'Devoluciones y anulaciones de facturas',exact:true});
 await returns.locator('#invoice-return-search').fill(sale.invoiceNumber);
 await returns.getByRole('button',{name:/GREEN-POS-92/}).click();
 const submit=returns.getByRole('button',{name:'Registrar operación',exact:true});
 await expect(submit).toHaveAttribute('data-farmi-action','warning');
 await returns.getByRole('combobox',{name:'Operación',exact:true}).selectOption('Anulación');
 await expect(submit).toHaveAttribute('data-farmi-action','danger');
 await returns.getByRole('button',{name:'Cerrar devoluciones y anulaciones',exact:true}).click();
 for(const [name,selector,close] of [
  ['Historial de documentos','.invoice-history-modal','Cerrar historial'],
  ['Abrir cierre diario de caja','.pos-cash-closure-modal','Cerrar cierre diario'],
  ['Abrir movimiento de caja','.pos-cash-movement-modal','Cerrar movimiento de caja'],
  ['Abrir cuentas por cobrar','.pos-receivables-modal','Cerrar cuentas por cobrar']
 ]){
  await toolbar.getByRole('button',{name,exact:true}).click();const dialog=page.locator(selector);
  await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:close,exact:true}).click();await expect(dialog).toBeHidden();
 }
 expect(backend.commits()).toBe(0);
});

test('executive D2 solid action tones preserve semantics, states and navigation',async({page},testInfo)=>{
 const archived={...product,id:2,code:'ARCHIVE-D2',name:'Archivado D2',archivedAt:'2026-12-01T00:00:00Z'};
 const backend=await setup(page,{fixture:{...empty,products:[product,archived]}});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await selectInventoryPage(page,'Productos');
 const colors={confirm:'rgb(12, 81, 68)',edit:'rgb(36, 69, 117)',export:'rgb(18, 101, 118)',print:'rgb(52, 80, 98)',warning:'rgb(120, 71, 17)',neutral:'rgb(75, 85, 99)',danger:'rgb(152, 39, 48)'};
 const list=page.locator('.inventory-products-card:visible');
 const verify=async(button,tone,disabled=false)=>{
  await expect(button).toHaveAttribute('data-farmi-action',tone);
  if(disabled){await expect(button).toBeDisabled();await expect(button).toHaveCSS('opacity','0.55');return;}
  await expect(button).toBeEnabled();await expect(button).toHaveCSS('background-color',colors[tone]);await expect(button).toHaveCSS('color','rgb(255, 255, 255)');
 };
 for(const [width,height,theme] of [[1440,900,'light'],[390,844,'dark']]){
  await page.setViewportSize({width,height});if(await page.locator('html').getAttribute('data-theme')!==theme)await page.locator('.topbar').getByRole('switch').click();
  await page.mouse.move(0,0);
  await verify(list.getByRole('button',{name:'Nuevo producto',exact:true}),'confirm');
  const edit=list.getByRole('button',{name:'Editar '+product.name,exact:true});
  await verify(edit,'edit');
  await verify(list.getByRole('button',{name:'Eliminar '+product.name,exact:true}),'danger');
  await verify(list.getByRole('button',{name:'Desactivar '+product.name,exact:true}),'warning');
  await verify(list.locator('.download-main'),'export');await verify(list.locator('.download-toggle'),'export');
  await verify(list.locator('.inventory-archived-trigger'),'neutral');
  const labels=list.getByRole('button',{name:/Imprimir etiquetas/});await verify(labels,'print',true);
  const checkbox=list.getByRole('checkbox',{name:'Seleccionar '+product.name,exact:true});await checkbox.check();await verify(labels,'print');await checkbox.uncheck();
  await expect(list.locator('.pager-controls button[data-farmi-action]')).toHaveCount(0);
  await expect(page.locator('.sidebar .nav[data-farmi-action]')).toHaveCount(0);
  // Focus must remain visible, and hover changes only the tone, not its meaning.
  await page.keyboard.press('Tab');await edit.focus();await expect(edit).toBeFocused();expect(await edit.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle!=='none')).toBe(true);
  if(width>=1280){await edit.hover();await expect(edit).toHaveCSS('background-color','rgb(29, 56, 96)');await page.mouse.move(0,0);}
  await page.screenshot({path:testInfo.outputPath('D2-'+theme+'.png'),fullPage:false});
  await list.getByRole('button',{name:'Nuevo producto',exact:true}).click();
  const modal=page.locator('.product-edit-modal');await expect(modal).toBeVisible();
  await verify(modal.getByRole('button',{name:'Cancelar',exact:true}),'neutral');
  const save=modal.getByRole('button',{name:'Guardar producto',exact:true});await expect(save).toHaveAttribute('data-farmi-action','confirm');
  await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
 }
 await page.setViewportSize({width:1440,height:900});
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 const returnsLink=page.getByRole('button',{name:'Abrir devoluciones',exact:true});
 expect(await returnsLink.getAttribute('data-farmi-action')).toBeNull();
 await expect(returnsLink).toHaveAttribute('aria-haspopup','dialog');
 await expect(returnsLink).toBeEnabled();
 await expect(returnsLink).toHaveCSS('background-color',colors.confirm);
 await expect(returnsLink).toHaveCSS('color','rgb(255, 255, 255)');
 await returnsLink.click();
 const returnsDialog=page.getByRole('dialog',{name:'Devoluciones y anulaciones de facturas',exact:true});
 await expect(returnsDialog).toBeVisible();
 await returnsDialog.getByRole('button',{name:'Cerrar devoluciones y anulaciones',exact:true}).click();
 await expect(returnsDialog).toBeHidden();
 await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toHaveAttribute('data-farmi-action','confirm');
 expect(backend.commits()).toBe(0);
});

test('Farmi phase 12 universal buttons match across modules and themes',async({page})=>{
 test.setTimeout(180000);
 const supplier={id:71,name:'Proveedor de prueba visual',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const backend=await setup(page,{fixture:{...visualFixture,suppliers:[supplier]}});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 const routes=[
  ['Inventario',null,'Inventario'],['Clientes','Registros de clientes','Clientes'],
  ['Compras','Registros de proveedores','Proveedores'],['Compras','Lista de compras','Lista de compras'],
  ['Facturación','Facturación estándar','Facturación estándar'],['Facturación','Redes sociales','Redes sociales / Ventas'],
  ['Finanzas','Cuentas por cobrar','Cuentas por cobrar'],['Reportes e impresión',null,'Reportes e impresión'],
  ['Recursos Humanos',null,'Recursos Humanos'],['Configuración',null,'Configuración']
 ];
 for(const [width,height,theme] of [[1440,900,'light'],[390,844,'dark']]){
  await page.setViewportSize({width,height});
  if(await page.locator('html').getAttribute('data-theme')!==theme){
   await page.locator('.topbar').getByRole('switch').click();
   await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
  }
  for(const route of routes){
   await visualNavigate(page,...route,width<761);
   await page.mouse.move(0,0);
   await checkUniversalButtonContract(page,route[2]+'-'+theme+'-'+width);
   if(route[2]==='Reportes e impresión'){
    await expect(page.getByRole('button',{name:'Descargar PDF',exact:true})).toHaveAttribute('data-farmi-button','secondary');
    await page.getByLabel('Tipo de reporte').selectOption('catalogo');await page.mouse.move(0,0);
    await expect(page.getByRole('button',{name:'Descargar PDF',exact:true})).toHaveAttribute('data-farmi-button','secondary');
    await checkUniversalButtonContract(page,'Catálogo-'+theme+'-'+width);
    await page.getByLabel('Tipo de reporte').selectOption('resumen');
   }
  }
  await visualNavigate(page,'Inventario',null,'Inventario',width<761);
  await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();
  await expect(page.locator('.product-edit-modal')).toBeVisible();await page.mouse.move(0,0);
  await checkUniversalButtonContract(page,'Editor de producto-'+theme+'-'+width,'.product-edit-modal');
  await page.locator('.product-edit-modal').getByRole('button',{name:'Cancelar',exact:true}).click();
 }
 expect(backend.commits()).toBe(0);
});

test('Farmi design responsive shared controls on desktop tablet and phone',async({page})=>{
 test.setTimeout(120000);
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await page.getByRole('navigation',{name:'Secciones de configuración',exact:true}).getByRole('button',{name:'Apariencia',exact:true}).click();
 const preview=page.locator('.farmi-design-preview');
 await preview.locator('summary').click();
 for(const [width,height,theme] of [[1440,900,'light'],[1024,768,'light'],[768,1024,'light'],[390,844,'dark'],[320,720,'dark']]){
  await page.setViewportSize({width,height});
  if(await page.locator('html').getAttribute('data-theme')!==theme){
   await page.locator('.topbar').getByRole('switch').click();
   await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
  }
  await expect(preview.getByLabel('Nombre de ejemplo')).toBeVisible();
  await preview.scrollIntoViewIfNeeded();
  const metrics=await preview.evaluate(el=>{
   const box=el.getBoundingClientRect();
   const list=[...el.querySelectorAll('input[data-farmi-control=field],select[data-farmi-control=field]')].map(field=>{
    const s=getComputedStyle(field),r=field.getBoundingClientRect();
    return {height:r.height,radius:s.borderTopLeftRadius,expectedRadius:s.getPropertyValue('--farmi-control-radius').trim(),expectedHeight:parseFloat(s.getPropertyValue('--farmi-field-height')),font:s.fontSize,expectedFont:s.getPropertyValue('--farmi-entry-font').trim(),fits:r.left>=box.left-1&&r.right<=box.right+1};
   });
   const choices=[...el.querySelectorAll('input[data-farmi-control=choice]')].map(field=>({width:field.getBoundingClientRect().width,expected:parseFloat(getComputedStyle(field).getPropertyValue('--farmi-choice-size'))}));
   return {list,choices};
  });
  expect(metrics.list.length).toBe(4);
  for(const m of metrics.list){expect(m.radius).toBe(m.expectedRadius);expect(m.height).toBeCloseTo(m.expectedHeight,0);expect(m.font).toBe(m.expectedFont);expect(m.fits).toBeTruthy();}
  for(const m of metrics.choices)expect(m.width).toBeCloseTo(m.expected,0);
  await preview.getByLabel('Nombre de ejemplo').fill('Prueba visual');
  await preview.getByRole('button',{name:'Aplicar ejemplo'}).click();
  await expect(preview.getByRole('status')).toBeVisible();
  await preview.getByRole('button',{name:'Restablecer ejemplo'}).click();
  await expect(preview.getByLabel('Nombre de ejemplo')).toHaveValue('');
  await page.mouse.move(0,0);
  await checkUniversalButtonContract(page,'Muestra de diseño '+width+' '+theme,'.farmi-design-preview');
  await page.screenshot({path:test.info().outputPath('design-'+width+'-'+theme+'.jpg'),type:'jpeg',quality:85});
 }
 expect(backend.commits()).toBe(0);
});

test('Farmi mobile drawer keyboard and resize',async({page})=>{
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});
 backend.release();
 await page.setViewportSize({width:320,height:720});
 await page.goto('/');
 const toggle=page.locator('.mobile-menu-toggle');
 const drawer=page.locator('#farmi-navigation');
 await expect(toggle).toBeVisible();
 await expect(drawer).toBeHidden();
 await toggle.click();
 const close=drawer.locator('.mobile-menu-close');
 await expect(close).toBeFocused();
 await page.keyboard.press('Shift+Tab');
 await expect(drawer.locator(':focus')).toHaveCount(1);
 await page.keyboard.press('Tab');
 await expect(close).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(toggle).toBeFocused();
 await toggle.click();
 await page.setViewportSize({width:1440,height:900});
 await expect(page.locator('main[inert]')).toHaveCount(0);
 await expect(drawer).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('Farmi design responsive shared controls - semantic contrast, feedback and keyboard in both themes',async({page})=>{
 test.setTimeout(90000);
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});
 backend.release();
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Apariencia'}).click();
 const open=page.getByRole('button',{name:'Simular consulta de inventario'});
 const dialog=page.getByRole('dialog',{name:'Consulta de ejemplo'});
 for(const [width,theme] of [[1440,'light'],[320,'dark']]){
  await page.setViewportSize({width,height:840});
  if(await page.locator('html').getAttribute('data-theme')!==theme)await page.locator('.topbar').getByRole('switch').click();
  await open.click();
  await expect(dialog).toBeVisible();
  await page.mouse.move(0,0);
  if(width<=480){
   const close=await dialog.getByRole('button',{name:'Cerrar'}).boundingBox();
   const reset=await dialog.getByRole('button',{name:'Restablecer ejemplo'}).boundingBox();
   expect(reset.y).toBeGreaterThanOrEqual(close.y+close.height);
  }
  const ratios=await page.evaluate(()=>{
   const ctx=document.createElement('canvas').getContext('2d');
   function luminance(color){
    ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
    const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data).map(c=>c/255)
     .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
    return .2126*r+.7152*g+.0722*b;
   }
   const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
   const styles=[...document.querySelectorAll('.farmi-states .farmi-badge,.farmi-state-dialog input,.farmi-state-dialog button:enabled')].map(el=>getComputedStyle(el));
   const field=getComputedStyle(document.querySelector('.farmi-state-dialog input'));
   return {text:styles.map(s=>contrast(luminance(s.color),luminance(s.backgroundColor))),
    edge:contrast(luminance(field.borderTopColor),luminance(field.backgroundColor))};
  });
  console.log(theme,ratios);
  expect(Math.min(...ratios.text)).toBeGreaterThanOrEqual(4.5);
  expect(ratios.edge).toBeGreaterThanOrEqual(3);
  for(const name of ['Cargando','Sin datos','Error','Con datos']){
   await dialog.getByRole('button',{name,exact:true}).click();
   await expect(dialog.locator('table')).toContainText({'Cargando':'Consultando existencias','Sin datos':'Sin coincidencias','Error':'No se pudo consultar','Con datos':'128'}[name]);
   expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
   if(name==='Cargando')await expect(dialog.locator('.farmi-skeleton')).toBeVisible();
   if(name==='Error')await expect(dialog.getByLabel('Código de ejemplo')).toHaveAccessibleDescription(/Código incompleto/);
  }
  await dialog.evaluate(async el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a instanceof CSSTransition).map(a=>a.finished.catch(()=>{}))));
  await page.screenshot({path:test.info().outputPath('estados-'+width+'.png')});
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
 }
 expect(backend.commits()).toBe(0);
});

test('Farmi design responsive shared controls - navigation, POS and customer geometry',async({page})=>{
 test.setTimeout(90000);
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});
 backend.release();
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 for(const width of [320,360,600,768,900]){
  await page.setViewportSize({width,height:800});
  const toggle=page.locator('.mobile-menu-toggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  const drawer=page.locator('#farmi-navigation');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button',{name:'Inventario',exact:true})).toBeVisible();
  await drawer.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
  expect(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.clientWidth>=260)).toBeTruthy();
  const starts=await drawer.locator('button.nav>svg').evaluateAll(icons=>icons.map(icon=>icon.getBoundingClientRect().left));
  expect(Math.max(...starts)-Math.min(...starts)).toBeLessThanOrEqual(2);
  if(width===768)await page.screenshot({path:test.info().outputPath('menu.png')});
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toggle).toBeFocused();
  if(width<561){
   const row=page.locator('.topbar-actions');
   expect(await row.evaluate(el=>el.offsetHeight)).toBeLessThanOrEqual(56);
   const heights=await page.locator('.pos-toolbar>button').evaluateAll(btns=>btns.map(b=>b.offsetHeight));
   expect(heights[0]).toEqual(heights[1]);
  }
 }
 await page.setViewportSize({width:360,height:800});
 await page.getByRole('button',{name:'Registrar producto solicitado',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Registrar producto solicitado',exact:true});
 await expect(modal).toBeVisible();
 await page.screenshot({path:test.info().outputPath('solicitud.png')});
 await page.keyboard.press('Escape');
 await expect(modal).toBeHidden();
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',true);
 for(const width of [360,768,1366]){
  await page.setViewportSize({width,height:800});
  const badge=page.locator('.customer-table-wrap .farmi-badge').first();
  await expect(badge).toBeVisible();
  await badge.scrollIntoViewIfNeeded();
  expect(await badge.evaluate(el=>el.offsetHeight<40&&el.offsetWidth<=el.closest('td').clientWidth)).toBeTruthy();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 }
 expect(backend.commits()).toBe(0);
});

test('shared pager navigates long lists, returns to results and keeps filters between modules',async({page})=>{
 test.setTimeout(90000);
 const customers=Array.from({length:103},(_,i)=>({id:100+i,name:'Persona '+String(i+1).padStart(3,'0'),phone:'00000000',creditLimit:0,active:true,notes:''}));
 const backend=await setup(page,{fixture:{...empty,customers}});backend.release();
 await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 const list=page.locator('.customers-page:visible');
 const top=list.getByRole('navigation',{name:'Paginación superior'});
 const bottom=list.getByRole('navigation',{name:'Paginación inferior'});
 await list.getByPlaceholder('Buscar por código, nombre, RTN, teléfono o correo...').fill('Persona');
 for(const width of [1366,768,360,320]){
  await page.setViewportSize({width,height:800});
  await expect(top).toContainText('Página 1 de 5');
  const next=bottom.getByRole('button',{name:'Siguiente',exact:true});
  await next.scrollIntoViewIfNeeded();
  const headerGeometry=()=>list.locator('thead th:visible').evaluateAll(cells=>cells.map(cell=>({text:cell.textContent,x:cell.getBoundingClientRect().x,width:cell.getBoundingClientRect().width})));
  const original=await headerGeometry(),scroll=await page.evaluate(()=>window.scrollY);
  await next.click();
  await expect(top).toContainText('26–50 de 103');
  await expect(next).toBeFocused();
  await expect(top.getByRole('button',{name:'Ir a página 2'})).toHaveAttribute('aria-current','page');
  expect(Math.abs(await page.evaluate(()=>window.scrollY)-scroll)).toBeLessThanOrEqual(2);
  const after=await headerGeometry();expect(after.map(c=>c.text)).toEqual(original.map(c=>c.text));
  for(let i=0;i<after.length;i++){expect(Math.abs(after[i].width-original[i].width)).toBeLessThanOrEqual(2);expect(Math.abs(after[i].x-original[i].x)).toBeLessThanOrEqual(2);}
  expect(await top.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  expect(await top.getByRole('button').count()).toBe(6);
  await expect(top.locator('.pager-ellipsis')).toHaveCount(1);
  await expect(top.locator('.pager-position-sr')).toHaveText('Página 2 de 5');
  const selected=top.getByRole('button',{name:'Ir a página 2'});
  expect(await selected.evaluate(el=>getComputedStyle(el).backgroundColor!==getComputedStyle(el.closest('nav')).backgroundColor)).toBe(true);
  expect(await top.locator('.pager-controls button').evaluateAll(buttons=>buttons.every((button,i)=>i===0||button.getBoundingClientRect().top>buttons[i-1].getBoundingClientRect().top||button.getBoundingClientRect().left>buttons[i-1].getBoundingClientRect().left))).toBe(true);
  expect(await top.getByRole('button',{name:'Siguiente'}).evaluate(el=>getComputedStyle(el).borderTopColor)).toBe('rgba(0, 0, 0, 0)');
  await page.screenshot({path:test.info().outputPath('pagina-'+width+'.png')});
  await top.getByRole('button',{name:'Última página'}).click();
  await expect(bottom).toContainText('101–103 de 103');
  await expect(list.locator('tbody tr:visible')).toHaveCount(3);
  const lastGeometry=await headerGeometry();expect(lastGeometry.map(c=>c.text)).toEqual(original.map(c=>c.text));
  for(let i=0;i<lastGeometry.length;i++){expect(Math.abs(lastGeometry[i].width-original[i].width)).toBeLessThanOrEqual(2);expect(Math.abs(lastGeometry[i].x-original[i].x)).toBeLessThanOrEqual(2);}
  await expect(bottom.getByRole('button',{name:'Siguiente'})).toBeDisabled();
  await bottom.getByRole('button',{name:'Primera página'}).click();
  await expect(top).toContainText('1–25 de 103');
 }
 await page.setViewportSize({width:1366,height:800});
 await top.getByRole('button',{name:'Siguiente'}).click();
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 await selectInventoryPage(page);
 await expect(page.locator('.topbar h1')).toHaveText('Inventario');
 await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 await expect(top).toContainText('Página 2 de 5');
 await expect(list.getByPlaceholder('Buscar por código, nombre, RTN, teléfono o correo...')).toHaveValue('Persona');
 await page.getByRole('switch',{name:'Activar modo nocturno'}).click();
 await expect(page.locator('.app')).toHaveAttribute('data-farmi-palette','professional');
 const darkSelected=top.locator('button[aria-current=page]');
 const contrast=await darkSelected.evaluate(button=>{
  const rgb=value=>value.match(/[\d.]+/g).slice(0,3).map(Number);
  const l=value=>rgb(value).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
  const style=getComputedStyle(button);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');ctx.fillStyle=style.backgroundColor;ctx.fillRect(0,0,1,1);const [r,g,b]=ctx.getImageData(0,0,1,1).data;
  const a=l(style.color),back=l('rgb('+r+', '+g+', '+b+')');return (Math.max(a,back)+.05)/(Math.min(a,back)+.05);
 });
 expect(contrast).toBeGreaterThanOrEqual(4.5);
 expect(backend.commits()).toBe(0);
});

test('invoice email drafts attach a PDF and direct sending needs confirmation in both histories',async({page})=>{
 test.setTimeout(90000);
 const date=new Date().toISOString();
 const customer={id:90,name:'Cliente de prueba',phone:'00000000',creditLimit:0,active:true,notes:'',billingEmail:'facturas@example.invalid',email:'otro@example.invalid'};
 const base={date,payment:'Efectivo',customer:customer.name,total:20,cost:10,profit:10,items:[{productId:1,productName:'Artículo de prueba',unitPrice:20,qty:1,revenue:20}]};
 const sales=[{...base,id:1,type:'minorista',invoiceNumber:'POS-01'},{...base,id:2,type:'factura_estandar',invoiceNumber:'EST-02'}];
 const backend=await setup(page,{fixture:{...empty,customers:[customer],sales}});backend.release();
 const sent=[];
 let configured=false;
 await page.route('**/api/invoice-email',route=>{
  const req=route.request();
  if(req.method()==='GET')return route.fulfill({json:{configured}});
  sent.push(req.postDataJSON());
  return route.fulfill({json:{accepted:true}});
 });
 await openPos(page);
 for(const sale of sales){
  if(sale.id===2){
   configured=true;
   await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
   await page.setViewportSize({width:360,height:800});
  }
  await page.getByRole('button',{name:/Historial de documentos/}).click();
  const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
  await history.locator('tbody tr').filter({hasText:sale.invoiceNumber}).getByRole('button',{name:'Ver detalle'}).click();
  await history.getByRole('button',{name:'Enviar por correo'}).click();
  const dialog=page.getByRole('dialog',{name:'Enviar factura por correo'});
  const input=dialog.getByLabel('Correo del destinatario');
  await expect(input).toHaveValue(customer.billingEmail);
  if(!configured)await expect(dialog.getByText(/Envío directo sin configurar/)).toBeVisible();
  else await expect(dialog.getByRole('button',{name:'Confirmar envío'})).toBeVisible();
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  await input.fill('error');
  await expect(dialog.getByRole('button',{name:'Descargar borrador'})).toBeDisabled();
  await input.fill(customer.billingEmail);
  const download=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'Descargar borrador'}).click();
  const draft=await download;
  const content=await (await import('node:fs/promises')).readFile(await draft.path(),'utf8');
  expect(content).toContain('To: '+customer.billingEmail);
  expect(content).toContain('Factura-'+sale.invoiceNumber+'.pdf');
  expect(content).toContain('JVBER');
  expect(sent).toHaveLength(0);
  if(configured){
   await dialog.getByRole('button',{name:'Confirmar envío'}).click();
   await expect(dialog.getByText(/El proveedor aceptó/)).toBeVisible();
   expect(sent).toEqual([{id:sale.id,number:sale.invoiceNumber,total:20,date,recipient:customer.billingEmail}]);
  }
  await dialog.getByRole('button',{name:'Cerrar envío'}).click();
  await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();
 }
 expect(backend.commits()).toBe(0);
});

test('split download keeps both halves aligned and exports the full filtered list',async({page})=>{
 test.setTimeout(90000);
 const customers=Array.from({length:30},(_,i)=>({id:100+i,name:'Prueba '+String(i+1).padStart(2,'0'),phone:'00000000',creditLimit:0,active:true,notes:''}));
 const backend=await setup(page,{fixture:{...empty,customers}});backend.release();
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 const group=page.locator('.customers-page:visible .download-split');
 const arrow=group.getByRole('button',{name:'Más formatos de descarga'});
 const main=group.getByRole('button',{name:'Descargar PDF'});
 for(const width of [1366,768,320]){
  await page.setViewportSize({width,height:800});
  await arrow.scrollIntoViewIfNeeded();
  const a=await main.boundingBox(),b=await arrow.boundingBox();
  expect(Math.abs(a.x+a.width-b.x)).toBeLessThan(1);
  expect(a.height).toEqual(b.height);
  await arrow.press('ArrowDown');
  const menu=group.getByRole('menu');
  await expect(menu.getByRole('menuitem',{name:'PDF'})).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem',{name:'Excel'})).toBeFocused();
  const box=await menu.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);
  expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(800);
  await page.screenshot({path:test.info().outputPath('descarga-'+width+'.png')});
  await page.keyboard.press('Escape');await expect(arrow).toBeFocused();
  await arrow.click();await page.locator('.topbar h1').click();await expect(menu).toHaveCount(0);
 }
 await arrow.click();
 const pending=page.waitForEvent('download');
 await group.getByRole('menuitem',{name:'Excel'}).click();
 const download=await pending;
 expect(download.suggestedFilename()).toMatch(/\.xls$/);
 const content=await (await import('node:fs/promises')).readFile(await download.path(),'utf8');
 expect(content).toContain('Prueba 30');
 const opened=page.waitForEvent('popup');
 await main.click();
 const popup=await opened;
 await expect(popup.locator('tbody tr')).toHaveCount(30);
 await popup.close();
 expect(backend.commits()).toBe(0);
});

test('direct purchase retains typed lot and recalculates selected supplier terms',async({page})=>{
 const vendors=[{id:11,name:'Proveedor A crédito',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'7 días',notes:'',active:true},{id:12,name:'Proveedor B contado',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true}];
 const fixture=structuredClone({...empty,suppliers:vendors,inventoryLots:[],lotKardex:[],fefoProductIds:[],purchaseCostHistory:[]});
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const supplier=page.getByRole('combobox',{name:'Buscar proveedor',exact:true}), terms=page.getByRole('combobox',{name:'Términos de pago',exact:true});
 await supplier.fill(vendors[0].name);await supplier.press('ArrowDown');await supplier.press('Enter');
 await expect(terms).toHaveValue('Crédito a 7 días');
 await page.getByLabel('Fecha de factura',{exact:true}).fill('2026-12-24');
 await expect(page.getByLabel('Fecha de crédito',{exact:true})).toHaveValue('2026-12-31');
 await page.getByLabel('Fecha de factura',{exact:true}).fill('2026-12-25');
 await expect(page.getByLabel('Fecha de crédito',{exact:true})).toHaveValue('2027-01-01');
 await page.getByPlaceholder('N.º de factura',{exact:true}).fill('AUDIT-LOTE-PROVEEDOR-1');
 await page.getByPlaceholder('Buscar producto para agregar...').fill(product.code);
 await page.getByRole('button',{name:'Agregar '+product.name+' a la compra'}).click();
 const alignment=await page.locator('#purchase-detail .purchase-row-expiry').evaluate(el=>{
  const rects=[...el.querySelectorAll('.purchase-lot-field input,.purchase-expiry-label input,.purchase-cost-label input,.purchase-isv-label select')].map(x=>x.getBoundingClientRect());
  return rects.map(r=>({center:r.top+r.height/2,left:r.left,right:r.right}));
 });
 expect(alignment).toHaveLength(4);
 expect(Math.max(...alignment.map(r=>r.center))-Math.min(...alignment.map(r=>r.center))).toBeLessThanOrEqual(2);
 for(let i=1;i<alignment.length;i++)expect(alignment[i].left).toBeGreaterThanOrEqual(alignment[i-1].right);
 await page.getByLabel('Número de lote de '+product.name,{exact:true}).fill('LOTE-NOFEFO');
 await page.getByLabel('Fecha de vencimiento de '+product.name,{exact:true}).fill('2099-12-31');
 await page.getByRole('button',{name:'Recibir compra',exact:true}).click();
 await expect.poll(()=>fixture.purchases.length).toBe(1);
 expect(fixture.payables).toHaveLength(1);expect(fixture.payables[0].dueDate).toBe('2027-01-01');
 expect(fixture.purchaseCostHistory[0]).toMatchObject({lotCode:'LOTE-NOFEFO',expiry:'2099-12-31',quantity:1});
 expect(fixture.products[0].stock).toBe(6);expect(fixture.inventoryLots).toHaveLength(0);
 await page.reload();await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Lista de compras','Lista de compras',false);
 await page.getByText('Lotes recibidos',{exact:true}).click();
 await expect(page.getByText(/LOTE-NOFEFO/)).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await supplier.fill(vendors[0].name);await page.getByRole('option',{name:vendors[0].name}).click();
 await expect(terms).toHaveValue('Crédito a 7 días');
 await supplier.fill(vendors[1].name);
 await expect(terms).toHaveValue('Contado');
 await page.getByRole('option',{name:vendors[1].name}).click();
 await page.getByPlaceholder('N.º de factura',{exact:true}).fill('AUDIT-LOTE-PROVEEDOR-2');
 await page.getByPlaceholder('Buscar producto para agregar...').fill(product.code);
 await page.getByRole('button',{name:'Agregar '+product.name+' a la compra'}).click();
 await page.getByRole('button',{name:'Recibir compra',exact:true}).click();
 await expect.poll(()=>fixture.purchases.length).toBe(2);
 expect(fixture.payables).toHaveLength(1);expect(fixture.products[0].stock).toBe(7);
});

test('Farmi atajos opcionales: navegación autorizada, búsqueda y persistencia por cuenta',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 const trigger=page.getByRole('button',{name:'Buscar en Farmi',exact:true});
 await page.keyboard.press('Alt+Shift+4');
 await expect(page.locator('.topbar h1')).toHaveText('Inventario');
 const search=page.getByRole('textbox',{name:'Buscar en inventario',exact:true});
 await expect(search).toBeVisible();
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await page.keyboard.press('Alt+Shift+2');
 await expect(page.locator('.topbar h1')).toHaveText('Inventario');
 await page.keyboard.press('Control+k');
 const dialog=page.getByRole('dialog',{name:'Buscar en Farmi',exact:true});await expect(dialog).toBeVisible();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 const nav=page.getByRole('navigation',{name:'Secciones de configuración',exact:true});
 await nav.getByRole('button',{name:'Apariencia',exact:true}).click();
 const setting=page.getByRole('checkbox',{name:'Habilitar atajos de teclado',exact:true});
 await expect(setting).toBeChecked();
 await setting.uncheck();
 await expect(trigger).not.toHaveAttribute('aria-keyshortcuts','Control+K Meta+K');
 await page.keyboard.press('Alt+Shift+4');
 await expect(page.locator('.topbar h1')).toHaveText('Configuración');
 await page.keyboard.press('Control+k');await expect(dialog).not.toBeVisible();
 await trigger.click();await expect(dialog).toBeVisible();
 await page.keyboard.press('Escape');
 await page.reload();
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 await expect(page.getByRole('button',{name:'Buscar en Farmi',exact:true})).not.toHaveAttribute('aria-keyshortcuts','Control+K Meta+K');
 expect(backend.commits()).toBe(0);
});

test('Farmi cash denominations count bills and coins without changing expected cash',async({page})=>{
 const backend=await setup(page,{fixture:structuredClone(empty)});backend.release();await openPos(page);
 await visualNavigate(page,'Finanzas','Cierre de caja diario','Cierre de caja diario',false);
 const close=page.locator('.cash-closing-page:visible');
 await close.getByLabel('Saldo inicial de caja',{exact:true}).fill('200');
 await close.getByRole('checkbox',{name:'Contar billetes por denominación'}).check();
 await close.getByLabel('Cantidad de billetes de L 1',{exact:true}).fill('2');
 await close.getByLabel('Cantidad de billetes de L 2',{exact:true}).fill('1');
 await close.getByLabel('Cantidad de billetes de L 200',{exact:true}).fill('1');
 await close.getByLabel('Total monedas',{exact:true}).fill('0.50');
 await expect(close.getByLabel('Efectivo contado',{exact:true})).toHaveValue('204.5');
 await expect(close.locator('.cash-difference strong')).toHaveText(new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(4.5));
 await close.getByLabel('Cantidad de billetes de L 1',{exact:true}).fill('1.5');
 await expect(close.getByRole('button',{name:'Confirmar cierre de caja'})).toBeDisabled();
 expect(backend.commits()).toBe(0);
});

test('Testing additional customer price level applies catalog price and saves the level',async({page})=>{
 test.skip(process.env.VITE_FARMI_ADDITIONAL_PRICING!=='1','Requires the isolated additional pricing build');
 const special={...product,taxEnabled:true,taxRate:15,additionalPrices:[{id:'special-a',name:'Especial',price:25,marginPercent:60}]};
 const missing={...product,id:2,code:'AUDIT-NO-LEVEL',name:'Artículo sin nivel adicional',additionalPrices:[]};
 const customer={id:90,code:'CLI-090',name:'Cliente nivel especial',phone:'00000000',creditLimit:0,active:true,notes:'',priceList:'Especial'};
 const backend=await setup(page,{fixture:{...empty,products:[special,missing],customers:[customer]},persistFixture:true});backend.release();
 await openPos(page);
 const lookup=page.getByRole('combobox',{name:'Cliente',exact:true});
 await lookup.fill(customer.name);
 await page.getByRole('option',{name:/Cliente nivel especial/}).click();
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill(missing.code);await search.press('Enter');
 await expect(page.getByRole('button',{name:'Quitar '+missing.name,exact:true})).toHaveCount(0);
 await search.fill(special.code);await search.press('Enter');
 await page.getByRole('button',{name:'Cobrar',exact:true}).click();
 await page.getByRole('spinbutton',{name:'Monto entregado por el cliente',exact:true}).fill('28.75');
 await page.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
 await expect.poll(()=>backend.patches.flatMap(p=>p.sales??[]).filter(s=>s.customer===customer.name).length).toBe(1);
 const saved=backend.patches.flatMap(p=>p.sales??[]).find(s=>s.customer===customer.name);
 expect(saved.priceList).toBe('Especial');expect(saved.items[0].baseUnitPrice).toBe(25);
 expect(saved.taxTotal).toBe(3.75);expect(saved.total).toBe(28.75);
});

test('Farmi customer registration lists active sellers and configured catalog levels',async({page})=>{
 const fixture={...empty,products:[{...product,additionalPrices:[{id:'special-a',name:'Especial',price:25,marginPercent:60}]}]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 const sellers=[{id:'seller-active-a',name:'Vendedor activo A'},{id:'seller-active-b',name:'Vendedor activo B'}];
 const requests=[];
 await page.route('**/api/admin-users',async route=>{
  const req=route.request();requests.push(req.postDataJSON());
  await route.fulfill({json:{sellers}});
 });
 await openPos(page);await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 await page.getByRole('button',{name:'Nuevo cliente',exact:true}).click();
 const form=page.getByRole('dialog',{name:'Registrar nuevo cliente',exact:true});
 await form.getByPlaceholder('Nombre de cliente o razón social').fill('Cliente de ensayo vendedor');
 const seller=form.getByRole('combobox',{name:'Vendedor asignado',exact:true});
 await expect(seller.locator('option').filter({hasText:sellers[0].name})).toHaveCount(1);
 await expect(seller.locator('option').filter({hasText:sellers[1].name})).toHaveCount(1);
 await seller.selectOption(sellers[0].id);
 const levels=form.getByRole('combobox',{name:'Lista de precios',exact:true});
 await expect(levels.locator('option').filter({hasText:/Especial/})).toHaveCount(1);
 await expect(levels.locator('option[value="Precio de venta 1"]')).toHaveText('Minorista');
 await expect(levels.locator('option[value="Precio de venta mayoreo"]')).toHaveText('Mayorista');
 const enabled=process.env.VITE_FARMI_ADDITIONAL_PRICING==='1';
 if(enabled)await levels.selectOption('Especial');
 else {await expect(levels.locator('option').filter({hasText:/Especial/})).toBeDisabled();await levels.selectOption('Precio de venta mayoreo');}
 await form.getByRole('button',{name:'Guardar',exact:true}).click();
 await expect.poll(()=>backend.patches.flatMap(p=>p.customers??[]).find(c=>c.name==='Cliente de ensayo vendedor')?.assignedSellerId).toBe(sellers[0].id);
 const saved=backend.patches.flatMap(p=>p.customers??[]).find(c=>c.name==='Cliente de ensayo vendedor');
 expect(saved.assignedSeller).toBe(sellers[0].name);expect(saved.priceList).toBe(enabled?'Especial':'Precio de venta mayoreo');
 expect(requests.some(r=>r.action==='list-sellers')).toBe(true);
});


for(const kind of ['standard','quote','order']){
 test('Testing additional customer price level persists in '+kind,async({page})=>{
  test.skip(process.env.VITE_FARMI_ADDITIONAL_PRICING!=='1','Requires the isolated additional pricing build');
  const special={...product,taxEnabled:true,taxRate:15,priceIncludesTax:false,additionalPrices:[{id:'special-a',name:'Especial',price:25,marginPercent:60}]};
  const customer={id:90,code:'CLI-090',name:'Cliente nivel especial',phone:'00000000',creditLimit:0,active:true,notes:'',priceList:'Especial'};
  const fixture=structuredClone({...empty,settings:printSettings,products:[special],customers:[customer]});
  const backend=await setup(page,{fixture,persistFixture:true});backend.release();
  await openPos(page);
  const route=kind==='standard'?['Facturación estándar','Facturación estándar']:kind==='quote'?['Cotizaciones','Cotizaciones']:['Pedidos','Pedidos guardados'];
  await visualNavigate(page,'Facturación',...route,false);
  const editor=page.locator('.sales-document-page:visible');
  await editor.getByRole('combobox',{name:'Cliente',exact:true}).fill(customer.name);
  await editor.getByRole('option',{name:/Cliente nivel especial/}).click();
  await editor.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(special.code);
  await editor.locator('.invoice-product-add:visible').click();
  if(kind==='standard'){
   await editor.getByRole('button',{name:'Imprimir factura',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
   await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
   await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('28.75');
   await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
   await expect.poll(()=>fixture.sales.length).toBe(1);
   expect(fixture.sales[0]).toMatchObject({customer:customer.name,priceList:'Especial',taxTotal:3.75,total:28.75});
   expect(fixture.sales[0].items[0].baseUnitPrice).toBe(25);
  }else if(kind==='quote'){
   await editor.getByRole('button',{name:'Guardar cotización',exact:true}).click();
   await expect.poll(()=>fixture.quotes.length).toBe(1);
   expect(fixture.quotes[0]).toMatchObject({client:customer.name,priceList:'Especial',lines:[{price:25,qty:1}]});
   expect(fixture.products[0].stock).toBe(5);
  }else{
   await editor.getByRole('button',{name:'Guardar pedido',exact:true}).click();
   await expect.poll(()=>fixture.orders.length).toBe(1);
   expect(fixture.orders[0]).toMatchObject({customer:customer.name,printDetails:{priceList:'Especial'},items:[{price:25,qty:1}],total:28.75});
   expect(fixture.products[0].stock).toBe(4);
  }
  await page.reload();
  await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  expect(backend.commits()).toBe(1);
 });
}

test('Farmi approved palettes select, persist and restore the alternate light skin',async({page})=>{
 const backend=await setup(page);backend.release();await page.setViewportSize({width:1440,height:900});await openPos(page);
 const app=page.locator('.app');
 await expect(app).toHaveAttribute('data-farmi-palette','petroleum');
 await expect(app.locator('.sidebar')).toHaveCSS('background-color','rgb(255, 255, 255)');
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 const appearance=page.getByRole('navigation',{name:'Secciones de configuración',exact:true}).getByRole('button',{name:'Apariencia',exact:true});
 await appearance.click();
 const select=page.getByRole('combobox',{name:'Tema',exact:true});
 await expect(select).toHaveValue('light');
 await select.selectOption('minimal');
 await expect(app).toHaveAttribute('data-farmi-palette','minimal');
 await expect(app.locator('.sidebar')).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(app.locator('.sidebar .nav').first()).toHaveCSS('color','rgb(52, 79, 85)');
 await select.selectOption('dark');
 await expect(app).toHaveAttribute('data-farmi-palette','professional');
 await expect(app).toHaveAttribute('data-theme','dark');
 await expect(app.locator('.sidebar')).toHaveCSS('background-color','rgb(11, 24, 26)');
 await page.getByRole('switch',{name:'Desactivar modo nocturno'}).click();
 await expect(select).toHaveValue('minimal');
 await expect(app).toHaveAttribute('data-farmi-palette','minimal');
 await page.reload();await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await expect(app).toHaveAttribute('data-farmi-palette','minimal');
 await page.getByRole('button',{name:'Dashboard',exact:true}).click();
 await expect(page.locator('.dashboard-content .account-overview')).toHaveCSS('background-color','rgb(255, 255, 255)');
 await page.screenshot({path:test.info().outputPath('B-dashboard.png')});
 await page.getByRole('switch',{name:'Activar modo nocturno'}).click();
 await expect(page.locator('.dashboard-content .account-overview')).toHaveCSS('background-color','rgb(33, 59, 56)');
 await page.screenshot({path:test.info().outputPath('C-dashboard.png')});
 await page.getByRole('button',{name:'Configuración',exact:true}).click();await appearance.click();await select.selectOption('light');
 await expect(app).toHaveAttribute('data-farmi-palette','petroleum');
 await page.getByRole('button',{name:'Dashboard',exact:true}).click();
 await expect(page.locator('.dashboard-content .account-overview')).toHaveCSS('background-color','rgb(255, 255, 255)');
 const metrics=await page.locator('.dashboard-kpis .metric').first().evaluate(el=>{
  const label=el.querySelector('.metric-top span').getBoundingClientRect(),figure=el.querySelector('strong').getBoundingClientRect(),icon=el.querySelector('.metric-top svg').getBoundingClientRect();
  return {labelBottom:label.bottom,figureTop:figure.top,iconLeft:icon.left,labelRight:label.right,size:parseFloat(getComputedStyle(el.querySelector('strong')).fontSize)};
 });
 expect(metrics.figureTop).toBeGreaterThanOrEqual(metrics.labelBottom);
 expect(metrics.size).toBeGreaterThanOrEqual(22);
 await page.screenshot({path:test.info().outputPath('A-dashboard.png')});
 await page.setViewportSize({width:390,height:844});
 await expect(app.locator('.dashboard-content')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 await page.getByRole('button',{name:'Abrir menú',exact:true}).click();
 await expect(app.locator('.sidebar')).toBeVisible();
 await expect(app.locator('.sidebar')).toHaveCSS('background-color','rgb(255, 255, 255)');
 expect(backend.commits()).toBe(0);
});

// Professional UX diagnostics: contrast measured against the effective solid
// background, no gradient/image inference and no claims about disabled controls.
async function auditDesignAccessibility(page,title){
 return page.evaluate(title=>{
  const root=document.querySelector('.farmi-module-panel:not([data-workspace-inactive="true"])')||document.querySelector('.farmi-page');
  const regions=[document.querySelector('.topbar'),document.querySelector('.sidebar'),root].filter(Boolean);
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const rgba=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle='transparent';ctx.fillStyle=color;ctx.fillRect(0,0,1,1);const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;return [r,g,b,a/255];};
  const blend=(over,under)=>[0,1,2].map(i=>over[i]*over[3]+under[i]*(1-over[3])).concat(1);
  const luminance=rgb=>rgb.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
  const styleCache=new WeakMap(),styles=el=>{if(!styleCache.has(el))styleCache.set(el,getComputedStyle(el));return styleCache.get(el);};
  const desc=el=>el.tagName.toLowerCase()+[...el.classList].slice(0,3).map(x=>'.'+x).join('');
  const visible=el=>{
   if(!el.getClientRects().length||el.closest('[hidden],[inert],[aria-hidden="true"]')||el.matches(':disabled'))return false;
   for(let n=el;n;n=n.parentElement)if(styles(n).visibility!=='visible'||Number(styles(n).opacity)<.98)return false;
   return true;
  };
  const effective=el=>{
   const ancestors=[];for(let n=el;n;n=n.parentElement)ancestors.unshift(n);
   let bg=[255,255,255,1];
   for(const n of ancestors){const css=styles(n);if(css.backgroundImage!=='none')return null;bg=blend(rgba(css.backgroundColor),bg);}
   return bg;
  };
  const textIssues=[],unnamed=[],small=[];let measured=0,unknown=0,actions=0;
  for(const region of regions){
   const tree=document.createTreeWalker(region,NodeFilter.SHOW_TEXT);
   while(tree.nextNode()){
    const node=tree.currentNode,label=node.textContent.trim(),el=node.parentElement;if(!label||!el||!visible(el)||el.closest('svg,script,style,option,select,textarea,input'))continue;
    const r=document.createRange();r.selectNodeContents(node);const rect=r.getBoundingClientRect();if(rect.width<1||rect.height<1)continue;
    const bg=effective(el);if(!bg){unknown++;continue;}
    const css=styles(el),fg=blend(rgba(css.color),bg),threshold=(parseFloat(css.fontSize)>=24||(parseFloat(css.fontSize)>=18.66&&parseInt(css.fontWeight)>=700))?3:4.5;
    const ratio=contrast(fg,bg);measured++;
    if(ratio<threshold-.03)textIssues.push({component:desc(el),parent:desc(el.parentElement),label:label.slice(0,70),ratio:Number(ratio.toFixed(2)),required:threshold,fg:css.color,bg:bg.slice(0,3).map(Math.round).join(',')});
   }
   for(const el of region.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button]')){
    if(!visible(el))continue;actions++;
    const rect=el.getBoundingClientRect();
    const label=el.textContent.trim()||el.getAttribute('aria-label')||el.getAttribute('aria-labelledby')||el.getAttribute('title')||[...(el.labels||[])].map(x=>x.textContent.trim()).filter(Boolean).join(' ')||el.querySelector('img[alt]')?.alt;
    if(!label)unnamed.push({component:desc(el),placeholder:el.getAttribute('placeholder'),type:el.getAttribute('type')});
    if((rect.width<24||rect.height<24)&&!el.matches('input[type=checkbox],input[type=radio],input[type=range]'))small.push({component:desc(el),label:label?.slice(0,65),w:Math.round(rect.width),h:Math.round(rect.height)});
   }
  }
  const unique=(list,key)=>[...new Map(list.map(x=>[key(x),x])).values()];
  return {title,measured,unknown,actions,lowContrast:unique(textIssues,x=>x.component+'|'+x.parent+'|'+x.fg+'|'+x.bg).sort((a,b)=>a.ratio-b.ratio).slice(0,40),missingName:unique(unnamed,x=>JSON.stringify(x)).slice(0,20),smallTargets:unique(small,x=>x.component+'|'+x.w+'|'+x.h).slice(0,20)};
 },title);
}
for(const mode of [{name:'A-desktop',palette:'petroleum',width:1440,height:900},{name:'B-tablet',palette:'minimal',width:768,height:900},{name:'C-mobile',palette:'petroleum',dark:true,width:390,height:844}]){
 test('professional design audit diagnostics '+mode.name,async({page})=>{
  test.skip(process.env.FARMI_DESIGN_AUDIT!=='1','Full diagnostic sweep, run on demand');
  test.setTimeout(240000);
  const fixture=structuredClone(visualFixture);const backend=await setup(page,{fixture});backend.release();
  await page.addInitScript(p=>localStorage.setItem('farmi-personal-preferences:11111111-1111-4111-8111-111111111111',JSON.stringify({lightPalette:p})),mode.palette);
  await page.setViewportSize({width:mode.width,height:mode.height});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  if(mode.dark)await page.locator('.topbar').getByRole('switch').click();
  const report=[];
  for(const [parent,child,title] of [...visualRoutes,...visualSubpages]){
   await visualNavigate(page,parent,child,title,mode.width<600);
   const findings=await auditDesignAccessibility(page,title);report.push(findings);
   console.log('FARMI_PROFESSIONAL_AUDIT '+JSON.stringify({profile:mode.name,...findings}));
  }
  await test.info().attach('audit-'+mode.name,{body:JSON.stringify(report,null,2),contentType:'application/json'});
  expect(backend.commits()).toBe(0);
 });
}

test('professional design audit - labeled order expense forms and readable operational captions',async({page})=>{
 test.setTimeout(90000);
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 const editor=page.locator('.orders-tab-panel:visible .order-editor');
 for(const [selector,label] of [['.invoice-field-number input','N.º de pedido'],['.invoice-field-seller select','Vendedor'],['.invoice-field-date input','Fecha'],['.invoice-field-max-date input','Fecha máxima'],['.invoice-payment-inline select','Forma de pago'],['.invoice-field-price select','Precio de venta'],['.invoice-field-address input','Dirección'],['.invoice-field-phone input','Teléfono'],['.invoice-field-rtn input','RTN']]){
  await expect.soft(editor.locator(selector)).toHaveAccessibleName(label,{timeout:1000});
 }
 const original=editor.getByRole('combobox',{name:'Cliente',exact:true});
 await expect(original).toBeVisible();
 const tabs=page.getByRole('tablist',{name:'Pedidos abiertos'});
 await tabs.getByRole('button',{name:'Nuevo',exact:true}).click();
 const ids=await page.locator('.order-editor .customer-search-control input').evaluateAll(nodes=>nodes.map(n=>n.id));
 expect.soft(new Set(ids).size).toBe(ids.length);
 await visualNavigate(page,'Finanzas','Gastos','Gastos',false);
 await expect.soft(page.getByPlaceholder('Descripción del gasto')).toHaveAccessibleName('Descripción del gasto',{timeout:1000});
 await expect.soft(page.getByPlaceholder('Monto',{exact:true})).toHaveAccessibleName('Monto del gasto',{timeout:1000});
 for(const [parent,child,title] of [['Dashboard',null,'Panel de control'],['POS Venta',null,'POS Venta'],['Facturación','Facturación estándar','Facturación estándar'],['Inventario',null,'Inventario'],['Compras','Nueva compra','Nueva compra'],['Finanzas','Cierre de caja diario','Cierre de caja diario']]){
  await visualNavigate(page,parent,child,title,false);
  const result=await auditDesignAccessibility(page,title);
  const captions=result.lowContrast.filter(x=>/cart-empty|goal-setting-help|document-notes-count|invoice-fiscal-note|invoice-summary-row|purchase-detail-empty|purchase-detail-counts|purchase-invoice-summary|count|cash-closing-date|cash-closing-footnote|cash-closing-line|farmi-column-heading|cash-count-card/.test(x.component+' '+x.parent));
  expect.soft(captions,title+' legacy operational captions').toEqual([]);
  if(title==='Inventario'){
   const filter=page.getByRole('button',{name:'Filtrar columna Vencimiento',exact:true});
   const bounds=await filter.boundingBox();
   expect.soft(bounds.width).toBeGreaterThanOrEqual(24);
   expect.soft(bounds.height).toBeGreaterThanOrEqual(24);
  }
 }
 await page.locator('.topbar').getByRole('switch',{name:'Activar modo nocturno'}).click();
 for(const [parent,child,title] of [['Dashboard',null,'Panel de control'],['POS Venta',null,'POS Venta'],['Facturación','Facturación estándar','Facturación estándar'],['Compras','Nueva compra','Nueva compra'],['Finanzas','Cierre de caja diario','Cierre de caja diario']]){
  await visualNavigate(page,parent,child,title,false);
  const result=await auditDesignAccessibility(page,title);
  const critical=result.lowContrast.filter(x=>/goal-setting-label|field-label|grand|summary-line|purchase-detail|purchase-invoice-summary|cash-closing-subtotal|cash-closing-line/.test(x.component+' '+x.parent));
  expect.soft(critical,title+' dark theme transaction information').toEqual([]);
 }
 expect(backend.commits()).toBe(0);
});

test('professional design audit - customer search supports explicit arrow selection without a write',async({page})=>{
 const list=[{id:91,name:'Cliente prueba Alfa',code:'CLI-091',rtn:'ABC1',phone:'',active:true,creditLimit:0,notes:''},{id:92,name:'Cliente prueba Beta',code:'CLI-092',rtn:'ABC2',phone:'',active:true,creditLimit:0,notes:''}];
 const backend=await setup(page,{fixture:{...empty,customers:list}});backend.release();await openPos(page);
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 await page.locator('.topbar').getByRole('switch',{name:'Activar modo nocturno'}).click();
 const lookup=page.getByRole('combobox',{name:'Cliente',exact:true});
 await lookup.fill('Cliente prueba');
 await expect(page.getByRole('option',{name:/Cliente prueba Alfa/})).toBeVisible();
 await lookup.press('ArrowDown');await lookup.press('ArrowDown');
 const active=await lookup.getAttribute('aria-activedescendant');
 expect(active).toBeTruthy();
 await expect(page.getByRole('option',{name:/Cliente prueba Beta/})).toHaveAttribute('id',active);
 const diagnostics=await auditDesignAccessibility(page,'Opciones de cliente - modo oscuro');
 expect(diagnostics.lowContrast).toEqual([]);
 await lookup.press('Enter');
 await expect(lookup).toHaveValue(list[1].name);
 await expect(lookup).toHaveAttribute('aria-expanded','false');
 await expect(lookup).toBeFocused();
 await lookup.fill('Cliente prueba');await lookup.press('ArrowDown');await lookup.press('Escape');
 await expect(lookup).toHaveAttribute('aria-expanded','false');
 await expect(lookup).toHaveValue('Cliente prueba');
 expect(backend.commits()).toBe(0);
});

test('professional design audit - POS customer search follows the same keyboard selection contract',async({page})=>{
 const list=[{id:91,name:'Cliente prueba Alfa',code:'CLI-091',phone:'',active:true,creditLimit:0,notes:''},{id:92,name:'Cliente prueba Beta',code:'CLI-092',phone:'',active:true,creditLimit:0,notes:''}];
 const backend=await setup(page,{fixture:{...empty,customers:list}});backend.release();await openPos(page);
 await page.locator('.topbar').getByRole('switch',{name:'Activar modo nocturno'}).click();
 // Text and its background must change together, not pass through a low-contrast intermediate palette.
 const buttonTransitions=await page.locator('button.farmi-button[data-farmi-button]:visible').evaluateAll(buttons=>buttons.map(button=>getComputedStyle(button).transitionProperty).filter(properties=>/(?:^|,\s*)(?:all|color|background|background-color)(?:,|$)/.test(properties)));
 expect(buttonTransitions).toEqual([]);
 const lookup=page.getByRole('combobox',{name:'Cliente',exact:true});
 await lookup.fill('Cliente prueba');
 await expect(page.getByRole('option',{name:/Cliente prueba Alfa/})).toBeVisible();
 await lookup.press('ArrowDown');await lookup.press('ArrowDown');
 const active=await lookup.getAttribute('aria-activedescendant');expect(active).toBeTruthy();
 await expect(page.getByRole('option',{name:/Cliente prueba Beta/})).toHaveAttribute('id',active);
 const diagnostics=await auditDesignAccessibility(page,'Opciones de cliente - modo oscuro');
 expect(diagnostics.lowContrast).toEqual([]);
 await lookup.press('Enter');await expect(lookup).toHaveValue(list[1].name);
 await expect(lookup).toHaveAttribute('aria-expanded','false');await expect(lookup).toBeFocused();
 await lookup.fill('Cliente prueba');await lookup.press('ArrowDown');await lookup.press('Escape');
 await expect(lookup).toHaveAttribute('aria-expanded','false');await expect(lookup).toHaveValue('Cliente prueba');
 expect(backend.commits()).toBe(0);
});

test('Farmi sales document dates display and select without clipping on desktop and mobile',async({page},testInfo)=>{
 test.setTimeout(180000);
 const cdp=await page.context().newCDPSession(page);
 const backend=await setup(page,{fixture:empty});backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 for(const [child,heading] of [['Facturación estándar','Facturación estándar'],['Pedidos','Pedidos guardados'],['Cotizaciones','Cotizaciones']]){
  await page.setViewportSize({width:1440,height:900});
  await visualNavigate(page,'Facturación',child,heading,false);
  const date=page.locator('.invoice-field-date input[type=date]:visible'),due=page.locator('.invoice-field-max-date input[type=date]:visible');
  if(!await date.isVisible())await page.getByRole('button',{name:/^(Nueva cotización|Nuevo pedido)$/}).click();
  await expect(date).toBeVisible();await expect(due).toBeVisible();
  if(child==='Facturación estándar'){await date.fill('2026-12-26');}else await expect(date).toHaveJSProperty('readOnly',true);
  await due.fill('2099-12-26');
  for(const width of [1440,1280,1201,1024,768,390,320]){
   await page.setViewportSize({width,height:900});
   await expect(date).toBeVisible();await expect(due).toBeVisible();
   await due.scrollIntoViewIfNeeded();
   for(const field of [date,due]){
    const dimensions=await field.evaluate(el=>({overflow:el.scrollWidth-el.clientWidth,height:el.getBoundingClientRect().height}));
    expect(dimensions.overflow,child+' at '+width+'px: the date text and calendar icon must fit').toBeLessThanOrEqual(0);
    expect(dimensions.height).toBeGreaterThanOrEqual(width<=760?44:32);
   }
   if([1440,390,320].includes(width))await page.locator('.invoice-top-fields-row:visible').screenshot({path:testInfo.outputPath(child+'-'+width+'-fields.png')});
   const box=await due.boundingBox();
   // Exercise the actual native picker icon instead of an arbitrary coordinate.
   const {root}=await cdp.send('DOM.getDocument');
   const inputId=await due.getAttribute('id');
   const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'[id="'+inputId+'"]'});
   const {node}=await cdp.send('DOM.describeNode',{nodeId,depth:10,pierce:true});
   const findPicker=n=>n.attributes?.includes('-webkit-calendar-picker-indicator')?n:[...(n.shadowRoots??[]),...(n.children??[])].map(findPicker).find(Boolean);
   const picker=findPicker(node);expect(picker).toBeTruthy();
   const {model:{border}}=await cdp.send('DOM.getBoxModel',{backendNodeId:picker.backendNodeId});
   const pickerX=(border[0]+border[2])/2-box.x,pickerY=(border[1]+border[5])/2-box.y;
   expect(pickerX,child+' actual calendar indicator must be in the click area').toBeGreaterThanOrEqual(box.width-32);
   await due.click({position:{x:pickerX,y:pickerY}});
   const calendar=page.locator('.farmi-calendar-popup:popover-open');await expect(calendar).toBeVisible();
   await expect(calendar.getByRole('button',{name:'26/12/2099',exact:true})).toHaveAttribute('aria-pressed','true');
   if(child!=='Cotizaciones'&&width===1440){
    const min=await due.getAttribute('min');expect(min).toBe(await date.inputValue());
    const [year,month,day]=min.split('-');
    await calendar.getByLabel('Año',{exact:true}).selectOption(year);
    await calendar.getByLabel('Mes',{exact:true}).selectOption(String(Number(month)-1));
    await expect(calendar.getByRole('button',{name:day+'/'+month+'/'+year,exact:true})).toBeEnabled();
    for(const button of await calendar.locator('button[data-date]:not([data-date=""])').all()){const key=await button.getAttribute('data-date');if(key<min)await expect(button).toBeDisabled();}
    await calendar.getByLabel('Año',{exact:true}).selectOption('2099');await calendar.getByLabel('Mes',{exact:true}).selectOption('11');
   }
   if([1440,390,320].includes(width))await calendar.screenshot({path:testInfo.outputPath(child+'-'+width+'-calendar.png')});
   const popup=await calendar.boundingBox();expect(popup.x).toBeGreaterThanOrEqual(0);expect(popup.x+popup.width).toBeLessThanOrEqual(width);expect(popup.y).toBeGreaterThanOrEqual(0);expect(popup.y+popup.height).toBeLessThanOrEqual(900);
   await calendar.getByRole('button',{name:'27/12/2099',exact:true}).click();
   await expect(due).toHaveValue('2099-12-27');await expect(due).toBeFocused();
   await due.fill('2099-12-26');
  }
 }
 expect(backend.commits()).toBe(0);
});

test('Farmi dynamic calendar jumps months and years with keyboard and mobile, respecting native min and selection',async({page})=>{
 test.setTimeout(90000);
 const backend=await setup(page,{fixture:empty});backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 const date=page.locator('#standard-invoice-date'),due=page.locator('#standard-invoice-max-date');
 await date.fill('2026-12-12');await due.fill('2026-12-31');await due.press('Alt+ArrowDown');
 const calendar=page.locator('.farmi-calendar-popup:popover-open');
 await expect(calendar).toBeVisible();
 await expect(calendar.getByRole('button',{name:'31/12/2026',exact:true})).toBeFocused();
 await page.keyboard.press('ArrowRight');
 await expect(calendar.getByRole('button',{name:'01/01/2027',exact:true})).toBeFocused();
 await expect(calendar.getByLabel('Mes',{exact:true})).toHaveValue('0');
 await page.keyboard.press('PageDown');
 await expect(calendar.getByRole('button',{name:'01/02/2027',exact:true})).toBeFocused();
 await page.keyboard.press('Shift+PageDown');
 await expect(calendar.getByRole('button',{name:'01/02/2028',exact:true})).toBeFocused();
 await expect(due).toHaveValue('2026-12-31');
 const compactBounds=await calendar.boundingBox();expect(compactBounds.width).toBeLessThanOrEqual(290);expect(compactBounds.height).toBeLessThanOrEqual(270);
 await expect(calendar.getByRole('group',{name:'Vista de calendario'})).toHaveCount(0);
 await calendar.getByLabel('Año',{exact:true}).selectOption('2035');
 await expect(calendar.getByLabel('Año',{exact:true})).toHaveValue('2035');
 await calendar.getByLabel('Año',{exact:true}).selectOption('2028');
 await calendar.getByLabel('Mes',{exact:true}).selectOption('1');
 await expect(calendar.getByRole('button',{name:'29/02/2028',exact:true})).toBeEnabled();
 await calendar.getByRole('button',{name:'29/02/2028',exact:true}).click();
 await expect(due).toHaveValue('2028-02-29');await expect(calendar).toHaveCount(0);await expect(due).toBeFocused();
 await due.press('F4');await page.keyboard.press('Home');
 await expect(calendar.getByRole('button',{name:'28/02/2028',exact:true})).toBeFocused();
 await page.keyboard.press('End');
 await expect(calendar.getByRole('button',{name:'05/03/2028',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');await expect(due).toHaveValue('2028-02-29');
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});await due.scrollIntoViewIfNeeded();await due.press('F4');
  await expect(calendar).toBeVisible();
  const box=await calendar.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(844);
  const cell=await calendar.getByRole('button',{name:'29/02/2028',exact:true}).boundingBox();expect(cell.width).toBeGreaterThanOrEqual(34);expect(cell.height).toBeGreaterThanOrEqual(38);
  await calendar.getByLabel('Mes',{exact:true}).selectOption('2');
  await expect(due).toHaveValue('2028-02-29');await page.keyboard.press('Escape');
  await expect(calendar).toHaveCount(0);await expect(due).toBeFocused();
 }
 expect(backend.commits()).toBe(0);
});

test('Farmi dynamic calendar uses each approved palette, handles constrained fields and restores focus',async({page},testInfo)=>{
 test.setTimeout(90000);
 const backend=await setup(page);backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await page.getByRole('navigation',{name:'Secciones de configuración',exact:true}).getByRole('button',{name:'Apariencia',exact:true}).click();
 const selectTheme=page.getByRole('combobox',{name:'Tema',exact:true});
 for(const [theme,palette,bg] of [['light','petroleum','rgb(255, 255, 255)'],['minimal','minimal','rgb(255, 255, 255)'],['dark','professional','rgb(25, 42, 44)']]){
  await selectTheme.selectOption(theme);await expect(page.locator('.app')).toHaveAttribute('data-farmi-palette',palette);
  await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
  const date=page.locator('#standard-invoice-date');await date.fill('2026-12-25');
  await date.press('F4');const popup=page.locator('.farmi-calendar-popup:popover-open');
  await expect(popup).toHaveCSS('background-color',bg);
  await expect(popup.getByRole('button',{name:'25/12/2026',exact:true})).toHaveAttribute('aria-pressed','true');
  await popup.screenshot({path:testInfo.outputPath('calendar-'+palette+'.png')});
  await popup.getByLabel('Año',{exact:true}).selectOption('2027');
  await popup.getByLabel('Mes',{exact:true}).selectOption('0');
  await expect(popup.getByRole('button',{name:'01/01/2027',exact:true})).toBeEnabled();
  await expect(date).toHaveValue('2026-12-25');
  await page.keyboard.press('Escape');await expect(date).toBeFocused();
  await visualNavigate(page,'Configuración',null,'Configuración',false);
  await page.getByRole('navigation',{name:'Secciones de configuración',exact:true}).getByRole('button',{name:'Apariencia',exact:true}).click();
 }
 await page.evaluate(()=>{
  const input=document.createElement('input');input.id='audit-date-step';input.type='date';input.min='2026-12-12';input.max='2026-12-31';input.step='7';input.required=true;input.value='2026-12-12';
  window.__calendarEvents={input:0,change:0};input.addEventListener('input',()=>window.__calendarEvents.input++);input.addEventListener('change',()=>window.__calendarEvents.change++);
  document.querySelector('.farmi-module-panel:not([data-workspace-inactive="true"]) .content').prepend(input);
 });
 const constrained=page.locator('#audit-date-step');await constrained.press('F4');
 const popup=page.locator('.farmi-calendar-popup:popover-open');await expect(popup.getByRole('button',{name:'Limpiar',exact:true})).toBeDisabled();
 await expect(popup.getByRole('button',{name:'13/12/2026',exact:true})).toBeDisabled();
 await page.keyboard.press('ArrowRight');await expect(popup.getByRole('button',{name:'19/12/2026',exact:true})).toBeFocused();
 await page.keyboard.press('Enter');await expect(constrained).toHaveValue('2026-12-19');await expect(constrained).toBeFocused();
 expect(await page.evaluate(()=>window.__calendarEvents)).toEqual({input:1,change:1});
 expect(backend.commits()).toBe(0);
});

test.describe('Farmi calendar touch interaction',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 test('Farmi dynamic calendar opens from a touch anywhere in a date field and picks a month',async({page})=>{
  const backend=await setup(page,{fixture:empty});backend.release();await page.goto('/');
  await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',true);
  const date=page.locator('#standard-invoice-date');await date.fill('2026-12-25');await date.tap();
  const calendar=page.locator('.farmi-calendar-popup:popover-open');await expect(calendar).toBeVisible();
  await calendar.getByLabel('Mes',{exact:true}).selectOption('1');
  await calendar.getByRole('button',{name:'14/02/2026',exact:true}).tap();
  await expect(calendar).toHaveCount(0);await expect(date).toHaveValue('2026-02-14');
  expect(backend.commits()).toBe(0);
 });
});

test('Farmi dynamic calendar stays inside a native registration dialog without saving the form',async({page})=>{
 const backend=await setup(page);backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Recursos Humanos',null,'Recursos Humanos',false);
 await page.getByRole('button',{name:'Nuevo colaborador',exact:true}).click();
 const dialog=page.locator('.hr-employee-modal');await expect(dialog).toBeVisible();
 const hireDate=dialog.getByLabel('Fecha de ingreso',{exact:true});await hireDate.fill('2026-12-25');await hireDate.press('F4');
 const calendar=page.locator('.farmi-calendar-popup:popover-open');await expect(calendar).toBeVisible();
 await calendar.getByRole('button',{name:'26/12/2026',exact:true}).click();
 await expect(hireDate).toHaveValue('2026-12-26');await expect(hireDate).toBeFocused();await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'Cerrar',exact:true}).click();
 expect(backend.commits()).toBe(0);
});

test('invoice WhatsApp prepares the PDF and opens the reviewed phone in both histories',async({page})=>{
 test.setTimeout(90000);
 const customer={id:90,name:'Cliente ficticio',phone:'9876-5432',creditLimit:0,active:true,notes:'',billingEmail:'facturas@example.invalid'};
 const base={date:new Date().toISOString(),payment:'Efectivo',customer:customer.name,total:20,cost:10,profit:10,items:[{productId:1,productName:'Artículo ficticio',unitPrice:20,qty:1,revenue:20}]};
 const sales=[{...base,id:1,type:'minorista',invoiceNumber:'POS-WA-01',customerPhone:'8765-4321'},{...base,id:2,type:'factura_estandar',invoiceNumber:'EST-WA-02'}];
 await page.addInitScript(()=>{
  window.__waOpened=[];
  window.open=(url,target,features)=>{window.__waOpened.push({url:String(url),target,features});return null;};
  Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});
 });
 const backend=await setup(page,{fixture:{...empty,customers:[customer],sales}});backend.release();await openPos(page);
 for(const sale of sales){
  if(sale.id===2){await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);await page.setViewportSize({width:360,height:800});}
  await page.getByRole('button',{name:/Historial de documentos/}).click();
  const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
  await history.locator('tbody tr').filter({hasText:sale.invoiceNumber}).getByRole('button',{name:'Ver detalle'}).click();
  await expect(history.getByRole('button',{name:'Enviar por correo',exact:true})).toBeVisible();
  await history.getByRole('button',{name:'Enviar por WhatsApp',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Enviar factura por WhatsApp'});
  const target=dialog.getByLabel('Número de WhatsApp');
  await expect(target).toHaveValue(sale.id===1?'+50487654321':'+50498765432');
  await expect(dialog.getByRole('button',{name:'Abrir WhatsApp',exact:true})).toBeDisabled();
  await expect(dialog.getByRole('button',{name:'Descargar PDF',exact:true})).toBeEnabled();
  await target.fill('999');await expect(dialog.getByText('Escribe un número válido con código de país.')).toBeVisible();
  const download=page.waitForEvent('download');await dialog.getByRole('button',{name:'Descargar PDF',exact:true}).click();
  const file=await download;expect(file.suggestedFilename()).toBe('Factura-'+sale.invoiceNumber+'.pdf');
  const content=await (await import('node:fs/promises')).readFile(await file.path());expect(content.subarray(0,5).toString()).toBe('%PDF-');
  const {PDFDocument}=await import('pdf-lib');expect((await PDFDocument.load(content)).getPageCount()).toBeGreaterThan(0);
  await expect(dialog.getByRole('button',{name:'Abrir WhatsApp',exact:true})).toBeDisabled();
  await target.fill('+504 9876-5432');await expect(dialog.getByRole('button',{name:'Abrir WhatsApp',exact:true})).toBeEnabled();
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  const rect=await dialog.boundingBox(),viewport=page.viewportSize();
  expect(rect.x).toBeGreaterThanOrEqual(0);expect(rect.x+rect.width).toBeLessThanOrEqual(viewport.width+1);
  expect(rect.y).toBeGreaterThanOrEqual(0);expect(rect.y+rect.height).toBeLessThanOrEqual(viewport.height+1);
  expect((await page.evaluate(()=>window.__waOpened)).length).toBe(sale.id-1);
  await dialog.getByRole('button',{name:'Abrir WhatsApp',exact:true}).click();
  const opened=await page.evaluate(()=>window.__waOpened);expect(opened.length).toBe(sale.id);
  const url=new URL(opened.at(-1).url);expect(url.origin).toBe('https://wa.me');expect(url.pathname).toBe('/50498765432');expect(url.href).not.toContain(sale.invoiceNumber);
  expect(opened.at(-1).features).toContain('noopener');
  await expect(dialog.getByText(/adjunta manualmente/i)).toBeVisible();
  await dialog.getByRole('button',{name:'Cerrar WhatsApp',exact:true}).click();
  await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();
 }
 expect(backend.commits()).toBe(0);
});

test('invoice WhatsApp native file share handles cancellation without claiming delivery',async({page})=>{
 const customer={id:91,name:'Cliente ficticio',phone:'9876-5432',creditLimit:0,active:true,notes:''};
 const sale={id:91,date:new Date().toISOString(),payment:'Efectivo',customer:customer.name,total:20,cost:10,profit:10,type:'minorista',invoiceNumber:'WA-NATIVE',items:[{productId:1,productName:'Artículo ficticio',unitPrice:20,qty:1,revenue:20}]};
 await page.addInitScript(()=>{
  window.__shares=[];
  Object.defineProperty(navigator,'canShare',{configurable:true,value:data=>data.files?.[0]?.type==='application/pdf'});
  Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{
   const file=data.files[0];window.__shares.push({name:file.name,type:file.type,bytes:file.size,text:data.text});
   if(window.__shares.length===1)throw new DOMException('Cancelado','AbortError');
  }});
 });
 const backend=await setup(page,{fixture:{...empty,customers:[customer],sales:[sale]}});backend.release();await openPos(page);
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
 await history.locator('tbody tr').filter({hasText:sale.invoiceNumber}).getByRole('button',{name:'Ver detalle'}).click();
 await history.getByRole('button',{name:'Enviar por WhatsApp',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Enviar factura por WhatsApp'});
 const share=dialog.getByRole('button',{name:'Compartir PDF',exact:true});
 await expect(share).toBeEnabled();await share.click();await expect(dialog.getByText('Compartir cancelado. No se confirmó ningún envío.')).toBeVisible();
 await share.click();await expect(dialog.getByText('Archivo compartido con la aplicación seleccionada. No se confirmó la entrega.')).toBeVisible();
 const calls=await page.evaluate(()=>window.__shares);expect(calls).toHaveLength(2);expect(calls[0].name).toBe('Factura-WA-NATIVE.pdf');expect(calls[0].type).toBe('application/pdf');expect(calls[0].bytes).toBeGreaterThan(100);
 expect(calls[0].text).not.toContain(sale.invoiceNumber);expect(backend.commits()).toBe(0);
});

test('Document Enter advances from empty search to payment or focuses save without committing',async({page})=>{
 test.setTimeout(90000);
 const customer={id:90,code:'CLI-090',name:'Cliente de prueba',phone:'00000000',creditLimit:0,active:true,notes:''};
 const supplier={id:11,name:'Proveedor A',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const backend=await setup(page,{fixture:{...empty,customers:[customer],suppliers:[supplier]}});backend.release();await openPos(page);
 for(const [child,heading,primary] of [['Facturación estándar','Facturación estándar','Imprimir factura'],['Cotizaciones','Cotizaciones','Guardar cotización'],['Pedidos','Pedidos guardados','Guardar pedido']]){
  await visualNavigate(page,'Facturación',child,heading,false);
  const search=page.getByRole('textbox',{name:'Buscar producto',exact:true});
  if(!await search.isVisible())await page.getByRole('button',{name:/^(Nueva cotización|Nuevo pedido)$/}).click();
  const editor=page.locator('.sales-document-page:visible');
  await editor.getByRole('combobox',{name:'Cliente',exact:true}).fill(customer.name);
  await editor.getByRole('option',{name:/Cliente de prueba/}).click();
  const action=editor.getByRole('button',{name:primary,exact:true});
  await search.focus();await search.press('Enter');await expect(search).toBeFocused();
  await search.fill(product.code);await search.press('Enter');await expect(search).toHaveValue(product.code);
  await editor.locator('.invoice-product-add:visible').click();
  await expect(search).toBeFocused();await expect(search).toHaveValue('');await expect(action).toBeEnabled();
  if(child==='Facturación estándar')await search.press('Enter');
  else {await page.keyboard.down('Enter');await expect(action).toBeFocused();await page.keyboard.down('Enter');await page.keyboard.up('Enter');}
  if(child==='Facturación estándar'){
   const payment=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
   await expect(payment).toBeVisible();
   const amount=payment.getByRole('spinbutton',{name:'Monto recibido',exact:true});
   await expect(amount).toBeFocused();await amount.press('Enter');await expect(payment).toBeVisible();
   expect(backend.commits()).toBe(0);
   await payment.getByRole('button',{name:'Cerrar ventana de cobro',exact:true}).click();
  }else await expect(action).toBeFocused();
  expect(backend.commits()).toBe(0);
 }
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const type=page.getByRole('combobox',{name:'Tipo de documento'});
 await type.selectOption('solicitud');
 const search=page.getByRole('textbox',{name:'Buscar producto para compra'});
 await search.fill(product.code);
 await page.getByRole('button',{name:'Agregar '+product.name+' a la compra'}).click();
 await expect(search).toHaveValue('');await expect(search).toBeFocused();
 const request=page.getByRole('button',{name:'Guardar solicitud de cotización',exact:true});
 await expect(request).toBeEnabled();await search.press('Enter');await expect(request).toBeFocused();
 await type.selectOption('orden');
 await page.getByRole('combobox',{name:'Buscar proveedor'}).fill('Proveedor A');
 await page.getByRole('option',{name:'Proveedor A'}).click();
 const order=page.getByRole('button',{name:'Guardar orden de compra',exact:true});
 await expect(order).toBeEnabled();await search.press('Enter');await expect(order).toBeFocused();
 await type.selectOption('directa');
 const receipt=page.getByRole('button',{name:'Recibir compra',exact:true});
 await expect(receipt).toBeEnabled();await search.focus();await page.keyboard.down('Enter');await expect(receipt).toBeFocused();await page.keyboard.down('Enter');await page.keyboard.up('Enter');
 expect(backend.commits()).toBe(0);
});

test('Farmi Enter confirms the selected dialog action, protects fields and respects opt-out',async({page})=>{
 test.setTimeout(90000);
 const backend=await setup(page,{fixture:structuredClone(empty),persistFixture:true});backend.release();await openPos(page);
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 const open=page.getByRole('button',{name:'Nuevo cliente',exact:true});
 await open.click();
 const form=page.getByRole('dialog',{name:'Registrar nuevo cliente',exact:true});
 const name=form.getByPlaceholder('Nombre de cliente o razón social');
 await expect(name).toBeFocused();
 await name.fill('Cliente Enter sintético');await name.press('Enter');
 await expect(form).toBeVisible();expect(backend.patches.flatMap(p=>p.customers??[]).some(c=>c.name==='Cliente Enter sintético')).toBe(false);
 // Clicking a non-editable dialog heading selects the window's default action.
 await form.getByRole('heading',{name:'Registrar nuevo cliente',exact:true}).click();
 await expect(form).toBeFocused();
 await page.keyboard.press('Enter');
 await expect(form).not.toBeVisible();
 await expect.poll(()=>backend.patches.flatMap(p=>p.customers??[]).some(c=>c.name==='Cliente Enter sintético')).toBe(true);
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await page.getByRole('navigation',{name:'Secciones de configuración',exact:true}).getByRole('button',{name:'Apariencia',exact:true}).click();
 const setting=page.getByRole('checkbox',{name:'Habilitar atajos de teclado',exact:true});
 await setting.uncheck();
 await visualNavigate(page,'Clientes','Registros de clientes','Clientes',false);
 await open.click();await name.fill('Cliente Enter manual');
 await form.evaluate(el=>{el.tabIndex=-1;el.focus()});
 await page.keyboard.press('Enter');await expect(form).toBeVisible();
 expect(backend.patches.flatMap(p=>p.customers??[]).some(c=>c.name==='Cliente Enter manual')).toBe(false);
 await form.getByRole('button',{name:'Guardar',exact:true}).focus();await page.keyboard.press('Enter');
 await expect(form).not.toBeVisible();await expect.poll(()=>backend.patches.flatMap(p=>p.customers??[]).some(c=>c.name==='Cliente Enter manual')).toBe(true);
 // Exactly the two intentional customer saves, no sales, inventory or payment writes.
 expect(backend.commits()).toBe(2);
 expect(backend.patches.flatMap(p=>p.sales??[])).toHaveLength(0);
 expect(backend.patches.flatMap(p=>p.paymentTransactions??[])).toHaveLength(0);
});

test('Farmi Enter never chooses a payment action or a covered dialog default',async({page})=>{
 const backend=await setup(page);backend.release();await openPos(page);
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill('AUDIT-001');await search.press('Enter');
 await page.getByRole('button',{name:'Cobrar',exact:true}).click();
 const payment=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
 const amount=payment.getByRole('spinbutton',{name:'Monto entregado por el cliente',exact:true});
 await amount.fill('20');await amount.press('Enter');await expect(payment).toBeVisible();
 await payment.evaluate(el=>{el.tabIndex=-1;el.focus()});await page.keyboard.press('Enter');
 await expect(payment).toBeVisible();expect(backend.commits()).toBe(0);
 await payment.getByRole('button',{name:'Cerrar ventana de cobro',exact:true}).click();
 // Check explicitly marked harmless fixture windows against ambiguity and blocked controls.
 await page.evaluate(()=>{
  const outer=document.createElement('section');outer.id='enter-outer-test';outer.setAttribute('role','dialog');outer.setAttribute('aria-modal','true');
  outer.innerHTML='<h2>Ventana de prueba</h2><button type="button" data-farmi-enter-default="true">Aplicar prueba</button><button type="button" id="enter-other">Otra acción</button>';
  window.__enterCount=0;window.__otherCount=0;
  outer.querySelector('[data-farmi-enter-default]').onclick=()=>window.__enterCount++;
  outer.querySelector('#enter-other').onclick=()=>window.__otherCount++;
  document.querySelector('#root .app').append(outer);
 });
 const outer=page.locator('#enter-outer-test');await expect(outer).toBeFocused();
 const marked=outer.getByRole('button',{name:'Aplicar prueba',exact:true});
 await marked.evaluate(b=>b.disabled=true);await page.keyboard.press('Enter');expect(await page.evaluate(()=>window.__enterCount)).toBe(0);
 await marked.evaluate(b=>b.disabled=false);
 await page.evaluate(()=>{const inner=document.createElement('dialog');inner.id='enter-inner-test';inner.innerHTML='<button type="button">Cerrar prueba</button>';document.querySelector('#enter-outer-test').append(inner);inner.showModal();inner.tabIndex=-1;inner.focus();});
 await page.keyboard.press('Enter');expect(await page.evaluate(()=>window.__enterCount)).toBe(0);
 await page.locator('#enter-inner-test').evaluate(el=>{el.close();el.remove()});await outer.focus();
 await page.keyboard.press('Enter');expect(await page.evaluate(()=>window.__enterCount)).toBe(1);
 await outer.getByRole('button',{name:'Otra acción',exact:true}).focus();await page.keyboard.press('Enter');
 expect(await page.evaluate(()=>({main:window.__enterCount,other:window.__otherCount}))).toEqual({main:1,other:1});
 await outer.evaluate(el=>el.remove());expect(backend.commits()).toBe(0);
});

test('expiry ticker Enter transfers focus to product search and never repeats a sale action',async({page})=>{
 test.setTimeout(90000);
 const d=new Date();d.setDate(d.getDate()+20);
 const expiry=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const fixture={...empty,products:[{...product,expiry,name:'Producto próximo a vencer de prueba'}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 const ticker=page.getByRole('region',{name:'Próximos vencimientos'});
 const item=ticker.getByRole('button',{name:/Localizar Producto próximo a vencer de prueba/});
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await item.focus();await page.keyboard.down('Enter');
 await expect(search).toHaveValue('AUDIT-001');await expect(search).toBeFocused();
 // Holding Enter must not immediately add the product after focus moves.
 await page.keyboard.down('Enter');await page.keyboard.up('Enter');
 await expect(search).toHaveValue('AUDIT-001');expect(backend.commits()).toBe(0);
 await search.press('Enter');await expect(search).toHaveValue('');
 await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toBeEnabled();
 expect(backend.commits()).toBe(0);
 // Configuration confirmation via keyboard resumes product search, not the band.
 const configure=ticker.getByRole('button',{name:'Configurar banda de vencimientos'});
 await configure.press('Enter');
 const config=page.getByRole('dialog',{name:'Configuración de banda'});
 await config.getByRole('button',{name:'Guardar cambios',exact:true}).press('Enter');
 await expect(config).not.toBeVisible();await expect(search).toBeFocused();
 await configure.focus();await page.keyboard.press('Escape');await expect(search).toBeFocused();
 await page.getByRole('button',{name:/^Por vencer/}).click();
 const reminder=page.getByRole('dialog',{name:'Productos próximos a vencer'});
 await reminder.getByRole('button',{name:'Buscar Producto próximo a vencer de prueba'}).press('Enter');
 await expect(reminder).not.toBeVisible();await expect(search).toBeFocused();
 await expect(search).toHaveValue('AUDIT-001');
 // Same reusable search module in standard invoices, quotes and orders.
 for(const [child,heading] of [['Facturación estándar','Facturación estándar'],['Cotizaciones','Cotizaciones'],['Pedidos','Pedidos guardados']]){
  await visualNavigate(page,'Facturación',child,heading,false);
  // Create a new draft in modules that open their document list first.
  const visibleTicker=page.getByRole('region',{name:'Próximos vencimientos'});
  if(!await visibleTicker.isVisible()){
   const create=page.getByRole('button',{name:/^(Nueva cotización|Nuevo pedido)$/});await create.click();
  }
  const documentSearch=page.getByRole('textbox',{name:'Buscar producto',exact:true});
  await visibleTicker.getByRole('button',{name:/Localizar Producto próximo a vencer de prueba/}).press('Enter');
  await expect(documentSearch).toHaveValue('AUDIT-001');await expect(documentSearch).toBeFocused();
 }
 expect(backend.commits()).toBe(0);
});

test('POS Enter advances from an empty product search to payment without confirming a sale',async({page})=>{
 test.setTimeout(90000);
 const backend=await setup(page,{fixture:structuredClone(empty)});backend.release();await openPos(page);
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 const checkoutDialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
 const cobrar=page.getByRole('button',{name:'Cobrar',exact:true});
 await search.press('Enter');await expect(checkoutDialog).not.toBeVisible();await expect(cobrar).toBeDisabled();
 // Scanning adds exactly one line; a held key never advances to checkout.
 await search.fill('AUDIT-001');await page.keyboard.down('Enter');await expect(search).toHaveValue('');
 await page.keyboard.down('Enter');await page.keyboard.up('Enter');await expect(checkoutDialog).not.toBeVisible();await expect(cobrar).toBeEnabled();
 await expect(search).toBeFocused();await search.press('Enter');
 await expect(checkoutDialog).toBeVisible();await expect(checkoutDialog.getByRole('spinbutton',{name:'Monto entregado por el cliente'})).toBeFocused();
 expect(backend.commits()).toBe(0);
 await checkoutDialog.getByRole('button',{name:'Cerrar ventana de cobro',exact:true}).click();await expect(checkoutDialog).not.toBeVisible();await expect(search).toBeFocused();
 // A mouse selection retains the results and returns focus for a deliberate Enter.
 await search.fill('AUDIT-001');await page.locator('.pos-result-row').getByRole('button').filter({hasText:product.name}).click();
 await expect(search).toHaveValue('AUDIT-001');await expect(search).toBeFocused();await expect(page.locator('.qty b')).toHaveText('2');
 await page.keyboard.press('Enter');await expect(checkoutDialog).toBeVisible();await expect(page.locator('.qty b')).toHaveText('2');expect(backend.commits()).toBe(0);
 await checkoutDialog.getByRole('button',{name:'Cerrar ventana de cobro',exact:true}).click();
 // An invalid typed query is never treated as a checkout instruction.
 await search.fill('NO-EXISTE');await search.press('Enter');await expect(checkoutDialog).not.toBeVisible();await expect(search).toHaveValue('NO-EXISTE');
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await page.getByRole('navigation',{name:'Secciones de configuración',exact:true}).getByRole('button',{name:'Apariencia',exact:true}).click();
 await page.getByRole('checkbox',{name:'Habilitar atajos de teclado',exact:true}).uncheck();
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 await search.fill('');await search.press('Enter');await expect(checkoutDialog).not.toBeVisible();
 await search.fill('AUDIT-001');await search.press('Enter');await expect(search).toHaveValue('');await expect(checkoutDialog).not.toBeVisible();expect(backend.commits()).toBe(0);
});

test('Modular-inspired Farmi visual language preserves the three approved palettes',async({page},testInfo)=>{
 const backend=await setup(page);backend.release();await page.setViewportSize({width:1440,height:900});await openPos(page);
 const app=page.locator('.app');
 await expect(app).toHaveAttribute('data-farmi-palette','petroleum');
 await page.getByRole('button',{name:'Dashboard',exact:true}).click();
 await expect(app.locator('.topbar-title h1')).toHaveCSS('font-family',/DM Sans/);
 // The refreshed workspace must never restyle the original Farmi brand.
 await expect(app.locator('.brand-wordmark')).toHaveCSS('font-family',/^Inter, system-ui/);
 await expect(app.locator('.brand-wordmark')).toHaveCSS('letter-spacing','-1.6px');
 await expect(app.locator('.brand-caption')).toHaveCSS('font-family',/^Inter, system-ui/);
 await expect(app.locator('.brand-wordmark')).toHaveCSS('font-synthesis','none');
 await expect(app.locator('.dashboard-kpis .metric').first()).toHaveCSS('border-top-left-radius','14px');
 await expect(app.locator('.sidebar')).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(app.locator('.sidebar .nav.active')).toHaveCSS('border-top-left-radius','10px');
 await expect(app.locator('.farmi-nav-search-trigger span')).toBeVisible();
 await page.screenshot({path:testInfo.outputPath('dashboard-modular-style.jpg'),type:'jpeg'});
 await selectInventoryPage(page);
 await expect(page.getByRole('button',{name:'Nuevo producto',exact:true})).toBeVisible();
 await expect(app.locator('.farmi-workspace-tab.is-active')).toHaveCSS('border-top-left-radius','10px');
 const wordLabels=await app.locator('.inventory-products-table thead .farmi-column-heading>span').evaluateAll(nodes=>nodes.filter(n=>!n.textContent.trim().includes(' ')).map(n=>({text:n.textContent.trim(),height:n.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(n).lineHeight)})));
 expect(wordLabels.length).toBeGreaterThan(3);
 for(const label of wordLabels)expect(label.height,label.text+' is not broken between letters').toBeLessThanOrEqual(label.lineHeight+1);
 // The updated UI uses real medium and semibold faces. The original regular
 // font is retained, but may no longer load automatically on this screen.
 expect(await page.evaluate(async()=>{await Promise.all([document.fonts.load('400 14px "Farmi Inter"'),document.fonts.load('500 14px "Farmi Inter"'),document.fonts.load('600 14px "Farmi Inter"'),document.fonts.load('700 22px "DM Sans"')]);return ['400 14px "Farmi Inter"','500 14px "Farmi Inter"','600 14px "Farmi Inter"','700 22px "DM Sans"'].every(spec=>document.fonts.check(spec))})).toBe(true);
 await page.screenshot({path:testInfo.outputPath('inventory-modular-style.jpg'),type:'jpeg'});
 await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();
 await expect(app.locator('.product-edit-modal')).toBeVisible();
 await expectDialogSurfaceContract(app.locator('.product-edit-modal'));
 await page.screenshot({path:testInfo.outputPath('product-dialog-modular-style.jpg'),type:'jpeg'});
 await app.locator('.product-edit-modal').getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('navigation',{name:'Secciones de configuración',exact:true}).getByRole('button',{name:'Apariencia',exact:true}).click();
 const theme=page.getByRole('combobox',{name:'Tema',exact:true});
 for(const [value,palette,nav] of [['minimal','minimal','rgb(255, 255, 255)'],['dark','professional','rgb(11, 24, 26)']]){
  await theme.selectOption(value);
  await expect(app).toHaveAttribute('data-farmi-palette',palette);
  await expect(app.locator('.sidebar')).toHaveCSS('background-color',nav);
  await expect(app.locator('.topbar-title h1')).toHaveCSS('font-family',/DM Sans/);
 }
 await page.getByRole('button',{name:'Dashboard',exact:true}).click();
 await page.setViewportSize({width:390,height:844});
 await expect(app.locator('.dashboard-content')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 await page.screenshot({path:testInfo.outputPath('mobile-dark-modular-style.jpg'),type:'jpeg'});
 await page.getByRole('button',{name:'Abrir menú',exact:true}).click();
 await expect(app.locator('.sidebar')).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('Modular-style global search opens authorized product and customer details without writes',async({page})=>{
 const customer={id:8431,code:'SEARCH-CLI-8431',name:'Cliente búsqueda global',phone:'',active:true,creditLimit:0,notes:''};
 const fixture=structuredClone({...empty,products:[product],customers:[customer]});
 const backend=await setup(page,{fixture});backend.release();await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 await expect(page.locator('.sidebar .farmi-sidebar-context')).toBeVisible();
 await expect(page.locator('.sidebar .section-label').first()).toHaveText('Principal');
 await page.keyboard.press('Control+k');
 const dialog=page.getByRole('dialog',{name:'Buscar en Farmi',exact:true}),search=dialog.getByRole('combobox');
 await expect(dialog).toBeVisible();await expect(dialog.getByRole('option',{name:/Producto de auditoría/})).toHaveCount(0);
 await search.fill(product.code);await expect(dialog.getByRole('option',{name:/Producto de auditoría/})).toBeVisible();
 await search.press('Enter');await expect(page.getByRole('dialog',{name:'Detalle del producto'})).toBeVisible();
 await expect(page.getByRole('dialog',{name:'Detalle del producto'})).toContainText(product.name);
 await page.getByRole('dialog',{name:'Detalle del producto'}).getByRole('button',{name:'Cerrar',exact:true}).first().click();
 await page.getByRole('button',{name:'Buscar en Farmi',exact:true}).click();await search.fill(customer.code);await search.press('Enter');
 await expect(page.getByRole('dialog',{name:'Información de '+customer.name})).toBeVisible();
 await page.getByRole('dialog',{name:'Información de '+customer.name}).getByRole('button',{name:'Cerrar',exact:true}).click();
 expect(backend.commits()).toBe(0);
});

test('Modular-style profitability compares historical months without inventing missing data',async({page})=>{
 const backend=await setup(page,{fixture:visualFixture});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:20000});
 await page.getByRole('button',{name:'Inteligencia 360',exact:true}).click();
 await page.getByRole('navigation',{name:'Secciones de Inteligencia 360'}).getByRole('button',{name:'Rentabilidad',exact:true}).click();
 const detail=page.locator('.intelligence360-detail');
 await expect(detail.getByRole('heading',{name:'Rentabilidad',exact:true})).toBeVisible();
 await detail.getByRole('combobox',{name:'Horizonte de meses'}).selectOption('3');
 await expect(detail.getByRole('heading',{name:'Evolución mensual (3 meses)'})).toBeVisible();
 await detail.getByLabel('Mes de análisis',{exact:true}).fill('2026-12');
 await expect(detail).toContainText('Rentabilidad por producto · 2026-12');
 await expect(detail).toContainText(product.name);
 await expect(detail).toContainText('Sin registros');
 await expect(detail).toContainText('Ventas disponibles de esta cuenta; no consolidado');
 expect(backend.commits()).toBe(0);
});

test('Modular-style sales history groups movements, opens rows and adapts to phones without changing data',async({page})=>{
 const now=new Date().toISOString();
 const sale={id:131,date:now,type:'minorista',invoiceNumber:'POS-MODULAR-01',customer:'Cliente de prueba',payment:'Efectivo',total:23,cost:10,profit:10,taxTotal:3,items:[{productId:1,productName:'Artículo de prueba',qty:1,unitPrice:20,revenue:20,lineTotal:23}]};
 const standard={...sale,id:132,type:'factura_estandar',invoiceNumber:'EST-MODULAR-02',payment:'Crédito',total:46};
 const order={id:133,number:'PED-MODULAR-03',date:now,updatedAt:now,status:'Pendiente',customer:'Cliente de pedido',total:15,items:[]};
 const backend=await setup(page,{fixture:{...empty,sales:[sale,standard],orders:[order]}});backend.release();
 await openPos(page);await page.getByRole('button',{name:/Historial de documentos/}).click();
 const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
 await expect(history.getByRole('columnheader',{name:'Movimiento',exact:true})).toBeVisible();
 await history.getByRole('button',{name:'Hoy',exact:true}).click();
 const table=history.locator('.farmi-sales-history-table');
 await expect(table.locator('tbody tr')).toHaveCount(3);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:test.info().outputPath('ventas-escritorio.png'),animations:'disabled',timeout:30000});
 const row=table.locator('tbody tr').filter({hasText:sale.invoiceNumber});
 await expect(row.locator('.sales-history-movement')).toContainText('POS Venta');
 await expect(row.locator('.sales-history-movement')).toContainText(sale.invoiceNumber);
 await expect(row).toContainText('23.00');
 await row.getByText(sale.customer,{exact:true}).click();
 await expect(history.getByRole('button',{name:'Enviar por WhatsApp',exact:true})).toBeVisible();
 await expect(history.getByText('Artículo de prueba',{exact:true})).toBeVisible();
 await history.getByRole('button',{name:'Volver al historial',exact:true}).click();
 await expect(row).toBeVisible();
 await history.getByLabel('Tipo de documento').selectOption('standard');
 await expect(table.locator('tbody tr')).toHaveCount(1);
 await expect(table.locator('tbody tr')).toContainText(standard.invoiceNumber);
 await page.setViewportSize({width:360,height:800});
 await expect(table.locator('tbody tr')).toBeVisible();
 const width=await table.evaluate(el=>({actual:el.scrollWidth,visible:el.parentElement.clientWidth}));
 expect(width.actual).toBeLessThanOrEqual(width.visible+2);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:test.info().outputPath('ventas-movil.png'),animations:'disabled',timeout:30000});
 await table.getByRole('button',{name:'Ver detalle',exact:true}).click();
 await expect(history.getByRole('button',{name:'Enviar por correo',exact:true})).toBeVisible();
 await history.getByRole('button',{name:'Volver al historial',exact:true}).click();
 await expect(history.getByLabel('Tipo de documento')).toHaveValue('standard');
 expect(backend.commits()).toBe(0);
});

test('issued documents open the compact Modular receipt preview with stored totals and safe return actions',async({page})=>{
 const sale={id:801,date:new Date().toISOString(),type:'minorista',invoiceNumber:'POS-TICKET-801',customer:'Cliente de prueba',seller:'Vendedor de prueba',payment:'Mixto',total:110.4,cost:40,profit:56,discountTotal:4,taxTotal:14.4,posPricingVersion:1,posReceipt:{format:'ticket',received:120.4,change:10},payments:[{method:'Efectivo',kind:'cash',amount:50,received:60},{method:'Tarjeta',kind:'other',amount:60.4,received:60.4}],items:[{productId:1,productName:'Artículo de prueba',qty:2,unit:'Unidad',unitPrice:48,baseUnitPrice:50,discountPercent:4,taxPercent:15,taxAmount:14.4,lineTotal:110.4,revenue:96}]};
 const standard={...sale,id:802,type:'factura_estandar',invoiceNumber:'EST-TICKET-802'};
 const order={id:803,number:'PED-TICKET-803',date:sale.date,updatedAt:sale.date,status:'Pendiente',total:100,customer:'Cliente de pedido',items:[{...product,qty:2,price:50,saleUnit:'Unidad'}]};
 const backend=await setup(page,{fixture:{...empty,sales:[sale,standard],orders:[order]}});backend.release();await openPos(page);
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 let history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
 await history.getByLabel('Tipo de documento').selectOption('invoice');
 await history.locator('tbody tr').filter({hasText:sale.invoiceNumber}).getByRole('button',{name:'Ver detalle',exact:true}).click();
 const ticket=history.locator('.issued-document-sheet');
 await expect(ticket).toBeVisible();
 await expect(ticket).toHaveCSS('user-select','text');
 await expect(ticket.getByText('Artículo de prueba',{exact:true})).toBeVisible();
 await expect(ticket.getByText('Total original',{exact:true})).toBeVisible();
 await expect(ticket.locator('[data-total="total"]')).toContainText('110.40');
 await expect(ticket.locator('[data-total="subtotal"]')).toContainText('100.00');
 await expect(ticket.locator('[data-total="tax"]')).toContainText('14.40');
 await expect(ticket.locator('[data-total="discount"]')).toContainText('4.00');
 await expect(ticket.getByText('Efectivo',{exact:true})).toBeVisible();
 await expect(ticket.getByText('Tarjeta',{exact:true})).toBeVisible();
 expect((await history.boundingBox()).width).toBeLessThanOrEqual(560);
 await expect(history.getByRole('button',{name:'Reimprimir factura',exact:true})).toBeVisible();
 await expect(history.getByRole('button',{name:'Enviar por correo',exact:true})).toBeVisible();
 await expect(history.getByRole('button',{name:'Enviar por WhatsApp',exact:true})).toBeVisible();
 await expect(history.getByRole('button',{name:'Anular',exact:true})).toBeVisible();
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:test.info().outputPath('ticket-escritorio.png'),animations:'disabled',timeout:30000});
 await history.getByRole('button',{name:'Anular',exact:true}).click();
 const returns=page.getByRole('dialog',{name:'Devoluciones y anulaciones de facturas'});
 await expect(returns).toContainText(sale.invoiceNumber);
 await expect(returns.getByLabel('Operación')).toHaveValue('Anulación');
 expect(backend.commits()).toBe(0);
 await returns.getByRole('button',{name:'Cerrar devoluciones y anulaciones'}).click();
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
 await history.locator('tbody tr').filter({hasText:standard.invoiceNumber}).getByRole('button',{name:'Ver detalle',exact:true}).click();
 await expect(history.locator('.issued-document-sheet')).toContainText(standard.invoiceNumber);
 await page.setViewportSize({width:360,height:800});
 await expect(history.locator('.issued-document-sheet')).toBeVisible();
 expect(await history.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBeTruthy();
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:test.info().outputPath('ticket-movil.png'),animations:'disabled',timeout:30000});
 await expect(history.getByRole('button',{name:'Volver al historial',exact:true})).toBeVisible();
 await history.getByRole('button',{name:'Volver al historial',exact:true}).click();
 await history.getByLabel('Tipo de documento').selectOption('order');
 await history.locator('tbody tr').filter({hasText:order.number}).getByRole('button',{name:'Ver detalle',exact:true}).click();
 await expect(history.locator('.issued-document-sheet')).toContainText(order.number);
 await expect(history.getByRole('button',{name:'Reimprimir pedido',exact:true})).toBeVisible();
 await expect(history.getByRole('button',{name:'Anular',exact:true})).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('physical 80mm ticket matches the stacked receipt preview for POS and standard invoices and orders',async({page})=>{
 const now=new Date().toISOString(),sale={id:901,date:now,type:'minorista',invoiceNumber:'POS-THERMAL-901',customer:'Cliente de prueba',seller:'Vendedor de prueba',payment:'Mixto',total:110.4,cost:40,profit:56,discountTotal:4,taxTotal:14.4,posPricingVersion:1,posReceipt:{format:'ticket',received:120.4,change:10},payments:[{method:'Efectivo',kind:'cash',amount:50,received:60},{method:'Tarjeta',kind:'other',amount:60.4,received:60.4}],items:[{productId:1,productName:'Artículo de prueba de nombre largo',laboratory:'Laboratorio de prueba',qty:2,unit:'Unidad',unitPrice:48,baseUnitPrice:50,discountPercent:4,taxPercent:15,taxAmount:14.4,lineTotal:110.4,revenue:96}]};
 const standard={...sale,id:902,type:'factura_estandar',invoiceNumber:'EST-THERMAL-902'};
 const order={id:903,number:'PED-THERMAL-903',date:now,updatedAt:now,status:'Pendiente',total:100,customer:'Cliente de pedido',items:[{...product,qty:2,price:50,saleUnit:'Unidad'}]};
 const backend=await setup(page,{fixture:{...empty,sales:[sale,standard],orders:[order]}});backend.release();await openPos(page);
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
 let firstHtml='',firstHeight=0;
 for(const [index,record] of [sale,standard,order].entries()){
  await history.locator('tbody tr').filter({hasText:record.invoiceNumber??record.number}).getByRole('button',{name:'Ver detalle',exact:true}).click();
  if(index<2){
   await history.getByLabel('Formato de reimpresión de factura').selectOption('ticket');
   await history.getByRole('button',{name:'Reimprimir factura',exact:true}).click();
  }else{
   await history.getByRole('button',{name:'Reimprimir pedido',exact:true}).click();
   const orderPrint=page.getByRole('dialog',{name:'Imprimir pedido'});
   await orderPrint.getByLabel('Formato de impresión').selectOption('order-ticket');
   await orderPrint.getByRole('button',{name:'Imprimir',exact:true}).click();
   await expect(orderPrint).toBeHidden();
  }
  await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(index+1);
  const frame=page.locator('iframe[data-print-called="yes"]').last();
  const receipt=frame.contentFrame().locator('.receipt');
  await expect(receipt.locator('.fl-ticket-lines .fl-ticket-name')).toBeVisible();
  await expect(receipt.locator('.fl-product-lab')).toHaveText('Laboratorio: '+(index<2?'Laboratorio de prueba':product.laboratory));
  await expect(receipt.locator('.fl-ticket-line-pair')).toContainText(/2\s*×\s*L\s*50\.00/);
  await expect(receipt.locator('[data-layout-id="total"]')).toContainText(index<2?'110.40':'100.00');
  if(index<2){
   await expect(receipt.locator('[data-layout-id="tax"]')).toContainText('14.40');
   await expect(receipt.locator('[data-layout-id="discount"]')).toContainText('4.00');
   await expect(receipt.locator('[data-layout-id="payment"]')).toContainText('Efectivo');
   await expect(receipt.locator('[data-layout-id="payment"]')).toContainText('60.40');
   await expect(receipt.locator('.fl-disclaimer')).toContainText('SAR');
   await expect(receipt.locator('.fl-invoice-tax')).toContainText('Importe exonerado');
   await expect(receipt.locator('.fl-invoice-tax-pair').filter({hasText:'Gravado 15%'})).toContainText('96.00');
   await expect(receipt.locator('.fl-invoice-tax-pair').filter({hasText:'ISV 15%'})).toContainText('14.40');
  }
  const geometry=await receipt.evaluate(el=>({width:el.getBoundingClientRect().width,scroll:el.scrollWidth,client:el.clientWidth,height:el.getBoundingClientRect().height}));
  expect(geometry.width).toBeLessThan(80*96/25.4+1);
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.client+1);
  if(index===0){firstHtml=await frame.getAttribute('srcdoc');firstHeight=geometry.height;}
  await history.getByRole('button',{name:'Volver al historial',exact:true}).click();
 }
 expect(backend.commits()).toBe(0);
 // Generate the PDF only after all UI assertions: opening a second native
 // Chromium page can change focus/visibility of the mock print frame.
 const printPage=await page.context().newPage();
 try{
  await printPage.setViewportSize({width:Math.ceil(80*96/25.4),height:Math.ceil(firstHeight+6)});
  await printPage.setContent(firstHtml,{waitUntil:'load'});
  const height=Math.ceil(firstHeight*25.4/96+3);
  const pdf=await printPage.pdf({width:'80mm',height:height+'mm',printBackground:true,preferCSSPageSize:false});
  const {PDFDocument}=await import('pdf-lib');const parsed=await PDFDocument.load(pdf);
  expect(parsed.getPageCount()).toBe(1);expect(parsed.getPage(0).getWidth()).toBeCloseTo(80*72/25.4,0);
  if(process.env.FARMI_VISUAL_EVIDENCE==='true')await (await import('node:fs/promises')).writeFile(test.info().outputPath('ticket-termico.pdf'),pdf);
 }finally{await printPage.close();}
});

test('Farmi medium and semibold typography improves readability without changing layout or the brand',async({page})=>{
 const backend=await setup(page,{fixture:{...empty,products:[product]}});backend.release();await openPos(page);
 const app=page.locator('.app');
 const weight=async(el)=>Number(await el.evaluate(n=>getComputedStyle(n).fontWeight));
 const stableLogo=await app.locator('.brand-wordmark').evaluate(el=>({family:getComputedStyle(el).fontFamily,weight:getComputedStyle(el).fontWeight,spacing:getComputedStyle(el).letterSpacing}));
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 expect(await weight(search)).toBeGreaterThanOrEqual(600);
 expect(await weight(app.locator('.nav:not(.active) .farmi-nav-label').first())).toBeGreaterThanOrEqual(600);
 expect(await weight(app.locator('.nav.active .farmi-nav-label'))).toBeGreaterThanOrEqual(700);
 // Theme switching must never briefly expose low-contrast dark navigation.
 await page.locator('.topbar').getByRole('switch',{name:'Activar modo nocturno'}).click();
 await expect(app).toHaveAttribute('data-farmi-palette','professional');
 const findings=await auditDesignAccessibility(page,'Menú nocturno tras cambio de tema');
 expect(findings.lowContrast.filter(x=>/farmi-nav-label/.test(x.component))).toEqual([]);
 expect(await weight(search)).toBeGreaterThanOrEqual(600);
 await page.locator('.topbar').getByRole('switch',{name:'Desactivar modo nocturno'}).click();
 await selectInventoryPage(page);
 const table=app.locator('.inventory-products-table');
 await expect(table).toBeVisible();
 const cell=table.locator('tbody tr td').filter({hasText:product.name}).first();
 expect(await weight(cell)).toBeGreaterThanOrEqual(600);
 expect(await page.evaluate(async()=>{await document.fonts.load('500 14px "Farmi Inter"');await document.fonts.load('600 14px "Farmi Inter"');return [...document.fonts].filter(f=>f.family.includes('Farmi Inter')&&f.status==='loaded').map(f=>f.weight).includes('600')})).toBe(true);
 expect(await app.locator('.brand-wordmark').evaluate(el=>({family:getComputedStyle(el).fontFamily,weight:getComputedStyle(el).fontWeight,spacing:getComputedStyle(el).letterSpacing}))).toEqual(stableLogo);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:test.info().outputPath('tipografia-escritorio.png'),animations:'disabled',timeout:30000});
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Apariencia',exact:true}).click();
 await page.getByRole('combobox',{name:'Tema',exact:true}).selectOption('minimal');
 await expect(app).toHaveAttribute('data-farmi-palette','minimal');
 await page.getByRole('button',{name:'POS Venta',exact:true}).click();
 expect(await weight(search)).toBeGreaterThanOrEqual(600);
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:test.info().outputPath('tipografia-movil.png'),animations:'disabled',timeout:30000});
 expect(backend.commits()).toBe(0);
});

test('reprint format changes the actual paper preview and prints exactly the selected document layout',async({page})=>{
 const date=new Date().toISOString();
 const sale={id:951,date,type:'minorista',invoiceNumber:'FORMATO-POS-951',customer:'Cliente de prueba',payment:'Efectivo',total:20,cost:10,profit:10,posReceipt:{format:'ticket',received:20,change:0},items:[{productId:1,productName:product.name,laboratory:'Laboratorio histórico de prueba',qty:1,unitPrice:20,revenue:20,unit:'Unidad'}]};
 const standard={...sale,id:952,type:'factura_estandar',invoiceNumber:'FORMATO-EST-952'};
 const order={id:953,number:'FORMATO-PED-953',date,updatedAt:date,status:'Pendiente',total:20,customer:'Cliente de pedido',items:[{...product,qty:1,price:20}]};
 const settings={...printSettings,documentLayouts:{'pos-ticket':printFormatFixture('TICKET PERSONALIZADO','ticket'),'pos-letter':printFormatFixture('CARTA PERSONALIZADA','carta')}};
 const backend=await setup(page,{fixture:{...empty,settings,sales:[sale,standard],orders:[order]}});backend.release();await openPos(page);
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
 let printCount=0;
 for(const record of [sale,standard]){
  await history.locator('tbody tr').filter({hasText:record.invoiceNumber}).getByRole('button',{name:'Ver detalle',exact:true}).click();
  const selector=history.getByLabel('Formato de reimpresión de factura');
  for(const paper of ['carta','ticket']){
   await selector.selectOption(paper);
   const frame=history.locator('iframe[title="Vista previa de impresión"]');
   await expect(frame).toHaveAttribute('data-paper',paper);
   const receipt=frame.contentFrame().locator('main.receipt');
   await expect(receipt).toContainText(record.invoiceNumber);
   await expect(receipt.locator('.fl-product-lab')).toHaveText('Laboratorio: Laboratorio histórico de prueba');
   if(record.id===sale.id)await expect(receipt).toContainText(paper==='ticket'?'TICKET PERSONALIZADO':'CARTA PERSONALIZADA');
   await expect(receipt.locator(paper==='ticket'?'.fl-ticket-lines':'.fl-table')).toBeVisible();
   expect(await page.evaluate(()=>window.__auditPrints)).toBe(printCount);
   const geometry=await frame.boundingBox();
   expect(geometry.width).toBeGreaterThan(0);
   if(record.id===sale.id&&process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:test.info().outputPath('vista-'+paper+'.png'),animations:'disabled',timeout:30000});
   const html=await receipt.evaluate(el=>el.outerHTML);
   await history.getByRole('button',{name:'Reimprimir factura',exact:true}).click();
   await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(++printCount);
   const printed=page.locator('iframe[data-print-called="yes"]').last().contentFrame().locator('main.receipt');
   expect(await printed.evaluate(el=>el.outerHTML)).toBe(html);
  }
  await history.getByRole('button',{name:'Volver al historial',exact:true}).click();
 }
 await history.locator('tbody tr').filter({hasText:order.number}).getByRole('button',{name:'Ver detalle',exact:true}).click();
 await history.getByRole('button',{name:'Reimprimir pedido',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Imprimir pedido',exact:true});
 await dialog.getByLabel('Formato de impresión').selectOption('order-ticket');
 await page.setViewportSize({width:360,height:800});
 const frame=dialog.locator('iframe[title="Vista previa de impresión"]');
 await expect(frame).toHaveAttribute('data-paper','ticket');
 const orderReceipt=frame.contentFrame().locator('main.receipt');
 await expect(orderReceipt).toContainText(order.number);
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBeTruthy();
 const html=await orderReceipt.evaluate(el=>el.outerHTML);
 await dialog.getByRole('button',{name:'Imprimir',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(++printCount);
 expect(await page.locator('iframe[data-print-called="yes"]').last().contentFrame().locator('main.receipt').evaluate(el=>el.outerHTML)).toBe(html);
 expect(backend.commits()).toBe(0);
});

for(const mode of [{name:'lateral claro',layout:'sidebar',width:1440,palette:'petroleum'},{name:'lateral minimal móvil',layout:'sidebar',width:390,palette:'minimal'},{name:'compacto oscuro',layout:'compact',width:1280,palette:'petroleum',dark:true},{name:'horizontal',layout:'horizontal',width:1440,palette:'minimal'}]){
 test('Farmi navigation shows expandable modules and meaningful submenu icons - '+mode.name,async({page},testInfo)=>{
  const backend=await setup(page,{fixture:empty});backend.release();
  await page.addInitScript(({layout,palette})=>{localStorage.setItem('farmi-menu-layout:11111111-1111-4111-8111-111111111111',layout);localStorage.setItem('farmi-personal-preferences:11111111-1111-4111-8111-111111111111',JSON.stringify({lightPalette:palette}));},mode);
  await page.setViewportSize({width:mode.width,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  if(mode.dark)await page.getByRole('switch',{name:'Activar modo nocturno'}).click();
  const toggle=page.getByRole('button',{name:'Abrir menú',exact:true});if(await toggle.isVisible())await toggle.click();
  const navigation=page.locator('.sidebar');
  for(const [group,items] of [['Facturación',4],['Inventario',process.env.VITE_FARMI_INVENTORY_LOSSES==='true'?9:8],['Clientes',2],['Compras',3],['Finanzas',11],['Asistentes IA',2]]){
   const parent=navigation.getByRole('button',{name:group,exact:true});
   await expect(parent).toBeVisible();
   const disclosure=parent.locator('.nav-chevron svg');await expect(disclosure).toBeVisible();
   await expect(parent).toHaveAttribute('aria-expanded','false');
   const dimensions=await disclosure.boundingBox();expect(dimensions.width).toBeGreaterThanOrEqual(9);
   const opacity=await disclosure.evaluate(el=>getComputedStyle(el.parentElement).opacity);expect(opacity).toBe('1');
   await parent.click();await expect(parent).toHaveAttribute('aria-expanded','true');
   const id=await parent.getAttribute('aria-controls');const submenu=navigation.locator('#'+id);
   const options=submenu.getByRole('button');await expect(options).toHaveCount(items);
   for(const option of await options.all()){
    const icon=option.locator('svg.nav-option-icon');await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute('aria-hidden','true');
    const box=await icon.boundingBox();expect(box.width).toBeGreaterThanOrEqual(14);
    await expect(option.locator('.nav-option-label')).not.toBeEmpty();
   }
   const keys=await submenu.locator('svg.nav-option-icon').evaluateAll(icons=>icons.map(icon=>[...icon.classList].find(c=>c.startsWith('lucide-'))));expect(new Set(keys).size).toBe(items);
   if(process.env.FARMI_VISUAL_EVIDENCE==='true'&&group==='Inventario')await page.screenshot({path:testInfo.outputPath('inventory-navigation-expanded.png'),animations:'disabled'});
   await parent.click();await expect(parent).toHaveAttribute('aria-expanded','false');
  }
  expect(backend.commits()).toBe(0);
 });
}


test('Farmi Modular Dashboard period, trend, issued payment amounts and recent movements use real records without writes',async({page},testInfo)=>{
 const today=new Date().toISOString();const yesterday=new Date(Date.now()-86400000).toISOString();const older=new Date(Date.now()-8*86400000).toISOString();
 const fixture={...empty,sales:[{id:91,invoiceNumber:'DASH-SALE1',date:today,total:115,taxTotal:15,cost:50,profit:50,payment:'Mixto',payments:[{method:'Efectivo',kind:'cash',amount:55,received:60},{method:'Transferencia',kind:'other',amount:60,received:60}],type:'minorista',customer:'Cliente prueba'},{id:92,invoiceNumber:'DASH-SALE2',date:yesterday,total:50,cost:25,profit:25,payment:'Crédito',type:'minorista'},{id:93,date:older,total:80,cost:40,profit:40,payment:'Efectivo',type:'minorista'}],purchases:[{id:51,invoiceNumber:'DASH-COMPRA1',supplier:'Proveedor prueba',date:today,total:40,paymentMethod:'Transferencia'}],expenses:[{id:1,date:today,description:'Prueba',amount:10,category:'Otro'}]};
 const backend=await setup(page,{fixture});backend.release();await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const panel=page.locator('.modular-dashboard');const metrics=panel.locator('.dashboard-kpis > .metric');await expect(metrics).toHaveCount(4);await expect(metrics.nth(0).locator('strong')).toContainText('150.00');await expect(metrics.nth(1).locator('strong')).toContainText('40.00');await expect(metrics.nth(2).locator('strong')).toContainText('75.00');await expect(metrics.nth(3).locator('strong')).toContainText('65.00');
 await expect(panel.locator('.dashboard-line-svg')).toBeVisible();await expect(panel.getByRole('region',{name:'Métodos de pago'})).toBeVisible();await expect(panel.getByRole('button',{name:/Efectivo:.*55.00/})).toBeVisible();await expect(panel.getByRole('button',{name:/Transferencia:.*60.00/})).toBeVisible();await expect(panel.getByRole('button',{name:/Crédito:.*50.00/})).toBeVisible();
 await panel.getByRole('button',{name:/Transferencia:.*60.00/}).click();await expect(panel.locator('.dashboard-ring-label strong')).toContainText('60.00');
 await expect(panel.getByRole('table',{name:'Movimientos recientes'})).toContainText('DASH-COMPRA1');await expect(panel.getByRole('table',{name:'Movimientos recientes'})).toContainText('DASH-SALE1');
 await panel.getByRole('combobox',{name:'Periodo del Dashboard'}).selectOption('30');await expect(metrics.nth(0).locator('strong')).toContainText('230.00');await panel.getByRole('combobox',{name:'Agrupar gráfico'}).selectOption('week');await expect(panel.getByRole('group',{name:'Consultar ventas por día'}).getByRole('button')).toHaveCount(5);
 await panel.getByRole('combobox',{name:'Periodo del Dashboard'}).selectOption('1');await expect(metrics.nth(0).locator('strong')).toContainText('100.00');await expect(metrics.nth(3).locator('strong')).toContainText('40.00');await expect(panel.getByRole('table',{name:'Movimientos recientes'})).not.toContainText('DASH-SALE2');
 await panel.getByRole('combobox',{name:'Periodo del Dashboard'}).selectOption('7');await panel.getByRole('combobox',{name:'Agrupar gráfico'}).selectOption('day');
 for(const width of [1440,1024,768,390,320]){await page.setViewportSize({width,height:900});await expect(panel).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+4);if(process.env.FARMI_VISUAL_EVIDENCE==='true'&&[1440,390].includes(width))await page.screenshot({path:testInfo.outputPath(`dashboard-${width}.png`),fullPage:true,animations:'disabled'});}
 await page.setViewportSize({width:1440,height:900});await page.getByRole('switch',{name:'Activar modo nocturno'}).click();await expect(page.locator('.app')).toHaveAttribute('data-farmi-palette','professional');
 const dark=await auditDesignAccessibility(page,'Dashboard Modular oscuro');expect(dark.lowContrast).toEqual([]);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('dashboard-dark.png'),fullPage:true,animations:'disabled'});
 expect(backend.commits()).toBe(0);
});

test('Farmi Modular Dashboard respects purchase permissions on cards, chart and movements',async({page})=>{
 const fixture={...empty,purchases:[{id:78,date:new Date().toISOString(),supplier:'Proveedor restringido',invoiceNumber:'NO-LEAK-PURCHASE',total:999,paymentMethod:'Efectivo'}]};
 const backend=await setup(page,{fixture,readOnly:true});backend.release();await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const panel=page.locator('.modular-dashboard');await expect(panel.getByText('Compras recibidas',{exact:true})).toHaveCount(0);await expect(panel.getByRole('heading',{name:'Evolución de ventas',exact:true})).toBeVisible();await expect(panel.getByText('NO-LEAK-PURCHASE',{exact:true})).toHaveCount(0);await expect(panel.getByText('Ventas netas del día',{exact:true})).toHaveCount(1);expect(backend.commits()).toBe(0);
});

test('Pedidos and Cotizaciones have their own document histories while preserving drafts and exact reprint previews',async({page},testInfo)=>{
 const date=new Date().toISOString(),day=date.slice(0,10);
 const order={id:401,number:'HIST-PED-401',date,updatedAt:date,status:'Pendiente',total:40,customer:'Cliente de pedido',items:[{...product,qty:2,price:20}]};
 const facturado={...order,id:402,number:'HIST-PED-402',status:'Facturado',invoiceId:451};
 const quote={id:403,number:'HIST-COT-403',client:'Cliente cotizado',date:day,valid:'2099-12-31',discount:0,notes:'Observación de prueba',payment:'Efectivo',lines:[{id:product.id,code:product.code,name:product.name,qty:2,price:20}]};
 const expired={...quote,id:404,number:'HIST-COT-404',valid:'2020-01-01'};
 const sale={id:451,invoiceNumber:'HIST-FAC-451',date,type:'factura_estandar',payment:'Efectivo',total:40,cost:20,profit:20,items:[]};
 const backend=await setup(page,{fixture:{...empty,orders:[order,facturado],quotes:[quote,expired],sales:[sale],settings:{...printSettings,documentLayouts:{quote:printFormatFixture('COTIZACIÓN CONFIGURADA','carta')}}}});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 const orderTitle=page.getByRole('textbox',{name:'Nombre de la pestaña del pedido',exact:true}).first();await orderTitle.fill('Borrador pedido preservado');
 const trigger=page.locator('.orders-page').getByRole('button',{name:/Historial de documentos/});await trigger.click();
 const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});await expect(history).toBeVisible();
 await history.getByRole('button',{name:'Todo el historial',exact:true}).click();await expect(history.getByRole('table',{name:'Documentos registrados'})).toContainText(order.number);
 await expect(history.locator('tbody tr').filter({hasText:facturado.number})).toContainText('Facturado');await expect(history).not.toContainText(sale.invoiceNumber);await expect(history).not.toContainText(quote.number);
 await history.getByRole('textbox',{name:'Buscar documento'}).fill(facturado.number);await expect(history.locator('tbody tr')).toHaveCount(1);
 await history.getByRole('button',{name:'Ver detalle',exact:true}).click();await expect(history.getByRole('region',{name:'Documento emitido'})).toContainText(facturado.number);
 await history.getByRole('button',{name:'Reimprimir pedido',exact:true}).click();const print=page.getByRole('dialog',{name:'Imprimir pedido',exact:true});await print.getByLabel('Formato de impresión').selectOption('order-ticket');await expect(print.locator('iframe[title="Vista previa de impresión"]')).toHaveAttribute('data-paper','ticket');await print.getByRole('button',{name:'Cancelar',exact:true}).click();
 await history.getByRole('button',{name:'Volver al historial',exact:true}).click();await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();await expect(orderTitle).toHaveValue('Borrador pedido preservado');await expect(trigger).toBeFocused();
 await visualNavigate(page,'Facturación','Cotizaciones','Cotizaciones',false);
 const quoteTitle=page.getByRole('textbox',{name:'Nombre de la pestaña de cotización',exact:true}).first();await quoteTitle.fill('Borrador cotización preservado');
 await page.locator('.quotes-page').getByRole('button',{name:/Historial de documentos/}).click();await expect(history).toBeVisible();await history.getByRole('button',{name:'Todo el historial',exact:true}).click();
 await expect(history.locator('tbody tr').filter({hasText:quote.number})).toContainText('Vigente');await expect(history.locator('tbody tr').filter({hasText:expired.number})).toContainText('Vencida');await expect(history).not.toContainText(order.number);await expect(history).not.toContainText(sale.invoiceNumber);
 await history.getByRole('textbox',{name:'Buscar documento'}).fill(quote.number);await expect(history.locator('tbody tr')).toHaveCount(1);
 await history.getByRole('button',{name:'Ver detalle',exact:true}).click();const frame=history.locator('iframe[title="Vista previa de impresión"]');await expect(frame).toHaveAttribute('data-paper','carta');const receipt=frame.contentFrame().locator('main.receipt');await expect(receipt).toContainText(quote.number);await expect(receipt).toContainText('COTIZACIÓN CONFIGURADA');await expect(receipt).toContainText('40.00');
 const html=await receipt.evaluate(el=>el.outerHTML);expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
 await page.setViewportSize({width:390,height:844});expect(await history.evaluate(e=>e.scrollWidth<=e.clientWidth+2)).toBeTruthy();
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('historial-cotizacion-movil.png'),animations:'disabled'});
 await history.getByRole('button',{name:'Reimprimir cotización',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(1);expect(await page.locator('iframe[data-print-called="yes"]').last().contentFrame().locator('main.receipt').evaluate(el=>el.outerHTML)).toBe(html);
 await history.getByRole('button',{name:'Volver al historial',exact:true}).click();await history.getByRole('button',{name:'Cerrar historial',exact:true}).click();await expect(quoteTitle).toHaveValue('Borrador cotización preservado');expect(backend.commits()).toBe(0);expect(backend.historyReads).toHaveLength(0);
});

test('all four document history windows can switch among authorized document types and preview quotes without leaving the module',async({page})=>{
 const date=new Date().toISOString(),day=date.slice(0,10);
 const pos={id:1001,date,type:'minorista',invoiceNumber:'SELECT-POS-1001',customer:'Cliente prueba',payment:'Efectivo',total:20,cost:10,profit:10,posReceipt:{format:'ticket'},items:[]};
 const standard={...pos,id:1002,type:'factura_estandar',invoiceNumber:'SELECT-EST-1002'};
 const order={id:1003,number:'SELECT-PED-1003',date,updatedAt:date,status:'Facturado',total:20,customer:'Cliente prueba',items:[{...product,qty:1,price:20}]};
 const quote={id:1004,number:'SELECT-COT-1004',client:'Cliente prueba',date:day,valid:'2099-12-31',discount:0,notes:'',lines:[{id:product.id,code:product.code,name:product.name,qty:1,price:20}]};
 const records=[pos.invoiceNumber,standard.invoiceNumber,order.number,quote.number];
 const backend=await setup(page,{fixture:{...empty,sales:[pos,standard],orders:[order],quotes:[quote]}});backend.release();await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 for(const [parent,child,heading,initial] of [['POS Venta',null,'POS Venta','all'],['Facturación','Facturación estándar','Facturación estándar','all'],['Facturación','Pedidos','Pedidos guardados','order'],['Facturación','Cotizaciones','Cotizaciones','quote']]){
  await visualNavigate(page,parent,child,heading,false);await page.getByRole('button',{name:/Historial de documentos/}).click();
  const dialog=page.getByRole('dialog',{name:'Historial de documentos',exact:true});const selector=dialog.getByLabel('Tipo de documento');await expect(selector).toBeEnabled();await expect(selector).toHaveValue(initial);
  await dialog.getByRole('button',{name:'Todo el historial',exact:true}).click();
  for(const [value,expected] of [['all',records],['invoice',records.slice(0,2)],['pos',[records[0]]],['standard',[records[1]]],['order',[records[2]]],['quote',[records[3]]]]){
   await selector.selectOption(value);const rows=dialog.locator('tbody tr[data-history-key]');await expect(rows).toHaveCount(expected.length);
   for(const record of records)if(expected.includes(record))await expect(rows.filter({hasText:record})).toHaveCount(1);else await expect(rows.filter({hasText:record})).toHaveCount(0);
  }
  await dialog.getByRole('button',{name:'Ver detalle',exact:true}).click();await expect(dialog.locator('iframe[title="Vista previa de impresión"]').contentFrame().locator('main.receipt')).toContainText(quote.number);await expect(dialog.getByRole('button',{name:'Reimprimir cotización',exact:true})).toBeVisible();await dialog.getByRole('button',{name:'Volver al historial',exact:true}).click();await expect(selector).toHaveValue('quote');
  await selector.click();const options=page.locator('.farmi-dropdown-popup').getByRole('listbox',{name:'Tipo de documento'});await expect(options).toBeVisible();await options.getByRole('option',{name:'Todos',exact:true}).click();await expect(selector).toHaveValue('all');await expect(dialog.locator('tbody tr[data-history-key]')).toHaveCount(4);
  if(initial==='quote'){await page.setViewportSize({width:390,height:844});await selector.selectOption('order');await expect(dialog.locator('tbody tr[data-history-key]')).toHaveCount(1);await expect(dialog).toContainText(order.number);await page.setViewportSize({width:1440,height:900});}
  await dialog.getByRole('button',{name:'Cerrar historial',exact:true}).click();
  await expect(page.locator('.topbar h1')).toHaveText(heading);
 }
 expect(backend.commits()).toBe(0);expect(await page.evaluate(()=>window.__auditPrints)).toBe(0);
});

test('document type switching does not expose quotations to a role without access',async({page})=>{
 const date=new Date().toISOString();const quote={id:91,number:'RESTRICTED-COT-91',client:'Cliente privado',date:date.slice(0,10),valid:'2099-12-31',discount:0,notes:'',lines:[]};
 const backend=await setup(page,{readOnly:true,fixture:{...empty,quotes:[quote]}});backend.release();await openPos(page);await page.getByRole('button',{name:/Historial de documentos/}).click();const dialog=page.getByRole('dialog',{name:'Historial de documentos',exact:true});const selector=dialog.getByLabel('Tipo de documento');await expect(selector).toBeEnabled();await expect(selector.locator('option[value="quote"]')).toHaveCount(0);await selector.selectOption('all');await dialog.getByRole('button',{name:'Todo el historial',exact:true}).click();await expect(dialog).not.toContainText(quote.number);expect(backend.commits()).toBe(0);
});

test('Farmi modules share exactly one hover color, without movement, in every palette',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:empty});backend.release();await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const navigation=page.locator('.sidebar');
 const names=await navigation.locator('.nav').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')).filter(Boolean));expect(names.length).toBeGreaterThanOrEqual(16);
 const colors=async()=>navigation.locator('.nav').evaluateAll((nodes,names)=>{
  const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const rgba=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data];};
  const blend=(over,under)=>over.slice(0,3).map((v,i)=>v*over[3]/255+under[i]*(1-over[3]/255));
  const lum=values=>values.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((v,c,i)=>v+c*[.2126,.7152,.0722][i],0);
  return nodes.filter(n=>names.includes(n.getAttribute('aria-label'))).map(n=>{const icon=n.querySelector(':scope > svg'),css=getComputedStyle(icon),button=getComputedStyle(n),sidebar=rgba(getComputedStyle(n.closest('.sidebar')).backgroundColor),rowBg=blend(rgba(button.backgroundColor),sidebar),bg=blend(rgba(css.backgroundColor),rowBg),fg=rgba(css.color),rect=n.getBoundingClientRect(),ir=icon.getBoundingClientRect();return {name:n.getAttribute('aria-label'),tone:n.closest('[data-module-tone]').dataset.moduleTone,rowColor:button.backgroundColor,iconColor:css.backgroundColor,fg:css.color,contrast:(Math.max(lum(fg),lum(bg))+.05)/(Math.min(lum(fg),lum(bg))+.05),rect:[rect.x,rect.y,rect.width,rect.height],icon:[ir.x,ir.y,ir.width,ir.height],animation:css.animationName,transform:css.transform};});
 },names);
 async function verifyPalette(palette,hover=true){
  await expect(page.locator('.app')).toHaveAttribute('data-farmi-palette',palette);await page.mouse.move(Math.min(page.viewportSize().width-10,1000),85);
  const rows=await colors();expect(rows).toHaveLength(names.length);expect(new Set(rows.map(r=>r.rowColor)).size).toBe(1);expect(new Set(rows.map(r=>r.iconColor)).size).toBe(1);expect(new Set(rows.map(r=>r.fg)).size).toBe(1);expect(rows.filter(r=>r.contrast<3)).toEqual([]);
  if(!hover)return;
  const hovered=[];
  for(const name of names){const target=navigation.getByRole('button',{name,exact:true});await target.scrollIntoViewIfNeeded();await page.mouse.move(1000,85);const baseline=(await colors()).find(r=>r.name===name);await target.hover();const current=(await colors()).find(r=>r.name===name);expect(current.rowColor).not.toBe(baseline.rowColor);expect(current.rect).toEqual(baseline.rect);expect(current.icon).toEqual(baseline.icon);expect(current.animation).toBe('none');expect(current.transform).toBe('none');expect(current.contrast).toBeGreaterThanOrEqual(3);hovered.push(current.rowColor+'|'+current.fg);await page.mouse.move(1000,85);const rest=(await colors()).find(r=>r.name===name);expect(rest.rowColor).toBe(baseline.rowColor);expect(rest.iconColor).toBe(baseline.iconColor);}
  expect(new Set(hovered).size).toBe(1);
  return hovered[0];
 }
 const hoverStyle=await verifyPalette('petroleum');
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('modulos-reposo-claro.png'),animations:'disabled'});
 await navigation.getByRole('button',{name:'Compras',exact:true}).hover();if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('modulos-hover-compras.png'),animations:'disabled'});
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);await expect(page.locator('.topbar')).toHaveAttribute('data-module-tone','pos');await expect(page.locator('.farmi-workspace-tab.is-active')).toHaveAttribute('data-module-tone','pos');
 const posBg=await page.locator('.topbar').evaluate(el=>getComputedStyle(el).backgroundColor);
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);await expect(page.locator('.topbar')).toHaveAttribute('data-module-tone','documents');await expect(page.locator('.farmi-workspace-tab.is-active')).toHaveAttribute('data-module-tone','documents');
 expect(await page.locator('.topbar').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(posBg);
 const submodule=navigation.getByRole('button',{name:'Pedidos',exact:true});await submodule.hover();expect(await submodule.evaluate(el=>getComputedStyle(el).backgroundColor+'|'+getComputedStyle(el.querySelector('svg')).color)).toBe(hoverStyle);
 const activeTab=page.locator('.farmi-workspace-tab.is-active');await activeTab.hover();expect(await activeTab.evaluate(el=>getComputedStyle(el).backgroundColor+'|'+getComputedStyle(el.querySelector('.farmi-workspace-select svg')).color)).toBe(hoverStyle);
 await page.getByRole('switch',{name:'Activar modo nocturno'}).click();await verifyPalette('professional');
 const dark=await auditDesignAccessibility(page,'Módulos monocromáticos en modo oscuro');expect(dark.lowContrast).toEqual([]);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('modulos-reposo-oscuro.png'),animations:'disabled'});
 await page.getByRole('button',{name:'Configuración',exact:true}).click();await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Apariencia',exact:true}).click();await page.getByRole('combobox',{name:'Tema',exact:true}).selectOption('minimal');await verifyPalette('minimal');
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Abrir menú',exact:true}).click();await page.mouse.move(380,800);await verifyPalette('minimal',false);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(394);
 const close=page.getByRole('button',{name:'Cerrar menú',exact:true});await expect(close).toBeVisible();const closeColors=await close.evaluate(el=>({fg:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor}));expect(closeColors.fg).not.toBe(closeColors.bg);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('modulos-reposo-mobile.png'),animations:'disabled'});
 expect(backend.commits()).toBe(0);
});

test('perfil de usuario en cabecera cambia de cuenta con autenticación nueva',async({page})=>{
 const backend=await setup(page);backend.release();const logoutScopes=[];
 const other={id:'22222222-2222-4222-8222-222222222222',aud:'authenticated',role:'authenticated',email:'ventas@farmi.invalid',app_metadata:{farmi_active:true,farmi_role:'Solo lectura',farmi_permissions:['dashboard']},user_metadata:{full_name:'Usuario de ventas'},created_at:'2026-01-01T00:00:00Z'};
 const jwt=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:other.id,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600,app_metadata:other.app_metadata})+'.test';
 await page.route('**/auth/v1/logout?*',async route=>{logoutScopes.push(new URL(route.request().url()).searchParams.get('scope'));await route.fulfill({status:204,headers:{'access-control-allow-origin':'*'},body:''});});
 await page.route('**/auth/v1/token?grant_type=password',async route=>{
  const body=route.request().postDataJSON();
  expect(body.email).toBe(other.email);expect(body.password).toBe('fixture-password');
  await route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},json:{access_token:jwt,refresh_token:'fixture-other-refresh',token_type:'bearer',expires_in:3600,user:other}});
 });
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const trigger=page.getByRole('button',{name:'Usuario conectado',exact:true});
 await trigger.click();const profile=page.getByRole('dialog',{name:'Mi perfil'});
 await expect(profile).toBeVisible();await expect(profile.getByText('audit@farmi.invalid',{exact:true}).first()).toBeVisible();await expect(profile.getByText('Administrador',{exact:true})).toBeVisible();
 await page.keyboard.press('Escape');await expect(profile).not.toBeVisible();await expect(trigger).toBeFocused();
 await trigger.press('Enter');await expect(profile).toBeVisible();
 await page.setViewportSize({width:320,height:700});await expect(profile.getByRole('button',{name:'Cambiar de usuario'})).toBeVisible();
 const bounds=await profile.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(321);
 await profile.getByRole('button',{name:'Cambiar de usuario'}).click();
 await expect(page.getByRole('heading',{name:'Iniciar sesión',exact:true})).toBeVisible();
 await expect.poll(()=>logoutScopes).toEqual(['local']);
 await expect(page.locator('#erp-email')).toHaveValue('');await expect(page.locator('#erp-password')).toHaveValue('');
 await page.locator('#erp-email').fill(other.email);await page.locator('#erp-password').fill('fixture-password');
 await page.getByRole('button',{name:'Entrar a FARMI',exact:true}).click();
 await expect(trigger).toBeVisible();await expect(trigger).toContainText('Usuario de ventas');
 await trigger.click();await expect(profile.getByText('Solo lectura',{exact:true})).toBeVisible();
 await expect(profile.getByText(other.email,{exact:true})).toBeVisible();await expect(profile.getByText('audit@farmi.invalid',{exact:true})).toHaveCount(0);
 await profile.getByRole('button',{name:'Cambiar de usuario'}).click();
 await expect(page.getByRole('heading',{name:'Iniciar sesión',exact:true})).toBeVisible();
 await expect(page.locator('#erp-email')).toHaveValue('');await expect(page.locator('#erp-password')).toHaveValue('');
 await expect.poll(()=>logoutScopes).toEqual(['local','local']);expect(backend.commits()).toBe(0);
});

test('perfil protege el cambio de cuenta aunque falle la revocación remota',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.route('**/auth/v1/logout?*',route=>route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},json:{message:'Error de conexión simulado'}}));
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Usuario conectado',exact:true}).click();
 const profile=page.getByRole('dialog',{name:'Mi perfil'});
 await profile.getByRole('button',{name:'Cambiar de usuario'}).click();
 const login=page.getByRole('heading',{name:'Iniciar sesión',exact:true}),failure=profile.getByRole('alert');
 // Local sign-out behavior on a failed revocation varies by the SDK release.
 // Older clients may retain the authenticated session; newer clients clear
 // it locally first. Both must fail closed and never switch identities.
 await expect(login.or(failure)).toBeVisible({timeout:20000});
 if(await failure.isVisible()){
  await expect(failure).toContainText('No se pudo cambiar de usuario');
  await expect(page.locator('.topbar')).toBeVisible();
  await page.unroute('**/auth/v1/logout?*');
  await page.route('**/auth/v1/logout?*',route=>route.fulfill({status:204,headers:{'access-control-allow-origin':'*'},body:''}));
  await profile.getByRole('button',{name:'Cambiar de usuario'}).click();
  await expect(login).toBeVisible();
 }else{
  await expect(page.getByText('Sesión cerrada en este dispositivo. No se pudo confirmar la revocación en el servidor.',{exact:false})).toBeVisible({timeout:20000});
 }
 await expect(page.getByRole('button',{name:'Entrar a FARMI',exact:true})).toBeEnabled({timeout:20000});
 await expect(page.locator('#erp-email')).toHaveValue('');
 await expect(page.locator('#erp-password')).toHaveValue('');
 await expect(page.locator('.topbar')).toHaveCount(0);
});

test('perfil espera guardado de pedidos y conserva acceso en modo oscuro',async({page},testInfo)=>{
 const backend=await setup(page,{workspaceDelay:100,workspaceWriteDelay:3000});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('switch',{name:'Activar modo nocturno'}).click();
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 const title=page.getByRole('textbox',{name:'Nombre de la pestaña del pedido',exact:true}).first();await expect(title).toBeVisible();
 await title.fill('Borrador antes de cambiar de cuenta');
 await expect.poll(()=>backend.workspaceWrites.some(w=>w.scope==='order_drafts'&&w.body.payload.drafts[0].tabTitle==='Borrador antes de cambiar de cuenta')).toBeTruthy();
 await page.getByRole('button',{name:'Usuario conectado',exact:true}).click();
 const profile=page.getByRole('dialog',{name:'Mi perfil'}),change=profile.getByRole('button',{name:'Cambiar de usuario'});
 await expect(change).toBeDisabled();await expect(profile).toContainText('Espera a que terminen');
 await expect.poll(()=>backend.workspaceSaved.some(w=>w.scope==='order_drafts'&&w.body.payload.drafts[0].tabTitle==='Borrador antes de cambiar de cuenta')).toBeTruthy();
 await expect(change).toBeEnabled();
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('perfil-oscuro.png'),animations:'disabled'});
 await profile.getByRole('button',{name:'Cerrar perfil',exact:true}).click();
 await expect(profile).not.toBeVisible();await expect(title).toHaveValue('Borrador antes de cambiar de cuenta');
 expect(backend.commits()).toBe(0);
});

test('Pedidos y Cotizaciones: nombres de pestaña integrados, editables con lápiz y Enter',async({page},testInfo)=>{
 const backend=await setup(page,{workspaceDelay:100});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const cases=[['Pedidos','Pedidos guardados','Nombre de la pestaña del pedido','Cliente mayorista','Segundo pedido'],['Cotizaciones','Cotizaciones','Nombre de la pestaña de cotización','Cliente contado','Otra cotización']];
 for(const [module,heading,fieldLabel,name,second] of cases){
  await visualNavigate(page,'Facturación',module,heading,false);
  const rail=page.getByRole('tablist',{name:module==='Pedidos'?'Pedidos abiertos':'Pestañas de cotizaciones'});let title=rail.getByRole('textbox',{name:fieldLabel,exact:true}).first();
  await expect(title).toBeVisible();
  const label=title.locator('..'),pencil=label.locator('.farmi-tab-rename-icon');
  await expect(pencil).toBeVisible();await pencil.click();await expect(title).toBeFocused();
  await title.fill(name);await title.press('Enter');await expect(title).not.toBeFocused();await expect(title).toHaveValue(name);
  const styles=await title.evaluate(el=>{const cs=getComputedStyle(el),r=el.getBoundingClientRect(),tab=el.closest('.orders-tab');return {width:r.width,align:cs.textAlign,bg:cs.backgroundColor,borderWidth:cs.borderTopWidth,shadow:cs.boxShadow,tabWidth:tab.getBoundingClientRect().width,caption:el.title};});
  expect(styles.align).toBe('left');expect(styles.bg).toBe('rgba(0, 0, 0, 0)');expect(styles.borderWidth).toBe('0px');expect(styles.shadow).toBe('none');expect(styles.width).toBeGreaterThanOrEqual(130);expect(styles.caption).toContain(name);
  await rail.getByRole('button',{name:'Nuevo',exact:true}).click();const next=rail.locator('.orders-tab.active').getByRole('textbox',{name:fieldLabel,exact:true});await next.fill(second);await next.press('Enter');
  title=rail.getByTitle(name,{exact:true});await expect(title).toHaveValue(name);await expect(rail.getByTitle(second,{exact:true})).toHaveValue(second);
  await title.click();await expect(title).toBeFocused();await expect(title.locator('../..')).toBeVisible();
  await title.press('Enter');await expect(title).not.toBeFocused();
  if(process.env.FARMI_VISUAL_EVIDENCE==='true')await rail.screenshot({path:testInfo.outputPath(module+'-claro.png')});
  await page.getByRole('switch',{name:'Activar modo nocturno'}).click();
  await expect(title).toHaveValue(name);
  const darkStyles=await title.evaluate(el=>{const cs=getComputedStyle(el);return {bg:cs.backgroundColor,fg:cs.color};});
  expect(darkStyles.bg).toBe('rgba(0, 0, 0, 0)');expect(darkStyles.fg).not.toBe(darkStyles.bg);
  await page.setViewportSize({width:320,height:720});await expect(title).toBeVisible();await expect(rail).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(324);
  await title.click();await expect(title).toBeFocused();await title.press('Enter');
  if(process.env.FARMI_VISUAL_EVIDENCE==='true')await rail.screenshot({path:testInfo.outputPath(module+'-oscuro-mobile.png')});
  await page.setViewportSize({width:1440,height:900});await page.getByRole('switch',{name:'Desactivar modo nocturno'}).click();
 }
 expect(backend.commits()).toBe(0);
});

test('Farmi conserva los colores originales de las letras del logotipo en los tres temas',async({page},testInfo)=>{
 const backend=await setup(page);backend.release();await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const app=page.locator('.app'),logo=app.locator('.brand-wordmark'),compact=app.locator('.farmi-compact-brand');
 const verify=async(palette,ink)=>{
  await expect(app).toHaveAttribute('data-farmi-palette',palette);
  for(const mark of [logo,compact]){await expect(mark).toHaveCSS('color',ink);await expect(mark.locator('span')).toHaveCSS('color','rgb(69, 193, 149)');}
  if(process.env.FARMI_VISUAL_EVIDENCE==='true')await app.locator('.sidebar .brand').screenshot({path:testInfo.outputPath('logo-'+palette+'.png'),animations:'disabled'});
 };
 await verify('petroleum','rgb(11, 46, 37)');
 const markLayout=await logo.evaluate(el=>({weight:getComputedStyle(el).fontWeight,font:getComputedStyle(el).fontFamily,spacing:getComputedStyle(el).letterSpacing}));
 await page.getByRole('switch',{name:'Activar modo nocturno'}).click();await verify('professional','rgb(255, 255, 255)');
 await page.getByRole('switch',{name:'Desactivar modo nocturno'}).click();
 await page.getByRole('button',{name:'Configuración',exact:true}).click();await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Apariencia',exact:true}).click();await page.getByRole('combobox',{name:'Tema',exact:true}).selectOption('minimal');
 await verify('minimal','rgb(11, 46, 37)');
 expect(await logo.evaluate(el=>({weight:getComputedStyle(el).fontWeight,font:getComputedStyle(el).fontFamily,spacing:getComputedStyle(el).letterSpacing}))).toEqual(markLayout);
 await page.getByRole('button',{name:/Menú lateral compacto/}).click();await expect(app).toHaveAttribute('data-menu-layout','compact');await expect(compact).toBeVisible();await expect(compact).toHaveCSS('color','rgb(11, 46, 37)');
 await page.getByRole('switch',{name:'Activar modo nocturno'}).click();await expect(compact).toHaveCSS('color','rgb(255, 255, 255)');
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Abrir menú',exact:true}).click();
 await expect(logo).toBeVisible();await expect(logo).toHaveCSS('color','rgb(255, 255, 255)');
 expect(backend.commits()).toBe(0);
});

test('directorio central de sucursales prepara nuevas sedes sin habilitar operaciones',async({page},testInfo)=>{
 const backend=await setup(page);backend.release();
 const principal={id:'11111111-1111-4111-8111-111111111111',name:'DIFARMÁS',code:'PRINCIPAL',location:'',status:'operational',units:15};
 let branches=[principal],writes=0;
 await page.route(/\/rest\/v1\/rpc\/farmi_branch_directory_(read|save)$/,async route=>{
  if(route.request().url().endsWith('_read'))return route.fulfill({json:{canManage:true,branches}});
  const b=route.request().postDataJSON();writes++;
  if(branches.some(row=>row.id!==b.p_id&&row.code===b.p_code))return route.fulfill({status:409,json:{code:'23505',message:'duplicate'}});
  const saved={id:b.p_id??'22222222-2222-4222-8222-222222222222',name:b.p_name,code:b.p_code,location:b.p_location,status:'pending',units:0};
  branches=[...branches.filter(row=>row.id!==saved.id),saved];return route.fulfill({json:saved});
 });
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const trigger=page.locator('.sidebar').getByRole('button',{name:'Gestionar sucursales',exact:true});await expect(trigger).toBeVisible();await expect(page.locator('.topbar').getByRole('button',{name:'Gestionar sucursales',exact:true})).toHaveCount(0);if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('sucursales-sidebar.png'),animations:'disabled'});await trigger.click();
 const directory=page.getByRole('dialog',{name:'Sucursales'});await expect(directory.locator('.farmi-branch-row').getByText('DIFARMÁS',{exact:true})).toBeVisible();
 await expect(directory.getByText('15 unidades',{exact:true})).toBeVisible();
 await directory.getByRole('button',{name:'Nueva sucursal'}).click();
 await directory.getByLabel('Nombre de la sucursal').fill('Norte');await directory.getByLabel('Código único').fill('n-01');await directory.getByLabel('Ubicación').fill('Centro');
 await directory.getByRole('button',{name:'Crear sucursal'}).click();
 await expect(directory.getByText('Norte',{exact:true})).toBeVisible();await expect(directory.getByText('0 unidades',{exact:true})).toBeVisible();
 await expect(directory.getByText('En preparación',{exact:true})).toBeVisible();await expect(directory.getByRole('button',{name:'Cambiar a Norte'})).toHaveCount(0);
 await directory.getByRole('button',{name:'Editar Norte'}).click();await directory.getByLabel('Nombre de la sucursal').fill('Norte 2');await directory.getByRole('button',{name:'Guardar cambios'}).click();
 await expect(directory.getByText('Norte 2',{exact:true})).toBeVisible();
 await directory.getByRole('button',{name:'Nueva sucursal'}).click();
 await directory.getByLabel('Nombre de la sucursal').fill('Otra');await directory.getByLabel('Código único').fill('n-01');
 await directory.getByRole('button',{name:'Crear sucursal'}).click();await expect(directory.getByRole('alert')).toContainText('Ya existe');
 await directory.getByRole('button',{name:'Cancelar'}).click();
 await directory.getByRole('button',{name:'Cerrar sucursales'}).click();await expect(trigger).toBeFocused();
 await page.getByRole('button',{name:'Ocultar menú lateral',exact:true}).click();const fallback=page.locator('.topbar').getByRole('button',{name:'Gestionar sucursales',exact:true});await expect(fallback).toBeVisible();await fallback.click();await expect(directory.getByText('Norte 2',{exact:true})).toBeVisible();await directory.getByRole('button',{name:'Cerrar sucursales'}).click();await page.getByRole('button',{name:'Mostrar menú lateral',exact:true}).click();await expect(trigger).toBeVisible();await expect(fallback).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Abrir menú',exact:true}).click();await trigger.click();const box=await directory.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(391);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('sucursales-mobile.png'),animations:'disabled'});
 await page.keyboard.press('Escape');await expect(directory).not.toBeVisible();await expect(trigger).toBeFocused();
 await trigger.click();await expect(directory.getByText('Norte 2',{exact:true})).toBeVisible();expect(writes).toBe(3);expect(backend.commits()).toBe(0);
});

test('directorio de sucursales no expone sedes pendientes ni edición a usuarios sin permiso',async({page})=>{
 const backend=await setup(page,{readOnly:true});backend.release();
 const principal={id:'11111111-1111-4111-8111-111111111111',name:'DIFARMÁS',code:'PRINCIPAL',location:'',status:'operational'};
 let deny=false,writes=0;
 await page.route(/\/rest\/v1\/rpc\/farmi_branch_directory_(read|save)$/,route=>{
  if(route.request().url().endsWith('_save')){writes++;return route.fulfill({status:403,json:{code:'42501'}});}
  return deny?route.fulfill({status:403,json:{code:'42501'}}):route.fulfill({json:{canManage:false,branches:[principal]}});
 });
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const trigger=page.locator('.sidebar').getByRole('button',{name:'Ver sucursales',exact:true});await trigger.click();
 const directory=page.getByRole('dialog',{name:'Sucursales'});
 await expect(directory.locator('.farmi-branch-row').getByText('DIFARMÁS',{exact:true})).toBeVisible();
 await expect(directory.getByRole('button',{name:'Nueva sucursal'})).toHaveCount(0);
 await expect(directory.getByRole('button',{name:'Editar DIFARMÁS'})).toHaveCount(0);
 await expect(directory.getByText(/unidades/)).toHaveCount(0);
 await directory.getByRole('button',{name:'Cerrar sucursales'}).click();deny=true;await trigger.click();
 await expect(directory.getByRole('alert')).toContainText('No se pudo consultar');
 await expect(directory.locator('.farmi-branch-row')).toHaveCount(0);expect(writes).toBe(0);expect(backend.commits()).toBe(0);
});

test('Nueva compra permite reabrir y buscar proveedores sin perder selección ni términos manuales',async({page},testInfo)=>{
 const vendors=Array.from({length:12},(_,i)=>({id:100+i,code:'PV-'+String(i+1).padStart(2,'0'),name:i===11?'Distribuidora Médica Internacional de Honduras':'Droguería '+(i+1),contact:'Contacto '+(i+1),phone:'',email:'',rtn:'0801199000'+i,address:'',paymentTerms:i===11?'7 días':'Contado',notes:'',active:true}));
 const fixture={...empty,suppliers:[...vendors,{...vendors[0],id:999,name:'Proveedor inactivo',active:false}]};
 const backend=await setup(page,{fixture});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const field=page.getByRole('combobox',{name:'Buscar proveedor',exact:true}),terms=page.getByRole('combobox',{name:'Términos de pago',exact:true});
 const arrow=page.getByRole('button',{name:'Mostrar proveedores',exact:true});
 const assertArrowInside=async()=>{
  const [f,a]=await Promise.all([field.boundingBox(),arrow.boundingBox()]);
  expect(f).not.toBeNull();expect(a).not.toBeNull();
  expect(a.x).toBeGreaterThanOrEqual(f.x+1);expect(a.x+a.width).toBeLessThanOrEqual(f.x+f.width-1);
  expect(a.y).toBeGreaterThanOrEqual(f.y+1);expect(a.y+a.height).toBeLessThanOrEqual(f.y+f.height-1);
  const style=await arrow.evaluate(el=>({border:getComputedStyle(el).borderTopWidth,background:getComputedStyle(el).backgroundColor}));
  expect(style.border).toBe('0px');expect(style.background).toBe('rgba(0, 0, 0, 0)');
  const glyph=await arrow.locator('svg').boundingBox();expect(glyph?.width).toBeGreaterThanOrEqual(10);expect(glyph?.height).toBeGreaterThanOrEqual(10);
  const padding=await field.evaluate(el=>parseFloat(getComputedStyle(el).paddingRight));expect(padding).toBeGreaterThanOrEqual(a.width);
 };
 await assertArrowInside();await arrow.click();await expect(page.getByRole('listbox',{name:'Proveedores encontrados'})).toBeVisible();await arrow.click();await expect(page.getByRole('listbox',{name:'Proveedores encontrados'})).toHaveCount(0);
 await field.fill('PV-12');await field.press('Enter');await expect(field).toHaveValue(vendors[11].name);await expect(terms).toHaveValue('Crédito a 7 días');
 await terms.selectOption('Crédito a 15 días');await field.click();const options=page.getByRole('listbox',{name:'Proveedores encontrados'});
 await expect(options).toBeVisible();const alignment=await page.locator('.purchase-inline-header-form').evaluate(el=>[...el.children].slice(0,5).map(c=>{const l=c.matches('label')?c:c.querySelector('label'),f=c.querySelector('input,select'),s=getComputedStyle(l),r=f.getBoundingClientRect();return {font:s.fontSize,color:s.color,weight:s.fontWeight,top:r.top,height:r.height};}));expect(alignment[1].font).toBe(alignment[0].font);expect(alignment[1].color).toBe(alignment[0].color);expect(alignment[1].weight).toBe(alignment[0].weight);expect(Math.abs(alignment[1].top-alignment[0].top)).toBeLessThanOrEqual(1);await expect(options.getByRole('option')).toHaveCount(12);await expect(options.getByText('Proveedor inactivo')).toHaveCount(0);if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('proveedor-desktop.png'),animations:'disabled'});
 await field.press('Escape');await field.click();await expect(options).toBeVisible();
 await options.getByRole('option',{name:new RegExp(vendors[11].name)}).click();await expect(terms).toHaveValue('Crédito a 15 días');
 await field.click();await field.fill('Droguería 2');await options.getByRole('option',{name:/Droguería 2/}).click();await expect(terms).toHaveValue('Contado');
 await page.setViewportSize({width:390,height:844});await assertArrowInside();await arrow.click();await expect(options).toBeVisible();
 const geometry=await options.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,visible:document.elementFromPoint(r.left+8,r.top+8)?.closest('[role=listbox]')===el};});
 expect(geometry.left).toBeGreaterThanOrEqual(0);expect(geometry.right).toBeLessThanOrEqual(390);expect(geometry.top).toBeGreaterThanOrEqual(0);expect(geometry.bottom).toBeLessThanOrEqual(844);expect(geometry.visible).toBe(true);if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('proveedor-mobile.png'),animations:'disabled'});
 await field.fill('medica internacional');await field.press('Enter');await expect(field).toHaveValue(vendors[11].name);await expect(terms).toHaveValue('Crédito a 7 días');expect(backend.commits()).toBe(0);
});

test('Configuración por módulo: preferencias independientes, catálogos y formatos reales',async({page},testInfo)=>{
 const items=Array.from({length:57},(_,i)=>({...product,id:10000+i,code:'MOD-'+i,name:'Producto módulo '+i}));
 const backend=await setup(page,{fixture:{...empty,products:items,monthlyGoal:6000,settings:{...printSettings,dashboardWorkDays:20}},persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const daily=page.locator('.metric').filter({hasText:'Meta diaria'}).locator('strong');await expect(daily).toContainText(/300[.,]00/);
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 const hub=page.locator('.farmi-module-settings');
 await expect(hub).toBeVisible();
 const list=hub.getByRole('navigation',{name:'Módulos configurables'});
 await expect(list.getByRole('button',{name:'Configurar Inventario',exact:true})).toBeVisible();
 const dashboard=hub.getByLabel('Días laborales del mes',{exact:true});await expect(dashboard).toHaveValue('20');
 await dashboard.fill('24');await hub.getByRole('button',{name:'Guardar preferencias',exact:true}).click();
 await expect.poll(()=>backend.patches.some(p=>p.settings?.dashboardWorkDays===24)).toBe(true);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Dashboard',null,'Panel de control',false);await expect(daily).toContainText(/250[.,]00/);await visualNavigate(page,'Configuración',null,'Configuración',false);
 await hub.getByRole('searchbox',{name:'Buscar módulo de configuración'}).fill('inventario');
 await list.getByRole('button',{name:'Configurar Inventario',exact:true}).click();
 const appearance=hub.locator('.farmi-module-settings-card').first();
 await appearance.getByRole('combobox',{name:'Densidad de tablas',exact:true}).selectOption('comfortable');
 await appearance.getByRole('combobox',{name:'Registros por página',exact:true}).selectOption('50');
 await appearance.getByRole('combobox',{name:'Mostrar descripciones',exact:true}).selectOption('true');
 await appearance.getByRole('button',{name:'Guardar ajustes del módulo',exact:true}).click();
 await expect(appearance.getByRole('status')).toHaveText('Ajustes personalizados');
 const writesAfterDashboard=backend.commits();
 const catalog=hub.locator('.farmi-module-settings-card').nth(1);
 await catalog.getByRole('button',{name:'Agregar categorías',exact:true}).click();
 await catalog.getByLabel('Nuevo registro',{exact:true}).fill('Categoría ficticia Odoo');
 await catalog.getByRole('button',{name:'Aplicar',exact:true}).click();
 await expect(catalog.getByText('Categoría ficticia Odoo',{exact:true})).toBeVisible();
 expect(backend.commits()).toBe(writesAfterDashboard);
 await catalog.getByRole('button',{name:'Guardar catálogos',exact:true}).click();
 await expect.poll(()=>backend.patches.some(p=>p.settings?.productCatalogs?.categories?.includes('Categoría ficticia Odoo'))).toBe(true);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const app=page.locator('.app');
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await expect(app).toHaveAttribute('data-table-density','comfortable');await expect(app).toHaveAttribute('data-show-descriptions','true');
 await expect(page.locator('.inventory-products-table tbody tr')).toHaveCount(50);
 await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 await expect(app).toHaveAttribute('data-table-density','standard');await expect(app).toHaveAttribute('data-show-descriptions','false');
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 await hub.getByRole('searchbox',{name:'Buscar módulo de configuración'}).fill('cotizaciones');
 await list.getByRole('button',{name:'Configurar Cotizaciones',exact:true}).click();
 await hub.getByRole('button',{name:/Formato de cotización/}).click();
 const designer=page.locator('.full-designer');await expect(designer).toBeVisible();
 await expect(designer.getByRole('button',{name:'Cotización',exact:true})).toHaveAttribute('aria-pressed','true');
 await page.getByRole('navigation',{name:'Secciones de configuración'}).getByRole('button',{name:'Módulos',exact:true}).click();
 await expect(hub.locator('.farmi-module-settings-heading h2')).toHaveText('Cotizaciones');
 await page.setViewportSize({width:390,height:844});
 await expect(hub).toBeVisible();
 expect(await hub.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('modulos-movil.png'),animations:'disabled'});
 await page.setViewportSize({width:1440,height:900});await hub.getByRole('searchbox',{name:'Buscar módulo de configuración'}).fill('inventario');await list.getByRole('button',{name:'Configurar Inventario',exact:true}).click();
 if(process.env.FARMI_VISUAL_EVIDENCE==='true'){await hub.getByRole('searchbox',{name:'Buscar módulo de configuración'}).fill('');await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:testInfo.outputPath('modulos-desktop.png'),animations:'disabled'});}
 await page.reload();await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await expect(app).toHaveAttribute('data-table-density','comfortable');await expect(page.locator('.inventory-products-table tbody tr')).toHaveCount(50);
});

test('Configuración por módulo respeta permisos y limita catálogos a administración',async({page})=>{
 const backend=await setup(page,{moduleSettingsLimited:true});backend.release();await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Configuración',null,'Configuración',false);
 const hub=page.locator('.farmi-module-settings'),nav=hub.getByRole('navigation',{name:'Módulos configurables'});
 await expect(nav.getByRole('button',{name:'Configurar POS Venta',exact:true})).toHaveCount(0);
 await expect(nav.getByRole('button',{name:'Configurar Compras',exact:true})).toHaveCount(0);
 await nav.getByRole('button',{name:'Configurar Inventario',exact:true}).click();
 await expect(hub.getByRole('button',{name:'Agregar categorías',exact:true})).toBeDisabled();
 await hub.getByRole('combobox',{name:'Densidad de tablas',exact:true}).selectOption('compact');
 await hub.getByRole('button',{name:'Guardar ajustes del módulo',exact:true}).click();
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await expect(page.locator('.app')).toHaveAttribute('data-table-density','compact');
 expect(backend.commits()).toBe(0);
});

// Independent actions must not touch. Measure actual border boxes, not only
// CSS gap: a legacy inline block or a nested flex wrapper may have no gap.
async function auditActionSpacing(page){
 return page.evaluate(()=>{
  const root=document.querySelector('.farmi-module-panel:not([data-workspace-inactive="true"])')||document.querySelector('.farmi-page');
  const regions=[document.querySelector('.topbar'),root,...document.querySelectorAll('dialog[open],[role=dialog],.modal')].filter(Boolean);
  const seen=new Set(),pairs=new Map();let measured=0;
  const label=e=>(e.getAttribute('aria-label')||e.getAttribute('title')||e.textContent.trim()).slice(0,65);
  const cls=e=>e.tagName.toLowerCase()+[...e.classList].slice(0,5).map(c=>'.'+c).join('');
  const excluded='.download-split, [role=tablist], [role=listbox], [role=menu], .pager-controls, .farmi-calendar-popup, .farmi-workspace-tabs, .farmi-dropdown-popup, .customer-search-results, .farmi-nav-search-results, .sales-expiry-ticker, .orders-tabs-bar';
  for(const region of regions){
   const nodes=[...region.querySelectorAll('button')].filter(e=>{
    if(seen.has(e)||e.closest('[hidden],[inert],[aria-hidden=true],'+excluded)||!e.getClientRects().length)return false;
    const r=e.getBoundingClientRect(),s=getComputedStyle(e);
    return r.width>=12&&r.height>=12&&s.visibility==='visible'&&s.display!=='none';
   });
   for(const e of nodes)seen.add(e);
   for(let i=0;i<nodes.length;i++){
    const a=nodes[i],ar=a.getBoundingClientRect();
    // Inspect adjacent controls sharing a common local group, allowing one
    // intermediate wrapper. Ignore deliberate composite controls.
    for(let j=i+1;j<nodes.length;j++){
     const b=nodes[j],br=b.getBoundingClientRect();
     let p=a.parentElement;while(p&&!p.contains(b))p=p.parentElement;
     if(!p||!p.parentElement)continue;
     if(a.parentElement!==p&&a.parentElement.parentElement!==p)continue;
     if(b.parentElement!==p&&b.parentElement.parentElement!==p)continue;
     if(p.closest('nav')||p.closest('.farmi-calendar-popup'))continue;
     const bothShared=a.matches('.farmi-button')&&b.matches('.farmi-button');
     const bothBordered=[a,b].every(e=>{const s=getComputedStyle(e);return parseFloat(s.borderWidth)>0&&s.borderStyle!=='none';});
     if(!bothShared&&!bothBordered)continue;
     const dx=Math.max(ar.left,br.left)-Math.min(ar.right,br.right);
     const dy=Math.max(ar.top,br.top)-Math.min(ar.bottom,br.bottom);
     // Ignore unrelated corners and distant controls; count adjacent edges.
     if(!(dx<24&&dy<=-5||dy<24&&dx<=-5))continue;
     measured++;
     const minimum=p.matches('.pos-checkout-compact,#purchase-reception')?8:4;
     if(dx>=minimum-.1||dy>=minimum-.1)continue;
     const key=cls(p)+'|'+cls(a)+'|'+cls(b);
     if(!pairs.has(key))pairs.set(key,{group:cls(p),a:label(a),b:label(b),dx:Math.round(dx*10)/10,dy:Math.round(dy*10)/10,display:getComputedStyle(p).display,gap:getComputedStyle(p).gap});
    }
   }
  }
  return {measured,issues:[...pairs.values()]};
 });
}

for(const mode of [{width:1440,height:900},{width:390,height:844}]){
 test('Farmi audit independent button spacing '+mode.width,async({page})=>{
  test.setTimeout(240000);
  const supplier={id:71,name:'Proveedor de prueba visual',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
  const backend=await setup(page,{fixture:{...structuredClone(visualFixture),suppliers:[supplier]}});backend.release();
  await page.setViewportSize(mode);await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
  const issues=[];let measurements=0,views=0;
  const scan=async(view)=>{const r=await auditActionSpacing(page);measurements+=r.measured;views++;if(r.issues.length){console.log('SPACING '+view+' '+JSON.stringify(r));issues.push({view,...r});}};
  for(const route of [...visualRoutes,...visualSubpages]){
   await visualNavigate(page,...route,mode.width<761);
   await scan(route[2]);
   if(process.env.FARMI_VISUAL_EVIDENCE==='true'&&['POS Venta','Nueva compra'].includes(route[2])){
    const checkout=page.locator(route[2]==='POS Venta'?'.pos-checkout-compact':'#purchase-reception');
    await checkout.screenshot({path:test.info().outputPath('acciones-'+(route[2]==='POS Venta'?'pos':'compra')+'-'+mode.width+'.png'),animations:'disabled'});
   }
  }
  await visualNavigate(page,'Inventario',null,'Inventario',mode.width<761);
  await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();
  await expect(page.locator('.product-edit-modal')).toBeVisible();
  await scan('Editor de producto');
  await page.locator('.product-edit-modal').getByRole('button',{name:'Cancelar',exact:true}).click();
  for(const [route,open,selector,close] of [
   [['Clientes','Registros de clientes','Clientes'],'Nuevo cliente','.customer-form-modal','Cancelar'],
   [['Compras','Registros de proveedores','Proveedores'],'Nuevo proveedor','[aria-labelledby=supplier-modal-title]','Cerrar'],
   [['Compras','Nueva compra','Nueva compra'],'Cambios y devoluciones','.supplier-returns-modal','Cerrar panel'],
   [['POS Venta',null,'POS Venta'],'Abrir devoluciones','.returns-modal-shell','Cerrar devoluciones y anulaciones'],
   [['POS Venta',null,'POS Venta'],'Abrir cierre diario de caja','.pos-cash-closure-modal','Cerrar cierre diario'],
   [['POS Venta',null,'POS Venta'],'Abrir movimiento de caja','.pos-cash-movement-modal','Cerrar movimiento de caja'],
   [['Facturación','Facturación estándar','Facturación estándar'],'Historial de documentos','.invoice-history-modal','Cerrar historial'],
   [['Recursos Humanos',null,'Recursos Humanos'],'Nuevo colaborador','.hr-employee-modal','Cerrar'],
  ]){
   await visualNavigate(page,...route,mode.width<761);
   await page.getByRole('button',{name:open,exact:open!=='Historial de documentos'}).click();
   const dialog=page.locator(selector);await expect(dialog).toBeVisible();
   await scan(open);
   await dialog.getByRole('button',{name:close,exact:true}).click();
   await expect(dialog).toHaveCount(0);
  }
  console.log('FARMI_BUTTON_SPACING '+JSON.stringify({viewport:mode.width,views,measurements}));
  expect(measurements).toBeGreaterThan(50);
  expect(backend.commits()).toBe(0);
  expect(issues).toEqual([]);
 });
}


test('Farmi startup branded first paint, session and data without artificial progress',async({page})=>{
 const backend=await setup(page,{authRefreshDelay:1800,initialReadDelay:1800});
 await page.addInitScript(()=>{localStorage.setItem('farmi-startup-theme','dark');localStorage.setItem('farmi-theme:11111111-1111-4111-8111-111111111111','dark');});
 let resume;const waitForScript=new Promise(r=>resume=r);
 await page.route('**/assets/*.js',async route=>{await waitForScript;await route.fallback();});
 const nav=page.goto('/',{waitUntil:'commit'});
 try{
  await nav;
  const startup=page.locator('.farmi-startup');
  await expect(startup).toHaveAttribute('data-startup-stage','boot');
  await expect(startup.getByRole('status',{name:'Iniciando el sistema'})).toBeVisible();
  await expect(startup.locator('.farmi-startup-wordmark')).toHaveText('Farmi.');
  await expect(startup.locator('.farmi-startup-track')).toBeVisible();
  await expect(startup).not.toContainText(/\d+%/);
  const bg=await startup.evaluate(el=>getComputedStyle(el).backgroundColor);
  expect(bg).toBe('rgb(15, 25, 27)');
 } finally {resume();}
 const startup=page.locator('.farmi-startup');
 await expect(startup).toHaveAttribute('data-startup-stage','session');
 await expect(startup.getByRole('status',{name:'Comprobando sesión segura'})).toBeVisible();
 await expect(startup).toHaveAttribute('data-startup-stage','data');
 await expect(startup.getByRole('status',{name:'Cargando datos seguros'})).toBeVisible();
 await expect(page.locator('.app')).toHaveCount(0);
 await expect(startup).not.toContainText(/\d+%/);
 await page.screenshot({path:test.info().outputPath('inicio-oscuro.jpg')});
 backend.release();
 await expect(page.locator('.topbar')).toBeVisible();
 await expect(startup).toHaveCount(0);
});
test('Farmi startup mobile reduced motion and initial read failure recover',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 const backend=await setup(page,{initialReadDelay:1400,initialReadFailure:true});
 await page.addInitScript(()=>localStorage.setItem('farmi-startup-theme','light'));
 await page.goto('/',{waitUntil:'domcontentloaded'});
 const startup=page.locator('.farmi-startup');
 await expect(startup).toHaveAttribute('data-startup-stage','data');
 await expect(startup.locator('.farmi-startup-track>span')).toHaveCSS('animation-name','none');
 const bounds=await startup.boundingBox();expect(bounds.width).toBe(390);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
 await page.screenshot({path:test.info().outputPath('inicio-claro-movil.jpg')});
 backend.release();
 await expect(page.getByText('Error de sincronización',{exact:true}).first()).toBeVisible();
 await expect(startup).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Reconectar'})).toBeVisible();
});

for(const width of [1440,1066,390]){
 test('POS expiry ribbon separates requested-product action '+width,async({page})=>{
  const soon=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
  const backend=await setup(page,{fixture:{...empty,products:[{...product,expiry:soon}]}});backend.release();
  await page.setViewportSize({width,height:900});await openPos(page);
  await expect(page.locator('.app')).toHaveAttribute('data-show-descriptions','false');
  await expect(page.locator('.scan-help')).toBeHidden();
  const ribbon=page.getByRole('region',{name:'Próximos vencimientos'}),button=page.getByRole('button',{name:'Registrar producto solicitado',exact:true}),cart=page.locator('.cart-card');
  await expect(ribbon).toBeVisible();await expect(button).toBeVisible();await expect(cart).toBeVisible();
  const r=await ribbon.boundingBox(),b=await button.boundingBox(),c=await cart.boundingBox();
  expect(b.y-(r.y+r.height)).toBeGreaterThanOrEqual(7.9);
  if(width<=900)expect(c.y-(b.y+b.height)).toBeGreaterThanOrEqual(7.9);else expect(c.x).toBeGreaterThanOrEqual(b.x+b.width-1);
  if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.locator('.pos-grid>section').first().screenshot({path:test.info().outputPath('pos-expiry-spacing-'+width+'.png'),animations:'disabled'});
  await button.click();await expect(page.getByRole('dialog',{name:'Registrar producto solicitado'})).toBeVisible();
  expect(backend.commits()).toBe(0);
 });
}

test('Inventory ranked search matches reordered terms across fields and preserves filters',async({page})=>{
 const exact={...product,id:21,code:'PARA-500',name:'Paracetamol 500 mg',laboratory:'MK',physicalLocations:[{container:'Estante 03',level:'',compartment:''}]};
 const partial={...product,id:22,code:'X-PARA-500',name:'Paracetamol 500 mg frasco',laboratory:'MK'};
 const other={...product,id:23,code:'PARA-750',name:'Paracetamol 750 mg',laboratory:'MK'};
 const wrong={...product,id:24,code:'OTRO-500',name:'Ibuprofeno 500 mg',laboratory:'MK'};
 const backend=await setup(page,{fixture:{...empty,products:[partial,other,wrong,exact]}});backend.release();
 await openPos(page);await visualNavigate(page,'Inventario',null,'Inventario',false);
 const search=page.getByRole('textbox',{name:'Buscar en inventario',exact:true});
 const rows=page.locator('.inventory-products-table tbody tr');
 const counter=page.locator('.farmi-inventory-search-row .count');
 await page.keyboard.press('F2');await expect(search).toBeFocused();
 await search.fill('para-500');await expect(counter).toHaveText('2 productos');
 await expect(rows.first()).toContainText('PARA-500');
 await expect(rows.first()).not.toContainText('X-PARA-500');
 await search.fill('MK 500 paracetamol');await expect(counter).toHaveText('2 productos');
 await expect(rows).toHaveCount(2);await expect(rows.filter({hasText:'750 mg'})).toHaveCount(0);
 await page.getByRole('checkbox',{name:'Sin ubicación',exact:true}).check();
 await expect(counter).toHaveText('1 productos');await expect(rows.first()).toContainText('X-PARA-500');
 await page.getByRole('button',{name:'Restablecer filtros',exact:true}).click();
 await expect(search).toHaveValue('');await expect(counter).toHaveText('4 productos');
 await search.fill('paracetamol Estante 03');await expect(counter).toHaveText('1 productos');
 await expect(rows.first()).toContainText('PARA-500');
 await search.fill('paracetamol inexistente');await expect(counter).toHaveText('0 productos');
 await search.press('Escape');await expect(counter).toHaveText('4 productos');
 await selectInventoryPage(page,'Control de vencimientos');
 const expiry=page.getByRole('textbox',{name:'Buscar productos por vencimiento',exact:true});
 await expiry.fill('500 paracetamol mk');await expect(page.locator('.expiry-products-table tbody tr')).toHaveCount(2);
 await expiry.fill('para-500');await expect(page.locator('.expiry-products-table tbody tr').first()).toContainText('PARA-500');
 await expect(page.locator('.expiry-products-table tbody tr').first()).not.toContainText('X-PARA-500');
 expect(backend.commits()).toBe(0);
});

test('Inventory sections open independent workspaces and preserve filters, capacity and mobile navigation',async({page})=>{
 const backend=await setup(page);backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await expect(page.locator('.topbar')).toBeVisible();
 const parent=page.locator('.sidebar').getByRole('button',{name:'Inventario',exact:true});
 await expect(parent).toHaveAttribute('aria-expanded','false');
 await parent.focus();await page.keyboard.press('Enter');
 await expect(parent).toHaveAttribute('aria-expanded','true');
 const items=page.locator('#inventory-subnav');
 const count=page.getByLabel('Cantidad de módulos abiertos');
 const tab=label=>page.getByRole('button',{name:'Ir a pestaña '+label,exact:true});
 const sections=['Productos','Control de vencimientos','Historial de movimientos','Traslados','Configuración de catálogos','Impulso de ventas','Inventario físico',...(process.env.VITE_FARMI_INVENTORY_LOSSES==='true'?['Pérdidas y bajas']:[]),'Ubicaciones'];
 await expect(items.getByRole('button')).toHaveCount(sections.length);
 await items.getByRole('button',{name:'Productos',exact:true}).click();
 await expect(tab('Productos')).toHaveAttribute('aria-current','page');
 const productSearch=page.getByRole('textbox',{name:'Buscar en inventario',exact:true});
 await productSearch.fill('AUDIT-001');
 await items.getByRole('button',{name:'Control de vencimientos',exact:true}).click();
 await expect(tab('Control de vencimientos')).toHaveAttribute('aria-current','page');
 await expect(count).toHaveText('2/5');
 await page.getByRole('textbox',{name:'Buscar productos por vencimiento',exact:true}).fill('AUDIT');
 await tab('Productos').click();
 await expect(productSearch).toHaveValue('AUDIT-001');
 await tab('Control de vencimientos').click();
 await expect(page.getByRole('textbox',{name:'Buscar productos por vencimiento',exact:true})).toHaveValue('AUDIT');
 await items.getByRole('button',{name:'Control de vencimientos',exact:true}).click();
 await expect(count).toHaveText('2/5');
 for(const label of ['Historial de movimientos','Traslados','Configuración de catálogos']){
  await items.getByRole('button',{name:label,exact:true}).click();await expect(tab(label)).toHaveAttribute('aria-current','page');
 }
 await expect(count).toHaveText('5/5');
 await items.getByRole('button',{name:'Impulso de ventas',exact:true}).click();
 await expect(tab('Impulso de ventas')).toHaveCount(0);
 await expect(page.getByText(/Límite de 5 módulos abiertos/)).toBeVisible();
 await expect(tab('Configuración de catálogos')).toHaveAttribute('aria-current','page');
 await page.getByRole('button',{name:'Cerrar pestaña Traslados',exact:true}).click();
 await expect(count).toHaveText('4/5');await expect(tab('Configuración de catálogos')).toHaveAttribute('aria-current','page');
 await page.getByRole('button',{name:'Cerrar pestaña Configuración de catálogos',exact:true}).click();
 await expect(tab('Historial de movimientos')).toHaveAttribute('aria-current','page');
 // Inspect every authorized section within the existing user tab limit.
 for(const label of sections){
  await ensureSyntheticWorkspaceCapacity(page,inventoryWorkspaceTestKeys[label]);
  const option=items.getByRole('button',{name:label,exact:true});
  await option.click();
  await expect(page.locator('.topbar h1')).toHaveText(label==='Productos'?'Inventario':label);
  await expect(tab(label)).toHaveAttribute('aria-current','page');
  await expect(option).toHaveAttribute('aria-current','page');
  await expect(items.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(page.locator('.inventory-page .inventory-tabs-bar')).toHaveCount(0);
  const actions=page.locator('.inventory-page:visible');
  await expect(actions.getByRole('button',{name:'Nuevo producto',exact:true})).toHaveCount(label==='Productos'?1:0);
  await expect(actions.getByRole('button',{name:/^Imprimir etiquetas/})).toHaveCount(label==='Productos'?1:0);
 }
 await ensureSyntheticWorkspaceCapacity(page,'ventas');
 await page.locator('.sidebar').getByRole('button',{name:'POS Venta',exact:true}).click();
 await tab('Ubicaciones').click();
 await expect(page.locator('.topbar h1')).toHaveText('Ubicaciones');
 await parent.click();await expect(parent).toHaveAttribute('aria-expanded','false');
 await page.setViewportSize({width:390,height:844});
 await selectInventoryPage(page,'Productos');
 await expect(tab('Productos')).toHaveAttribute('aria-current','page');
 await expect(page.locator('.app')).not.toHaveClass(/mobile-menu-open/);
 await expect(page.getByRole('textbox',{name:'Buscar en inventario',exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('POS and standard invoice manually select registered catalog prices',async({page})=>{
 test.skip(process.env.VITE_FARMI_ADDITIONAL_PRICING!=='1','Requires enabled additional pricing');
 const special={...product,taxEnabled:true,taxRate:15,priceIncludesTax:false,additionalPrices:[{id:'special-manual',name:'Especial manual',price:25,marginPercent:60}]};
 const missing={...product,id:9,code:'NO-LEVEL',name:'Producto sin nivel',additionalPrices:[]};
 const fixture=structuredClone({...empty,settings:printSettings,products:[special,missing]});
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await openPos(page);
 const levels=page.getByRole('combobox',{name:'Precio de venta',exact:true});
 await expect(levels).toBeVisible();
 await expect(levels.locator('option')).toHaveText(['Minorista','Mayorista','Especial manual']);
 await expect(levels.locator('option').filter({hasText:'Especial manual'})).toBeEnabled();
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill(special.code);await search.press('Enter');
 await search.fill(missing.code);await search.press('Enter');
 await levels.selectOption('Especial manual');
 await expect(levels).toHaveValue('Precio de venta 1');
 await expect(page.getByRole('alert').filter({hasText:'no tiene precio válido'}).first()).toBeVisible();
 await page.getByRole('button',{name:'Quitar '+missing.name,exact:true}).click();
 await levels.selectOption('Especial manual');
 await expect(page.locator('.cart-row')).toContainText('25.00');
 await search.fill(missing.code);await search.press('Enter');
 await expect(page.getByRole('button',{name:'Quitar '+missing.name,exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Cobrar',exact:true}).click();
 await page.getByRole('spinbutton',{name:'Monto entregado por el cliente',exact:true}).fill('28.75');
 await page.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
 await expect.poll(()=>fixture.sales.length).toBe(1);
 expect(fixture.sales[0]).toMatchObject({priceList:'Especial manual',total:28.75,taxTotal:3.75});
 await expect(page.getByRole('heading',{name:'Factura lista'})).toBeVisible();
 await page.getByRole('button',{name:'Cerrar ventana de cobro',exact:true}).click();
 await expect(levels).toHaveValue('Precio de venta 1');
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 const editor=page.locator('.sales-document-page:visible');
 await editor.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(special.code);
 await editor.locator('.invoice-product-add:visible').click();
 await expect(editor.getByRole('combobox',{name:'Precio de venta',exact:true}).locator('option')).toHaveText(['Minorista','Mayorista','Especial manual']);
 await editor.getByRole('combobox',{name:'Precio de venta',exact:true}).selectOption({label:'Especial manual'});
 await expect(editor.getByRole('spinbutton',{name:'Precio de venta de '+special.name,exact:true})).toHaveValue('25');
 await editor.getByRole('button',{name:'Imprimir factura',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Cobro y emisión de factura'});
 await dialog.getByRole('combobox',{name:/Forma de pago/}).selectOption('Efectivo');
 await dialog.getByRole('spinbutton',{name:'Monto recibido',exact:true}).fill('28.75');
 await dialog.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
 await expect.poll(()=>fixture.sales.length).toBe(2);
 expect(fixture.sales.find(s=>s.type==='factura_estandar')).toMatchObject({priceList:'Especial manual',total:28.75,taxTotal:3.75});
 await expect(editor.getByRole('combobox',{name:'Precio de venta',exact:true})).toHaveValue('Precio de venta 1');
});

test('Compras y proveedores comparten los mismos términos de pago y separan la forma de pago',async({page})=>{
 const vendor={id:11,name:'Proveedor de prueba 45',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Crédito a 45 días',notes:'',active:true};
 const fixture=structuredClone({...empty,suppliers:[vendor,{...vendor,id:12,name:'Proveedor transferencia',paymentTerms:'Contado - Transferencia'}]});
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Registros de proveedores','Proveedores',false);
 await page.getByRole('button',{name:'Nuevo proveedor',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Nuevo proveedor',exact:true});
 const termsList=['Contado',...([7,15,30,45,60].map(d=>'Crédito a '+d+' días'))];
 const options=async field=>{await expect(field).toBeVisible();return field.locator('option').allTextContents();};
 expect(await options(modal.getByLabel('Condiciones de pago',{exact:true}))).toEqual(termsList);
 await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const terms=page.getByLabel('Términos de pago',{exact:true});
 expect(await options(terms)).toEqual(termsList);
 await page.locator('#purchases-panel').getByRole('button',{name:'Nuevo proveedor',exact:true}).click();
 const quick=page.getByRole('dialog',{name:'Crear proveedor',exact:true});
 expect(await options(quick.getByRole('combobox',{name:'Condiciones de pago',exact:true}))).toEqual(termsList);
 await quick.getByRole('button',{name:'Cancelar',exact:true}).click();
 const supplier=page.getByRole('combobox',{name:'Buscar proveedor',exact:true});
 await supplier.fill(vendor.name);await supplier.press('Enter');
 await expect(terms).toHaveValue('Crédito a 45 días');
 await page.getByLabel('Fecha de factura',{exact:true}).fill('2026-12-29');
 await expect(page.getByLabel('Fecha de crédito',{exact:true})).toHaveValue('2027-02-12');
 await supplier.fill('Proveedor transferencia');await supplier.press('Enter');
 await expect(terms).toHaveValue('Contado');
 await expect(page.getByLabel('Forma de pago',{exact:true})).toHaveValue('Transferencia');
 await expect(page.getByLabel('Fecha de crédito',{exact:true})).toHaveCount(0);
 await page.getByLabel('Forma de pago',{exact:true}).selectOption('Efectivo');
 await expect(terms).toHaveValue('Contado');
 await page.getByLabel('Forma de pago',{exact:true}).selectOption('Transferencia');
 await page.getByPlaceholder('N.º de factura',{exact:true}).fill('TERMS-TRANSFER-1');
 await page.getByPlaceholder('Buscar producto para agregar...').fill(product.code);
 await page.getByRole('button',{name:'Agregar '+product.name+' a la compra',exact:true}).click();
 await page.getByRole('button',{name:'Recibir compra',exact:true}).click();
 await expect.poll(()=>fixture.purchases.length).toBe(1);
 expect(fixture.purchases[0]).toMatchObject({paymentMethod:'Transferencia',paymentTerms:'Contado - Transferencia'});
 expect(fixture.payables).toHaveLength(0);
});

test('Compra con ISV incluido desglosa el impuesto sin duplicarlo ni inflar costo o CxP',async({page})=>{
 const taxable={...product,cost:100,retail:200,wholesale:150,taxEnabled:true,taxRate:15};
 const exempt={...product,id:2,code:'AUDIT-EXENTO',name:'Producto exento',cost:20,retail:40,wholesale:30,taxEnabled:false,taxRate:0};
 const vendor={id:11,name:'Proveedor ISV',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Crédito a 15 días',notes:'',active:true};
 const fixture=structuredClone({...empty,products:[taxable,exempt],suppliers:[vendor],fefoProductIds:[],inventoryLots:[],purchaseCostHistory:[]});
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const toggle=page.getByRole('switch',{name:'Precios con ISV incluido',exact:true});
 await expect(page.getByText('Impuesto de compra',{exact:true})).toHaveCount(0);
 await expect(toggle).not.toBeChecked();
 await toggle.focus();await page.keyboard.press('Space');await expect(toggle).toBeChecked();
 const supplier=page.getByRole('combobox',{name:'Buscar proveedor',exact:true});
 await supplier.fill(vendor.name);await supplier.press('Enter');
 const search=page.getByPlaceholder('Buscar producto para agregar...');
 await search.fill(taxable.code);await page.getByRole('button',{name:'Agregar '+taxable.name+' a la compra',exact:true}).click();
 await expect(page.getByLabel('Costo unitario de '+taxable.name,{exact:true})).toHaveValue('115');
 await search.fill(exempt.code);await page.getByRole('button',{name:'Agregar '+exempt.name+' a la compra',exact:true}).click();
 const summary=page.locator('.purchase-invoice-summary').locator('..');
 const grand=summary.locator('.grand strong');
 await expect(grand).toContainText(/135[.,]00/);
 await toggle.click();await expect(grand).toContainText(/152[.,]25/);
 await toggle.click();await expect(grand).toContainText(/135[.,]00/);
 await expect(summary.locator('.summary-line').filter({hasText:/^ISV/})).toContainText(/15[.,]00/);
 await page.getByPlaceholder('N.º de factura',{exact:true}).fill('ISV-INCLUIDO-1');
 await page.getByRole('button',{name:'Recibir compra',exact:true}).click();
 await expect.poll(()=>fixture.purchases.length).toBe(1);
 expect(fixture.purchases[0].total).toBe(135);
 expect(fixture.payables[0].total).toBe(135);
 expect(fixture.products.find(p=>p.id===1).cost).toBe(100);
 expect(fixture.purchaseCostHistory.find(p=>p.productId===1).unitCost).toBeCloseTo(100,8);
 await expect(toggle).not.toBeChecked();
 await page.setViewportSize({width:390,height:844});
 await toggle.scrollIntoViewIfNeeded();
 const bounds=await toggle.locator('..').boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(391);
 await toggle.click();await expect(toggle).toBeChecked();
 await toggle.click();await expect(toggle).not.toBeChecked();
});

test('Badges A: cápsula sólida de alto contraste en acciones y accesos de Farmi',async({page})=>{
 test.setTimeout(90000);
 const date=days=>{const d=new Date();d.setDate(d.getDate()+days);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
 const active={...product,expiry:date(15)};
 const archived=Array.from({length:108},(_,i)=>({...product,id:100+i,code:'BADGE-'+i,name:'Archivado '+i,archivedAt:'2026-12-01T00:00:00Z'}));
 const order={id:41,number:'PED-BADGE-41',customer:'Cliente ficticio',date:date(0),updatedAt:date(0),status:'Pendiente',total:20,items:[{...product,price:20,qty:1}]};
 const quote={id:44,number:'COT-BADGE-44',client:'Cliente ficticio',date:date(0),valid:date(30),discount:0,notes:'',lines:[{id:product.id,code:product.code,name:product.name,qty:1,price:20}]};
 const history=Array.from({length:12},(_,i)=>({id:i+1,purchaseId:i+1,productId:1,productCode:product.code,productName:product.name,supplier:'Proveedor ficticio',unitCost:10,quantity:1,date:new Date().toISOString()}));
 const backend=await setup(page,{fixture:{...empty,products:[active,...archived],orders:[order],quotes:[quote],purchaseCostHistory:history}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const check=async(button,number,solid=false)=>{
  const badge=button.locator('.farmi-button-count');
  await expect(badge).toBeVisible();if(number!=null)await expect(badge).toHaveText(String(number));
  const style=await badge.evaluate(el=>{
   const s=getComputedStyle(el), r=el.getBoundingClientRect(), parent=el.closest('button,summary'), p=parent.getBoundingClientRect(), bs=getComputedStyle(parent);
   const rgb=v=>v.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number);
   const lum=v=>rgb(v).map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;}).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
   const l1=lum(s.color),l2=lum(s.backgroundColor);
   return {radius:parseFloat(s.borderTopLeftRadius),height:r.height,width:r.width,contrast:(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05),bg:s.backgroundColor,ink:s.color,parentBg:bs.backgroundColor,left:r.left,right:r.right,pLeft:p.left,pRight:p.right,scroll:el.scrollWidth,client:el.clientWidth};
  });
  expect(style.radius).toBeGreaterThanOrEqual(100);expect(style.height).toBeGreaterThanOrEqual(20);expect(style.height).toBeLessThanOrEqual(26);expect(style.contrast).toBeGreaterThanOrEqual(4.5);expect(style.scroll).toBeLessThanOrEqual(style.client+1);
  if(solid){expect(style.bg).toBe('rgb(255, 255, 255)');expect(style.ink).toBe(style.parentBg);}
  if(!await button.evaluate(el=>el.classList.contains('farmi-notifications-trigger'))){expect(style.left).toBeGreaterThanOrEqual(style.pLeft-1);expect(style.right).toBeLessThanOrEqual(style.pRight+1);}
 };
 const bell=page.locator('.farmi-notifications-trigger');await check(bell,null);
 await selectInventoryPage(page,'Productos');const archive=page.locator('.inventory-archived-trigger:visible');await check(archive,108,true);
 await archive.hover();await check(archive,108,true);await page.mouse.move(1,1);
 await archive.click();await expect(page.getByRole('dialog',{name:'Productos eliminados'})).toBeVisible();await page.getByRole('dialog',{name:'Productos eliminados'}).getByRole('button',{name:'Cerrar productos eliminados',exact:true}).click();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByPlaceholder('Buscar producto para agregar...').fill(active.code);await page.getByRole('button',{name:'Agregar '+active.name+' a la compra',exact:true}).click();
 await check(page.locator('.cost-comparison-button:visible'),1,true);await check(page.locator('.purchase-history-button:visible'),12,true);
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 const pending=page.getByRole('button',{name:/Pedidos pendientes/});await check(pending,1);
 await pending.click();await expect(page.getByRole('dialog',{name:'Pedidos pendientes',exact:true})).toBeVisible();await page.getByRole('button',{name:'Cerrar pedidos pendientes',exact:true}).click();
 await page.locator('.topbar').getByRole('switch').click();await expect(page.locator('.app')).toHaveAttribute('data-theme','dark');
 await page.setViewportSize({width:390,height:844});await check(pending,1);await check(bell,null);
 await visualNavigate(page,'Facturación','Cotizaciones','Cotizaciones',true);
 await check(page.getByRole('button',{name:/Ver cotizaciones/}),1);
 await visualNavigate(page,'POS Venta',null,'POS Venta',true);
 await check(page.getByRole('button',{name:/^Por vencer/}),1);
 await selectInventoryPage(page,'Productos');await check(archive,108,true);
 await visualNavigate(page,'Asistentes IA','Asistente administrativo','Asistentes IA',true);
 await check(page.getByRole('button',{name:/Centro de alertas/}),null);
 expect(backend.commits()).toBe(0);
});

test('Accesos rápidos E1: verde sólido compacto en compras, documentos y finanzas',async({page})=>{
 test.setTimeout(90000);
 const request={id:201,name:'Producto ficticio solicitado',presentation:'Caja',quantity:1,notes:'',requestedAt:'2026-12-09T12:00:00Z',status:'Pendiente'};
 const fixture={...empty,products:[{...product}],missingProductRequests:[request,{...request,id:202,status:'Comprado'}]};
 const backend=await setup(page,{fixture});backend.release();await openPos(page);
 const verify=async(count)=>{
  const buttons=page.locator('.standard-invoice-shortcuts:visible > button.orders-pending-shortcut');
  await expect(buttons).toHaveCount(count);
  const values=await buttons.evaluateAll(els=>els.map(el=>{
   const s=getComputedStyle(el),bounds=el.getBoundingClientRect(),icon=el.querySelector('.orders-pending-shortcut-icon'),label=el.querySelector('strong'),description=el.querySelector('small'),badge=el.querySelector('.farmi-button-count');
   return {bg:s.backgroundColor,ink:getComputedStyle(label).color,icon:getComputedStyle(icon).color,iconBg:getComputedStyle(icon).backgroundColor,height:bounds.height,width:bounds.width,left:bounds.left,right:bounds.right,desc:getComputedStyle(description).clipPath,title:el.title,badge:badge?getComputedStyle(badge).backgroundColor:null};
  }));
  for(const v of values){
   expect(v.bg).toBe('rgb(12, 81, 68)');expect(v.ink).toBe('rgb(255, 255, 255)');expect(v.icon).toBe('rgb(255, 255, 255)');expect(v.iconBg).toBe('rgba(0, 0, 0, 0)');expect(v.height).toBeGreaterThanOrEqual(40);expect(v.height).toBeLessThanOrEqual(49);expect(v.desc).toBe('inset(50%)');expect(v.title.length).toBeGreaterThan(0);expect(v.left).toBeGreaterThanOrEqual(0);expect(v.right).toBeLessThanOrEqual((page.viewportSize()?.width??1440)+1);if(v.badge)expect(v.badge).toBe('rgb(255, 255, 255)');
  }
  expect(Math.max(...values.map(v=>v.height))-Math.min(...values.map(v=>v.height))).toBeLessThanOrEqual(1);
 };
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await verify(4);
 const requested=page.getByRole('button',{name:'Productos solicitados',exact:true});
 await expect(requested.locator('.farmi-button-count')).toHaveText('1');
 await expect(requested).toHaveAttribute('title','1 pendientes · 2 registros');
 await requested.focus();await page.keyboard.press('Enter');await expect(page.getByRole('dialog',{name:'Productos solicitados',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Cerrar productos solicitados',exact:true}).click();
 await page.locator('.topbar').getByRole('switch').click();await expect(page.locator('.app')).toHaveAttribute('data-theme','dark');await verify(4);
 await page.setViewportSize({width:390,height:844});await verify(4);
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',true);await verify(2);
 await visualNavigate(page,'Facturación','Cotizaciones','Cotizaciones',true);await verify(2);
 expect(backend.commits()).toBe(0);
});

test('Inventory search results keep both pagers usable and retain the selected page when returning to the tab',async({page})=>{
 const products=Array.from({length:83},(_,i)=>({...product,id:i+100,code:'PAGE-'+String(i+1).padStart(3,'0'),name:i<58?'Amoxicilina lote '+String(i+1).padStart(3,'0'):'Otro producto '+String(i+1).padStart(3,'0')}));
 const backend=await setup(page,{fixture:{...empty,products}});backend.release();
 await page.setViewportSize({width:1440,height:900});await openPos(page);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 const card=page.locator('.inventory-products-card:visible'), search=page.getByRole('textbox',{name:'Buscar en inventario',exact:true});
 const top=card.getByRole('navigation',{name:'Paginación superior',exact:true}),bottom=card.getByRole('navigation',{name:'Paginación inferior',exact:true});
 const rows=card.locator('tbody tr'), widths=()=>card.locator('thead th').evaluateAll(cells=>cells.map(c=>c.getBoundingClientRect().width));
 await search.fill('amoxicilina');await expect(top).toContainText('Mostrando 1–25 de 58');await expect(rows.first()).toContainText('PAGE-001');
 const initial=await widths();
 await top.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(bottom).toContainText('Mostrando 26–50 de 58');await expect(rows.first()).toContainText('PAGE-026');
 await bottom.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(top).toContainText('Mostrando 51–58 de 58');await expect(rows).toHaveCount(8);await expect(rows.first()).toContainText('PAGE-051');
 expect((await widths()).every((w,i)=>Math.abs(w-initial[i])<=1)).toBe(true);
 await page.getByRole('button',{name:'Control de vencimientos',exact:true}).click();
 await page.getByRole('button',{name:'Ir a pestaña Productos',exact:true}).click();
 await expect(search).toHaveValue('amoxicilina');await expect(top).toContainText('Mostrando 51–58 de 58');
 await bottom.getByRole('button',{name:'Anterior',exact:true}).click();await expect(top).toContainText('Mostrando 26–50 de 58');
 await search.fill('otro producto');await expect(top).toContainText('Mostrando 1–25 de 25');await expect(top.getByRole('button',{name:'Siguiente',exact:true})).toBeDisabled();
 await search.fill('amoxicilina');await expect(top.getByRole('button',{name:'Siguiente',exact:true})).toBeEnabled();
 await page.setViewportSize({width:390,height:844});await top.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(bottom).toContainText('Mostrando 26–50 de 58');
 await search.fill('SIN-RESULTADOS');await expect(top).toContainText('Mostrando 0–0 de 0');await expect(top.getByRole('button',{name:'Siguiente',exact:true})).toBeDisabled();
 await search.press('Escape');await expect(search).toHaveValue('');await expect(top).toContainText('Mostrando 1–25 de 83');await expect(top.getByRole('button',{name:'Siguiente',exact:true})).toBeEnabled();
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Ir a pestaña Control de vencimientos',exact:true}).click();
 const expirySearch=page.getByRole('textbox',{name:'Buscar productos por vencimiento',exact:true});
 const expTop=page.getByRole('navigation',{name:'Paginación superior',exact:true});
 await expirySearch.fill('amoxicilina');await expect(expTop).toContainText('Mostrando 1–25 de 58');
 await expTop.getByRole('button',{name:'Siguiente',exact:true}).click();await expect(expTop).toContainText('Mostrando 26–50 de 58');
 await page.getByRole('button',{name:'Ir a pestaña Productos',exact:true}).click();
 await page.getByRole('button',{name:'Ir a pestaña Control de vencimientos',exact:true}).click();
 await expect(expirySearch).toHaveValue('amoxicilina');await expect(expTop).toContainText('Mostrando 26–50 de 58');
 expect(backend.commits()).toBe(0);
});

test('Farmi field insets: product editor and representative forms keep readable control margins',async({page},testInfo)=>{
 test.setTimeout(180000);
 const fixture={...structuredClone(visualFixture),products:structuredClone([product,...visualFixture.products.filter(p=>p.id!==product.id)]),suppliers:[{id:71,name:'Proveedor ficticio',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true}]};
 const backend=await setup(page,{fixture});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 const issues=[];let checked=0;
 const audit=async(context,scope='.app')=>{
  const rows=await page.locator(scope).evaluate(el=>{
   const visible=e=>e.getClientRects().length>0&&!e.closest('[hidden],[inert],[data-workspace-inactive=true]')&&getComputedStyle(e).visibility!=='hidden';
   return [...el.querySelectorAll('input[data-farmi-control=field],textarea[data-farmi-control=field],select[data-farmi-control=field]:not([multiple]):not([size]),select[data-farmi-control=field][size="1"]:not([multiple])')].filter(e=>visible(e)&&!e.closest('td,th,.designer-canvas,.farmi-operational-search,.pos-search,.search-pos,.invoice-search-control,.receivables-search-control,.farmi-nav-search,.farmi-column-filter-popup,.orders-tab-title-input')).map(e=>{
    const s=getComputedStyle(e),label=e.labels?.[0];return {kind:e.tagName,label:(e.getAttribute('aria-label')||label?.childNodes[0]?.textContent||e.id||e.className||e.options?.[0]?.text||e.placeholder||'control').trim().slice(0,90),left:parseFloat(s.paddingLeft),right:parseFloat(s.paddingRight),width:e.getBoundingClientRect().width};
   });
  });
  checked+=rows.length;for(const x of rows)if(x.left<8||(x.kind==='SELECT'&&x.right<24))issues.push({context,...x});
 };
 const productEditor=async(label)=>{
  const modal=page.getByRole('dialog',{name:label,exact:true});
  await expect(modal).toBeVisible();
  await audit(label,'.product-edit-modal:visible');
  const spacing=await modal.locator('.product-type-field').evaluate(label=>{
   const select=label.querySelector('select'),next=label.closest('.barcode-field').nextElementSibling?.querySelector('.product-name-image-row label');
   const text=[...next.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim());const range=document.createRange();range.selectNodeContents(text);const rect=range.getBoundingClientRect();
   const r=select.getBoundingClientRect(),previousRow=label.closest('.barcode-field').getBoundingClientRect();return {left:parseFloat(getComputedStyle(select).paddingLeft),right:parseFloat(getComputedStyle(select).paddingRight),vertical:rect.top-Math.max(r.bottom,previousRow.bottom)};
  });
  console.log('FIELD_EDITOR_MARGIN',label,spacing);
  expect.soft(spacing.left,label+' inset').toBeGreaterThanOrEqual(8);
  expect.soft(spacing.vertical,label+' gap').toBeGreaterThanOrEqual(12);
  await modal.getByRole('button',{name:'Cerrar',exact:true}).click();
 };
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();await productEditor('Nuevo producto');
 const edit=page.locator('.inventory-products-table tbody tr').first().locator('button').filter({has:page.locator('svg.lucide-pencil')});
 if(await edit.count()){await edit.click();await productEditor('Editar producto');}
 else{await page.locator('.inventory-products-table tbody tr').first().dblclick();await productEditor('Editar producto');}
 for(const route of [['POS Venta',null,'POS Venta'],['Facturación','Facturación estándar','Facturación estándar'],['Facturación','Pedidos','Pedidos guardados'],['Facturación','Cotizaciones','Cotizaciones'],['Compras','Nueva compra','Nueva compra'],['Compras','Registros de proveedores','Proveedores'],['Clientes','Registros de clientes','Clientes'],['Finanzas','Gastos','Gastos'],['Configuración',null,'Configuración'],['Reportes e impresión',null,'Reportes e impresión']]){
  await visualNavigate(page,...route,false);await audit(route[2]);
 }
 for(const [route,open,selector,close] of [
  [['Clientes','Registros de clientes','Clientes'],'Nuevo cliente','.customer-form-modal','Cancelar'],
  [['Compras','Registros de proveedores','Proveedores'],'Nuevo proveedor','[aria-labelledby=supplier-modal-title]','Cerrar']
 ]){
  await visualNavigate(page,...route,false);await page.getByRole('button',{name:open,exact:true}).click();const dialog=page.locator(selector+':visible');await expect(dialog).toBeVisible();await audit(open,selector+':visible');await dialog.getByRole('button',{name:close,exact:true}).click();
 }
 await page.setViewportSize({width:390,height:844});
 if(await page.locator('html').getAttribute('data-theme')!=='dark')await page.locator('.topbar').getByRole('switch').click();
 await visualNavigate(page,'Inventario',null,'Inventario',true);await page.getByRole('button',{name:'Nuevo producto',exact:true}).click();await productEditor('Nuevo producto');
 for(const route of [['Facturación','Facturación estándar','Facturación estándar'],['Compras','Nueva compra','Nueva compra'],['Reportes e impresión',null,'Reportes e impresión']]){
  await visualNavigate(page,...route,true);await audit(route[2]+' móvil');
 }
 console.log('FIELD_INSET_AUDIT',JSON.stringify({checked,issues}));
 expect(checked).toBeGreaterThan(15);
 expect(issues).toEqual([]);
 expect(backend.commits()).toBe(0);
});

test('Farmi prevents accidental static text selection and uses solid shared pharmaceutical actions',async({page})=>{
 const p={...product,id:1,code:'FARMI-SELECT-001',name:'Producto ficticio de auditoría'};
 const backend=await setup(page,{fixture:{...empty,products:[p]}});backend.release();
 await page.setViewportSize({width:1440,height:900});await openPos(page);
 await visualNavigate(page,'Inventario',null,'Inventario',false);
 await page.locator('.inventory-products-table tbody tr').first().click();
 const detail=page.getByRole('dialog',{name:'Detalle del producto',exact:true});await expect(detail).toBeVisible();
 const code=detail.locator('.inventory-detail-code');
 await code.dblclick();expect.soft(await page.evaluate(()=>window.getSelection()?.toString()??''),'accidental barcode selection').toBe('');
 await expect.soft(code).toHaveCSS('user-select','none');
 const action=detail.getByRole('button',{name:'Asistente farmacológico',exact:true});
 await expect.soft(action).toHaveAttribute('data-farmi-action','confirm');
 await expect.soft(action).toHaveCSS('background-color','rgb(12, 81, 68)');
 await expect.soft(action).toHaveCSS('color','rgb(255, 255, 255)');
 await page.evaluate(()=>{window.__pharmaOpened='';window.open=(url)=>{window.__pharmaOpened=String(url);return null;};});
 await action.focus();await page.keyboard.press('Enter');expect(await page.evaluate(()=>window.__pharmaOpened)).toContain('https://www.google.com/search?q=');
 await detail.getByRole('button',{name:'Editar '+p.name,exact:true}).click();const modal=page.getByRole('dialog',{name:'Editar producto',exact:true});await expect(modal).toBeVisible();
 const field=modal.getByLabel('Nombre del producto',{exact:true});await field.focus();await field.press('ControlOrMeta+A');
 expect(await field.evaluate(e=>e.selectionEnd-e.selectionStart)).toBe(p.name.length);
 await expect.soft(field).toHaveCSS('user-select','text');
 const consultation=modal.getByRole('button',{name:'Consultar información',exact:true});
 await expect.soft(consultation).toHaveAttribute('data-farmi-action','confirm');
 await expect.soft(consultation).toHaveCSS('background-color','rgb(12, 81, 68)');
 await modal.getByRole('button',{name:'Cerrar',exact:true}).click();
 await page.locator('.topbar').getByRole('switch').click();
 await page.setViewportSize({width:390,height:844});
 await page.locator('.inventory-products-table tbody tr').first().locator('.product-cell').click();
 await expect(detail).toBeVisible();await expect.soft(action).toHaveCSS('background-color','rgb(12, 81, 68)');
 await expect.soft(detail.locator('.inventory-detail-code')).toHaveCSS('user-select','none');
 expect(backend.commits()).toBe(0);
});

test('Nueva compra estilo factura A mantiene cabecera y totales compactos y acciones antes de observaciones',async({page},testInfo)=>{
 test.setTimeout(90000);
 const vendor={id:8,name:'Proveedor diseño',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const backend=await setup(page,{fixture:{...structuredClone(empty),products:[structuredClone(product)],suppliers:[vendor]}});backend.release();
 await page.setViewportSize({width:1440,height:900});await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const supplier=page.getByRole('combobox',{name:'Buscar proveedor',exact:true});
 const invoice=page.getByPlaceholder('N.º de factura',{exact:true});
 const tax=page.getByRole('switch',{name:'Precios con ISV incluido',exact:true});
 const search=page.getByPlaceholder('Buscar producto para agregar...');
 const notes=page.getByPlaceholder('Observaciones opcionales...');
 const detail=page.locator('#purchase-detail');
 await expect(detail.locator('#purchase-reception')).toHaveCount(1);
 await supplier.fill(vendor.name);await supplier.press('Enter');await invoice.fill('BORRADOR-UI-01');
 await search.fill(product.code);await page.getByRole('button',{name:'Agregar '+product.name+' a la compra',exact:true}).click();
 await page.getByLabel('Número de lote de '+product.name,{exact:true}).fill('LOTE-VISUAL');
 await page.getByLabel('Fecha de vencimiento de '+product.name,{exact:true}).fill('2099-12-31');
 await notes.fill('Borrador de prueba');
 const cancel=detail.getByRole('button',{name:'Cancelar',exact:true}),receive=detail.getByRole('button',{name:'Recibir compra',exact:true});
 const widths=await Promise.all([supplier.boundingBox(),invoice.boundingBox(),tax.boundingBox(),search.boundingBox()]);
 expect(widths[0].width).toBeGreaterThan(widths[1].width*2);
 expect(widths[0].y).toBeGreaterThan(widths[1].y);
 expect(widths[2].y).toBeGreaterThan(widths[1].y);expect(widths[2].y).toBeLessThan(widths[3].y);
 for(const width of [1440,1024,390,320]){
  await page.setViewportSize({width,height:900});
  const [summary,c,r,n]=await Promise.all([detail.locator('#purchase-reception .grand').boundingBox(),cancel.boundingBox(),receive.boundingBox(),notes.boundingBox()]);
  expect(c.y).toBeGreaterThanOrEqual(summary.y+summary.height-1);expect(r.y+r.height).toBeLessThan(n.y);
  expect(c.x).toBeGreaterThanOrEqual(0);expect(r.x+r.width).toBeLessThanOrEqual(width+1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  if([1440,390].includes(width))await page.locator('#purchase-order').screenshot({path:testInfo.outputPath('nueva-compra-A-'+width+'.png')});
 }
 page.once('dialog',dialog=>dialog.dismiss());await cancel.click();
 await expect(invoice).toHaveValue('BORRADOR-UI-01');await expect(notes).toHaveValue('Borrador de prueba');
 page.once('dialog',dialog=>dialog.accept());await cancel.click();
 await expect(invoice).toHaveValue('');await expect(supplier).toHaveValue('');await expect(notes).toHaveValue('');
 await expect(detail.getByText('Aún no hay productos',{exact:true})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('Nuevo proveedor utiliza el mismo botón de icono que Registrar nuevo cliente',async({page},testInfo)=>{
 test.setTimeout(90000);
 const backend=await setup(page,{fixture:structuredClone(empty)});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const appearance=locator=>locator.evaluate(el=>{
  const r=el.getBoundingClientRect(),s=getComputedStyle(el),svg=el.querySelector('svg')?.getBoundingClientRect();
  return {width:r.width,height:r.height,background:s.backgroundColor,color:s.color,border:s.borderColor,radius:s.borderRadius,iconWidth:svg?.width,iconHeight:svg?.height,text:el.textContent.trim()};
 });
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',width===390);
  const customer=page.getByRole('button',{name:'Registrar nuevo cliente',exact:true});
  await expect(customer).toBeVisible();const reference=await appearance(customer);
  await visualNavigate(page,'Compras','Nueva compra','Nueva compra',width===390);
  const supplier=page.locator('#purchases-panel').getByRole('button',{name:'Nuevo proveedor',exact:true});
  await expect(supplier).toBeVisible();expect(await appearance(supplier)).toEqual(reference);
  const field=page.getByRole('combobox',{name:'Buscar proveedor',exact:true});
  const [b,f]=await Promise.all([supplier.boundingBox(),field.boundingBox()]);
  expect(b.x).toBeGreaterThan(f.x+f.width);expect(b.x+b.width).toBeLessThanOrEqual(width);
  await supplier.screenshot({path:testInfo.outputPath('nuevo-proveedor-'+width+'.png')});
 }
 const invoice=page.getByPlaceholder('N.º de factura',{exact:true});await invoice.fill('BORRADOR-ICONO');
 await page.locator('#purchases-panel').getByRole('button',{name:'Nuevo proveedor',exact:true}).click();
 const dialog=page.locator('.purchase-new-supplier-modal');await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'Cerrar',exact:true}).click();
 await expect(invoice).toHaveValue('BORRADOR-ICONO');expect(backend.commits()).toBe(0);
});

test('Comparación de precios usa verde sólido de Farmi con contador y abre el diálogo',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:{...structuredClone(empty),products:[structuredClone(product)]}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByPlaceholder('Buscar producto para agregar...').fill(product.code);
 await page.getByRole('button',{name:'Agregar '+product.name+' a la compra',exact:true}).click();
 const comparison=page.locator('.cost-comparison-button:visible'),badge=comparison.locator('.farmi-button-count');
 const verify=async()=>{
  await expect(comparison).toBeVisible();await expect(comparison).toHaveAttribute('data-farmi-action','confirm');
  await expect(comparison).toHaveCSS('background-color','rgb(12, 81, 68)');await expect(comparison).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(badge).toHaveText('1');await expect(badge).toHaveCSS('background-color','rgb(255, 255, 255)');await expect(badge).toHaveCSS('color','rgb(12, 81, 68)');
 };
 await verify();await comparison.screenshot({path:testInfo.outputPath('comparacion-claro.png')});
 await comparison.click();const modal=page.getByRole('dialog',{name:'Comparación de precios',exact:true});await expect(modal).toBeVisible();
 await expect(modal.getByText(product.name,{exact:true})).toBeVisible();await modal.getByRole('button',{name:'Cerrar',exact:true}).click();
 await page.locator('.topbar').getByRole('switch').click();await expect(page.locator('.app')).toHaveAttribute('data-theme','dark');
 await page.setViewportSize({width:390,height:844});await verify();await comparison.screenshot({path:testInfo.outputPath('comparacion-oscuro.png')});
 expect(backend.commits()).toBe(0);
});

test('Nota de crédito interna desde historial estándar: ISV original, inventario y saldo en una sola operación',async({page},testInfo)=>{
 test.setTimeout(90000);
 const date=new Date().toISOString();
 const sale={id:501,date,type:'factura_estandar',invoiceNumber:'NC-AUDIT-501',customer:'Cliente prueba',payment:'Crédito',total:230,taxTotal:30,cost:80,profit:120,items:[{productId:product.id,productName:product.name,category:product.category,laboratory:product.laboratory,qty:2,unitPrice:100,unitCost:40,revenue:200,cost:80,profit:120,taxPercent:15,taxAmount:30,lineTotal:230}]};
 const fixture={...structuredClone(empty),sales:[sale],receivables:[{id:801,saleId:501,customer:sale.customer,date,dueDate:'2099-12-31',total:230,paid:50}],saleAdjustments:[],cashMovements:[],paymentTransactions:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',false);
 await page.getByRole('button',{name:/^Historial de documentos/}).click();
 const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
 await history.locator('tbody tr').filter({hasText:sale.invoiceNumber}).getByRole('button',{name:'Ver detalle',exact:true}).click();
 await history.getByRole('button',{name:'Nota de crédito interna',exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Nota de crédito interna',exact:true});
 await expect(modal).toBeVisible();await expect(modal).toContainText('Documento interno, no fiscal.');
 const qty=modal.getByRole('spinbutton',{name:'Cantidad a devolver de '+product.name,exact:true});
 await qty.fill('1');await modal.getByRole('checkbox',{name:'Reingresar '+product.name+' al inventario',exact:true}).check();
 await modal.getByPlaceholder('Motivo obligatorio').fill('Devolución parcial ficticia');
 const summary=modal.getByRole('group',{name:'Resumen de nota'});
 await expect(summary).toContainText(/115[.,]00/);await expect(summary).toContainText(/15[.,]00/);
 await page.screenshot({path:testInfo.outputPath('nota-credito-antes.png'),animations:'disabled',timeout:30000});
 await modal.getByRole('button',{name:'Registrar nota de crédito interna',exact:true}).click();
 await expect.poll(()=>fixture.saleAdjustments.length).toBe(1);
 await expect(modal.getByRole('button',{name:'Imprimir nota interna',exact:true})).toBeEnabled();
 expect(fixture.saleAdjustments[0]).toMatchObject({saleId:501,netAmount:100,taxAmount:15,amount:115,debtReduction:115,cashRefund:0,refundPending:0});
 expect(fixture.receivables[0].total).toBe(115);expect(fixture.receivables[0].paid).toBe(50);
 expect(fixture.products[0].stock).toBe(6);expect(fixture.inventoryMovements.length).toBe(1);expect(fixture.paymentTransactions.length).toBe(0);expect(fixture.cashMovements.length).toBe(0);
 await expect(qty).toHaveAttribute('max','1');await qty.fill('2');await expect(modal.getByRole('button',{name:'Registrar nota de crédito interna',exact:true})).toBeDisabled();
 await modal.getByRole('button',{name:'Imprimir nota interna',exact:true}).click();
 const paper=page.locator('iframe[data-farmi-document-print]').last().contentFrame();
 await expect(paper.locator('body')).toContainText('Documento interno, no fiscal');
 await expect(paper.locator('body')).toContainText(sale.invoiceNumber);await expect(paper.locator('body')).toContainText('115.00');
 expect(backend.commits()).toBe(1);
 await modal.getByRole('button',{name:'Cerrar',exact:true}).click();
 await history.getByRole('button',{name:'Nota de crédito interna',exact:true}).click();await expect(modal.getByRole('button',{name:'Imprimir nota interna',exact:true})).toBeEnabled();
 await page.setViewportSize({width:390,height:844});const bounds=await modal.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(391);const footer=await modal.locator('footer').boundingBox();expect(footer.y+footer.height).toBeLessThanOrEqual(bounds.y+bounds.height+1);expect(footer.y+footer.height).toBeLessThanOrEqual(844);
 await page.screenshot({path:testInfo.outputPath('nota-credito-movil.png'),animations:'disabled',timeout:30000});expect(backend.commits()).toBe(1);
});

test('Nota de crédito interna desde POS: efectivo exige confirmación y un intento rechazado no se duplica',async({page})=>{
 test.setTimeout(90000);
 const date=new Date().toISOString(),sale={id:502,date,type:'minorista',invoiceNumber:'NC-AUDIT-502',customer:'Cliente prueba',payment:'Efectivo',total:115,taxTotal:15,cost:40,profit:60,items:[{productId:product.id,productName:product.name,category:product.category,laboratory:product.laboratory,qty:1,unitPrice:100,unitCost:40,revenue:100,cost:40,profit:60,taxPercent:15,taxAmount:15,lineTotal:115}]};
 const fixture={...structuredClone(empty),sales:[sale],saleAdjustments:[],cashMovements:[],paymentTransactions:[]};
 const backend=await setup(page,{fixture,deny:true});backend.release();await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const openNote=async()=>{await page.getByRole('button',{name:/^Historial de documentos/}).click();const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});await history.locator('tbody tr').filter({hasText:sale.invoiceNumber}).getByRole('button',{name:'Ver detalle',exact:true}).click();await history.getByRole('button',{name:'Nota de crédito interna',exact:true}).click();};
 await openNote();const modal=page.getByRole('dialog',{name:'Nota de crédito interna',exact:true});
 await modal.getByRole('spinbutton',{name:'Cantidad a devolver de '+product.name,exact:true}).fill('1');await modal.getByPlaceholder('Motivo obligatorio').fill('Prueba');
 const submit=modal.getByRole('button',{name:'Registrar nota de crédito interna',exact:true});await expect(submit).toBeDisabled();
 await modal.getByRole('checkbox',{name:/Confirmo que entregué/}).check();await expect(submit).toBeEnabled();await submit.click();
 await expect.poll(backend.commits).toBe(1);await expect(modal.getByText(/Hay un intento pendiente/)).toBeVisible();await expect(submit).toBeDisabled();
 await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('farmi-internal-credit-attempt:')&&k.endsWith(':502')))).toBe(true);
 expect(backend.patches[0].cashMovements).toHaveLength(1);expect(backend.patches[0].saleAdjustments).toHaveLength(1);
 await page.reload();await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 await openNote();await expect(modal.getByText(/Hay un intento pendiente/)).toBeVisible();await expect(submit).toBeDisabled();expect(backend.commits()).toBe(1);
 await modal.getByRole('button',{name:'Cerrar',exact:true}).click();
 await page.getByRole('dialog',{name:'Historial de documentos',exact:true}).getByRole('button',{name:'Cerrar historial',exact:true}).click();
 await page.getByRole('button',{name:'Abrir devoluciones',exact:true}).click();
 const returns=page.getByRole('dialog',{name:'Devoluciones y anulaciones de facturas',exact:true});
 await returns.locator('#invoice-return-search').fill(sale.invoiceNumber);await returns.getByRole('button',{name:new RegExp(sale.invoiceNumber)}).click();
 await returns.getByRole('spinbutton',{name:'Cantidad a devolver de '+product.name,exact:true}).fill('1');await returns.getByPlaceholder('Motivo obligatorio').fill('Repetición bloqueada');
 await returns.getByRole('button',{name:'Registrar operación',exact:true}).click();
 await expect(returns.getByText(/nota de crédito interna pendiente de verificar/)).toBeVisible();expect(backend.commits()).toBe(1);
});

test('Nota de crédito interna conserva ajuste confirmado cuando se pierde la respuesta del servidor',async({page})=>{
 test.setTimeout(90000);
 const date=new Date().toISOString(),sale={id:503,date,type:'minorista',invoiceNumber:'NC-AUDIT-503',customer:'Cliente prueba',payment:'Transferencia',total:230,taxTotal:30,cost:80,profit:120,items:[{productId:product.id,productName:product.name,category:product.category,laboratory:product.laboratory,qty:2,unitPrice:100,unitCost:40,revenue:200,cost:80,profit:120,taxPercent:15,taxAmount:30,lineTotal:230}]};
 const fixture={...structuredClone(empty),sales:[sale],saleAdjustments:[],cashMovements:[],paymentTransactions:[]};
 const backend=await setup(page,{fixture,persistFixture:true,returnLoseAck:true});backend.release();await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const openNote=async()=>{await page.getByRole('button',{name:/^Historial de documentos/}).click();const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});await history.locator('tbody tr').filter({hasText:sale.invoiceNumber}).getByRole('button',{name:'Ver detalle',exact:true}).click();await history.getByRole('button',{name:'Nota de crédito interna',exact:true}).click();};
 await openNote();const modal=page.getByRole('dialog',{name:'Nota de crédito interna',exact:true});
 const qty=modal.getByRole('spinbutton',{name:'Cantidad a devolver de '+product.name,exact:true});
 await qty.fill('1');await modal.getByPlaceholder('Motivo obligatorio').fill('Reembolso aún pendiente');
 await modal.getByRole('button',{name:'Registrar nota de crédito interna',exact:true}).click();
 await expect.poll(()=>fixture.saleAdjustments.length).toBe(1);
 expect(fixture.saleAdjustments[0]).toMatchObject({amount:115,refundPending:115,cashRefund:0,debtReduction:0});expect(fixture.cashMovements.length).toBe(0);
 await page.reload();await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();await visualNavigate(page,'POS Venta',null,'POS Venta',false);
 await openNote();await expect(modal.getByRole('button',{name:'Imprimir nota interna',exact:true})).toBeEnabled();await expect(qty).toHaveAttribute('max','1');
 await expect(modal.getByText(/Hay un intento pendiente/)).toHaveCount(0);expect(backend.commits()).toBe(1);
});

test('Precios ponderados editables permiten elegir precio y margen sin límite 40/20 y guardan una sola recepción',async({page},testInfo)=>{
 test.setTimeout(90000);
 const a={...product,cost:50,stock:1,retail:84,wholesale:63};
 const b={...a,id:2,code:'POND-B',name:'Producto ponderado B'};
 const fixture={...structuredClone(empty),products:[a,b],purchases:[],purchaseCostHistory:[],inventoryMovements:[],payables:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await enterPurchase(page,{submit:false});
 await page.getByLabel('Costo unitario de '+a.name,{exact:true}).fill('60');
 await page.getByPlaceholder('Buscar producto para agregar...').fill(b.code);await page.getByRole('button',{name:'Agregar '+b.name+' a la compra',exact:true}).click();
 await page.getByLabel('Costo unitario de '+b.name,{exact:true}).fill('60');
 await page.getByRole('button',{name:'Recibir compra',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Confirmar precios ponderados',exact:true});
 const retail=dialog.getByRole('spinbutton',{name:'Precio minorista de '+a.name,exact:true}),wholesale=dialog.getByRole('spinbutton',{name:'Precio mayorista de '+a.name,exact:true});
 const flag=dialog.getByRole('checkbox',{name:'Actualizar precios de '+a.name,exact:true}),other=dialog.getByRole('checkbox',{name:'Actualizar precios de '+b.name,exact:true});
 const submit=dialog.getByRole('button',{name:'Confirmar recepción',exact:true});
 await expect(retail).toHaveValue('91.67');await expect(wholesale).toHaveValue('68.75');await expect(flag).not.toBeChecked();
 await retail.fill('120.25');await wholesale.fill('75.50');await expect(flag).toBeChecked();await expect(other).not.toBeChecked();
 await expect(dialog.getByRole('row',{name:new RegExp(a.name)})).toContainText('54.3%');
 await expect(dialog.getByRole('row',{name:new RegExp(a.name)})).toContainText('Laboratorio: '+a.laboratory);
 await retail.fill('0');await expect(submit).toBeDisabled();await retail.fill('120.25');await expect(submit).toBeEnabled();
 await dialog.getByRole('spinbutton',{name:'Precio minorista de '+b.name,exact:true}).fill('200');await expect(other).toBeChecked();await other.uncheck();
 expect(backend.commits()).toBe(0);
 await page.screenshot({path:testInfo.outputPath('ponderado-escritorio.png'),animations:'disabled'});
 await page.setViewportSize({width:390,height:844});const bounds=await dialog.boundingBox(),footer=await dialog.locator('.modal-actions').boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(391);expect(footer.y+footer.height).toBeLessThanOrEqual(844);
 await page.screenshot({path:testInfo.outputPath('ponderado-movil.png'),animations:'disabled'});
 await submit.click();await expect.poll(()=>fixture.purchases.length).toBe(1);
 expect(fixture.products.find(p=>p.id===1)).toMatchObject({stock:2,cost:55,retail:120.25,wholesale:75.5});
 expect(fixture.products.find(p=>p.id===2)).toMatchObject({stock:2,cost:55,retail:84,wholesale:63});
 expect(fixture.purchaseCostHistory.map(p=>p.unitCost)).toEqual([60,60]);expect(fixture.purchases[0].total).toBe(120);expect(fixture.payables[0].total).toBe(120);
 await expect(dialog).toBeHidden();expect(backend.commits()).toBe(1);
});

test('Nueva compra distingue productos del mismo nombre por laboratorio y conserva su identificación en el detalle',async({page},testInfo)=>{
 test.setTimeout(90000);
 const a={...product,name:'Producto homónimo',code:'LAB-A',laboratory:'Laboratorio Alfa'};
 const b={...a,id:2,code:'LAB-B',laboratory:'Laboratorio Beta'};
 const c={...a,id:3,code:'LAB-C',laboratory:''};
 const backend=await setup(page,{fixture:{...structuredClone(empty),products:[a,b,c]}});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:30000});
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 const search=page.getByPlaceholder('Buscar producto para agregar...');
 const results=page.locator('.purchase-product-option');
 await search.fill(a.name);await expect(results).toHaveCount(3);
 await expect(results.filter({hasText:a.code})).toContainText('Laboratorio: '+a.laboratory);
 await expect(results.filter({hasText:b.code})).toContainText('Laboratorio: '+b.laboratory);
 await expect(results.filter({hasText:c.code})).toContainText('Sin laboratorio registrado');
 await expect(results.filter({hasText:b.code})).toHaveAccessibleDescription('Laboratorio: '+b.laboratory);
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:900});
  const bounds=await results.filter({hasText:b.code}).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width+1);
  await expect(results.filter({hasText:b.code}).getByText('Laboratorio: '+b.laboratory,{exact:true})).toBeVisible();
  if(width===390)await page.locator('.purchase-product-results').screenshot({path:testInfo.outputPath('busqueda-laboratorios.png')});
 }
 await search.fill(b.laboratory);await expect(results).toHaveCount(1);await expect(results.first()).toContainText(b.code);
 await results.first().click();
 await expect(page.locator('.purchase-detail-product')).toContainText(b.laboratory);
 await expect(page.locator('.purchase-detail-product')).toContainText(b.code);
 expect(backend.commits()).toBe(0);
});

for(const tracked of [true,false])test('Nueva compra agrega lotes desde el campo y registra una recepción '+(tracked?'FEFO':'con trazabilidad sin activar FEFO'),async({page},testInfo)=>{
 test.setTimeout(120000);
 const opening={id:'direct-open',productId:1,lotCode:'AUDIT-OPEN',expiry:'2099-12-31',receivedAt:'2026-12-01T12:00:00Z',supplier:'CI',unitCost:10,quantityReceived:5,quantityRemaining:5,sourceReference:'CI-OPEN',opening:true};
 const movement={id:'direct-open-kardex',lotId:opening.id,productId:1,productName:product.name,lotCode:opening.lotCode,expiry:opening.expiry,type:'Apertura',quantity:5,stockBefore:0,stockAfter:5,unitCost:10,reference:'CI-OPEN',date:opening.receivedAt};
 const fixture={...structuredClone(empty),products:[{...product}],inventoryLots:tracked?[opening]:[],lotKardex:tracked?[movement]:[],fefoProductIds:tracked?[1]:[],purchaseCostHistory:[],purchases:[],payables:[]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();
 await enterPurchase(page,{submit:false});
 const first=page.getByLabel('Número de lote de '+product.name,{exact:true});
 const add=page.getByRole('button',{name:'Agregar otro lote de '+product.name,exact:true});
 await expect(add).toBeVisible();
 const bounds=await first.boundingBox(),buttonBounds=await add.boundingBox();
 expect(buttonBounds.x).toBeGreaterThan(bounds.x);expect(buttonBounds.x+buttonBounds.width).toBeLessThanOrEqual(bounds.x+bounds.width+1);
 const assertLotControl=async(input,button)=>{const a=await input.boundingBox(),b=await button.boundingBox();expect(b.y).toBeGreaterThanOrEqual(a.y+1);expect(b.y+b.height).toBeLessThanOrEqual(a.y+a.height-1);expect(await input.evaluate(e=>parseFloat(getComputedStyle(e).paddingRight))).toBeGreaterThanOrEqual(b.width+5);};
 await assertLotControl(first,add);
 await add.click();
 const group=page.getByRole('group',{name:'Lotes de '+product.name,exact:true});
 await expect(group.locator('.purchase-product-edit-link')).toHaveCount(1);
 await expect(group.locator('.purchase-row-expiry')).toHaveCount(2);
 const second=group.getByLabel('Número de lote de '+product.name+' lote 2',{exact:true});
 await expect(second).toBeFocused();await expect(second).toHaveValue('');
 await expect(first).toHaveValue('AUDIT-LOTE');
 const receive=page.getByRole('button',{name:'Recibir compra',exact:true});await expect(receive).toBeDisabled();
 await second.fill('AUDIT-LOTE-B');
 await group.getByLabel('Fecha de vencimiento de '+product.name+' lote 2',{exact:true}).fill('2098-06-30');
 await group.getByRole('button',{name:'Aumentar cantidad de '+product.name+' lote 2',exact:true}).click();
 await expect(group.locator('.purchase-lot-group-summary')).toContainText('2 lotes');await expect(group.locator('.purchase-lot-group-summary')).toContainText('3 unidades');
 await expect(page.locator('.purchase-detail-heading-count')).toHaveText('1 producto');
 await expect(page.locator('#purchase-reception .grand')).toContainText('30.00');
 await group.getByRole('button',{name:'Agregar otro lote de '+product.name+' lote 2',exact:true}).click();
 await expect(group.locator('.purchase-row-expiry')).toHaveCount(3);
 await group.getByRole('button',{name:'Quitar lote 3 de '+product.name,exact:true}).click();
 await expect(group.locator('.purchase-row-expiry')).toHaveCount(2);
 await expect(receive).toBeEnabled();expect(backend.commits()).toBe(0);
 if(tracked){
  await page.locator('#purchase-detail').screenshot({path:testInfo.outputPath('varios-lotes-escritorio.png')});
  await page.setViewportSize({width:390,height:844});
  await expect(group.locator('.purchase-row-expiry')).toHaveCount(2);
  await assertLotControl(second,group.getByRole('button',{name:'Agregar otro lote de '+product.name+' lote 2',exact:true}));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  await group.screenshot({path:testInfo.outputPath('varios-lotes-movil.png')});
 }
 await receive.click();await expect.poll(()=>fixture.purchases.length).toBe(1);
 expect(backend.commits()).toBe(1);
 expect(fixture.products[0]).toMatchObject({stock:8,cost:10});
 expect(fixture.purchases[0].total).toBe(30);expect(fixture.payables).toHaveLength(1);expect(fixture.payables[0].total).toBe(30);
 expect(fixture.purchaseCostHistory.map(l=>[l.lotCode,l.expiry,l.quantity]).sort()).toEqual([['AUDIT-LOTE','2099-12-31',1],['AUDIT-LOTE-B','2098-06-30',2]]);
 if(tracked){expect(fixture.inventoryLots.filter(l=>!l.opening).map(l=>[l.lotCode,l.quantityRemaining])).toEqual([['AUDIT-LOTE',1],['AUDIT-LOTE-B',2]]);expect(fixture.lotKardex.filter(l=>l.type==='Compra')).toHaveLength(2);}
 else{expect(fixture.inventoryLots).toHaveLength(0);expect(fixture.fefoProductIds).toEqual([]);}
});

test('POS: vendedor autorizado edita desde lápiz en búsqueda y doble clic en detalle sin alterar existencias',async({page},testInfo)=>{
 test.setTimeout(120000);
 const fixture={...structuredClone(empty)};
 const backend=await setup(page,{fixture,persistFixture:true,extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:true}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:30000});
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill(product.code);await page.getByRole('region',{name:'Catálogo de productos'}).getByRole('button',{name:'Editar '+product.name,exact:true}).click();
 const modal=page.getByRole('dialog',{name:'Editar producto'});await expect(modal).toBeVisible();
 await expect(modal).toHaveClass(/product-edit-modal/);
 await expect(modal.getByRole('tablist',{name:'Secciones del producto'})).toBeVisible();
 await expect(modal.getByRole('tab',{name:'Datos del producto'})).toBeVisible();
 await expect(modal.getByRole('combobox',{name:'Tipo de producto',exact:true})).toBeDisabled();
 await expect(modal.getByRole('spinbutton',{name:'Existencia',exact:true})).toBeDisabled();
 await expect(modal.getByRole('button',{name:'Eliminar producto'})).toHaveCount(0);
 await expect(modal.getByRole('tab',{name:'Promociones'})).toBeDisabled();
 await expect(page.locator('.cart-row')).toHaveCount(0);
 await expect(modal.getByLabel('Nombre del producto')).toHaveValue(product.name);
 await page.keyboard.press('Escape');await expect(modal).toBeHidden();
 await search.fill(product.code);await search.press('Enter');await expect(page.locator('.cart-row')).toHaveCount(1);
 await page.getByRole('button',{name:'Aumentar cantidad de '+product.name}).click();
 await page.locator('.cart-product-title strong').dblclick();await expect(modal).toBeVisible();
 await modal.getByLabel('Nombre del producto').fill('Producto corregido POS');
 await modal.getByRole('button',{name:'Agregar laboratorio',exact:true}).click();
 const catalog=page.getByRole('dialog',{name:'Agregar laboratorio'});await expect(catalog).toBeVisible();
 await catalog.getByLabel('Nombre',{exact:true}).fill('Laboratorio corregido');
 await catalog.getByRole('button',{name:'Guardar',exact:true}).click();await expect(catalog).toBeHidden();
 await expect(modal.getByRole('combobox',{name:'Laboratorio',exact:true})).toHaveValue('Laboratorio corregido');
 await modal.getByRole('tab',{name:'Modificar precios'}).click();
 await expect(modal.getByRole('spinbutton',{name:'Costo total por unidad (L)',exact:true})).toBeDisabled();
 await expect(modal.getByLabel('ISV minorista')).toBeDisabled();
 await modal.getByLabel('Precio minorista',{exact:true}).fill('22.50');
 await modal.getByRole('button',{name:'Guardar producto'}).click();
 await expect(modal).toBeHidden({timeout:15000});
 await expect(page.locator('.cart-row')).toContainText('Producto corregido POS');
 await expect(page.locator('.cart-row')).toContainText('Laboratorio corregido');
 await expect(page.locator('.qty b')).toHaveText('2');
 await expect(page.locator('.cart-row')).toContainText(/22[.,]50/);
 expect(backend.commits()).toBe(1);expect(backend.writeMetrics[0].rpc).toBe('farmi_edit_pos_product');
 expect(fixture.products[0]).toMatchObject({name:'Producto corregido POS',laboratory:'Laboratorio corregido',retail:22.5,stock:5,cost:10,expiry:product.expiry,lot:product.lot});
 expect(fixture.sales).toEqual([]);expect(fixture.inventoryMovements).toEqual([]);
 await page.setViewportSize({width:390,height:844});
 await search.fill(product.code);await page.getByRole('region',{name:'Catálogo de productos'}).getByRole('button',{name:'Editar Producto corregido POS',exact:true}).click();await expect(modal).toBeVisible();
 const bounds=await modal.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(391);
 await modal.screenshot({path:testInfo.outputPath('pos-editar-producto.png')});
 await modal.getByRole('button',{name:'Guardar producto'}).click();await expect(modal).toBeHidden();
 expect(backend.commits()).toBe(1);
 await expect(page.locator('.qty b')).toHaveText('2');
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Cobrar',exact:true}).click();
 await page.getByRole('spinbutton',{name:'Monto entregado por el cliente'}).fill('45');
 await page.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
 await expect.poll(()=>fixture.sales.length,{timeout:15000}).toBe(1);
 expect(fixture.sales[0].total).toBe(45);expect(fixture.products[0].stock).toBe(3);
 expect(backend.commits()).toBe(2);
});
test('POS: usuario sin permiso conserva búsqueda y carrito pero no puede abrir edición',async({page})=>{
 const backend=await setup(page,{extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:false}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:30000});
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill(product.code);await page.locator('.pos-result-add').click();
 await expect(page.locator('.cart-row')).toHaveCount(1);
 await page.locator('.cart-product-title strong').dblclick();
 await expect(page.getByRole('dialog',{name:'Editar producto'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Editar '+product.name,exact:true})).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('Configuración: edición POS se habilita y deshabilita por usuario sin dar acceso a inventario',async({page})=>{
 const backend=await setup(page);backend.release();
 let writes=0;
 const seller={id:'11111111-2222-4333-8444-555555555555',email:'vendedor-prueba@users.farmi.invalid',name:'Vendedor prueba',role:'Ventas',permissions:['ventas'],active:true,createdAt:'2026-12-01',lastSignInAt:null,emailConfirmed:true,isAdmin:false,posEditProduct:false};
 const reader={...seller,id:'22222222-2222-4333-8444-555555555555',name:'Solo lectura prueba',role:'Solo lectura'};
 await page.route('**/api/admin-users',async route=>{
  const body=route.request().postDataJSON();
  if(body.action==='status')return route.fulfill({json:{isAdmin:true}});
  if(body.action==='list')return route.fulfill({json:{users:[seller,reader]}});
  if(body.action==='update'){writes++;expect(body.userId).toBe(seller.id);expect(body.permissions).toBeUndefined();expect(body.role).toBeUndefined();expect(body.active).toBeUndefined();expect(typeof body.posEditProduct).toBe('boolean');seller.posEditProduct=body.posEditProduct;return route.fulfill({json:{user:seller}});}
  return route.fulfill({status:400,json:{error:'Unexpected write'}});
 });
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:30000});
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('button',{name:'Usuarios y permisos',exact:true}).click();
 const row=page.locator('.admin-managed-user').filter({hasText:seller.name});
 await row.getByRole('button',{name:'Editar permisos'}).click();
 const permission=row.getByRole('checkbox',{name:'Editar productos desde POS Venta'});
 await expect(permission).not.toBeChecked();await permission.click();await expect(permission).toBeChecked();await expect(permission).toBeEnabled();
 await expect(row.getByRole('checkbox',{name:'Inventario',exact:true})).not.toBeChecked();
 await permission.click();await expect(permission).not.toBeChecked();await expect(permission).toBeEnabled();
 await page.locator('.admin-managed-user').filter({hasText:reader.name}).getByRole('button',{name:'Editar permisos'}).click();
 await expect(page.locator('.admin-managed-user').filter({hasText:reader.name}).getByRole('checkbox',{name:'Editar productos desde POS Venta'})).toBeDisabled();
 expect(writes).toBe(2);expect(backend.commits()).toBe(0);
});

const recentCatalogFixtureSale=products=>({id:900000,date:new Date(Date.now()-86400000).toISOString(),type:'minorista',payment:'Efectivo',invoiceNumber:'CATALOG-HISTORY',total:products.length*20,cost:products.length*10,profit:products.length*10,items:products.map(p=>({productId:p.id,productName:p.name,qty:1,unitPrice:20,unitCost:10,revenue:20,cost:10,profit:10}))});

test('POS catálogo: tarjetas iniciales, búsqueda por laboratorio sin filtros, lista y carrito a la derecha',async({page},testInfo)=>{
 const catalog=Array.from({length:15},(_,i)=>({...product,id:i+1,code:'CAT-'+String(i+1).padStart(2,'0'),name:'Producto catálogo '+(i+1),laboratory:i%2?'Laboratorio B':'Laboratorio A'}));
 const backend=await setup(page,{fixture:{...structuredClone(empty),products:catalog,sales:[recentCatalogFixtureSale(catalog)]},extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:false}});backend.release();
 await page.setViewportSize({width:1440,height:900});await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const browser=page.getByRole('region',{name:'Catálogo de productos'});
 await expect(browser).toBeVisible();
 await expect(browser.locator('.pos-result-add')).toHaveCount(15);
 await expect(browser.getByRole('button',{name:'Página siguiente',exact:true})).toHaveCount(0);
 await expect(browser.getByRole('group',{name:'Filtrar por laboratorio'})).toHaveCount(0);
 await browser.getByRole('textbox',{name:'Buscar o escanear código de producto'}).fill('Laboratorio B');
 await expect(browser.locator('.pos-result-add')).toHaveCount(7);
 await browser.getByRole('button',{name:'Vista de lista',exact:true}).click();
 await expect(browser.locator('.pos-catalog-results')).toHaveAttribute('data-view','list');
 await browser.getByRole('button',{name:'Vista de tarjetas',exact:true}).click();
 await browser.locator('.pos-result-add').first().click();
 const cart=page.locator('.cart-card');await expect(cart.locator('.cart-row')).toHaveCount(1);
 await expect(cart).toContainText('Laboratorio B');
 const left=await browser.boundingBox(),right=await cart.boundingBox();
 expect(right.x).toBeGreaterThanOrEqual(left.x+left.width-1);
 await page.evaluate(()=>{window.scrollTo(0,0);document.querySelector('main')?.scrollTo(0,0);});
 const pay=await page.getByRole('button',{name:'Cobrar',exact:true}).boundingBox();expect(pay.y+pay.height).toBeLessThanOrEqual(900);
 await page.screenshot({path:testInfo.outputPath('pos-catalogo-desktop.png')});
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 // The same search accepts laboratory names and exact scanner codes.
 await search.fill('CAT-01');await search.press('Enter');await expect(cart.locator('.cart-row')).toHaveCount(2);
 await page.getByRole('button',{name:'Nueva venta',exact:true}).click();await expect(cart.locator('.cart-row')).toHaveCount(0);
 await page.getByRole('tab',{name:'Venta 1',exact:true}).click();await expect(cart.locator('.cart-row')).toHaveCount(2);
 await page.getByRole('button',{name:'Cerrar venta 2',exact:true}).click();await expect(page.getByRole('tab',{name:'Venta 2',exact:true})).toHaveCount(0);await expect(cart.locator('.cart-row')).toHaveCount(2);
 await page.setViewportSize({width:390,height:844});await expect(page.locator('.pos-result-add').first()).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 expect(backend.commits()).toBe(0);
});

test('POS desktop checkout begins beside the compact ribbon without overlap or scrolling to pay',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:{...empty,products:[product]}});backend.release();
 await page.setViewportSize({width:1440,height:773});await openPos(page);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill(product.code);await search.press('Enter');await expect(page.locator('.cart-row')).toHaveCount(1);
 const toolbar=page.getByRole('group',{name:'Acciones de venta',exact:true}),detail=page.locator('.pos-checkout-compact'),catalog=page.getByRole('region',{name:'Catálogo de productos'}),tabs=page.getByRole('tablist',{name:'Ventas abiertas'}),pay=page.getByRole('button',{name:'Cobrar',exact:true});
 for(const collapsed of [false,true]){
  if(collapsed)await page.getByRole('button',{name:'Ocultar menú lateral',exact:true}).click();
  await page.evaluate(()=>{window.scrollTo(0,0);document.querySelector('main')?.scrollTo(0,0);});
  const [t,d,c,b,p]=await Promise.all([toolbar.boundingBox(),detail.boundingBox(),catalog.boundingBox(),tabs.boundingBox(),pay.boundingBox()]);
  expect(Math.abs(t.y-d.y)).toBeLessThanOrEqual(3);
  expect(t.x+t.width).toBeLessThanOrEqual(d.x-4);
  expect(t.height).toBeLessThanOrEqual(64);
  expect(b.y).toBeGreaterThanOrEqual(t.y+t.height-1);expect(b.y-t.y-t.height).toBeLessThanOrEqual(12);
  expect(c.y).toBeGreaterThanOrEqual(b.y+b.height-1);expect(c.y-b.y-b.height).toBeLessThanOrEqual(12);
  const summaryGroup=detail.locator('.pos-sale-summary');
  const [heading,discount,subtotal,discountTotal,tax,utility]=await Promise.all([
   summaryGroup.getByRole('heading',{name:'Resumen de venta'}).boundingBox(),
   summaryGroup.locator('.pos-invoice-discount').boundingBox(),
   summaryGroup.locator('.summary-line').filter({hasText:'Subtotal'}).boundingBox(),
   summaryGroup.locator('.summary-line').filter({hasText:'Descuento total'}).boundingBox(),
   summaryGroup.locator('.summary-line').filter({hasText:'ISV'}).boundingBox(),
   summaryGroup.locator('.summary-line').filter({hasText:'Utilidad estimada'}).boundingBox()
  ]);
  expect(Math.abs(heading.y+heading.height/2-discount.y-discount.height/2)).toBeLessThanOrEqual(3);
  expect(Math.abs(subtotal.y-discountTotal.y)).toBeLessThanOrEqual(3);
  expect(Math.abs(tax.y-utility.y)).toBeLessThanOrEqual(3);
  expect(subtotal.x+subtotal.width).toBeLessThan(discountTotal.x);
  expect(await summaryGroup.locator('.summary-line').filter({hasText:'Subtotal'}).innerText()).toContain('20.00');
  const summary=await detail.locator('.pos-sale-summary').boundingBox(),footer=await detail.locator('.pos-checkout-footer').boundingBox();
  expect(footer.y).toBeGreaterThanOrEqual(summary.y+summary.height-1);
  expect(p.y+p.height).toBeLessThanOrEqual(773);
  for(const button of await toolbar.getByRole('button').all()){
   const r=await button.boundingBox();expect(r.x+r.width).toBeLessThanOrEqual(d.x-4);expect(r.height).toBeLessThanOrEqual(46);
  }
  await page.screenshot({path:testInfo.outputPath('pos-compact-'+collapsed+'.png'),timeout:30000});
 }
 await toolbar.getByRole('button',{name:'Abrir devoluciones',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Devoluciones y anulaciones de facturas'})).toBeVisible();
 await page.getByRole('button',{name:'Cerrar devoluciones y anulaciones',exact:true}).click();
 await pay.click();await expect(page.getByRole('dialog',{name:'Cobro y emisión de factura'})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('POS checkout fields fit and all added products expand without internal scrolling',async({page},testInfo)=>{
 const products=Array.from({length:15},(_,i)=>({...product,id:i+1,code:'FIT-'+String(i+1).padStart(2,'0'),name:'Producto de prueba '+(i+1),laboratory:'Laboratorio de prueba',activeIngredients:['Ingrediente A','Ingrediente B']}));
 const backend=await setup(page,{fixture:{...structuredClone(empty),products,sales:[recentCatalogFixtureSale(products)]},extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:false}});backend.release();
 await page.setViewportSize({width:1440,height:773});await openPos(page);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const detail=page.locator('.pos-checkout-compact'),catalog=page.getByRole('region',{name:'Catálogo de productos'}),table=detail.locator('.pos-cart-table'),summary=detail.locator('.pos-sale-summary'),pay=detail.getByRole('button',{name:'Cobrar',exact:true});
 const read=()=>detail.locator('.pos-customer-fields :is(input,select)').evaluateAll(fields=>fields.map(el=>{
  const s=getComputedStyle(el),r=el.getBoundingClientRect();
  return {label:el.closest('label')?.textContent,height:r.height,content:r.height-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)-parseFloat(s.borderTopWidth)-parseFloat(s.borderBottomWidth),line:parseFloat(s.lineHeight),top:s.paddingTop,bottom:s.paddingBottom};
 }));
 const measure=async()=>({d:await detail.boundingBox(),c:await catalog.boundingBox(),t:await table.boundingBox(),s:await summary.boundingBox(),p:await pay.boundingBox(),fields:await read()});
 await pay.scrollIntoViewIfNeeded();
 const initial=await measure();console.log('POS layout',JSON.stringify(initial));
 for(const f of initial.fields)expect(f.content,JSON.stringify(f)).toBeGreaterThanOrEqual(f.line-1);
 expect(Math.abs(initial.d.y+initial.d.height-initial.c.y-initial.c.height)).toBeLessThanOrEqual(12);
 expect(initial.t.height).toBeGreaterThanOrEqual(86); // no pagination row below the catalog
 expect(initial.p.y+initial.p.height).toBeLessThanOrEqual(773);
 await page.screenshot({path:testInfo.outputPath('pos-bottom-empty.png'),timeout:30000});
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 for(let i=1;i<=8;i++){await search.fill('FIT-'+String(i).padStart(2,'0'));await search.press('Enter');}
 await expect(detail.locator('.cart-row')).toHaveCount(8);
 await search.fill('');
 await pay.scrollIntoViewIfNeeded();
 const full=await measure();console.log('POS full layout',JSON.stringify(full));
 expect(full.t.y+full.t.height).toBeLessThan(full.s.y);
 for(const width of [1440,1066,390]){
  await page.setViewportSize({width,height:773});
  await pay.scrollIntoViewIfNeeded();
  const g=await table.evaluate(el=>{
   const r=el.getBoundingClientRect(),rows=[...el.querySelectorAll('.cart-row')].map(x=>x.getBoundingClientRect()),s=getComputedStyle(el);
   return {height:el.clientHeight,scrollHeight:el.scrollHeight,overflow:s.overflowY,top:r.top,bottom:r.bottom,first:rows[0].top,last:rows.at(-1).bottom};
  });
  expect.soft(g.overflow,JSON.stringify(g)).toBe('visible');
  expect.soft(g.scrollHeight,JSON.stringify(g)).toBeLessThanOrEqual(g.height+1);
  expect.soft(g.first).toBeGreaterThanOrEqual(g.top);
  expect.soft(g.last,JSON.stringify(g)).toBeLessThanOrEqual(g.bottom+1);
  const [t,s,p]=await Promise.all([table.boundingBox(),summary.boundingBox(),pay.boundingBox()]);
  expect(t.y+t.height).toBeLessThan(s.y);expect(s.y+s.height).toBeLessThan(p.y);
  for(const f of await read())expect(f.content,JSON.stringify(f)).toBeGreaterThanOrEqual(f.line-1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await expect(pay).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('pos-table-expanded-'+width+'.png'),timeout:30000});
 }
 await page.setViewportSize({width:1440,height:900});
 const last=detail.locator('.cart-row').last();
 await last.getByRole('button',{name:'Quitar Producto de prueba 8'}).click();
 await expect(detail.locator('.cart-row')).toHaveCount(7);
 await pay.click();await expect(page.getByRole('dialog',{name:'Cobro y emisión de factura'})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

test('POS card option B organizes expiry and price without a separate add button',async({page},testInfo)=>{
 const near=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
 const products=Array.from({length:8},(_,i)=>({...product,id:i+1,code:'CARD-'+(i+1),name:'Producto de prueba nombre amplio '+(i+1),laboratory:'Laboratorio de referencia',presentation:'Tabletas',expiry:near,activeIngredients:['Ingrediente A','Ingrediente B']}));
 const backend=await setup(page,{fixture:{...structuredClone(empty),products,sales:[recentCatalogFixtureSale(products)]},extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:true}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const catalog=page.getByRole('region',{name:'Catálogo de productos'}),card=catalog.locator('.pos-result-row').first(),body=card.locator('.pos-result-add'),edit=card.getByRole('button',{name:'Editar '+products[0].name,exact:true}),assistant=card.getByRole('button',{name:'Abrir asistente farmacológico de '+products[0].name,exact:true});
 for(const width of [1440,1066,390]){
  await page.setViewportSize({width,height:900});
  await expect(body.locator('.pos-card-expiry')).toContainText('Vencimiento');
  await expect(body.locator('.pos-card-expiry')).toContainText(near);
  await expect(body.locator('.pos-catalog-price')).toContainText('L 20.00');
  await expect(body.locator('.pos-catalog-price')).toContainText('Precio de venta');
  await expect(body.locator('.pos-catalog-add-mark')).toHaveCount(0);
  await expect(card.getByRole('button')).toHaveCount(3);
  await expect(edit.locator('svg.lucide-pencil')).toBeVisible();
  const g=await card.evaluate(el=>{
   const r=el.getBoundingClientRect(),p=el.querySelector('.pos-catalog-price b').getBoundingClientRect(),expiry=el.querySelector('.pos-card-expiry').getBoundingClientRect(),copy=el.querySelector('.pos-result-copy').getBoundingClientRect(),e=el.querySelector('.pos-product-edit-trigger').getBoundingClientRect(),a=el.querySelector('.pos-drug-mini').getBoundingClientRect();
   return {p:{right:p.right,top:p.top,bottom:p.bottom},e:{left:e.left,bottom:e.bottom},a:{left:a.left,right:a.right,bottom:a.bottom},card:{right:r.right,bottom:r.bottom},after:expiry.top-copy.bottom};
  });
  expect(g.after).toBeGreaterThanOrEqual(-1);
  expect(g.p.right).toBeLessThanOrEqual(g.e.left-2);
  expect(g.a.right).toBeLessThanOrEqual(g.card.right-2);
  expect(Math.abs(g.e.bottom-g.a.bottom)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(width===1440||width===390)await page.screenshot({path:testInfo.outputPath('tarjeta-b-'+width+'.png'),timeout:30000});
 }
 await page.setViewportSize({width:1440,height:900});
 await body.click();await expect(page.locator('.cart-row')).toHaveCount(1);await expect(page.locator('.qty b')).toHaveText('1');
 await edit.click();const modal=page.getByRole('dialog',{name:'Editar producto'});await expect(modal).toHaveClass(/product-edit-modal/);await page.keyboard.press('Escape');await expect(modal).toBeHidden();await expect(page.locator('.qty b')).toHaveText('1');
 await catalog.getByRole('button',{name:'Vista de lista',exact:true}).click();await expect(card.locator('.pos-result-add .pos-catalog-add-mark')).toBeVisible();await expect(card.locator('.pos-card-expiry')).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('POS compact product cards have uniform dimensions regardless of text or unit options',async({page},testInfo)=>{
 const expiry=new Date(Date.now()+40*86400000).toISOString().slice(0,10);
 const products=Array.from({length:9},(_,i)=>({...product,id:i+1,code:'UNIFORM-'+(i+1),name:i<3?'Producto corto '+(i+1):'Producto extenso '+(i+1)+' medicamento con denominación y concentración muy larga',laboratory:i<3?'Lab':'Laboratorio de referencia con nombre largo',presentation:i%2?'Tabletas':'Caja',expiry:i<3?'':expiry,activeIngredients:i<3?[]:['Ingrediente de prueba muy largo A','Ingrediente B','Ingrediente C'],...(i===7?{unitInventoryEnabled:true,baseUnitName:'Tableta',unitPresentations:[{id:'pack',name:'Blíster',unitsPerPresentation:2,retailPrice:37,wholesalePrice:32}]}:{})}));
 const backend=await setup(page,{fixture:{...structuredClone(empty),products,sales:[recentCatalogFixtureSale(products)]},extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:true}});backend.release();await openPos(page);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const catalog=page.getByRole('region',{name:'Catálogo de productos'}),rows=catalog.locator('.pos-result-row');
 await expect(rows).toHaveCount(9);
 for(const width of [1440,1066,390]){
  await page.setViewportSize({width,height:900});
  const g=await rows.evaluateAll(items=>items.map(el=>{
   const r=el.getBoundingClientRect(),body=el.querySelector('.pos-result-add').getBoundingClientRect(),copy=el.querySelector('.pos-result-copy').getBoundingClientRect(),price=el.querySelector('.pos-catalog-price').getBoundingClientRect(),p=el.querySelector('.pos-catalog-price b').getBoundingClientRect(),e=el.querySelector('.pos-product-edit-trigger').getBoundingClientRect(),a=el.querySelector('.pos-drug-mini').getBoundingClientRect(),unit=el.querySelector('.pos-unit-picker')?.getBoundingClientRect();
   return {h:r.height,w:r.width,top:r.top,bottom:r.bottom,copyBottom:copy.bottom,priceTop:price.top,priceBottom:p.bottom,priceRight:p.right,editLeft:e.left,editBottom:e.bottom,assistantBottom:a.bottom,unitBottom:unit?.bottom,bodyTop:body.top};
  }));
  expect(Math.max(...g.map(x=>x.h))-Math.min(...g.map(x=>x.h))).toBeLessThanOrEqual(1);
  expect(Math.max(...g.map(x=>x.w))-Math.min(...g.map(x=>x.w))).toBeLessThanOrEqual(1);
  expect(Math.max(...g.map(x=>x.h))).toBeLessThanOrEqual(192);
  for(const x of g){expect(x.copyBottom).toBeLessThanOrEqual(x.priceTop);expect(x.priceBottom).toBeLessThanOrEqual(x.bottom-2);expect(x.priceRight).toBeLessThanOrEqual(x.editLeft-2);expect(x.assistantBottom).toBeLessThanOrEqual(x.bottom-2);expect(Math.abs(x.editBottom-x.assistantBottom)).toBeLessThanOrEqual(1);if(x.unitBottom!==undefined)expect(x.bodyTop).toBeGreaterThanOrEqual(x.unitBottom-1);}
  await expect(rows.filter({hasText:'UNIFORM-7'}).locator('.pos-result-copy>strong')).toHaveAttribute('title',products[6].name);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(width===1440||width===390)await page.screenshot({path:testInfo.outputPath('uniform-cards-'+width+'.png'),timeout:30000});
 }
 await page.setViewportSize({width:1440,height:900});
 const unitRow=rows.filter({hasText:'UNIFORM-8'}),unit=unitRow.locator('.pos-unit-picker select');
 await unit.selectOption('Blíster');await expect(unitRow.locator('.pos-catalog-price')).toContainText('L 37.00');
 await unitRow.locator('.pos-result-add').click();await expect(page.locator('.cart-row')).toHaveCount(1);await expect(page.locator('.cart-row')).toContainText('Blíster');
 expect(backend.commits()).toBe(0);
});

test('POS keeps edit and pharmacology actions in catalog only and centers the card icon',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:{...structuredClone(empty),sales:[recentCatalogFixtureSale([product])]},extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:true}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill(product.code);
 const card=page.getByRole('region',{name:'Catálogo de productos'}).locator('.pos-result-row').first();
 const assistant=card.getByRole('button',{name:'Abrir asistente farmacológico de '+product.name,exact:true});
 const edit=card.getByRole('button',{name:'Editar '+product.name,exact:true});
 for(const width of [1440,1066,390]){
  await page.setViewportSize({width,height:900});
  await expect(assistant).toBeVisible();await expect(edit).toBeEnabled();
  const metrics=await assistant.evaluate(el=>{
   const b=el.getBoundingClientRect(),s=el.querySelector('svg').getBoundingClientRect(),c=getComputedStyle(el);
   return {dx:s.left+s.width/2-b.left-b.width/2,dy:s.top+s.height/2-b.top-b.height/2,display:c.display,align:c.alignItems,justify:c.justifyContent,svgWidth:s.width,svgHeight:s.height};
  });
  expect.soft(Math.abs(metrics.dx),JSON.stringify(metrics)).toBeLessThanOrEqual(1);
  expect.soft(Math.abs(metrics.dy),JSON.stringify(metrics)).toBeLessThanOrEqual(1);
 }
 await page.setViewportSize({width:1440,height:900});
 await card.locator('.pos-result-add').click();
 const row=page.locator('.cart-row');
 await expect(row).toHaveCount(1);
 await expect.soft(row.locator('.pos-product-edit-trigger,.pos-drug-mini')).toHaveCount(0,{timeout:1500});
 await expect(row.locator('.qty b')).toHaveText('1');
 await row.getByRole('button',{name:'Aumentar cantidad de '+product.name}).click();
 await expect(row.locator('.qty b')).toHaveText('2');
 await edit.click();const editor=page.getByRole('dialog',{name:'Editar producto'});await expect(editor).toBeVisible();await page.keyboard.press('Escape');await expect(editor).toBeHidden();
 await assistant.click();const dialog=page.getByRole('dialog').filter({hasText:'ASISTENTE FARMACOLÓGICO'});await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'Cerrar asistente farmacológico'}).click();await expect(dialog).toBeHidden();
 await expect(row.locator('.qty b')).toHaveText('2');
 await page.screenshot({path:testInfo.outputPath('pos-carrito-sin-acciones-duplicadas.png'),timeout:30000});
 expect(backend.commits()).toBe(0);
});

test('POS opens the latest 25 distinct sold products without pagination and refreshes after confirmed sale',async({page},testInfo)=>{
 const products=Array.from({length:32},(_,i)=>({...product,id:i+1,code:'REC-'+String(i+1).padStart(2,'0'),name:'Artículo reciente '+(i+1),laboratory:'Laboratorio reciente'}));
 const sales=products.slice(0,30).map((p,i)=>({id:i+1,date:new Date(Date.now()-(31-i)*86400000).toISOString(),type:'minorista',invoiceNumber:'REC-HIST-'+(i+1),payment:'Efectivo',total:20,cost:10,profit:10,items:[{productId:p.id,productName:p.name,qty:1,unitPrice:20,unitCost:10,revenue:20,cost:10,profit:10}]}));
 sales.push({...sales[29],id:31,date:new Date(Date.now()-86400000).toISOString(),invoiceNumber:'REC-HIST-31'});
 const fixture={...structuredClone(empty),products,sales:[...sales].reverse(),saleAdjustments:[]};
 const backend=await setup(page,{fixture,persistFixture:true,extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:false}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const catalog=page.getByRole('region',{name:'Catálogo de productos'}),rows=catalog.locator('.pos-result-row'),search=catalog.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 const codes=()=>rows.locator('.pos-catalog-product-meta>span:first-child').allTextContents();
 await expect(catalog.getByText('Últimos productos vendidos',{exact:true})).toBeVisible();
 await expect(rows).toHaveCount(25);expect(await codes()).toEqual(Array.from({length:25},(_,i)=>'#REC-'+String(30-i).padStart(2,'0')));
 await expect(catalog.getByRole('button',{name:'Página siguiente',exact:true})).toHaveCount(0);
 await catalog.getByRole('button',{name:'Vista de lista',exact:true}).click();await expect(rows).toHaveCount(25);
 await catalog.getByRole('button',{name:'Vista de tarjetas',exact:true}).click();
 await search.fill('Laboratorio reciente');await expect(rows).toHaveCount(25);await expect(catalog.getByRole('status').filter({hasText:'32 productos'})).toBeVisible();await catalog.locator('.pos-catalog-results').evaluate(el=>{el.scrollTop=el.scrollHeight;});await expect(rows).toHaveCount(32);await expect(catalog.getByRole('button',{name:'Página siguiente',exact:true})).toHaveCount(0);
 await search.fill('REC-32');await expect(rows).toHaveCount(1);await rows.locator('.pos-result-add').click();
 await expect(page.locator('.cart-row')).toHaveCount(1);
 await expect(rows).toHaveCount(1);await expect(search).toHaveValue('REC-32');expect((await codes())[0]).toBe('#REC-32');
 expect(backend.commits()).toBe(0);
 await page.getByRole('button',{name:'Cobrar',exact:true}).click();
 await page.getByRole('spinbutton',{name:'Monto entregado por el cliente'}).fill('20');
 await page.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
 await expect.poll(()=>fixture.sales.length,{timeout:15000}).toBe(32);
 await expect.poll(async()=>(await codes())[0]).toBe('#REC-32');
 await expect(rows).toHaveCount(25);expect(new Set(await codes()).size).toBe(25);
 await expect(page.locator('.cart-row')).toHaveCount(0);
 await page.getByRole('button',{name:'Cerrar ventana de cobro'}).click();
 await page.screenshot({path:testInfo.outputPath('pos-recientes-25.png'),timeout:30000});
 expect(backend.commits()).toBe(1);
});

test('POS with no sales displays a truthful empty state but can search and scan its whole catalog',async({page})=>{
 const backend=await setup(page,{fixture:{...structuredClone(empty),products:[product],sales:[]}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const catalog=page.getByRole('region',{name:'Catálogo de productos'}),search=catalog.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await expect(catalog.locator('.pos-result-row')).toHaveCount(0);
 await expect(catalog.getByText('Aún no hay productos vendidos. Busca o escanea un producto para iniciar.',{exact:true})).toBeVisible();
 await search.fill(product.code);await expect(catalog.locator('.pos-result-row')).toHaveCount(1);await search.press('Enter');await expect(page.locator('.cart-row')).toHaveCount(1);
 await expect(catalog.locator('.pos-result-row')).toHaveCount(0);
 expect(backend.commits()).toBe(0);
});

test('POS broad search renders a bounded initial batch and reaches any SKU without pagination',async({page},testInfo)=>{
 const products=Array.from({length:1765},(_,i)=>({...product,id:i+1,code:'FAST-'+String(i+1).padStart(4,'0'),name:'Medicamento de prueba '+(i+1),laboratory:'Laboratorio masivo',activeIngredients:['Ingrediente de prueba']}));
 const backend=await setup(page,{fixture:{...structuredClone(empty),products,sales:[recentCatalogFixtureSale(products.slice(0,25))]},extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:false}});backend.release();
 await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible({timeout:30000});
 const catalog=page.getByRole('region',{name:'Catálogo de productos'}),search=catalog.getByRole('textbox',{name:'Buscar o escanear código de producto'}),grid=catalog.locator('.pos-catalog-results'),rows=grid.locator('.pos-result-row');
 await expect(rows).toHaveCount(25);
 const metrics=await search.evaluate(el=>new Promise(resolve=>{
  const start=performance.now();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'Laboratorio masivo');
  el.dispatchEvent(new Event('input',{bubbles:true}));
  requestAnimationFrame(()=>requestAnimationFrame(()=>resolve({ms:Math.round(performance.now()-start),rows:document.querySelectorAll('.pos-catalog-results .pos-result-row').length,nodes:document.querySelectorAll('.pos-catalog-results *').length})));
 }));
 console.log('POS_SEARCH_PERF',JSON.stringify(metrics));
 await expect(catalog.getByRole('status').filter({hasText:'1765 productos'})).toBeVisible();
 expect(metrics.rows).toBeLessThanOrEqual(25);
 await expect(rows).toHaveCount(25);
 await grid.evaluate(el=>{el.scrollTop=el.scrollHeight;});
 await expect(rows).toHaveCount(50);
 await expect(catalog.getByRole('button',{name:'Página siguiente',exact:true})).toHaveCount(0);
 await search.fill('FAST-1765');await expect(rows).toHaveCount(1);await expect(rows.first()).toContainText('Medicamento de prueba 1765');
 await search.press('Enter');await expect(page.locator('.cart-row')).toContainText('Medicamento de prueba 1765');
 await expect(rows).toHaveCount(25);await expect(search).toHaveValue('');
 await search.fill('Laboratorio masivo');await expect(rows).toHaveCount(25);
 await catalog.getByRole('button',{name:'Vista de lista',exact:true}).click();await expect(rows).toHaveCount(25);
 await grid.evaluate(el=>{el.scrollTop=el.scrollHeight;});await expect(rows).toHaveCount(50);
 await search.fill('FAST-0001');await expect(rows).toHaveCount(1);
 await page.screenshot({path:testInfo.outputPath('pos-fast-search.png'),timeout:30000});
 expect(backend.commits()).toBe(0);
});

test('Pedidos compacta las filas y explica la existencia real de un borrador con productos ya reservados',async({page},testInfo)=>{
 const unavailable={...product,code:'DFMX50Q81W7JR',name:'ACETAN ACETAMINOFEN 750MG X1 CAPLETA',stock:0,laboratory:'Laboratorio Mc'};
 const other={...product,id:2,code:'DFMX50Q820IDZ',name:'ALKA SELTZER RAPIDO ALIVIO X1 TABLETA',stock:12,laboratory:'Bayer'};
 const reserved={...unavailable,stock:5,qty:5,price:5};
 const saved={id:3,number:'PED-000003',date:'2026-12-30',updatedAt:'2026-12-30',status:'Pendiente',total:25,items:[reserved]};
 const fixture={...structuredClone(empty),products:[unavailable,other],orders:[saved]};
 const backend=await setup(page,{fixture,persistFixture:true,workspaceMissing:true});backend.release();
 await page.addInitScript(({unavailable,other})=>localStorage.setItem('farmi_orders_create_drafts_11111111-1111-4111-8111-111111111111',JSON.stringify([{id:'stale-order',customer:'',customerRtn:'',items:[{...unavailable,stock:5,qty:5,price:5},{...other,qty:2,price:10}]}])),{unavailable,other});
 await openPos(page);await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 const editor=page.locator('.orders-tab-panel:visible .order-editor'),rows=editor.locator('.sales-document-line');
 await expect(rows).toHaveCount(2);
 const first=rows.first(),qty=first.getByRole('spinbutton',{name:'Cantidad de '+unavailable.name});
 await expect.soft(first).toContainText('Existencia: 0');await expect.soft(qty).toHaveAttribute('aria-invalid','true');
 await expect.soft(first).toContainText('Solicitas 5; disponibles 0');
 for(const width of [1440,1066]){
  await page.setViewportSize({width,height:900});
  const metrics=await rows.evaluateAll(list=>list.map(row=>{const r=row.getBoundingClientRect(),c=row.cells[0].getBoundingClientRect(),n=row.cells[1].getBoundingClientRect();const range=document.createRange();range.selectNodeContents(row.cells[0]);const code=range.getBoundingClientRect();return {height:r.height,codeRight:code.right,descLeft:n.left,cellRight:c.right};}));
  console.log('ORDER_ROW_GEOMETRY',JSON.stringify(metrics));
  for(const [index,m] of metrics.entries()){expect.soft(m.codeRight).toBeLessThanOrEqual(m.cellRight-2);expect.soft(m.height).toBeLessThanOrEqual(index===0?100:75);}
 }
 await editor.getByRole('button',{name:'Guardar pedido',exact:true}).click();
 await expect.soft(editor.getByRole('alert').filter({hasText:/No se puede guardar:.*ACETAN.*solicitas 5.*disponibles 0/i})).toBeVisible();
 expect(backend.commits()).toBe(0);
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();
 await page.getByRole('button',{name:'Abrir PED-000003',exact:true}).click();
 await expect(editor.locator('.invoice-field-number input')).toHaveValue('PED-000003');
 await expect(editor.locator('.sales-document-line')).toHaveCount(1);
 await expect(editor.locator('.sales-document-line')).toContainText('Disponible: 5');
 await editor.getByRole('textbox',{name:'Buscar producto',exact:true}).fill(other.code);await editor.locator('.invoice-product-add').click();
 await editor.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await expect.poll(()=>fixture.orders.find(o=>o.number==='PED-000003')?.items.length).toBe(2);
 expect(fixture.orders).toHaveLength(1);expect(fixture.products.find(p=>p.id===1).stock).toBe(0);expect(fixture.products.find(p=>p.id===2).stock).toBe(11);
 expect(backend.commits()).toBe(1);
 await page.screenshot({path:testInfo.outputPath('pedido-compacto.png'),timeout:30000});
});

test('Pedidos al editar informa del lote no vigente sin eliminar la reserva ni guardar dos veces',async({page})=>{
 const current={...product,stock:4,expiry:'2026-01-01'};
 const lot={id:'order-expired-lot',productId:1,lotCode:'EXP-ORDER',expiry:'2026-01-01',receivedAt:'2025-12-01T12:00:00Z',supplier:'Proveedor',unitCost:10,quantityReceived:5,quantityRemaining:4,sourceReference:'AUDIT',opening:true};
 const saved={id:3,number:'PED-000003',date:'2026-12-30',updatedAt:'2026-12-30',status:'Pendiente',total:20,items:[{...current,qty:1,price:20}],lotAllocations:[{lotId:lot.id,lotCode:lot.lotCode,expiry:lot.expiry,quantity:1,unitCost:10}]};
 const fixture={...structuredClone(empty),products:[current],inventoryLots:[lot],fefoProductIds:[1],orders:[saved]};
 const backend=await setup(page,{fixture,persistFixture:true});backend.release();await openPos(page);await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/Pedidos pendientes/}).click();await page.getByRole('button',{name:'Abrir PED-000003',exact:true}).click();
 const editor=page.locator('.orders-tab-panel:visible .order-editor');
 await editor.getByRole('spinbutton',{name:'Cantidad de '+product.name}).fill('2');
 await editor.getByRole('button',{name:'Guardar cambios',exact:true}).click();
 await expect(editor.getByRole('alert').filter({hasText:/No hay lotes vigentes suficientes para Producto de auditoría/})).toBeVisible();
 expect(backend.commits()).toBe(0);expect(fixture.orders[0].items[0].qty).toBe(1);expect(fixture.products[0].stock).toBe(4);expect(fixture.inventoryLots[0].quantityRemaining).toBe(4);
 await expect(editor.getByRole('spinbutton',{name:'Cantidad de '+product.name})).toHaveValue('2');
});

test('Facturación estándar y Cotizaciones usan las mismas filas compactas y sin solapar códigos de Pedidos',async({page},testInfo)=>{
 const items=[{...product,code:'LONGCODE123456789',name:'ACETAN ACETAMINOFEN 750MG X1 CAPLETA',laboratory:'Laboratorio Mc',taxEnabled:false,activeIngredients:['Ingrediente de prueba']},{...product,id:2,code:'LONGCODE234567890',name:'ALKA SELTZER RAPIDO ALIVIO X1 TABLETA',laboratory:'Bayer',taxEnabled:false,activeIngredients:['Ingrediente B']}];
 const backend=await setup(page,{fixture:{...structuredClone(empty),products:items}});backend.release();await page.setViewportSize({width:1440,height:900});await openPos(page);
 const sizes=new Map();
 for(const [module,title] of [['Pedidos','Pedidos guardados'],['Facturación estándar','Facturación estándar'],['Cotizaciones','Cotizaciones']]){
  await page.setViewportSize({width:1440,height:900});await visualNavigate(page,'Facturación',module,title,false);
  const editor=page.locator('.sales-document-page:visible'),search=editor.getByRole('textbox',{name:'Buscar producto',exact:true});
  for(const item of items){await search.fill(item.code);await editor.locator('.invoice-product-add:visible').first().click();}
  await expect(editor.locator('.sales-document-line:visible')).toHaveCount(2);
  const rows=editor.locator('.sales-document-line:visible');
  for(const width of [1440,1066,390]){
   await page.setViewportSize({width,height:900});
   const metrics=await rows.evaluateAll(list=>list.map(row=>{const r=row.getBoundingClientRect(),c=row.cells[0].getBoundingClientRect(),range=document.createRange();range.selectNodeContents(row.cells[0]);const code=range.getBoundingClientRect();const name=row.querySelector('.invoice-product-detail-name'),qty=row.querySelector('.invoice-qty').getBoundingClientRect();return {height:Math.round(r.height*10)/10,codeOverflow:code.right-c.right,nameSize:getComputedStyle(name).fontSize,qtyHeight:qty.height,columns:[...row.cells].map(cell=>Math.round(cell.getBoundingClientRect().width))};}));
   console.log('COMPACT_DOCS',module,width,JSON.stringify(metrics));
   for(const m of metrics){expect.soft(m.height,module+' '+width).toBeLessThanOrEqual(88);expect.soft(m.codeOverflow,module+' '+width).toBeLessThanOrEqual(-2);expect.soft(m.nameSize).toBe('12px');expect(m.qtyHeight).toBeGreaterThanOrEqual(28);}
   if(module==='Pedidos')sizes.set(width,metrics);else for(const [i,m] of metrics.entries()){expect.soft(Math.abs(m.height-sizes.get(width)[i].height),module+' '+width+' row '+i).toBeLessThanOrEqual(2);expect.soft(m.columns).toEqual(sizes.get(width)[i].columns);}
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+4)).toBe(true);
   if(width===1440)await page.screenshot({path:testInfo.outputPath(module.replace(/\s/g,'-')+'.png'),timeout:30000});
  }
  await page.setViewportSize({width:1440,height:900});
  const details=rows.first().getByRole('button',{name:'Ver detalles de '+items[0].name,exact:true});await details.click();await expect(rows.first().locator('.invoice-product-extra-details')).toContainText('Ingrediente de prueba');
  await rows.first().getByRole('button',{name:'Ocultar detalles de '+items[0].name,exact:true}).click();
  await expect(rows.first().locator('.invoice-product-extra-details')).toHaveCount(0);
  const qty=rows.first().getByRole('spinbutton',{name:'Cantidad de '+items[0].name,exact:true});await qty.fill('2');await expect(qty).toHaveValue('2');
  await rows.last().getByRole('button',{name:'Quitar '+items[1].name,exact:true}).click();await expect(rows).toHaveCount(1);
 }
 expect(backend.commits()).toBe(0);
});

test('Chrome-style workspace tab drag and keyboard reorder preserve active editor and inventory filter',async({page})=>{
 const backend=await setup(page);backend.release();await page.setViewportSize({width:1440,height:900});await openPos(page);
 await visualNavigate(page,'Inventario','Productos','Inventario',false);
 const search=page.getByRole('textbox',{name:'Buscar en inventario',exact:true});await search.fill('AUDIT-001');
 await visualNavigate(page,'Facturación','Pedidos','Pedidos guardados',false);
 const draft=page.getByRole('textbox',{name:'Nombre de la pestaña del pedido',exact:true}).first();await draft.fill('Pedido sin guardar');
 const tabs=page.getByRole('navigation',{name:'Módulos abiertos',exact:true});
 const tab=label=>tabs.getByRole('button',{name:'Ir a pestaña '+label,exact:true});
 const order=()=>tabs.locator('.farmi-workspace-select').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label').replace('Ir a pestaña ','')));
 expect(await order()).toEqual(['POS Venta','Productos','Pedidos']);
 const target=tabs.locator('.farmi-workspace-tab').filter({has:page.getByRole('button',{name:'Ir a pestaña Pedidos',exact:true})});
 const box=await target.boundingBox();
 await tab('POS Venta').dragTo(target,{targetPosition:{x:box.width-5,y:box.height/2}});
 await expect.poll(order).toEqual(['Productos','Pedidos','POS Venta']);
 await expect(tab('Pedidos')).toHaveAttribute('aria-current','page');await expect(draft).toHaveValue('Pedido sin guardar');
 await tab('Productos').focus();await page.keyboard.press('Shift+ArrowRight');
 await expect.poll(order).toEqual(['Pedidos','Productos','POS Venta']);
 await expect(tab('Productos')).toBeFocused();await expect(tab('Pedidos')).toHaveAttribute('aria-current','page');
 await tab('Productos').click();await expect(search).toHaveValue('AUDIT-001');
 await tab('Pedidos').click();await expect(draft).toHaveValue('Pedido sin guardar');
 const first=tabs.locator('.farmi-workspace-tab').filter({has:page.getByRole('button',{name:'Ir a pestaña Pedidos',exact:true})});
 await tab('POS Venta').dragTo(first,{targetPosition:{x:4,y:16}});
 await expect.poll(order).toEqual(['POS Venta','Pedidos','Productos']);
 await expect(tab('Pedidos')).toHaveAttribute('aria-current','page');
 await tabs.getByRole('button',{name:'Cerrar pestaña Pedidos',exact:true}).click();
 await expect(tab('Productos')).toHaveAttribute('aria-current','page');
 await expect(search).toHaveValue('AUDIT-001');await expect(page.getByLabel('Cantidad de módulos abiertos')).toHaveText('2/5');
 expect(backend.commits()).toBe(0);
});

test('long browser tickets fit the complete printed receipt on one continuous 80 mm page',async({page},testInfo)=>{
 const date=new Date().toISOString();
 const sales=[['minorista',15],['factura_estandar',40]].map(([type,count],index)=>({
  id:950+index,invoiceNumber:'LONG-ROLL-'+count,date,type,customer:'Cliente prueba',payment:'Efectivo',total:count*20,cost:count*10,profit:count*10,discountTotal:0,taxTotal:0,
  items:Array.from({length:count},(_,i)=>({productId:i+1,productName:'ARTICULO'+String(i+1).padStart(3,'0')+' Medicamento de prueba de nombre largo',laboratory:'Laboratorio de prueba',qty:1,unit:'Unidad',unitPrice:20,baseUnitPrice:20,revenue:20,discountPercent:0,taxPercent:0,taxAmount:0,lineTotal:20}))
 }));
 const backend=await setup(page,{fixture:{...empty,sales}});backend.release();await openPos(page);
 await page.getByRole('button',{name:/Historial de documentos/}).click();
 const history=page.getByRole('dialog',{name:'Historial de documentos',exact:true});
 const outputs=[];
 for(const [index,sale] of sales.entries()){
  await history.locator('tbody tr').filter({hasText:sale.invoiceNumber}).getByRole('button',{name:'Ver detalle',exact:true}).click();
  await history.getByLabel('Formato de reimpresión de factura').selectOption('ticket');
  await history.getByRole('button',{name:'Reimprimir factura',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__auditPrints)).toBe(index+1);
  const frame=page.locator('iframe[data-print-called="yes"]').last().contentFrame();
  const receipt=frame.locator('.receipt');
  await expect(receipt.locator('.fl-ticket-line')).toHaveCount(sale.items.length);
  await expect(receipt.locator('.fl-ticket-name').last()).toContainText('ARTICULO'+String(sale.items.length).padStart(3,'0'));
  await expect(receipt.locator('[data-layout-id="total"]')).toContainText(sale.total.toFixed(2));
  await expect(receipt.locator('.fl-invoice-tax')).toContainText('Importe exonerado');
  const print=await receipt.evaluate(el=>({html:el.ownerDocument.documentElement.outerHTML,height:Math.ceil(Math.max(el.scrollHeight,el.getBoundingClientRect().height)*25.4/96+1)}));
  expect(print.height).toBeGreaterThan(200);expect(print.html).toContain('@page{size:80mm '+print.height+'mm;margin:0}');
  outputs.push({...print,count:sale.items.length});
  await history.getByRole('button',{name:'Volver al historial',exact:true}).click();
 }
 expect(backend.commits()).toBe(0);
 const printPage=await page.context().newPage();
 try{
  const {PDFDocument}=await import('pdf-lib');
  for(const output of outputs){
   await printPage.setViewportSize({width:303,height:Math.ceil(output.height*96/25.4)});
   await printPage.setContent(output.html,{waitUntil:'load'});
   const pdf=await printPage.pdf({width:'80mm',height:'200mm',preferCSSPageSize:true,printBackground:true,path:testInfo.outputPath('long-ticket-'+output.count+'.pdf')});
   const document=await PDFDocument.load(pdf);
   expect(document.getPageCount()).toBe(1);
   expect(document.getPage(0).getWidth()).toBeCloseTo(80*72/25.4,0);
   // Chromium quantizes custom page sizes to device units (under 1 pt).
   expect(Math.abs(document.getPage(0).getHeight()-output.height*72/25.4)).toBeLessThan(1);
  }
 }finally{await printPage.close();}
});

test('POS percentage discounts show all digits with room for decimals in compact rows and summary',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:{...empty,products:[{...product,taxEnabled:false}]}});backend.release();
 await page.setViewportSize({width:1440,height:900});await openPos(page);
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill(product.code);await search.press('Enter');
 const line=page.getByRole('spinbutton',{name:'Porcentaje de descuento para '+product.name,exact:true});
 const invoice=page.getByRole('spinbutton',{name:'Porcentaje de descuento al total de la factura',exact:true});
 await expect(line).toBeVisible();await expect(invoice).toBeVisible();
 for(const width of [1440,1066,390,320]){
  await page.setViewportSize({width,height:900});
  for(const value of ['99.9','100']){
   for(const field of [line,invoice]){
    await field.fill(value);await expect(field).toHaveValue(value);
    const m=await field.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect(),parent=el.parentElement.getBoundingClientRect(),canvas=document.createElement('canvas').getContext('2d');canvas.font=[s.fontStyle,s.fontWeight,s.fontSize,s.fontFamily].join(' ');const needed=canvas.measureText(el.value).width;return {value:el.value,width:r.width,height:r.height,contentWidth:r.width-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)-parseFloat(s.borderLeftWidth)-parseFloat(s.borderRightWidth),needed,appearance:s.appearance,lineHeight:parseFloat(s.lineHeight),contentHeight:r.height-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)-parseFloat(s.borderTopWidth)-parseFloat(s.borderBottomWidth),parentOverflow:r.right-parent.right}});
    console.log('POS_DISCOUNT',width,JSON.stringify(m));
    expect.soft(m.appearance,JSON.stringify(m)).toBe('textfield');
    expect.soft(m.contentWidth,JSON.stringify(m)).toBeGreaterThanOrEqual(m.needed+6);
    expect.soft(m.contentHeight,JSON.stringify(m)).toBeGreaterThanOrEqual(m.lineHeight-1);
    expect.soft(m.parentOverflow,JSON.stringify(m)).toBeLessThanOrEqual(1);
   }
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+4)).toBe(true);
 }
 await page.setViewportSize({width:1440,height:900});
 await line.fill('12.5');await invoice.fill('5.5');
 await expect(page.locator('.checkout-grand-total strong')).toContainText('16.54');
 await line.focus();await line.press('ArrowUp');await expect(line).toHaveValue('12.6');
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('pos-descuentos.png'),timeout:30000});
 expect(backend.commits()).toBe(0);
});

test('cash shift mandatory POS opening, sale attribution, denominations and second shift',async({page})=>{
 test.skip(process.env.VITE_FARMI_CASH_SHIFTS!=='true','Isolated cash shift build');
 const shiftStatus={enabled:true,canOpen:true,canReview:false,current:null,history:[]};
 const fixture=structuredClone({...empty,settings:printSettings,products:[{...product,taxEnabled:false}]});
 const backend=await setup(page,{fixture,persistFixture:true,cashShiftFixture:shiftStatus,extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['ventas','dashboard']}});
 backend.release();await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await page.locator('.sidebar').getByRole('button',{name:'POS Venta',exact:true}).click();
 const turn=page.getByRole('dialog',{name:'Turnos de caja'});
 await expect(turn).toBeVisible();await expect(turn.getByText('Caja cerrada',{exact:true})).toBeVisible();
 await expect(turn.getByRole('textbox',{name:'Fondo inicial de efectivo'})).toBeFocused();
 await expect(turn.getByRole('button',{name:'Confirmar apertura de caja'})).toBeDisabled();
 const history=page.getByRole('dialog',{name:'Historial de turnos',exact:true});
 const historyButton=turn.getByRole('button',{name:'Historial de turnos',exact:true});
 await expect(turn.locator('.cash-shift-history-list')).toHaveCount(0);
 await expect(turn.getByText('Todavía no hay turnos registrados.')).toHaveCount(0);
 await turn.getByRole('textbox',{name:'Fondo inicial de efectivo'}).fill('25');
 await historyButton.click();await expect(history).toBeVisible();
 await expect(history.getByText('Todavía no hay turnos registrados.')).toBeVisible();
 await expect(history.getByRole('button',{name:'Todos los usuarios'})).toHaveCount(0);
 await page.keyboard.press('Escape');await expect(history).toHaveCount(0);
 await expect(historyButton).toBeFocused();
 await expect(turn.getByRole('textbox',{name:'Fondo inicial de efectivo'})).toHaveValue('25');
 await turn.getByRole('button',{name:'Cerrar ventana de turnos'}).click();
 await expect(turn).toBeHidden();
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'}),pay=page.getByRole('button',{name:'Cobrar',exact:true});
 await search.fill(product.code);await search.press('Enter');
 await expect(page.locator('.cart-row')).toHaveCount(1);await expect(pay).toBeDisabled();await expect(page.locator('#pos-cash-shift-required')).toBeVisible();
 expect(backend.invoiceNumberRequests).toHaveLength(0);expect(backend.commits()).toBe(0);
 await page.locator('.sidebar').getByRole('button',{name:'Dashboard',exact:true}).click();
 await page.locator('.sidebar').getByRole('button',{name:'POS Venta',exact:true}).click();
 await expect(turn).toBeVisible();await expect(turn.getByRole('textbox',{name:'Fondo inicial de efectivo'})).toBeFocused();
 await turn.getByRole('textbox',{name:'Fondo inicial de efectivo'}).fill('L 100.00');
 await turn.getByRole('button',{name:'Confirmar apertura de caja'}).click();
 await expect(turn).toBeHidden();const first=shiftStatus.current.id;await expect(pay).toBeEnabled();
 await expect(page.locator('.cart-row')).toHaveCount(1);
 await pay.click();const payment=page.getByRole('dialog',{name:'Cobro y emisión de factura'});await payment.getByRole('spinbutton',{name:'Monto entregado por el cliente'}).fill('20');
 await payment.getByRole('button',{name:'Confirmar cobro',exact:true}).click();
 await expect(payment.getByRole('heading',{name:'Factura lista'})).toBeVisible();
 expect(fixture.sales).toHaveLength(1);expect(fixture.sales[0].cashShiftId).toBe(first);expect(shiftStatus.current.expected).toBe(120);
 await payment.getByRole('button',{name:'Cerrar',exact:true}).click();
 await page.getByRole('button',{name:'Ver turno de caja',exact:true}).click();
 await expect(turn.locator('.cash-shift-expected')).toContainText('120.00');
 await turn.getByRole('checkbox',{name:'Contar por denominación'}).check();
 await turn.getByRole('spinbutton',{name:'Billetes de 100 lempiras'}).fill('1');
 await turn.getByRole('spinbutton',{name:'Billetes de 20 lempiras'}).fill('1');
 await turn.getByRole('button',{name:'Confirmar cierre de turno'}).click();
 await expect(turn.getByText('Caja cerrada',{exact:true})).toBeVisible();expect(shiftStatus.history[0].difference).toBe(0);
 await expect(turn.locator('.cash-shift-history-list')).toHaveCount(0);
 await historyButton.click();await expect(history).toBeVisible();
 await expect(history.locator('.cash-shift-history-list article')).toHaveCount(1);
 await expect(history.locator('.cash-shift-history-list article')).toContainText('Diferencia');
 await page.setViewportSize({width:390,height:844});
 const historyFrame=await history.boundingBox();expect(historyFrame.x).toBeGreaterThanOrEqual(0);expect(historyFrame.x+historyFrame.width).toBeLessThanOrEqual(391);
 await history.getByRole('button',{name:'Cerrar historial de turnos',exact:true}).click();await expect(history).toHaveCount(0);
 await page.setViewportSize({width:1440,height:900});
 await turn.getByRole('button',{name:'Cerrar ventana de turnos'}).click();
 await search.fill(product.code);await search.press('Enter');await expect(pay).toBeDisabled();
 await page.getByRole('button',{name:'Abrir caja',exact:true}).click();
 await turn.getByRole('textbox',{name:'Fondo inicial de efectivo'}).fill('50');
 await turn.getByRole('button',{name:'Confirmar apertura de caja'}).click();
 await expect(turn.getByText('Caja abierta',{exact:true})).toBeVisible();expect(shiftStatus.current.id).not.toBe(first);expect(shiftStatus.current.expected).toBe(50);
 await turn.getByRole('button',{name:'Cerrar ventana de turnos'}).click();
 await page.reload();await expect(page.locator('.topbar')).toBeVisible();
 // Workspace selection after refresh may start at Dashboard.
 if(!await search.isVisible())await page.locator('.sidebar').getByRole('button',{name:'POS Venta',exact:true}).click();
 await expect(page.getByRole('button',{name:'Ver turno de caja',exact:true})).toBeVisible();await expect(turn).toBeHidden();
 expect(shiftStatus.history).toHaveLength(2);expect(backend.commits()).toBe(1);
});

for(const mayEdit of [false,true]){
 test('POS search keeps results and accumulates rapid clicks, with edit permission '+mayEdit,async({page})=>{
  const backend=await setup(page,{fixture:{...structuredClone(empty),products:[product]},extraAppMetadata:{farmi_role:'Ventas',farmi_permissions:['dashboard','ventas'],farmi_pos_edit_product:mayEdit}});backend.release();
  await openPos(page);await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'}),results=page.getByRole('region',{name:'Catálogo de productos'}),button=results.locator('.pos-result-add');
  const qty=page.locator('.qty b');
  await search.fill(product.name);
  await expect(button).toHaveCount(1);
  await button.dblclick();
  await expect(qty).toHaveText('2');
  await expect(search).toHaveValue(product.name);
  await expect(button).toBeVisible();
  await expect(page.getByRole('dialog',{name:'Editar producto'})).toHaveCount(0);
  await button.click();
  await expect(qty).toHaveText('3');
  await results.getByRole('button',{name:'Vista de lista',exact:true}).click();
  await button.dblclick();
  await expect(qty).toHaveText('5');
  await button.click();
  await expect(qty).toHaveText('5');
  await expect(results.getByText(/Stock insuficiente/)).toBeVisible();
  await expect(search).toHaveValue(product.name);
  await expect(page.locator('.cart-row')).toHaveCount(1);
  if(mayEdit){
   await results.getByRole('button',{name:'Editar '+product.name,exact:true}).click();
   await expect(page.getByRole('dialog',{name:'Editar producto'})).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(qty).toHaveText('5');
  }
  await page.locator('.cart-row').getByRole('button',{name:'Disminuir cantidad de '+product.name}).click();
  await expect(qty).toHaveText('4');
  await search.fill(product.code);await search.press('Enter');
  await expect(qty).toHaveText('5');
  await expect(search).toHaveValue('');
  expect(backend.commits()).toBe(0);
 });
}

test('Farmi alerts supplier expiry at six calendar months with actual lot and remaining stock',async({page})=>{
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const expiryAfter=(days)=>{const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);};
 const expiry=expiryAfter(170),future=expiryAfter(195);
 const eligible={...product,id:101,code:'EARLY-LOT',name:'Producto devolución anticipada',stock:3,supplier:'Proveedor de catálogo',expiry:future};
 const outside={...product,id:102,code:'OUTSIDE',name:'Producto fuera del plazo',stock:2,expiry:future};
 const emptyStock={...product,id:103,code:'EMPTY-EXP',name:'Producto sin existencias',stock:0,expiry,minStock:0};
 const lot={id:'early-lot',productId:101,lotCode:'DEV-LOT-A',expiry,receivedAt:day+'T10:00:00Z',supplier:'Distribuidor lote XYZ',unitCost:10,quantityReceived:3,quantityRemaining:3,sourceReference:'DEV-TEST',opening:true};
 const fixture={...structuredClone(empty),products:[eligible,outside,emptyStock],inventoryLots:[lot],fefoProductIds:[101],suppliers:[{id:12,code:'PR-12',name:'Distribuidor lote XYZ',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true}]};
 const backend=await setup(page,{fixture});backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await expect(page.getByText('Vencen en los próximos 6 meses',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:/^Notificaciones: \d+ sin leer$/}).click();
 const preview=page.getByRole('dialog',{name:'Notificaciones',exact:true});
 await expect(preview.getByRole('button',{name:/Vencimiento próximo: Producto devolución anticipada.*DEV-LOT-A.*Distribuidor lote XYZ.*Solicitar cambio o devolución/})).toBeVisible();
 await preview.getByRole('button',{name:'Ver todas'}).click();
 const center=page.locator('.farmi-notification-center:visible');
 const search=center.getByRole('textbox',{name:'Buscar notificaciones'});
 await search.fill('Distribuidor lote XYZ');
 const rows=center.locator('tbody tr');
 await expect(rows).toHaveCount(1);await expect(rows).toContainText('3 unidades');await expect(rows).toContainText(expiry);await expect(rows).not.toContainText('Proveedor de catálogo');
 await search.fill('Producto fuera del plazo');await expect(rows).toContainText('No hay alertas');
 await search.fill('Producto sin existencias');await expect(rows).toContainText('No hay alertas');
 await search.fill('Distribuidor lote XYZ');
 await center.getByRole('button',{name:/Resolver: Vencimiento próximo/}).click();
 await expect(page.getByRole('button',{name:'Ir a pestaña Control de vencimientos',exact:true})).toHaveAttribute('aria-current','page');
 await expect(page.getByRole('textbox',{name:'Buscar productos por vencimiento'})).toHaveValue('EARLY-LOT');
 const expiryRows=page.locator('.expiry-products-table:visible tbody tr');
 await expect(expiryRows).toHaveCount(1);await expect(expiryRows).toContainText('Producto devolución anticipada');await expect(expiryRows).toContainText('DEV-LOT-A');await expect(expiryRows).toContainText('Distribuidor lote XYZ');
 await page.getByRole('button',{name:'Gestionar cambio o devolución',exact:true}).click();
 const supplierReturn=page.getByRole('dialog',{name:'Cambios y devoluciones de productos',exact:true});
 await expect(supplierReturn).toBeVisible();await expect(supplierReturn.getByRole('status').filter({hasText:'DEV-LOT-A'})).toBeVisible();
 await expect(supplierReturn.getByRole('combobox',{name:'Proveedor',exact:true})).toHaveValue('Distribuidor lote XYZ');
 await expect(supplierReturn.getByRole('combobox',{name:/Factura de compra/})).toHaveValue('');
 expect(backend.commits()).toBe(0);
});

test('Notification bell opens exact inventory product without any inventory write',async({page})=>{
 const scarce={...product,id:22,code:'NOT-LOW-22',name:'Aviso existencia específica',stock:1,minStock:4};
 const backend=await setup(page,{fixture:{...empty,products:[scarce]}});backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.locator('.farmi-notifications-trigger').click();
 await page.getByRole('dialog',{name:'Notificaciones',exact:true}).getByRole('button',{name:/Existencia baja: Aviso existencia específica/}).click();
 await expect(page.getByRole('button',{name:'Ir a pestaña Productos',exact:true})).toHaveAttribute('aria-current','page');
 await expect(page.getByRole('dialog',{name:'Detalle del producto'}).filter({hasText:'Aviso existencia específica'})).toBeVisible();
 expect(backend.commits()).toBe(0);
});

for(const kind of ['receivable','payable','order','margin','backup'])test('Notification opens relevant section and record: '+kind,async({page})=>{
 const currentDate=new Date().toISOString();
 const order={id:991,number:'PED-NOTIF-991',customer:'Cliente de pedido alertado',date:currentDate,updatedAt:currentDate,status:'Pendiente',total:20,items:[{...product,qty:1,price:20}]};
 const fixture={...structuredClone(empty),products:[{...product,name:'Producto margen alertado',cost:19,retail:20,wholesale:20}],orders:kind==='order'?[order]:[],receivables:kind==='receivable'?[{id:901,saleId:9010,customer:'Cliente alerta',total:120,paid:0,date:'2026-06-01',dueDate:'2026-06-05'}]:[],payables:kind==='payable'?[{id:902,invoiceNumber:'FACT-NOTIF-902',supplier:'Proveedor alerta',total:150,paid:0,date:'2026-06-01',dueDate:'2026-06-05'}]:[]};
 const backend=await setup(page,{fixture});backend.release();
 if(kind==='backup'){const cors={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'};await page.route('**/rest/v1/rpc/farmi_backup_history',route=>route.fulfill({status:route.request().method()==='OPTIONS'?204:200,headers:cors,...(route.request().method()==='OPTIONS'?{body:''}:{json:{backups:[],scheduled:false,lastAutomaticStatus:'failed',storedBytes:0,limitBytes:400*1024*1024}})}));}
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.locator('.farmi-notifications-trigger').click();
 const preview=page.getByRole('dialog',{name:'Notificaciones',exact:true});
 const labels={receivable:/Cuenta por cobrar vencida: Cliente alerta/,payable:/Cuenta por pagar vencida: Proveedor alerta/,order:/Pedido pendiente: PED-NOTIF-991/,margin:/Margen bajo objetivo: Producto margen alertado/,backup:/Respaldo automático fallido/};
 await preview.getByRole('button',{name:labels[kind]}).click();
 if(kind==='receivable'){await expect(page.locator('.farmi-receivables-page:visible .notification-focused-row')).toContainText('#9010');await expect(page.getByRole('heading',{name:'Cliente alerta',exact:true})).toBeVisible();}
 if(kind==='payable'){await expect(page.locator('.farmi-payables-page:visible .notification-focused-row')).toContainText('FACT-NOTIF-902');await expect(page.getByRole('heading',{name:'Proveedor alerta',exact:true})).toBeVisible();}
 if(kind==='order'){await expect(page.locator('.orders-tab[aria-selected="true"]').getByRole('button',{name:'Cerrar PED-NOTIF-991',exact:true})).toBeVisible();}
 if(kind==='margin'){await expect(page.getByRole('heading',{name:'Márgenes de precios',exact:true})).toBeVisible();await expect(page.getByLabel('Buscar registro')).toHaveValue('Producto margen alertado');}
 if(kind==='backup'){await expect(page.locator('.farmi-backup-settings:visible')).toBeVisible();}
 expect(backend.commits()).toBe(0);
});

test('Notification for high rotation stock opens intelligent purchases filtered by product',async({page})=>{
 const item={...product,id:81,name:'Producto alta rotación alerta',code:'ROT-NOT-81',stock:0,minStock:0};
 const saleDate=new Date(Date.now()-2*86400000).toISOString();
 const sale={id:191,type:'minorista',date:saleDate,items:[{...item,productId:item.id,qty:120,price:20,baseUnitsPerSale:1}],total:2400,payment:'Efectivo'};
 const backend=await setup(page,{fixture:{...structuredClone(empty),products:[item],sales:[sale]}});backend.release();await page.goto('/');
 await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.locator('.farmi-notifications-trigger').click();
 await page.getByRole('dialog',{name:'Notificaciones',exact:true}).getByRole('button',{name:/Producto de alta rotación agotado: Producto alta rotación alerta/}).click();
 const planner=page.getByRole('dialog',{name:/Compras inteligentes/});
 await expect(planner).toBeVisible();
 await expect(planner.getByPlaceholder('Producto, código o laboratorio')).toHaveValue('ROT-NOT-81');
 expect(backend.commits()).toBe(0);
});

test('Notification of a web request opens requests with the appropriate status',async({page})=>{
 const backend=await setup(page);backend.release();
 const codes=['new_requests','review_requests','customer_approvals','dispatch_pending','delivery_pending','promotions_expiring'];
 const cors={'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'*'};
 await page.route('**/rest/v1/rpc/farmi_store_notification_summary',route=>route.fulfill({status:route.request().method()==='OPTIONS'?204:200,headers:cors,...(route.request().method()==='OPTIONS'?{body:''}:{json:codes.map(code=>({code,count:code==='review_requests'?1:0,version:'a'.repeat(32)}))})}));
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.locator('.farmi-notifications-trigger').click();
 await page.getByRole('dialog',{name:'Notificaciones',exact:true}).getByRole('button',{name:/Solicitudes web en revisión/}).click();
 await expect(page.getByRole('button',{name:'Solicitudes',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('#store-panel-requests:visible').getByLabel('Estado de solicitud')).toHaveValue('En revisión');
 expect(backend.commits()).toBe(0);
});

test('Configuración restringe opciones empresariales a administrador y conserva preferencias personales',async({browser})=>{
 for(const role of ['Supervisor','Solo lectura']){
  const page=await browser.newPage();
  const backend=await setup(page,{readOnly:role==='Solo lectura',extraAppMetadata:{farmi_role:role,farmi_permissions:['dashboard','inventario','configuracion']}});backend.release();
  let adminRequests=0;
  await page.route('**/api/admin-users',route=>{adminRequests++;return route.fulfill({status:403,json:{error:'No autorizado'}});});
  await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await page.locator('.sidebar').getByRole('button',{name:'Configuración',exact:true}).click();
  const nav=page.getByRole('navigation',{name:'Secciones de configuración'});await expect(nav).toBeVisible();
  for(const title of ['Datos de empresa','Usuarios y permisos','Formatos de documentos','Monedas y pagos','Sucursales y almacenes','Sistema','Copias de seguridad'])
   await expect(nav.getByRole('button',{name:title,exact:true})).toHaveCount(0);
  await expect(page.getByText(/configuración empresarial.*administrador/i)).toBeVisible();
  const hub=page.locator('.farmi-module-settings');
  await hub.getByRole('button',{name:'Configurar Inventario',exact:true}).click();
  await expect(hub.getByRole('button',{name:'Agregar categorías',exact:true})).toBeDisabled();
  await expect(hub.getByRole('button',{name:/Sucursales y almacenes/})).toHaveCount(0);
  await hub.getByRole('combobox',{name:'Densidad de tablas',exact:true}).selectOption('compact');
  await hub.getByRole('button',{name:'Guardar ajustes del módulo',exact:true}).click();
  await nav.getByRole('button',{name:'Apariencia',exact:true}).click();
  await page.getByRole('checkbox',{name:'Habilitar atajos de teclado',exact:true}).uncheck();
  await visualNavigate(page,'Inventario',null,'Inventario',false);
  await expect(page.locator('.app')).toHaveAttribute('data-table-density','compact');
  expect(backend.commits()).toBe(0);expect(adminRequests).toBe(0);await page.close();
 }
});

test('Configuración: permisos editables no exceden el rol autorizado por servidor',async({page})=>{
 const backend=await setup(page);backend.release();const seller={id:'11111111-2222-4333-8444-555555555555',email:'vendedor-prueba@users.farmi.invalid',name:'Vendedor prueba',role:'Ventas',permissions:['ventas'],active:true,createdAt:'2026-12-01',lastSignInAt:null,emailConfirmed:true,isAdmin:false};
 let writes=0;await page.route('**/api/admin-users',route=>{
  const body=route.request().postDataJSON();
  if(body.action==='status')return route.fulfill({json:{isAdmin:true}});
  if(body.action==='list')return route.fulfill({json:{users:[seller]}});
  writes++;return route.fulfill({status:400,json:{error:'Escritura inesperada'}});
 });
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('button',{name:'Usuarios y permisos',exact:true}).click();
 const create=page.locator('.settings-editor').filter({has:page.getByRole('heading',{name:'Crear cuenta de acceso'})});
 await expect(create.getByRole('checkbox',{name:'Inventario',exact:true})).toBeDisabled();
 await expect(create.getByRole('checkbox',{name:'Configuración',exact:true})).toBeDisabled();
 await expect(create.getByRole('checkbox',{name:'POS Venta',exact:true})).toBeEnabled();
 const row=page.locator('.admin-managed-user').filter({hasText:seller.name});
 await row.getByRole('button',{name:'Editar permisos',exact:true}).click();
 await expect(row.getByRole('checkbox',{name:'Inventario',exact:true})).toBeDisabled();
 await expect(row.getByRole('checkbox',{name:'Configuración',exact:true})).toBeDisabled();
 await expect(row.getByRole('checkbox',{name:'POS Venta',exact:true})).toBeEnabled();
 expect(writes).toBe(0);expect(backend.commits()).toBe(0);
});

test('Configuración móvil muestra selector compacto y módulo elegido sin lista larga',async({page},testInfo)=>{
 const backend=await setup(page);backend.release();await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await page.locator('.sidebar').getByRole('button',{name:'Configuración',exact:true}).click();
 await page.setViewportSize({width:390,height:844});
 const hub=page.locator('.farmi-module-settings'), selector=hub.getByRole('combobox',{name:'Seleccionar módulo de configuración',exact:true});
 await expect(selector).toBeVisible();await expect(hub.getByRole('navigation',{name:'Módulos configurables'})).toBeHidden();
 await selector.selectOption('cotizaciones');
 await expect(selector).toHaveValue('cotizaciones');await expect(hub.locator('.farmi-module-settings-heading h2')).toHaveText('Cotizaciones');
 const box=await hub.locator('.farmi-module-settings-nav').boundingBox();expect(box.height).toBeLessThan(150);
 await expect(hub.getByRole('combobox',{name:'Densidad de tablas',exact:true})).toBeVisible();
 expect(await hub.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('modulos-movil-compacto.png'),animations:'disabled'});
 await page.setViewportSize({width:1440,height:900});
 await expect(selector).toBeHidden();await expect(hub.getByRole('navigation',{name:'Módulos configurables'}).getByRole('button',{name:'Configurar Cotizaciones'})).toHaveAttribute('aria-pressed','true');
 if(process.env.FARMI_VISUAL_EVIDENCE==='true')await page.screenshot({path:testInfo.outputPath('modulos-escritorio.png'),animations:'disabled'});
 expect(backend.commits()).toBe(0);
});

test.describe('exact supplier return and replacement',()=>{
 test.skip(process.env.VITE_FARMI_SUPPLIER_LOT_RETURNS!=='true','Capability-gated synthetic supplier lot tests');
 function returnFixture(){
  const date='2026-12-01T12:00:00.000Z',supplier=(id,name)=>({id,name,contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true});
  const history=(id,purchaseId,supplier,unitCost,lotCode,expiry)=>({id,purchaseId,productId:1,productCode:product.code,productName:product.name,supplier,unitCost,lotCode,expiry,date,quantity:5});
  const a=history(111,11,'Proveedor A',10,'LOT-A','2099-01-01'),b=history(112,12,'Proveedor B',12,'LOT-B','2026-10-01');
  const lot=(id,h,sourceReference)=>({id,productId:1,lotCode:h.lotCode,expiry:h.expiry,receivedAt:date,supplier:h.supplier,unitCost:h.unitCost,quantityReceived:5,quantityRemaining:5,sourceReference,opening:false});
  const purchase=(id,supplier,invoiceNumber,total)=>({id,supplier,invoiceNumber,total,paymentMethod:'Contado',date});
  return {...empty,products:[{...product,stock:10,cost:11}],suppliers:[supplier(11,'Proveedor A'),supplier(12,'Proveedor B')],purchases:[purchase(11,'Proveedor A','A-001',50),purchase(12,'Proveedor B','B-001',60)],purchaseCostHistory:[a,b],inventoryLots:[lot('lot-a',a,'A-001'),lot('lot-b',b,'B-001')],fefoProductIds:[1],lotKardex:[],supplierReturns:[]};
 }
 async function openReturn(page){
  await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
  await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
  await page.getByRole('button',{name:'Cambios y devoluciones',exact:true}).click();
  return page.getByRole('dialog',{name:'Cambios y devoluciones de productos'});
 }
 async function createExact(dialog){
  await dialog.getByRole('combobox',{name:'Proveedor',exact:true}).selectOption('Proveedor A');
  await dialog.getByRole('combobox',{name:'Factura de compra',exact:true}).selectOption('11');
  await dialog.getByRole('combobox',{name:'Producto / línea de compra',exact:true}).selectOption('111');
  await dialog.getByRole('combobox',{name:/^Lote exacto de la recepción/}).selectOption('lot-a');
  await dialog.getByRole('spinbutton',{name:/^Cantidad/}).fill('2');
  await dialog.getByRole('button',{name:'Registrar devolución',exact:true}).click();
  await expect(dialog.getByText(/Devolución registrada como pendiente/)).toBeVisible();
 }
 test('selects exact original lot, confirms after ACK, and receives documented replacement once',async({page})=>{
  const fixture=returnFixture(),backend=await setup(page,{fixture,persistFixture:true,supplierLotCapability:true,writeLatencyMs:1100});backend.release();
  const dialog=await openReturn(page);await createExact(dialog);
  expect(fixture.supplierReturns[0].items[0]).toMatchObject({lotId:'lot-a',purchaseCostHistoryId:111,unitCost:10,quantity:2});
  expect(fixture.inventoryLots.map(l=>l.quantityRemaining)).toEqual([5,5]);
  await dialog.getByRole('button',{name:'Confirmar salida',exact:true}).click();
  await expect(dialog.locator('tbody').getByText('Pendiente',{exact:true})).toBeVisible();
  await expect(dialog.getByText(/Salida registrada y descontada/)).toBeVisible();
  expect(fixture.inventoryLots.map(l=>l.quantityRemaining)).toEqual([3,5]);expect(fixture.products[0].stock).toBe(8);
  await dialog.getByRole('button',{name:'Cambio recibido',exact:true}).click();
  const receipt=dialog.getByRole('region',{name:'Recepción de reemplazo por lote'});
  await receipt.getByLabel('Lote recibido',{exact:true}).fill('LOT-NEW');
  await receipt.getByLabel('Vencimiento recibido',{exact:true}).fill('2099-12-31');
  await receipt.getByLabel('Documento de reemplazo del proveedor',{exact:true}).fill('CAMBIO-001');
  await receipt.getByRole('button',{name:'Confirmar recepción de reemplazo',exact:true}).click();
  await expect(dialog.getByText(/Reposición registrada en inventario/)).toBeVisible();
  expect(fixture.inventoryLots.map(l=>l.quantityRemaining)).toEqual([3,5,2]);
  expect(fixture.inventoryLots[2]).toMatchObject({lotCode:'LOT-NEW',unitCost:10,supplier:'Proveedor A'});
  expect(fixture.products[0].stock).toBe(10);expect(fixture.purchases).toHaveLength(2);expect(fixture.payables).toHaveLength(0);
  await expect(dialog.getByRole('button',{name:'Cambio recibido',exact:true})).toHaveCount(0);
  expect(backend.commits()).toBe(3);
 });
 test('lost dispatch ACK leaves UI unconfirmed and reload does not repeat deduction',async({page})=>{
  const fixture=returnFixture(),backend=await setup(page,{fixture,persistFixture:true,supplierLotCapability:true,supplierReturnLoseAck:true});backend.release();
  let dialog=await openReturn(page);await createExact(dialog);
  await dialog.getByRole('button',{name:'Confirmar salida',exact:true}).click();
  await expect(dialog.getByText(/No se confirmó la salida/)).toBeVisible();
  expect(fixture.inventoryLots.map(l=>l.quantityRemaining)).toEqual([3,5]);
  expect(backend.commits()).toBe(2);
  dialog=await openReturn(page);
  await expect(dialog.locator('tbody').getByText('Enviado al proveedor',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Confirmar salida',exact:true})).toHaveCount(0);
  expect(backend.commits()).toBe(2);expect(fixture.products[0].stock).toBe(8);
 });
 test('server without capability rejects registration without a write',async({page})=>{
  const fixture=returnFixture(),backend=await setup(page,{fixture,persistFixture:true,supplierLotCapability:false});backend.release();
  const dialog=await openReturn(page);
  await dialog.getByRole('combobox',{name:'Proveedor',exact:true}).selectOption('Proveedor A');
  await dialog.getByRole('combobox',{name:'Factura de compra',exact:true}).selectOption('11');
  await dialog.getByRole('combobox',{name:'Producto / línea de compra',exact:true}).selectOption('111');
  await dialog.getByRole('combobox',{name:/^Lote exacto de la recepción/}).selectOption('lot-a');
  await dialog.getByRole('button',{name:'Registrar devolución',exact:true}).click();
  await expect(dialog.getByText(/No se confirmó el registro/)).toBeVisible();
  expect(backend.commits()).toBe(0);expect(fixture.supplierReturns).toHaveLength(0);
 });
});

// Visual remediation: geometry assertions catch unusable whitespace, covered
// controls and insufficient insets rather than snapshotting implementation CSS.
test('audit remediation mobile report and inventory density preserve usable actions',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});backend.release();
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await page.locator('.topbar').getByRole('switch').click();
 await visualNavigate(page,'Reportes e impresión',null,'Reportes e impresión',true);
 const report=page.locator('.farmi-screen-report-kpis');
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});
  const cards=await report.evaluate(el=>{
   const p=el.getBoundingClientRect(),rows=[...el.querySelectorAll('.metric')].map(c=>{const r=c.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,right:r.right};});
   return {w:p.width,rows};
  });
  console.log('AUDIT_REPORT_DENSITY',width,cards);
  if(width===390){expect.soft(cards.rows[0].y).toBeCloseTo(cards.rows[1].y,0);expect.soft(cards.rows[0].w+cards.rows[1].w).toBeGreaterThan(cards.w*.85);}
  else {expect.soft(cards.rows[0].w).toBeGreaterThan(cards.w*.85);}
  await page.screenshot({path:testInfo.outputPath('report-'+width+'.png')});
 }
 await page.setViewportSize({width:390,height:844});await visualNavigate(page,'Inventario',null,'Inventario',true);
 const heading=page.locator('.inventory-products-card:visible .inventory-list-heading');
 const actions=heading.locator('.list-export-actions');
 const layout=await actions.evaluate(el=>{
  const r=el.getBoundingClientRect();
  const rows=[...el.children].filter(x=>x.getClientRects().length).map(x=>{const b=x.getBoundingClientRect();return {y:b.y,x:b.x,w:b.width,h:b.height,right:b.right};});
  return {width:r.width,rows,heading:el.parentElement.getBoundingClientRect().width};
 });
 console.log('AUDIT_INVENTORY_ACTIONS',layout);
 expect.soft(layout.width).toBeGreaterThan(layout.heading*.85);
 expect.soft(new Set(layout.rows.map(r=>Math.round(r.y))).size).toBeLessThanOrEqual(2);
 expect.soft(layout.rows.every(r=>r.h>=44)).toBeTruthy();
 await page.screenshot({path:testInfo.outputPath('inventory-390.png')});
 expect(backend.commits()).toBe(0);
});

test('audit remediation mobile POS empty catalog and visible total shortcut',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:empty});backend.release();
 await page.setViewportSize({width:390,height:844});await openPos(page);
 const emptyResults=page.locator('.pos-catalog-results');
 const geometry=await emptyResults.evaluate(el=>({height:el.getBoundingClientRect().height,top:el.getBoundingClientRect().top}));
 console.log('AUDIT_POS_EMPTY',geometry);
 expect.soft(geometry.height).toBeLessThanOrEqual(100);
 await page.screenshot({path:testInfo.outputPath('mobile-pos-empty.png')});
 const shortcut=page.getByRole('button',{name:/Ver total y cobro/});
 expect.soft(await shortcut.count()).toBe(1);
 const search=page.getByRole('textbox',{name:'Buscar o escanear código de producto'});
 await search.fill('AUDIT');await expect(page.locator('.pos-result-row')).toHaveCount(1);
 const ribbon=await page.locator('.pos-toolbar>button').evaluateAll(nodes=>nodes.map(el=>{
  const r=el.getBoundingClientRect(),s=getComputedStyle(el);const label=document.createRange();label.selectNodeContents(el);
  const t=label.getBoundingClientRect();return {width:r.width,text:t.width,pad:parseFloat(s.paddingLeft)+parseFloat(s.paddingRight)};
 }));
 expect.soft(ribbon.every(x=>x.text<=x.width-x.pad+1)).toBeTruthy();
 await page.locator('.pos-result-add').click();await expect(page.locator('.cart-row')).toHaveCount(1);
 if(await shortcut.count()){
  await expect(shortcut).toContainText('L 20.00');
  await expect(shortcut).toBeInViewport();
  await page.screenshot({path:testInfo.outputPath('mobile-pos-shortcut.png')});
  await shortcut.click();
  await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toBeInViewport();
  await expect(page.getByRole('button',{name:'Cobrar',exact:true})).toBeEnabled();
 }
 await page.screenshot({path:testInfo.outputPath('mobile-pos.png')});
 expect(backend.commits()).toBe(0);
});

test('audit remediation mobile assistant trigger cannot overlay form controls',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});backend.release();
 await page.setViewportSize({width:390,height:844});await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Facturación','Facturación estándar','Facturación estándar',true);
 const fab=page.getByRole('button',{name:'Abrir asistente FARMI',exact:true});
 await expect(fab).toBeVisible();
 const geometry=await fab.evaluate(el=>{
  const r=el.getBoundingClientRect(),main=document.querySelector('.farmi-page').getBoundingClientRect();
  return {fabTop:r.top,fabBottom:r.bottom,mainTop:main.top,mainBottom:main.bottom};
 });
 console.log('AUDIT_ASSISTANT_GEOMETRY',geometry);
 expect.soft(geometry.fabBottom<=geometry.mainTop||geometry.fabTop>=geometry.mainBottom).toBeTruthy();
 await fab.click();await expect(page.getByRole('dialog',{name:'Asistente IA FARMI'})).toBeVisible();
 await page.getByRole('button',{name:'Cerrar asistente',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Asistente IA FARMI'})).toHaveCount(0);
 await page.screenshot({path:testInfo.outputPath('assistant-mobile.png')});
 expect(backend.commits()).toBe(0);
});

test('audit remediation POS total discount retains readable eight-pixel insets and full number',async({page})=>{
 const backend=await setup(page,{fixture:empty});backend.release();await openPos(page);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:900});
  const discount=page.getByRole('spinbutton',{name:'Porcentaje de descuento al total de la factura'});
  await discount.fill('99.9');
  const field=await discount.evaluate(el=>{
   const s=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d');ctx.font=s.font;
   return {left:parseFloat(s.paddingLeft),right:parseFloat(s.paddingRight),room:el.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),text:ctx.measureText(el.value).width};
  });
  expect.soft(field.left).toBeGreaterThanOrEqual(8);expect.soft(field.right).toBeGreaterThanOrEqual(8);
  expect.soft(field.room).toBeGreaterThan(field.text+2);
  await expect(discount).toHaveValue('99.9');
 }
 expect(backend.commits()).toBe(0);
});

test('audit remediation inventory PDF split preserves readable icon and label on narrow phones',async({page},testInfo)=>{
 const backend=await setup(page,{fixture:structuredClone(visualFixture)});backend.release();
 await page.setViewportSize({width:390,height:844});await page.goto('/');await expect(page.locator('.topbar')).toBeVisible();
 await visualNavigate(page,'Inventario',null,'Inventario',true);
 const actions=page.locator('.inventory-products-card:visible .list-export-actions');
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});await actions.scrollIntoViewIfNeeded();
  const g=await actions.evaluate(el=>{
   const m=el.querySelector('.download-main'),toggle=el.querySelector('.download-toggle');
   const b=m.getBoundingClientRect(),t=toggle.getBoundingClientRect(),i=m.querySelector('svg').getBoundingClientRect();
   const text=document.createRange();text.selectNodeContents([...m.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()));
   const r=text.getBoundingClientRect();
   const children=[...el.children].filter(n=>n.getClientRects().length).map(n=>n.getBoundingClientRect().width);
   const archived=el.querySelector('.inventory-archived-trigger'),archiveText=document.createRange();
   archiveText.selectNodeContents([...archived.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()));
   const archiveLines=[...archiveText.getClientRects()].filter(r=>r.width>1).length;
   return {iconInset:i.left-b.left,textInset:b.right-r.right,toggle:t.width,width:el.getBoundingClientRect().width,children,archiveLines};
  });
  console.log('AUDIT_INVENTORY_SPLIT',width,g);
  expect.soft(g.iconInset).toBeGreaterThanOrEqual(3);
  expect.soft(g.textInset).toBeGreaterThanOrEqual(3);
  expect.soft(g.toggle).toBeGreaterThanOrEqual(32);
  expect.soft(g.archiveLines).toBe(1);
  if(width===320)expect.soft(g.children.every(w=>w>=g.width*.95)).toBeTruthy();
  await page.screenshot({path:testInfo.outputPath('inventory-split-'+width+'.png')});
 }
 expect(backend.commits()).toBe(0);
});

test('legacy supplier return feature remains fail-closed with absent build flag',async({page})=>{
 test.skip(process.env.VITE_FARMI_SUPPLIER_LOT_RETURNS==='true','Disabled-build fixture only');
 const date='2026-12-01T12:00:00.000Z';
 const supplier={id:11,name:'Proveedor A',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true};
 const purchase={id:11,supplier:supplier.name,invoiceNumber:'A-001',total:50,paymentMethod:'Efectivo',date};
 const line={id:111,purchaseId:11,productId:1,productCode:product.code,productName:product.name,supplier:supplier.name,unitCost:10,lotCode:'LOT-A',expiry:'2099-01-01',date,quantity:5};
 const lot={id:'lot-a',productId:1,lotCode:line.lotCode,expiry:line.expiry,receivedAt:date,supplier:supplier.name,unitCost:10,quantityReceived:5,quantityRemaining:5,sourceReference:'A-001',opening:false};
 const oldReturn={id:100,supplier:supplier.name,purchaseReference:'11',date,status:'Pendiente',reason:'Vencimiento próximo',notes:'',totalCost:10,items:[{productId:1,productName:product.name,code:product.code,quantity:1,unitCost:10,reason:'Vencimiento próximo'}]};
 const fixture={...empty,products:[{...product,stock:5}],suppliers:[supplier],purchases:[purchase],purchaseCostHistory:[line],inventoryLots:[lot],fefoProductIds:[1],lotKardex:[],supplierReturns:[oldReturn]};
 const backend=await setup(page,{fixture,persistFixture:true,supplierLotCapability:true});backend.release();
 await page.goto('/');await expect(page.getByText('Sincronizado con Supabase',{exact:true})).toBeVisible();
 await visualNavigate(page,'Compras','Nueva compra','Nueva compra',false);
 await page.getByRole('button',{name:'Cambios y devoluciones',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Cambios y devoluciones de productos'});
 await expect(dialog.getByRole('button',{name:'Confirmar salida',exact:true})).toBeDisabled();
 await dialog.getByRole('combobox',{name:'Proveedor',exact:true}).selectOption(supplier.name);
 await dialog.getByRole('combobox',{name:'Factura de compra',exact:true}).selectOption('11');
 await dialog.getByRole('combobox',{name:'Producto / línea de compra',exact:true}).selectOption('111');
 await expect(dialog.getByRole('combobox',{name:/Lote exacto de la recepción/})).toBeDisabled();
 await expect(dialog.getByRole('button',{name:'Registrar devolución',exact:true})).toBeDisabled();
 expect(fixture.products[0].stock).toBe(5);expect(backend.commits()).toBe(0);
});
