'use strict';
// Access token lives only in this page's memory. Never localStorage, URL or logs.
let token=null,offset=0,total=0,busy=false,query='',stock='all',generation=0;
let nativeAlertsVersion=0;
const $=id=>document.getElementById(id);
let canEdit=false,editing=null,opening=false,saving=false,lotContext=null;
let directoryKind=null,dirOffset=0,dirTotal=0,dirRevision=null,dirBusy=false,dirEdit=null,dirGeneration=0,dirQuery='';
const dirFields=['code','name','rtn','phone','email','address'];
let buyProduct=null,buySupplier=null,buyBusy=false,buyView=0;
let buyStaged=[],buyStale=false;
let histOffset=0,histTotal=0,histFilters=null;
let compareOffset=0,compareTotal=0;
let orderProduct=null,orderSupplier=null,orderDraft=[],orderStale=false,orderOffset=0,orderTotal=0,orderFilters=null;
let receiptContext=null,receiptStale=false;
let rfqProduct=null,rfqDraft=[],rfqStale=false,rfqRevision=null,rfqLoaded=false,rfqOffset=0,rfqTotal=0,rfqFilters=null;
let offerContext=null,offerSupplier=null,offerStale=false,offerChanged=false,offerConversion=null,offerEditing=null;
let printContext=null,orderPrintId=null,requestPrintId=null;
let suggestionsOffset=0,suggestionsTotal=0,suggestionsFilters=null;
let posDraft=[],posPreview=null,posBusy=false,posSearch=null,posOffset=0,posTotal=0;
let posPaymentContext=null,posPaymentBusy=false;
let posCashReady=false,posCashChecking=false,posCashVersion=0,cashFromPos=false;
let posHistoryBusy=false,posHistoryFilters=null,posHistoryOffset=0,posHistoryTotal=0,posHistoryVersion=0;
let posSavedSale=null,posReceiptContext=null,posReceiptBusy=false;
let fiscalBusy=false,fiscalVersion=0,fiscalRevision=null,fiscalLoaded=false,fiscalVerified=null,fiscalBaseline=null;
let fiscalAuditBusy=false,fiscalAuditVersion=0,fiscalAuditOffset=0,fiscalAuditTotal=0;
let financeBusy=false,financeVersion=0;
let cashBusy=false,cashVersion=0,cashLoaded=false,cashShift=null,cashPending=null;
let cashLedgerLoaded=false,cashLedgerOffset=0,cashLedgerTotals=null,cashEntryPending=null;
let cashReconcileBusy=false,cashReconcileVersion=0,cashReconcileContext=null,cashReconcilePending=null,cashReconcileDone=false,cashReconcileStale=false;
let cashHistoryBusy=false,cashHistoryVersion=0,cashHistoryOffset=0,cashHistoryTotal=0;
let cashHistorySelected=null,cashReceiptContext=null,cashReceiptBusy=false;
let linkContext=null,linkSelected=null,linkStale=false;
const money=n=>'L '+Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const textFields=['code','name','laboratory','category','presentation'],numberFields=['minStock','cost','retail','wholesale','taxRate'];
function error(id,message){const el=$(id);el.textContent=message||'';el.hidden=!message;}
async function request(path,{method='GET',body}={}){
 const headers={};if(token)headers.Authorization='Bearer '+token;
 if(body!==undefined)headers['Content-Type']='application/json';
 const response=await fetch(path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit'});
 const data=await response.json();
 if(!response.ok)throw Object.assign(new Error(data.error||'Servicio no disponible'),{status:response.status});
 return data;
}
function clearSession(message=''){
 generation++;closeNativeAlerts(false);resetFinance();$('nav-finance').hidden=true;resetFiscal();$('nav-fiscal').hidden=true;resetPos();$('nav-pos').hidden=true;buyView++;buyBusy=false;resetPurchase();buyLock(false);$('purchase-panel').hidden=true;$('nav-purchases').hidden=true;dirGeneration++;directoryKind=null;dirOffset=0;dirTotal=0;dirRevision=null;dirBusy=false;dirEdit=null;dirQuery='';$('dir-query').value='';$('dir-rows').replaceChildren();$('dir-form').reset();if($('dir-dialog').open)$('dir-dialog').close();$('dir-new').disabled=false;$('dir-save').disabled=false;$('dir-cancel').disabled=false;$('directory-panel').hidden=true;$('inventory-panel').hidden=false;$('module-title').textContent='Inventario';$('nav-customers').hidden=true;$('nav-suppliers').hidden=true;lotContext=null;if($('lot-dialog').open)$('lot-dialog').close();$('lot-form').reset();$('lot-rows').replaceChildren();$('lot-moves').replaceChildren();canEdit=false;editing=null;opening=false;saving=false;if($('product-dialog').open)$('product-dialog').close();$('product-form').reset();$('new-product').hidden=true;$('actions-heading').hidden=true;token=null;offset=0;total=0;busy=false;query='';stock='all';$('query').value='';$('stock-filter').value='all';$('products').replaceChildren();$('account').textContent='';$('total').textContent='';$('page').textContent='';error('inventory-error','');$('workspace').hidden=true;$('login-screen').hidden=false;$('password').value='';error('login-error',message);
}
function closeNativeAlerts(focus=true){
 nativeAlertsVersion++;$('native-alerts-panel').hidden=true;$('native-alerts-trigger').setAttribute('aria-expanded','false');$('native-alerts-groups').replaceChildren();
 if(focus)$('native-alerts-trigger').focus({preventScroll:true});
}
function viewAlertStock(kind){
 if(!token||busy||dirBusy||buyBusy||saving||document.querySelector('dialog[open]'))return;
 if(!$('purchase-panel').hidden&&(buyStaged.length||buyProduct||orderDraft.length||rfqDraft.length)&&!window.confirm('¿Ir al inventario? Se descartará el borrador de compra sin guardar.'))return;
 query='';stock=kind;offset=0;$('query').value='';$('stock-filter').value=kind;
 closeNativeAlerts(false);$('nav-inventory').click();
}
async function openNativeAlerts(){
 if(!token||$('workspace').hidden||document.querySelector('dialog[open]'))return;
 const version=++nativeAlertsVersion,session=generation,alive=()=>version===nativeAlertsVersion&&session===generation&&!$('native-alerts-panel').hidden;
 $('native-alerts-trigger').setAttribute('aria-expanded','true');$('native-alerts-panel').hidden=false;$('native-alerts-groups').replaceChildren();$('native-alerts-status').textContent='Consultando existencias locales…';$('native-alerts-close').focus();
 const definitions=[{kind:'zero',priority:'Prioridad alta',className:'high',action:'Ver productos agotados',status:'Sin existencias'},{kind:'low',priority:'Otras alertas',className:'medium',action:'Ver existencias bajas',status:'Stock bajo'}];
 try{
  const responses=await Promise.all(definitions.map(d=>request('/erp/inventory/search',{method:'POST',body:{offset:0,query:'',stock:d.kind}})));
  if(!alive())return;
  if(!responses.every(r=>Number.isSafeInteger(r.total)&&r.total>=0&&r.offset===0&&Array.isArray(r.products)&&r.products.length===Math.min(50,r.total)))throw Error('Resumen de inventario no verificable.');
  const total=responses.reduce((n,r)=>n+r.total,0);
  $('native-alerts-status').textContent=total?total+' alertas activas de existencias':'No hay alertas de existencias.';
  responses.forEach((r,i)=>{
   if(!r.total)return;
   const d=definitions[i],section=document.createElement('section');section.className='native-alert-group '+d.className;
   const heading=document.createElement('div');heading.className='native-alert-group-head';
   const title=document.createElement('strong');title.textContent=d.priority;const count=document.createElement('span');count.textContent=String(r.total);heading.append(title,count);section.append(heading);
   for(const product of r.products.slice(0,3)){
    const item=document.createElement('article');item.className='native-alert-row';const label=document.createElement('strong'),detail=document.createElement('small');
    label.textContent=product.name||product.code;detail.textContent=d.status+' · '+product.code+' · '+product.stock+' unidades';item.append(label,detail);section.append(item);
   }
   const button=document.createElement('button');button.className='secondary native-alert-action';button.type='button';button.textContent=d.action;button.addEventListener('click',()=>viewAlertStock(d.kind));section.append(button);$('native-alerts-groups').append(section);
  });
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else $('native-alerts-status').textContent='No se pudieron verificar las alertas. Cierra y vuelve a consultar.';}}
}
$('native-alerts-trigger').addEventListener('click',()=>{$('native-alerts-panel').hidden?void openNativeAlerts():closeNativeAlerts();});
$('native-alerts-close').addEventListener('click',()=>closeNativeAlerts());
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('native-alerts-panel').hidden){e.preventDefault();closeNativeAlerts();}});
document.addEventListener('pointerdown',e=>{if(!$('native-alerts-panel').hidden&&!e.target.closest('.native-alerts'))closeNativeAlerts(false);});
function row(values){
 const tr=document.createElement('tr');values.forEach((value,i)=>{const td=document.createElement('td');td.textContent=value==null?'—':String(value);if(i>=5)td.className='number';tr.append(td);});return tr;
}
async function loadInventory(wanted=offset){
 if(busy||!token)return;
 const current=generation;busy=true;for(const id of ['refresh','previous','next','search','clear','query','stock-filter'])$(id).disabled=true;
 error('inventory-error','');$('products').replaceChildren();$('empty').hidden=true;$('total').textContent='Consultando base local…';$('page').textContent='';
 try{
  const data=await request('/erp/inventory/search',{method:'POST',body:{offset:wanted,query,stock}});
  if(current!==generation)return;
  offset=data.offset;total=data.total;
  for(const p of data.products){
   const tr=row([p.code,p.name,p.laboratory,p.category,p.presentation,p.stock,p.minStock]);
   if(canEdit){const td=document.createElement('td');if(!p.archived){const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Editar';button.addEventListener('click',()=>openProduct(p.id));td.append(button);const lots=document.createElement('button');lots.type='button';lots.className='secondary';lots.textContent='Lotes';lots.addEventListener('click',()=>openLots(p.id));td.append(lots);}tr.append(td);}
   $('products').append(tr);
  }
  $('empty').hidden=data.products.length!==0;
  $('total').textContent=total+' productos · Base local';
  $('page').textContent='Página '+(Math.floor(offset/50)+1)+' de '+Math.max(1,Math.ceil(total/50));
 }catch(e){if(current!==generation)return;if(e.status===401){clearSession('Tu sesión ya no está disponible. Inicia sesión de nuevo.');}else{$('total').textContent='No se pudo consultar el inventario.';error('inventory-error',e.message);}}
 finally{if(current===generation){busy=false;for(const id of ['refresh','search','clear','query','stock-filter'])$(id).disabled=false;$('previous').disabled=offset===0;$('next').disabled=offset+50>=total;}}
}
$('login').addEventListener('submit',async event=>{
 event.preventDefault();$('submit').disabled=true;error('login-error','');
 try{
  const data=await request('/auth/login',{method:'POST',body:{username:$('username').value,password:$('password').value}});
  token=data.access_token;canEdit=data.user.app_metadata.farmi_role==='Administrador';$('nav-customers').hidden=!canEdit;$('nav-suppliers').hidden=!canEdit;$('nav-purchases').hidden=!canEdit;$('nav-pos').hidden=!canEdit;$('nav-fiscal').hidden=!canEdit;$('nav-finance').hidden=!canEdit;$('new-product').hidden=!canEdit;$('actions-heading').hidden=!canEdit;$('account').textContent=(data.user.email||'').split('@')[0]+' · '+data.user.app_metadata.farmi_role;
  $('password').value='';$('login-screen').hidden=true;$('workspace').hidden=false;await loadInventory(0);
 }catch(e){clearSession(e.message||'No se pudo iniciar sesión.');}
 finally{$('submit').disabled=false;}
});
$('logout').addEventListener('click',async()=>{
 $('logout').disabled=true;
 try{await request('/auth/logout',{method:'POST'});clearSession();}
 catch{clearSession('La sesión se cerró en esta pantalla, pero no se confirmó su revocación en el servidor.');}
 finally{$('logout').disabled=false;}
});
$('filters').addEventListener('submit',event=>{event.preventDefault();if(busy)return;query=$('query').value.trim();stock=$('stock-filter').value;loadInventory(0);});
$('clear').addEventListener('click',()=>{if(busy)return;$('query').value='';$('stock-filter').value='all';query='';stock='all';loadInventory(0);});
$('refresh').addEventListener('click',()=>loadInventory(offset));
$('previous').addEventListener('click',()=>loadInventory(Math.max(0,offset-50)));
$('next').addEventListener('click',()=>loadInventory(offset+50));

async function openProduct(id){
 if(!token||!canEdit||busy||opening||saving||$('product-dialog').open)return;
 opening=true;const current=generation;
 try{
  const result=await request('/erp/catalog/detail',{method:'POST',body:{id}});
  if(current!==generation)return;
  editing={id,revision:result.revision};const p=result.product??{};
  for(const k of textFields)$('p-'+k).value=p[k]??'';
  for(const k of numberFields)$('p-'+k).value=p[k]??0;
  $('p-cost').readOnly=Boolean(p.stock>0);
  $('product-title').textContent=id===null?'Nuevo producto':'Editar producto';
  error('product-error','');$('product-dialog').showModal();
 }catch(e){if(current===generation){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('inventory-error',e.message);}}
 finally{if(current===generation)opening=false;}
}
$('new-product').addEventListener('click',()=>openProduct(null));
$('cancel-product').addEventListener('click',()=>{if(!saving)$('product-dialog').close();});
$('product-dialog').addEventListener('cancel',e=>{if(saving)e.preventDefault();});
$('product-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!editing||saving||!token)return;
 const current=generation;const fields={};
 for(const k of textFields)fields[k]=$('p-'+k).value.trim();
 for(const k of numberFields)fields[k]=Number($('p-'+k).value);
 saving=true;$('save-product').disabled=true;$('cancel-product').disabled=true;error('product-error','');
 try{
  await request('/erp/catalog/save',{method:'POST',body:{...editing,fields}});
  if(current!==generation)return;
  $('product-dialog').close();editing=null;saving=false;await loadInventory(0);
 }catch(e){if(current===generation){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('product-error',e.message);}}
 finally{if(current===generation){saving=false;$('save-product').disabled=false;$('cancel-product').disabled=false;}}
});

async function openLots(id){
 if(!token||!canEdit||busy||opening||saving||$('product-dialog').open||$('lot-dialog').open)return;
 opening=true;const current=generation;
 try{
  const result=await request('/erp/lot/detail',{method:'POST',body:{id}});
  if(current!==generation)return;
  lotContext={id,revision:result.revision,mode:result.eligible?'open':'adjust'};$('lot-form').reset();$('lot-summary').textContent=result.name+' · Existencias: '+result.stock+(result.enabled?' · FEFO activo':' · FEFO no activado');
  $('lot-rows').replaceChildren(...result.lots.map(l=>row([l.lotCode,l.expiry,l.quantityRemaining])));
  $('lot-moves').replaceChildren(...result.kardex.map(l=>row([l.type,l.lotCode,l.quantity,l.reference])));
  $('lot-empty').hidden=result.lots.length>0;
  $('lot-opening').hidden=!result.eligible;$('lot-save').hidden=!result.eligible;
  for(const key of ['lot-code','lot-expiry','lot-quantity','lot-reason'])$(key).required=result.eligible;
  const adjustable=result.enabled&&result.lots.length>0&&!result.eligible;
  $('lot-adjustment').hidden=!adjustable;$('adj-save').hidden=!adjustable;$('adj-save').disabled=false;
  $('adj-lot').replaceChildren(...result.lots.map(l=>{const o=document.createElement('option');o.value=l.id;o.textContent=l.lotCode+' · '+l.expiry+' · Saldo: '+l.quantityRemaining;return o;}));
  for(const key of ['adj-lot','adj-direction','adj-quantity','adj-reason'])$(key).required=adjustable;
  $('lot-save').disabled=false;$('lot-close').disabled=false;error('lot-error','');$('lot-dialog').showModal();
 }catch(e){if(current===generation){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('inventory-error',e.message);}}
 finally{if(current===generation)opening=false;}
}
$('lot-close').addEventListener('click',()=>{if(!saving)$('lot-dialog').close();});
$('lot-dialog').addEventListener('cancel',e=>{if(saving)e.preventDefault();});
$('lot-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!lotContext||saving||!token||($('lot-save').hidden&&$('adj-save').hidden))return;
 const current=generation;const adjusting=lotContext.mode==='adjust';const fields=adjusting?{lotId:$('adj-lot').value,direction:$('adj-direction').value,quantity:Number($('adj-quantity').value),reason:$('adj-reason').value.trim()}:{lotCode:$('lot-code').value.trim(),expiry:$('lot-expiry').value,quantity:Number($('lot-quantity').value),reason:$('lot-reason').value.trim()};
 saving=true;$('adj-save').disabled=true;$('lot-save').disabled=true;$('lot-close').disabled=true;error('lot-error','');
 try{
  await request(adjusting?'/erp/lot/adjust':'/erp/lot/open',{method:'POST',body:{id:lotContext.id,revision:lotContext.revision,fields}});
  if(current!==generation)return;
  $('lot-dialog').close();lotContext=null;saving=false;await loadInventory(0);
 }catch(e){if(current===generation){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('lot-error',e.message);}}
 finally{if(current===generation){saving=false;$('adj-save').disabled=false;$('lot-save').disabled=false;$('lot-close').disabled=false;}}
});

function showDirectory(kind){
 if(!token||!canEdit||busy||opening||saving||dirBusy||buyBusy||$('dir-dialog').open||$('lot-dialog').open||$('product-dialog').open)return;
 directoryKind=kind;dirGeneration++;dirOffset=0;dirTotal=0;dirRevision=null;dirQuery='';$('dir-query').value='';
 $('module-title').textContent=kind==='customers'?'Clientes':'Proveedores';$('dir-heading').textContent='Registros de '+$('module-title').textContent.toLowerCase();
 buyView++;resetPurchase();$('purchase-panel').hidden=true;$('inventory-panel').hidden=true;$('directory-panel').hidden=false;loadDirectory(0);
}
async function loadDirectory(wanted=dirOffset){
 if(!directoryKind||dirBusy||!token)return;
 const current=dirGeneration,session=generation;dirBusy=true;dirRevision=null;$('dir-rows').replaceChildren();$('dir-empty').hidden=true;$('dir-new').disabled=true;$('dir-prev').disabled=true;$('dir-next').disabled=true;error('dir-error','');
 try{
  const data=await request('/erp/directory/page',{method:'POST',body:{kind:directoryKind,query:dirQuery,offset:wanted}});
  if(current!==dirGeneration||session!==generation)return;
  dirRevision=data.revision;dirOffset=data.offset;dirTotal=data.total;
  for(const record of data.records){
   const tr=row([record.code,record.name,record.rtn,record.phone,record.active?'Activo':'Inactivo']);
   const td=document.createElement('td'),button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Editar registro';button.addEventListener('click',()=>editDirectory(record));td.append(button);tr.append(td);$('dir-rows').append(tr);
  }
  $('dir-total').textContent=dirTotal+' registros · Cuenta local';$('dir-page').textContent='Página '+(Math.floor(dirOffset/50)+1)+' de '+Math.max(1,Math.ceil(dirTotal/50));$('dir-empty').hidden=data.records.length!==0;$('dir-new').disabled=false;
 }catch(e){if(current===dirGeneration&&session===generation){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('dir-error',e.message);}}
 finally{if(current===dirGeneration&&session===generation){dirBusy=false;$('dir-prev').disabled=dirOffset===0;$('dir-next').disabled=dirOffset+50>=dirTotal;}}
}
function editDirectory(record){
 if(!directoryKind||dirBusy||saving||!canEdit||$('dir-new').disabled)return;
 dirEdit={kind:directoryKind,id:record?.id??null,revision:dirRevision};
 for(const k of dirFields)$('dir-'+k).value=record?.[k]??'';
 $('dir-active').value=record?.active===false?'false':'true';$('dir-title').textContent=record?'Editar registro':'Nuevo registro';error('dir-form-error','');$('dir-dialog').showModal();
}
$('nav-inventory').addEventListener('click',()=>{
 if(dirBusy||buyBusy||saving||$('dir-dialog').open||!token)return;
 buyView++;resetPurchase();$('purchase-panel').hidden=true;
 dirGeneration++;directoryKind=null;$('dir-rows').replaceChildren();$('directory-panel').hidden=true;$('inventory-panel').hidden=false;$('module-title').textContent='Inventario';loadInventory();
});
$('nav-customers').addEventListener('click',()=>showDirectory('customers'));
$('nav-suppliers').addEventListener('click',()=>showDirectory('suppliers'));
$('dir-filter').addEventListener('submit',e=>{e.preventDefault();if(!dirBusy){dirQuery=$('dir-query').value.trim();loadDirectory(0);}});
$('dir-prev').addEventListener('click',()=>loadDirectory(Math.max(0,dirOffset-50)));
$('dir-next').addEventListener('click',()=>loadDirectory(dirOffset+50));
$('dir-new').addEventListener('click',()=>editDirectory(null));
$('dir-cancel').addEventListener('click',()=>{if(!saving)$('dir-dialog').close();});
$('dir-dialog').addEventListener('cancel',e=>{if(saving)e.preventDefault();});
$('dir-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!dirEdit||saving||!token)return;
 const current=generation,view=dirGeneration,fields={active:$('dir-active').value==='true'};
 for(const k of dirFields)fields[k]=$('dir-'+k).value.trim();
 saving=true;$('dir-save').disabled=true;$('dir-cancel').disabled=true;error('dir-form-error','');
 try{
  await request('/erp/directory/save',{method:'POST',body:{...dirEdit,fields}});
  if(current!==generation||view!==dirGeneration)return;
  $('dir-dialog').close();dirEdit=null;saving=false;await loadDirectory(0);
 }catch(e){if(current===generation&&view===dirGeneration){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('dir-form-error',e.message);}}
 finally{if(current===generation&&view===dirGeneration){saving=false;$('dir-save').disabled=false;$('dir-cancel').disabled=false;}}
});

function buyLock(locked){
 buyBusy=locked;
 for(const el of $('purchase-panel').querySelectorAll('input,select,button'))el.disabled=locked;
 if(!locked){$('buy-add-lot').disabled=$('buy-lots').children.length>=5;updatePurchase();$('hist-prev').disabled=!histFilters||histOffset===0;$('hist-next').disabled=!histFilters||histOffset+50>=histTotal;$('buy-compare-prev').disabled=compareOffset===0;$('buy-compare-next').disabled=compareOffset+50>=compareTotal;updateOrderControls();updateRequestControls();updateSuggestionsControls();}
}
function appendBuyLot(){
 if($('buy-lots').children.length>=5||stagedLotCount()+$('buy-lots').children.length>=10)return;
 const item=document.createElement('div');item.className='buy-lot';
 const n=$('buy-lots').children.length+1;
 for(const [key,label,type] of [['code','Código de lote','text'],['expiry','Vencimiento de lote','date'],['quantity','Cantidad recibida','number']]){
  const wrapper=document.createElement('label'),input=document.createElement('input');wrapper.textContent=label+' '+n;
  input.type=type;input.dataset.field=key;input.required=true;
  if(key==='code')input.maxLength=80;
  if(key==='quantity'){input.min='1';input.max='100000000';input.step='1';}
  if(key==='expiry')input.min=new Date().toISOString().slice(0,10);
  wrapper.append(input);item.append(wrapper);
 }
 const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Quitar';
 remove.addEventListener('click',()=>{if(buyBusy||$('buy-lots').children.length===1)return;item.remove();renumberBuyLots();updatePurchase();});item.append(remove);
 $('buy-lots').append(item);renumberBuyLots();updatePurchase();
}
function renumberBuyLots(){
 const rows=[...$('buy-lots').children];
 rows.forEach((item,i)=>{
  item.querySelectorAll('label').forEach(label=>{const input=label.querySelector('input');label.firstChild.textContent=({code:'Código de lote',expiry:'Vencimiento de lote',quantity:'Cantidad recibida'}[input.dataset.field])+' '+(i+1);});
  item.querySelector('button').disabled=rows.length===1||buyBusy||!buyProduct||buyStale;
 });
 $('buy-add-lot').disabled=rows.length>=5||stagedLotCount()+rows.length>=10||buyBusy||!buyProduct||buyStale;
}
function resetComparison(){
 compareOffset=0;compareTotal=0;$('buy-compare-panel').hidden=true;$('buy-compare-rows').replaceChildren();$('buy-compare-summary').textContent='';$('buy-compare-page').textContent='';error('buy-compare-error','');$('buy-compare-prev').disabled=true;$('buy-compare-next').disabled=true;
}
function resetPurchase(){
 resetSuggestions();resetRequestWorkspace();
 resetOrderWorkspace();
 buyStaged=[];buyStale=false;renderStaged();
 resetComparison(); histOffset=0;histTotal=0;histFilters=null;$('buy-history-panel').hidden=true;$('buy-history-filter').reset();$('hist-rows').replaceChildren();$('hist-head').replaceChildren();$('hist-page').textContent='';$('buy-history-count').textContent='';$('hist-empty').hidden=true;error('hist-error','');$('hist-prev').disabled=true;$('hist-next').disabled=true;
 buyProduct=null;buySupplier=null;$('buy-form').reset();$('buy-product-query').value='';$('buy-supplier-query').value='';
 $('buy-product-results').replaceChildren();$('buy-supplier-results').replaceChildren();
 $('buy-product-selected').textContent='Sin producto seleccionado';$('buy-supplier-selected').textContent='Sin proveedor seleccionado';
 $('buy-lots').replaceChildren();error('buy-error','');$('buy-success').hidden=true;$('buy-success').textContent='';
 appendBuyLot();updatePurchase();
}
// Calculate in integer cents, rounding positive tax half-up per product (SQL numeric).
function purchaseAmounts(quantity,cost,discount,rate){
 if(!Number.isSafeInteger(quantity)||quantity<0||quantity>500000000||!Number.isFinite(cost)||cost<0||cost>100000000||!Number.isFinite(discount)||discount<0||discount>cost||![0,15,18].includes(rate))return null;
 const grossCents=Math.round(cost*100),discountCents=Math.round(discount*100);
 if(Math.abs(cost*100-grossCents)>0.00001||Math.abs(discount*100-discountCents)>0.00001)return null;
 const gross=BigInt(quantity)*BigInt(grossCents),discountTotal=BigInt(quantity)*BigInt(discountCents),net=gross-discountTotal;
 const tax=(net*BigInt(rate)+50n)/100n;
 return {gross,discount:discountTotal,net,tax,total:net+tax};
}
function updatePurchase(){
 const credit=$('buy-method').value==='Crédito';$('buy-due-wrap').hidden=!credit;$('buy-due').required=credit;$('buy-due').min=new Date().toISOString().slice(0,10);
 if(!credit)$('buy-due').value='';
 const quantity=buyProduct?[...$('buy-lots').querySelectorAll('[data-field=quantity]')].reduce((sum,el)=>sum+Math.max(0,Number(el.value)||0),0):0;
 const cost=buyProduct?Number($('buy-cost').value):0,discount=buyProduct?Number($('buy-discount').value):0,rate=buyProduct?Number($('buy-tax').value):0;
 $('buy-discount').setCustomValidity(buyProduct&&discount>=cost&&cost>0?'El descuento debe ser menor al costo unitario.':'');
 const stagedQuantity=buyStaged.reduce((sum,item)=>sum+item.lots.reduce((q,l)=>q+l.quantity,0),0);
 const draftAmounts=buyProduct?purchaseAmounts(quantity,cost,discount,rate):purchaseAmounts(0,0,0,0);
 const amounts=buyStaged.reduce((sum,item)=>{
  const line=purchaseAmounts(item.lots.reduce((q,l)=>q+l.quantity,0),item.unitCost,item.discountPerUnit,item.purchaseTaxRate);
  return sum&&line?Object.fromEntries(Object.keys(sum).map(k=>[k,sum[k]+line[k]])):null;
 },draftAmounts);
 $('buy-quantity').textContent=String(quantity+stagedQuantity);
 for(const [id,key] of [['buy-gross','gross'],['buy-discount-total','discount'],['buy-net','net'],['buy-tax-total','tax'],['buy-total','total']])$(id).textContent=amounts&&amounts.total<=100000000000000n?money(Number(amounts[key])/100):'—';
 $('buy-average').textContent=buyProduct&&quantity>0&&cost>discount&&draftAmounts?money((buyProduct.stock*buyProduct.cost+Number(draftAmounts.net)/100)/(buyProduct.stock+quantity)):'—';
 for(const id of ['buy-cost','buy-discount','buy-tax'])$(id).disabled=buyBusy||!buyProduct||buyStale;
 for(const el of $('buy-lots').querySelectorAll('input'))el.disabled=buyBusy||!buyProduct||buyStale;
 $('buy-save').disabled=buyBusy||buyStale||(!buyProduct&&!buyStaged.length)||!buySupplier||!amounts||amounts.total>100000000000000n;
 $('buy-stage').disabled=buyBusy||buyStale||!buyProduct||buyStaged.length>=5;
 $('buy-compare').disabled=buyBusy||!buyProduct||buyStale;
 for(const button of $('buy-staged-rows').querySelectorAll('button'))button.disabled=buyBusy;
 renumberBuyLots();
}
function showPurchases(){
 if(!token||!canEdit||busy||opening||saving||dirBusy||buyBusy||$('dir-dialog').open||$('lot-dialog').open||$('product-dialog').open)return;
 dirGeneration++;directoryKind=null;$('dir-rows').replaceChildren();buyView++;resetPurchase();
 $('inventory-panel').hidden=true;$('directory-panel').hidden=true;$('purchase-panel').hidden=false;$('module-title').textContent='Compras';
}
async function searchPurchase(kind){
 if(!token||buyBusy||$('purchase-panel').hidden)return;
 const session=generation,view=buyView,product=kind==='product',area=$('buy-'+kind+'-results');
 // A new search invalidates the previously selected record and revision.
 if(product){if(buyProduct){error('buy-error','Añade el producto actual a la factura o limpia la compra antes de seleccionar otro.');return;}if(buyStaged.length>=5){error('buy-error','Máximo cinco productos por factura.');return;}if(buyStale){error('buy-error','La factura quedó desactualizada. Limpia la compra antes de registrar.');return;}resetComparison();$('buy-product-selected').textContent='Sin producto seleccionado';}
 else{buySupplier=null;$('buy-supplier-selected').textContent='Sin proveedor seleccionado';}
 area.replaceChildren();error('buy-error','');$('buy-success').hidden=true;buyLock(true);
 try{
  const q=$('buy-'+kind+'-query').value.trim();
  const data=await request(product?'/erp/inventory/search':'/erp/directory/page',{method:'POST',body:product?{offset:0,query:q,stock:'all'}:{kind:'suppliers',query:q,offset:0}});
  if(session!==generation||view!==buyView)return;
  const records=product?data.products:data.records.filter(x=>x.active);
  for(const record of records){
   const button=document.createElement('button');button.type='button';button.className='secondary buy-choice';button.textContent=(record.code||'')+' · '+record.name;
   button.addEventListener('click',()=>selectPurchase(kind,record,data.revision));area.append(button);
  }
  if(!records.length||data.total>50){const msg=document.createElement('p');msg.className='subtitle';msg.textContent=!records.length?'Sin coincidencias disponibles.':'Se muestran hasta 50 resultados; refina la búsqueda.';area.append(msg);}
 }catch(e){if(session===generation&&view===buyView){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('buy-error',e.message);}}
 finally{if(session===generation&&view===buyView)buyLock(false);}
}
async function selectPurchase(kind,record,revision){
 if(!token||buyBusy||$('purchase-panel').hidden)return;
 const session=generation,view=buyView;error('buy-error','');buyLock(true);
 try{
  if(kind==='product'){
   if(buyStaged.length>=5||buyStaged.some(item=>item.productId===record.id))throw Error('Producto repetido o límite de cinco productos alcanzado.');
   if(stagedLotCount()>=10)throw Error('Máximo diez lotes por factura.');
   const detail=await request('/erp/catalog/detail',{method:'POST',body:{id:record.id}});
   const lots=await request('/erp/lot/detail',{method:'POST',body:{id:record.id}});
   if(session!==generation||view!==buyView)return;
   if(detail.revision!==lots.revision)throw Error('El inventario cambió. Busca nuevamente el producto.');
   if((!lots.enabled&&!lots.eligible)||![0,15,18].includes(detail.product.taxRate))throw Error('El producto debe tener FEFO activo o ser nuevo, sin stock ni historial, y una tasa de ISV compatible.');
   if(buyStaged.length&&buyStaged[0].revision!==detail.revision){buyStale=true;throw Error('El inventario cambió desde el primer producto. Limpia la compra y vuelve a seleccionar los productos.');}
   buyProduct={id:record.id,name:record.name,code:record.code,revision:detail.revision,stock:Number(detail.product.stock),cost:Number(detail.product.cost),catalogTaxRate:detail.product.taxRate,initialReceipt:!lots.enabled};
   $('buy-tax').value=String(buyProduct.catalogTaxRate);$('buy-discount').value='0';
   $('buy-product-selected').textContent=record.name+' · Existencias: '+buyProduct.stock+' · Costo actual: '+money(buyProduct.cost)+(buyProduct.initialReceipt?' · Primera recepción: activa FEFO al registrar':'');
   $('buy-product-results').replaceChildren();
  }else{
   if(!revision)throw Error('No se pudo obtener la revisión del proveedor.');
   buySupplier={id:record.id,revision};$('buy-supplier-selected').textContent=record.name;$('buy-supplier-results').replaceChildren();
  }
 }catch(e){if(session===generation&&view===buyView){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('buy-error',e.message);}}
 finally{if(session===generation&&view===buyView)buyLock(false);}
}
$('nav-purchases').addEventListener('click',showPurchases);
$('buy-reset').addEventListener('click',()=>{if(!buyBusy)resetPurchase();});
for(const kind of ['product','supplier'])$('buy-'+kind+'-search').addEventListener('submit',e=>{e.preventDefault();searchPurchase(kind);});
$('buy-add-lot').addEventListener('click',()=>{if(!buyBusy)appendBuyLot();});
$('buy-form').addEventListener('input',updatePurchase);
$('buy-form').addEventListener('change',updatePurchase);

function stagedLotCount(){return buyStaged.reduce((sum,item)=>sum+item.lots.length,0);}
function currentBuyItem(){
 if(!buyProduct)return null;
 const inputs=[$('buy-cost'),$('buy-discount'),$('buy-tax'),...$('buy-lots').querySelectorAll('input')];
 for(const input of inputs)if(!input.reportValidity())return null;
 const lots=[...$('buy-lots').children].map(item=>({lotCode:item.querySelector('[data-field=code]').value.trim(),expiry:item.querySelector('[data-field=expiry]').value,quantity:Number(item.querySelector('[data-field=quantity]').value)}));
 const unitCost=Number($('buy-cost').value),discountPerUnit=Number($('buy-discount').value),purchaseTaxRate=Number($('buy-tax').value);
 if(!Number.isFinite(discountPerUnit)||discountPerUnit<0||discountPerUnit>=unitCost||![0,15,18].includes(purchaseTaxRate)){error('buy-error','Verifica el descuento por unidad y la tasa de ISV.');return null;}
 if(!lots.length||lots.length>5||!Number.isFinite(unitCost)||unitCost<=0||lots.some(l=>!l.lotCode||!l.expiry||!Number.isSafeInteger(l.quantity)||l.quantity<=0)){
  error('buy-error','Completa el costo, código, fecha y cantidad de cada lote.');return null;
 }
 if(new Set(lots.map(l=>JSON.stringify([l.lotCode.toLowerCase(),l.expiry]))).size!==lots.length){error('buy-error','No repitas un lote con el mismo vencimiento.');return null;}
 return {productId:buyProduct.id,name:buyProduct.name,code:buyProduct.code,revision:buyProduct.revision,unitCost,discountPerUnit,purchaseTaxRate,catalogTaxRate:buyProduct.catalogTaxRate,initialReceipt:buyProduct.initialReceipt,lots};
}
function renderStaged(){
 $('buy-staged-panel').hidden=!buyStaged.length;$('buy-staged-count').textContent=buyStaged.length+' productos · '+stagedLotCount()+' lotes';
 $('buy-staged-rows').replaceChildren();
 for(const item of buyStaged){
  const quantity=item.lots.reduce((q,l)=>q+l.quantity,0);
  const amount=purchaseAmounts(quantity,item.unitCost,item.discountPerUnit,item.purchaseTaxRate);
  const tr=row([item.code+' · '+item.name,item.lots.length,quantity,money(item.unitCost),money(item.discountPerUnit),item.purchaseTaxRate+' %',amount?money(Number(amount.total)/100):'—']);
  const td=document.createElement('td'),remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Quitar producto';remove.disabled=buyBusy;
  remove.addEventListener('click',()=>{if(buyBusy)return;buyStaged=buyStaged.filter(x=>x.productId!==item.productId);renderStaged();if(!$('buy-lots').children.length&&stagedLotCount()<10)appendBuyLot();updatePurchase();});td.append(remove);tr.append(td);$('buy-staged-rows').append(tr);
 }
}
function clearCurrentPurchaseProduct(){
 buyProduct=null;resetComparison();$('buy-product-selected').textContent='Sin producto seleccionado';$('buy-product-query').value='';$('buy-product-results').replaceChildren();$('buy-cost').value='';$('buy-discount').value='0';$('buy-tax').value='0';$('buy-lots').replaceChildren();
 // A placeholder is not counted as a lot until a product is selected.
 if(stagedLotCount()<10)appendBuyLot();updatePurchase();
}
$('buy-stage').addEventListener('click',()=>{
 if(buyBusy||buyStale||!buyProduct)return;
 error('buy-error','');const item=currentBuyItem();if(!item)return;
 if(buyStaged.length>=5||stagedLotCount()+item.lots.length>10||buyStaged.some(x=>x.productId===item.productId)){error('buy-error','Máximo cinco productos distintos y diez lotes por factura.');return;}
 if(buyStaged.length&&buyStaged[0].revision!==item.revision){buyStale=true;error('buy-error','El inventario cambió. Limpia la compra antes de registrar.');updatePurchase();return;}
 buyStaged.push(item);renderStaged();clearCurrentPurchaseProduct();
});
$('buy-form').addEventListener('submit',async e=>{
 e.preventDefault();if(buyBusy||buyStale||!token||!buySupplier||(!buyProduct&&!buyStaged.length))return;
 error('buy-error','');
 const current=buyProduct?currentBuyItem():null;if(buyProduct&&!current)return;
 const items=[...buyStaged,...(current?[current]:[])];
 if(items.length>5||items.reduce((sum,item)=>sum+item.lots.length,0)>10||new Set(items.map(item=>item.productId)).size!==items.length){error('buy-error','Máximo cinco productos distintos y diez lotes por factura.');return;}
 if(items.some(item=>item.revision!==items[0].revision)){buyStale=true;error('buy-error','El inventario cambió. Limpia la compra antes de registrar.');updatePurchase();return;}
 const session=generation,view=buyView,multi=items.length>1,initial=items.some(item=>item.initialReceipt),priced=initial||items.some(item=>item.discountPerUnit>0||item.purchaseTaxRate>0||item.catalogTaxRate>0);
 const fields={supplierId:buySupplier.id,invoiceNumber:$('buy-invoice').value.trim(),paymentMethod:$('buy-method').value,dueDate:$('buy-due').value};
 const body={revision:items[0].revision,personalRevision:buySupplier.revision,fields:priced?{...fields,items:items.map(({productId,unitCost,discountPerUnit,purchaseTaxRate,lots})=>({productId,unitCost,discountPerUnit,purchaseTaxRate,lots}))}:multi?{...fields,items:items.map(({productId,unitCost,lots})=>({productId,unitCost,lots}))}:{...fields,unitCost:items[0].unitCost,lots:items[0].lots}};
 if(!multi&&!priced)body.id=items[0].productId;
 $('buy-success').hidden=true;buyLock(true);
 try{
  const result=await request(initial?'/erp/purchase/receive-initial':priced?'/erp/purchase/receive-priced':multi?'/erp/purchase/receive-multi':'/erp/purchase/receive',{method:'POST',body});
  if(session!==generation||view!==buyView)return;
  resetPurchase();$('buy-success').textContent=initial?'Compra registrada · Total: '+money(result.total)+' · Productos: '+result.products.length+' · Recepción inicial completada':priced?'Compra registrada · Total: '+money(result.total)+' · Descuento: '+money(result.discountTotal)+' · ISV: '+money(result.taxTotal)+' · Productos: '+result.products.length:multi?'Compra registrada · Total: '+money(result.total)+' · Productos: '+result.products.length:'Compra registrada · Total: '+money(result.total)+' · Existencias: '+result.stock+' · Costo promedio: '+money(result.averageCost);$('buy-success').hidden=false;
 }catch(e){if(session===generation&&view===buyView){
  if(e.status===401)clearSession('Tu sesión ya no está disponible.');
  else{error('buy-error',e.message+(e.status===409?' La factura se conserva en pantalla. Limpia la compra y verifica los registros antes de volver a registrar.':''));
   if(e.status===409)buyStale=true;
  }
 }}
 finally{if(session===generation&&view===buyView)buyLock(false);}
});

async function loadPurchaseHistory(wanted=0,refreshFilters=false){
 if(!token||buyBusy||$('purchase-panel').hidden||$('buy-history-panel').hidden)return;
 if(refreshFilters||!histFilters)histFilters={kind:$('hist-kind').value,supplier:$('hist-supplier').value.trim(),product:$('hist-product').value.trim(),invoice:$('hist-invoice').value.trim()};
 const session=generation,view=buyView,filters=histFilters;
 buyLock(true);error('hist-error','');$('hist-rows').replaceChildren();$('hist-head').replaceChildren();$('hist-empty').hidden=true;$('buy-history-count').textContent='Consultando…';$('hist-page').textContent='';
 try{
  const result=await request('/erp/purchase/history',{method:'POST',body:{...filters,offset:wanted}});
  if(session!==generation||view!==buyView)return;
  histOffset=result.offset;histTotal=result.total;
  const cost=filters.kind==='costs',columns=cost?['Fecha','Factura','Proveedor','Código','Producto','Cantidad','Costo unitario']:['Fecha','Factura','Proveedor','Pago','Total','Vencimiento'];
  for(const name of columns){const th=document.createElement('th');th.textContent=name;$('hist-head').append(th);}
  for(const record of result.records){
   const date=record.date?.slice(0,10)||'';
   const values=cost?[date,record.invoiceNumber,record.supplier,record.productCode,record.productName,record.quantity,record.unitCost==null?'—':money(record.unitCost)]:[date,record.invoiceNumber,record.supplier,record.paymentMethod,record.total==null?'—':money(record.total),record.dueDate||'—'];
   $('hist-rows').append(row(values));
  }
  $('buy-history-count').textContent=histTotal+' registros · Cuenta local';
  $('hist-page').textContent='Página '+(Math.floor(histOffset/50)+1)+' de '+Math.max(1,Math.ceil(histTotal/50));$('hist-empty').hidden=result.records.length!==0;
 }catch(e){if(session===generation&&view===buyView){histOffset=0;histTotal=0;histFilters=null;$('buy-history-count').textContent='No se pudo consultar.';if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('hist-error',e.message);}}
 finally{if(session===generation&&view===buyView)buyLock(false);}
}
$('buy-history-toggle').addEventListener('click',()=>{if(buyBusy)return;$('buy-history-panel').hidden=!$('buy-history-panel').hidden;if(!$('buy-history-panel').hidden)loadPurchaseHistory(0,true);});
$('buy-history-filter').addEventListener('submit',e=>{e.preventDefault();loadPurchaseHistory(0,true);});
$('hist-prev').addEventListener('click',()=>loadPurchaseHistory(Math.max(0,histOffset-50)));
$('hist-next').addEventListener('click',()=>loadPurchaseHistory(histOffset+50));

async function loadSupplierComparison(wanted=0){
 if(!token||buyBusy||!buyProduct||$('purchase-panel').hidden)return;
 const session=generation,view=buyView,id=buyProduct.id;
 $('buy-compare-panel').hidden=false;buyLock(true);
 error('buy-compare-error','');$('buy-compare-rows').replaceChildren();$('buy-compare-summary').textContent='Consultando…';$('buy-compare-page').textContent='';
 try{
  const result=await request('/erp/purchase/comparison',{method:'POST',body:{id,offset:wanted}});
  if(session!==generation||view!==buyView||buyProduct?.id!==id)return;
  compareOffset=result.offset;compareTotal=result.total;
  const costFormat=n=>n==null?'—':'L '+Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:4});
  for(const record of result.records){
   const variation=record.variation==null?'—':(record.variation>0?'+':'')+Number(record.variation).toFixed(2)+' %';
   const tr=row([record.supplier,record.invoice,record.date?.slice(0,10)||'—',costFormat(record.previousCost),costFormat(record.unitCost),variation+(record.increased?' · Aumento':'')]);
   if(record.increased)tr.lastElementChild.classList.add('cost-increase');$('buy-compare-rows').append(tr);
  }
  $('buy-compare-summary').textContent=result.total?result.total+' proveedores · Menor último costo: '+costFormat(result.bestCost)+' · Aumentos: '+result.increases:'Sin compras registradas para este producto.';
  $('buy-compare-page').textContent='Página '+(Math.floor(compareOffset/50)+1)+' de '+Math.max(1,Math.ceil(compareTotal/50));
 }catch(e){if(session===generation&&view===buyView){compareOffset=0;compareTotal=0;$('buy-compare-summary').textContent='No se pudo consultar.';if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('buy-compare-error',e.message);}}
 finally{if(session===generation&&view===buyView)buyLock(false);}
}
$('buy-compare').addEventListener('click',()=>loadSupplierComparison(0));
$('buy-compare-close').addEventListener('click',()=>{if(!buyBusy)resetComparison();});
$('buy-compare-prev').addEventListener('click',()=>loadSupplierComparison(Math.max(0,compareOffset-50)));
$('buy-compare-next').addEventListener('click',()=>loadSupplierComparison(compareOffset+50));

function orderAlive(session,view){return session===generation&&view===buyView&&$('order-dialog').open;}
function orderButton(label,action){
 const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label;button.addEventListener('click',action);return button;
}
function clearOrderProduct(){
 orderProduct=null;$('order-line-form').reset();$('order-product-query').value='';$('order-product-results').replaceChildren();$('order-product-selected').textContent='Sin producto seleccionado';
}
function resetOrderDraft(){
 orderDraft=[];orderStale=false;orderSupplier=null;clearOrderProduct();$('order-save-form').reset();$('order-date').min=new Date().toISOString().slice(0,10);$('order-supplier-query').value='';$('order-supplier-results').replaceChildren();$('order-supplier-selected').textContent='Sin proveedor seleccionado';error('order-error','');$('order-success').hidden=true;$('order-success').textContent='';renderOrderDraft();updateOrderControls();
}
function resetOrderWorkspace(){
 resetOfferHistory();
 resetOrderReceipt();
 if($('order-dialog').open)$('order-dialog').close();
 resetOrderDraft();orderOffset=0;orderTotal=0;orderFilters=null;$('order-filter').reset();$('order-rows').replaceChildren();$('order-count').textContent='';$('order-page').textContent='';$('order-empty').hidden=true;clearOrderDetail();updateOrderControls();
}
function clearOrderDetail(){
 resetProcurementPrint();orderPrintId=null;clearOrderOrigin();
 $('order-detail-panel').hidden=true;$('order-detail-title').textContent='';$('order-detail-meta').textContent='';$('order-detail-notes').textContent='';$('order-detail-rows').replaceChildren();
}
function orderDraftAmounts(){
 return orderDraft.reduce((sum,item)=>{
  const a=purchaseAmounts(item.quantity,item.unitCost,0,item.purchaseTaxRate);
  return sum&&a?{gross:sum.gross+a.gross,tax:sum.tax+a.tax,total:sum.total+a.total}:null;
 },{gross:0n,tax:0n,total:0n});
}
function updateOrderControls(){
 const amounts=orderDraftAmounts();
 for(const [id,key] of [['order-subtotal','gross'],['order-tax-total','tax'],['order-total','total']])$(id).textContent=amounts&&amounts.total<=100000000000000n?money(Number(amounts[key])/100):'—';
 for(const id of ['order-qty','order-cost','order-tax','order-add'])$(id).disabled=buyBusy||orderStale||!orderProduct||orderDraft.length>=20;
 $('order-save').disabled=buyBusy||orderStale||!!orderProduct||!orderSupplier||!orderDraft.length||!amounts||amounts.total>100000000000000n;
 $('order-prev').disabled=buyBusy||!orderFilters||orderOffset===0;
 $('order-next').disabled=buyBusy||!orderFilters||orderOffset+50>=orderTotal;
 for(const btn of $('order-draft-rows').querySelectorAll('button'))btn.disabled=buyBusy;
 updateReceiptControls();
}
function renderOrderDraft(){
 $('order-draft-rows').replaceChildren();$('order-draft-empty').hidden=orderDraft.length!==0;
 for(const item of orderDraft){
  const amounts=purchaseAmounts(item.quantity,item.unitCost,0,item.purchaseTaxRate);
  const tr=row([item.code+' · '+item.name,item.quantity,money(item.unitCost),item.purchaseTaxRate+' %',money(Number(amounts.total)/100)]);
  const td=document.createElement('td');td.append(orderButton('Quitar línea',()=>{if(buyBusy)return;orderDraft=orderDraft.filter(x=>x.productId!==item.productId);renderOrderDraft();updateOrderControls();}));tr.append(td);$('order-draft-rows').append(tr);
 }
}
function orderFailure(e,session,view){
 if(!orderAlive(session,view))return;
 if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('order-error',e.message);
}
function markPurchaseStale(){
 if(buySupplier||buyProduct||buyStaged.length){buyStale=true;error('buy-error','Los registros cambiaron por la orden de compra. Verifica y limpia el borrador de recepción antes de registrarlo.');}
}
async function searchOrder(kind){
 if(!token||buyBusy||!$('order-dialog').open)return;
 if(kind==='product'&&(orderProduct||orderDraft.length>=20||orderStale)){error('order-error','Añade la línea actual o limpia la orden antes de continuar.');return;}
 const session=generation,view=buyView,product=kind==='product',area=$('order-'+kind+'-results');
 if(!product){orderSupplier=null;$('order-supplier-selected').textContent='Sin proveedor seleccionado';}
 area.replaceChildren();error('order-error','');buyLock(true);
 try{
  const q=$('order-'+kind+'-query').value.trim();
  const data=await request(product?'/erp/inventory/search':'/erp/directory/page',{method:'POST',body:product?{offset:0,query:q,stock:'all'}:{kind:'suppliers',query:q,offset:0}});
  if(!orderAlive(session,view))return;
  const records=product?data.products:data.records.filter(x=>x.active);
  for(const record of records)area.append(orderButton((record.code||'')+' · '+record.name,()=>selectOrder(kind,record,data.revision)));
  if(!records.length||data.total>50){const msg=document.createElement('p');msg.className='subtitle';msg.textContent=!records.length?'Sin coincidencias disponibles.':'Hasta 50 resultados; refina la búsqueda.';area.append(msg);}
 }catch(e){orderFailure(e,session,view);}
 finally{if(orderAlive(session,view))buyLock(false);}
}
async function selectOrder(kind,record,revision){
 if(!token||buyBusy||!$('order-dialog').open)return;
 const session=generation,view=buyView;error('order-error','');buyLock(true);
 try{
  if(kind==='product'){
   if(orderProduct||orderDraft.length>=20||orderStale||orderDraft.some(x=>x.productId===record.id))throw Error('Producto repetido o límite de líneas alcanzado.');
   const detail=await request('/erp/catalog/detail',{method:'POST',body:{id:record.id}});
   if(!orderAlive(session,view))return;
   if(!detail.product||![0,15,18].includes(detail.product.taxRate))throw Error('Producto no disponible para la orden.');
   if(orderDraft.length&&orderDraft[0].revision!==detail.revision){orderStale=true;throw Error('El inventario cambió. Limpia y verifica la orden.');}
   orderProduct={productId:record.id,code:record.code,name:record.name,revision:detail.revision};
   $('order-product-selected').textContent=record.name;$('order-product-results').replaceChildren();$('order-qty').value='1';$('order-cost').value=String(detail.product.cost);$('order-tax').value=String(detail.product.taxRate);
  }else{
   if(!revision)throw Error('No se pudo obtener la revisión del proveedor.');
   orderSupplier={id:record.id,revision};$('order-supplier-selected').textContent=record.name;$('order-supplier-results').replaceChildren();
  }
 }catch(e){orderFailure(e,session,view);}
 finally{if(orderAlive(session,view))buyLock(false);}
}
async function loadOrderPage(wanted=0,refresh=false){
 if(!token||buyBusy||!$('order-dialog').open)return;
 if(refresh||!orderFilters)orderFilters={query:$('order-query').value.trim(),status:$('order-status').value};
 const session=generation,view=buyView;
 buyLock(true);error('order-error','');clearOrderDetail();$('order-rows').replaceChildren();$('order-empty').hidden=true;$('order-count').textContent='Consultando…';$('order-page').textContent='';
 try{
  const data=await request('/erp/purchase-order/page',{method:'POST',body:{...orderFilters,offset:wanted}});
  if(!orderAlive(session,view))return;
  orderOffset=data.offset;orderTotal=data.total;
  for(const doc of data.records){
   const tr=row([doc.number,doc.supplier,doc.status,doc.expectedDate||'—',money(doc.total)]),td=document.createElement('td');
   td.append(orderButton('Ver orden',()=>loadOrderDetail(doc.id)));
   if(doc.canCancel){td.append(orderButton('Recibir orden',()=>openOrderReceipt(doc.id)));td.append(orderButton('Recibir entrega parcial',()=>openOrderReceipt(doc.id,true)));td.append(orderButton('Cancelar orden',()=>cancelOrder(doc,data.revision)));}
   else if(doc.status==='Recepción parcial')td.append(orderButton('Continuar recepción',()=>openOrderReceipt(doc.id,true)));
   tr.append(td);$('order-rows').append(tr);
  }
  $('order-count').textContent=data.total+' órdenes · Cuenta local';$('order-empty').hidden=data.records.length!==0;$('order-page').textContent='Página '+(Math.floor(data.offset/50)+1)+' de '+Math.max(1,Math.ceil(data.total/50));
 }catch(e){if(orderAlive(session,view)){orderFilters=null;orderOffset=0;orderTotal=0;$('order-count').textContent='No se pudo consultar.';orderFailure(e,session,view);}}
 finally{if(orderAlive(session,view))buyLock(false);}
}
async function loadOrderDetail(id){
 if(!token||buyBusy||!$('order-dialog').open)return;
 const session=generation,view=buyView;buyLock(true);error('order-error','');clearOrderDetail();
 try{
  const {order:doc}=await request('/erp/purchase-order/detail',{method:'POST',body:{id}});
  if(!orderAlive(session,view))return;
  $('order-detail-title').textContent=doc.number+' · '+doc.status;
  $('order-detail-meta').textContent=doc.supplier+' · Entrega: '+(doc.expectedDate||'Sin fecha')+' · Pago: '+doc.paymentMethod+' · Total: '+money(doc.total);
  $('order-detail-notes').textContent=doc.notes||'';
  for(const line of doc.lines)$('order-detail-rows').append(row([line.name,line.unit,line.quantity,money(line.unitCost),(line.purchaseTaxRate??0)+' %']));
  orderPrintId=doc.id;renderOrderOrigin(doc);$('order-detail-panel').hidden=false;
 }catch(e){orderFailure(e,session,view);}
 finally{if(orderAlive(session,view))buyLock(false);}
}
async function cancelOrder(doc,revision){
 if(!token||buyBusy||!$('order-dialog').open||!revision)return;
 if(!window.confirm('¿Cancelar la orden '+doc.number+'? Se conservará su historial.'))return;
 const session=generation,view=buyView;let done=false;buyLock(true);error('order-error','');$('order-success').hidden=true;
 try{
  const result=await request('/erp/purchase-order/cancel',{method:'POST',body:{id:doc.id,personalRevision:revision}});
  if(!orderAlive(session,view))return;
  if(result.status!=='Cancelada')throw Error('No se confirmó la cancelación.');
  markPurchaseStale();if(orderSupplier)orderStale=true;
  $('order-success').textContent='Orden cancelada · '+doc.number;$('order-success').hidden=false;done=true;
 }catch(e){orderFailure(e,session,view);}
 finally{if(orderAlive(session,view))buyLock(false);}
 if(done&&orderAlive(session,view))await loadOrderPage(0);
}
$('buy-orders').addEventListener('click',()=>{
 if(!token||buyBusy||$('purchase-panel').hidden||$('order-dialog').open)return;
 resetOrderWorkspace();$('order-dialog').showModal();void loadOrderPage(0,true);
});
function closeOrderWorkspace(){
 if(buyBusy)return;
 if((orderDraft.length||orderProduct||orderSupplier||$('order-notes').value||$('order-date').value)&&!window.confirm('¿Descartar la orden sin guardar?'))return;
 resetOrderWorkspace();
}
$('order-close').addEventListener('click',closeOrderWorkspace);
$('order-dialog').addEventListener('cancel',e=>{e.preventDefault();closeOrderWorkspace();});
$('order-reset').addEventListener('click',()=>{if(!buyBusy)resetOrderDraft();});
$('order-detail-close').addEventListener('click',clearOrderDetail);
for(const kind of ['product','supplier'])$('order-'+kind+'-search').addEventListener('submit',e=>{e.preventDefault();void searchOrder(kind);});
$('order-filter').addEventListener('submit',e=>{e.preventDefault();void loadOrderPage(0,true);});
$('order-prev').addEventListener('click',()=>loadOrderPage(Math.max(0,orderOffset-50)));
$('order-next').addEventListener('click',()=>loadOrderPage(orderOffset+50));
$('order-line-form').addEventListener('submit',e=>{
 e.preventDefault();if(buyBusy||!orderProduct||orderStale||orderDraft.length>=20)return;
 error('order-error','');
 const quantity=Number($('order-qty').value),unitCost=Number($('order-cost').value),purchaseTaxRate=Number($('order-tax').value);
 const amounts=purchaseAmounts(quantity,unitCost,0,purchaseTaxRate);
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000||unitCost<=0||!amounts){error('order-error','Revisa cantidad, costo e ISV.');return;}
 if(orderDraft.some(x=>x.productId===orderProduct.productId)){error('order-error','El producto ya está incluido.');return;}
 orderDraft.push({...orderProduct,quantity,unitCost,purchaseTaxRate});clearOrderProduct();renderOrderDraft();updateOrderControls();
});
$('order-save-form').addEventListener('submit',async e=>{
 e.preventDefault();if(buyBusy||!token||!orderSupplier||!orderDraft.length||orderProduct||orderStale)return;
 const amounts=orderDraftAmounts();
 if(!amounts||amounts.total>100000000000000n||orderDraft.some(x=>x.revision!==orderDraft[0].revision)){error('order-error','Verifica importes y revisión de inventario.');return;}
 const session=generation,view=buyView;let done=false;
 const body={revision:orderDraft[0].revision,personalRevision:orderSupplier.revision,fields:{supplierId:orderSupplier.id,expectedDate:$('order-date').value,paymentMethod:$('order-method').value,notes:$('order-notes').value.trim(),items:orderDraft.map(({productId,quantity,unitCost,purchaseTaxRate})=>({productId,quantity,unitCost,purchaseTaxRate}))}};
 error('order-error','');$('order-success').hidden=true;buyLock(true);
 try{
  const result=await request('/erp/purchase-order/create',{method:'POST',body});
  if(!orderAlive(session,view))return;
  markPurchaseStale();resetOrderDraft();$('order-success').textContent='Orden guardada · '+result.number+' · '+money(result.total)+' · Sin recepción de inventario';$('order-success').hidden=false;done=true;
 }catch(e){if(orderAlive(session,view)&&e.status===409)orderStale=true;orderFailure(e,session,view);}
 finally{if(orderAlive(session,view))buyLock(false);}
 if(done&&orderAlive(session,view)){$('order-filter').reset();await loadOrderPage(0,true);}
});

function resetOrderReceipt(){
 receiptContext=null;receiptStale=false;
 if($('order-receipt-dialog').open)$('order-receipt-dialog').close();
 $('order-receipt-form').reset();$('order-receipt-lines').replaceChildren();$('order-receipt-meta').textContent='';$('order-receipt-total').textContent='';$('order-receipt-count').textContent='';$('order-receipt-due-wrap').hidden=true;$('order-receipt-due').required=false;error('order-receipt-error','');$('order-receipt-save').disabled=true;
 $('order-partial-fields').hidden=true;$('order-delivery-ref').required=false;$('order-invoice-total').required=false;$('order-invoice-confirm').required=false;$('order-invoice-confirm-wrap').hidden=true;
 for(const id of ['order-receipt-invoice','order-receipt-date','order-receipt-due','order-invoice-total'])$(id).readOnly=false;
 $('order-receipt-heading').textContent='Recibir orden';$('order-receipt-save').textContent='Confirmar recepción completa';$('order-receipt-notice').textContent='Recepción completa · Productos con FEFO activo o primera entrada elegible · Vencimiento mínimo de seis meses. Los costos, cantidades e ISV proceden de la orden confirmada.';
}
function receiptRows(){return [...$('order-receipt-lines').querySelectorAll('.receipt-product')];}
function receiptLotCount(){return $('order-receipt-lines').querySelectorAll('.buy-lot').length;}
function sixMonthMinimum(today){
 const d=new Date(today+'T00:00:00Z'),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+6);
 const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
 d.setUTCDate(Math.min(day,last));return d.toISOString().slice(0,10);
}
function appendReceiptLot(section,quantity=''){
 const list=section.querySelector('.receipt-lots');
 if(list.children.length>=5||receiptLotCount()>=40)return;
 const item=document.createElement('div');item.className='buy-lot';
 for(const [key,label,type] of [['code','Lote','text'],['expiry','Vencimiento','date'],['quantity','Cantidad','number']]){
  const wrapper=document.createElement('label'),input=document.createElement('input');wrapper.textContent=label;input.type=type;input.dataset.field=key;input.required=true;
  if(key==='code')input.maxLength=80;
  if(key==='expiry')input.min=sixMonthMinimum(new Date().toISOString().slice(0,10));
  if(key==='quantity'){input.min='1';input.max=section.dataset.quantity;input.step='1';input.value=String(quantity);}
  wrapper.append(input);item.append(wrapper);
 }
 item.append(orderButton('Quitar lote',()=>{if(buyBusy||receiptStale||(!receiptContext?.partial&&list.children.length<=1))return;item.remove();updateReceiptControls();}));
 list.append(item);updateReceiptControls();
}
function updateReceiptControls(){
 if(!receiptContext){$('order-receipt-save').disabled=true;return;}
 const count=receiptLotCount(),partial=receiptContext.partial;let ready=count>0;
 for(const section of receiptRows()){
  const lots=[...section.querySelectorAll('.buy-lot')],expected=Number(section.dataset.quantity);
  let quantity=0;const keys=new Set();
  for(const [i,lot] of lots.entries()){
   for(const label of lot.querySelectorAll('label')){
    const input=label.querySelector('input');label.firstChild.textContent=({code:'Lote',expiry:'Vencimiento',quantity:'Cantidad'}[input.dataset.field])+' '+(i+1);
   }
   const code=lot.querySelector('[data-field=code]').value.trim(),expiry=lot.querySelector('[data-field=expiry]'),qty=Number(lot.querySelector('[data-field=quantity]').value);
   const key=JSON.stringify([code.toLowerCase(),expiry.value]);
   if(!code||!expiry.value||expiry.value<expiry.min||!Number.isSafeInteger(qty)||qty<1||keys.has(key))ready=false;
   keys.add(key);quantity+=Number.isSafeInteger(qty)&&qty>0?qty:0;
   lot.querySelector('button').disabled=buyBusy||receiptStale||(!partial&&lots.length===1);
  }
  section.querySelector('.receipt-balance').textContent=partial?'Solicitadas: '+section.dataset.ordered+' · Recibidas anteriormente: '+section.dataset.received+' · Pendientes: '+expected+' · Esta entrega: '+quantity+' · Restarán: '+(expected-quantity):'Cantidad distribuida: '+quantity+' de '+expected;
  section.querySelector('.receipt-add').disabled=buyBusy||receiptStale||lots.length>=5||count>=40;
  if(partial?quantity>expected:quantity!==expected)ready=false;
 }
 $('order-receipt-count').textContent=count+' lotes de un máximo de 40';
 const invoiceReady=!partial||($('order-delivery-ref').value.trim()&&$('order-invoice-total').value!==''&&Number($('order-invoice-total').value)===receiptContext.doc.total&&(receiptContext.registered||$('order-invoice-confirm').checked));
 $('order-receipt-save').disabled=buyBusy||receiptStale||!ready||!invoiceReady||!$('order-receipt-invoice').value.trim()||!$('order-receipt-date').value||($('order-receipt-due').required&&!$('order-receipt-due').value);
}
async function openOrderReceipt(id,partial=false){
 if(!token||buyBusy||!$('order-dialog').open)return;
 const session=generation,view=buyView;resetOrderReceipt();error('order-error','');buyLock(true);
 try{
  let doc,personalRevision,registered=false,progress=null;
  if(partial){
   progress=await request('/erp/purchase-order/progress',{method:'POST',body:{id}});
   if(!orderAlive(session,view))return;
   personalRevision=progress.revision;registered=progress.invoiceRegistered===true;
   if(!['Confirmada','Recepción parcial'].includes(progress.status)||registered!==(progress.status==='Recepción parcial'))throw Error('La orden no está disponible para entregas parciales.');
   doc={...progress,total:progress.invoiceTotal,lines:progress.lines.filter(line=>line.pending>0).map(line=>({...line,quantity:line.pending,unit:'Unidad'}))};
  }else{
   const detail=await request('/erp/purchase-order/detail',{method:'POST',body:{id}});
   if(!orderAlive(session,view))return;
   doc=detail.order;personalRevision=detail.revision;
  }
  if((!partial&&doc.status!=='Confirmada')||!personalRevision||!doc.lines.length||doc.lines.length>20)throw Error('La orden ya no está disponible para recepción.');
  let revision=null;const initialProducts=new Set();
  for(const line of doc.lines){
   if(!Number.isSafeInteger(line.productId)||!Number.isSafeInteger(line.quantity)||line.quantity<1)throw Error('La orden contiene líneas incompatibles con esta recepción.');
   const lots=await request('/erp/lot/detail',{method:'POST',body:{id:line.productId}});
   if(!orderAlive(session,view))return;
   if(!lots.enabled){
    if(partial)throw Error('El producto '+line.name+' requiere primera recepción completa antes de admitir entregas parciales.');
    if(lots.stock!==0||!Array.isArray(lots.lots)||lots.lots.length||!Array.isArray(lots.kardex)||lots.kardex.length)throw Error('El producto '+line.name+' tiene existencias o historial de lotes sin FEFO activo. No es elegible para una primera recepción.');
    initialProducts.add(line.productId);
   }
   if(revision&&revision!==lots.revision)throw Error('El inventario cambió durante la consulta. Abre la recepción nuevamente.');
   revision=lots.revision;
  }
  if(!revision)throw Error('No se pudo verificar el inventario.');
  receiptContext={id,revision,personalRevision,doc,partial,registered};
  if(initialProducts.size)$('order-receipt-notice').textContent='Primera recepción completa: '+initialProducts.size+' producto(s) con stock cero. El servidor verificará que su único antecedente sea esta orden y activará FEFO al confirmar. No se crea una apertura ficticia. Vencimiento mínimo de seis meses.';
  $('order-receipt-meta').textContent=doc.number+' · '+doc.supplier+' · '+doc.paymentMethod;
  $('order-receipt-total').textContent=money(doc.total);
  const today=new Date().toISOString().slice(0,10);
  $('order-receipt-date').max=today;$('order-receipt-date').value=today;
  $('order-receipt-due-wrap').hidden=doc.paymentMethod!=='Crédito';$('order-receipt-due').required=doc.paymentMethod==='Crédito';$('order-receipt-due').min=today;
  if(partial){
   $('order-receipt-heading').textContent='Recibir entrega parcial';$('order-receipt-save').textContent='Registrar entrega';
   $('order-receipt-notice').textContent=registered?'Factura ya registrada. Esta entrega solo actualiza existencias y cantidades pendientes.':'Solo si existe una factura real por el total de la orden: se registrará la factura completa y, si es crédito, toda la deuda. El inventario aumentará únicamente por las unidades recibidas. Lotes con FEFO activo y seis meses mínimos.';
   $('order-partial-fields').hidden=false;$('order-delivery-ref').required=true;$('order-invoice-total').required=true;
   $('order-invoice-confirm-wrap').hidden=registered;$('order-invoice-confirm').required=!registered;
   if(registered){
    $('order-receipt-invoice').value=progress.invoiceNumber;$('order-receipt-date').value=progress.invoiceDate;$('order-receipt-due').value=progress.dueDate||'';$('order-receipt-due').min=progress.invoiceDate;$('order-invoice-total').value=String(progress.invoiceTotal);
    for(const id of ['order-receipt-invoice','order-receipt-date','order-receipt-due','order-invoice-total'])$(id).readOnly=true;
   }
  }
  for(const line of doc.lines){
   const section=document.createElement('section');section.className='buy-section receipt-product';section.dataset.productId=String(line.productId);section.dataset.quantity=String(line.quantity);section.dataset.ordered=String(line.ordered??line.quantity);section.dataset.received=String(line.received??0);
   const title=document.createElement('h3');title.textContent=line.name+' · '+line.quantity+' '+line.unit+' · '+money(line.unitCost)+' / unidad · ISV '+(line.purchaseTaxRate??0)+' %'+(initialProducts.has(line.productId)?' · Primera recepción':'');
   const balance=document.createElement('p');balance.className='subtitle receipt-balance';
   const list=document.createElement('div');list.className='buy-lots receipt-lots';
   const add=orderButton('Añadir lote a producto',()=>{if(!buyBusy&&!receiptStale)appendReceiptLot(section);});add.classList.add('receipt-add');
   section.append(title,balance,list,add);$('order-receipt-lines').append(section);if(!partial)appendReceiptLot(section,line.quantity);
  }
  $('order-receipt-dialog').showModal();
 }catch(e){if(orderAlive(session,view)){resetOrderReceipt();orderFailure(e,session,view);}}
 finally{if(orderAlive(session,view))buyLock(false);}
}
function closeOrderReceipt(){
 if(buyBusy)return;
 if(!window.confirm('¿Cerrar la recepción sin registrar?'))return;
 resetOrderReceipt();
}
$('order-receipt-close').addEventListener('click',closeOrderReceipt);
$('order-receipt-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();closeOrderReceipt();});
$('order-receipt-form').addEventListener('input',()=>{
 $('order-receipt-due').min=$('order-receipt-date').value;updateReceiptControls();
});
$('order-receipt-form').addEventListener('submit',async e=>{
 e.preventDefault();if(buyBusy||receiptStale||!receiptContext||!token)return;
 updateReceiptControls();if($('order-receipt-save').disabled||!$('order-receipt-form').reportValidity())return;
 const session=generation,view=buyView,ctx=receiptContext;let done=false;error('order-receipt-error','');$('order-success').hidden=true;
 const items=receiptRows().map(section=>({productId:Number(section.dataset.productId),lots:[...section.querySelectorAll('.buy-lot')].map(lot=>({lotCode:lot.querySelector('[data-field=code]').value.trim(),expiry:lot.querySelector('[data-field=expiry]').value,quantity:Number(lot.querySelector('[data-field=quantity]').value)}))}));
 const fields={orderId:ctx.id,invoiceNumber:$('order-receipt-invoice').value.trim(),invoiceDate:$('order-receipt-date').value,dueDate:ctx.doc.paymentMethod==='Crédito'?$('order-receipt-due').value:'',items:ctx.partial?items.filter(item=>item.lots.length>0):items};
 if(ctx.partial){fields.invoiceTotal=Number($('order-invoice-total').value);fields.deliveryReference=$('order-delivery-ref').value.trim();}
 const body={revision:ctx.revision,personalRevision:ctx.personalRevision,fields};
 buyLock(true);
 try{
  const result=await request(ctx.partial?'/erp/purchase-order/receive-partial':'/erp/purchase-order/receive',{method:'POST',body});
  if(!orderAlive(session,view)||receiptContext!==ctx)return;
  if((ctx.partial?!['Recepción parcial','Recibida'].includes(result.status):result.status!=='Recibida')||result.orderId!==ctx.id)throw Error('No se confirmó la recepción de esta orden.');
  markPurchaseStale();if(orderSupplier||orderProduct||orderDraft.length)orderStale=true;
  resetOrderReceipt();$('order-success').textContent=ctx.partial?'Entrega registrada · '+ctx.doc.number+' · '+result.status+' · Factura '+money(result.invoiceTotal)+' · Compra '+result.id+(result.invoiceRegisteredNow?' · Factura registrada':' · Sin duplicar factura ni deuda'):'Orden recibida · '+ctx.doc.number+' · '+money(result.total)+' · Compra '+result.id;$('order-success').hidden=false;done=true;
 }catch(e){if(orderAlive(session,view)&&receiptContext===ctx){
  if(e.status===401)clearSession('Tu sesión ya no está disponible.');
  else{if(e.status===409||!e.status||e.status>=500)receiptStale=true;error('order-receipt-error',e.message+(receiptStale?' Verifica el historial y abre nuevamente la recepción antes de repetir.':''));}
 }}
 finally{if(orderAlive(session,view))buyLock(false);}
 if(done&&orderAlive(session,view)){$('order-filter').reset();await loadOrderPage(0,true);}
});

function requestAlive(session,view){return session===generation&&view===buyView&&$('rfq-dialog').open;}
function clearRequestProduct(){
 rfqProduct=null;$('rfq-line-form').reset();$('rfq-product-query').value='';$('rfq-product-results').replaceChildren();$('rfq-product-selected').textContent='Sin producto seleccionado';$('rfq-unit-cost').textContent='—';
}
function clearRequestDetail(){
 resetProcurementPrint();requestPrintId=null;$('rfq-detail-panel').hidden=true;$('rfq-detail-title').textContent='';$('rfq-detail-meta').textContent='';$('rfq-detail-notes').textContent='';$('rfq-detail-rows').replaceChildren();
}
function resetRequestDraft(){
 resetManualRequest();rfqDraft=[];rfqStale=false;clearRequestProduct();$('rfq-save-form').reset();$('rfq-date').min=new Date().toISOString().slice(0,10);error('rfq-error','');$('rfq-success').hidden=true;$('rfq-success').textContent='';renderRequestDraft();updateRequestControls();
}
function resetRequestWorkspace(){
 resetRequestLink();resetOfferWorkspace();
 if($('rfq-dialog').open)$('rfq-dialog').close();
 rfqLoaded=false;rfqRevision=null;rfqOffset=0;rfqTotal=0;rfqFilters=null;resetRequestDraft();$('rfq-filter').reset();$('rfq-rows').replaceChildren();$('rfq-count').textContent='';$('rfq-page').textContent='';$('rfq-empty').hidden=true;clearRequestDetail();updateRequestControls();
}
function updateRequestControls(){
 $('rfq-manual-open').disabled=buyBusy||rfqStale||!rfqLoaded||!!rfqProduct||rfqDraft.length>=20;
 for(const id of ['rfq-qty','rfq-tax','rfq-add'])$(id).disabled=buyBusy||rfqStale||!rfqProduct||rfqDraft.length>=20;
 $('rfq-save').disabled=buyBusy||rfqStale||!rfqLoaded||!!rfqProduct||!rfqDraft.length;
 $('rfq-prev').disabled=buyBusy||!rfqFilters||rfqOffset===0;
 $('rfq-next').disabled=buyBusy||!rfqFilters||rfqOffset+50>=rfqTotal;
 $('rfq-draft-count').textContent=rfqDraft.length+' de 20 productos';
 for(const btn of $('rfq-draft-rows').querySelectorAll('button'))btn.disabled=buyBusy;
 updateOfferControls();
}
function renderRequestDraft(){
 $('rfq-draft-rows').replaceChildren();$('rfq-draft-empty').hidden=rfqDraft.length!==0;
 for(const item of rfqDraft){
  const tr=row([item.manual?'Sin registrar · '+requestLineDescription(item.manual):item.code+' · '+item.name,item.quantity,item.manual?'Sin costo referencial':money(item.unitCost),item.purchaseTaxRate+' %']),td=document.createElement('td');
  td.append(orderButton('Quitar producto de solicitud',()=>{if(buyBusy)return;rfqDraft=rfqDraft.filter(x=>x!==item);renderRequestDraft();updateRequestControls();}));tr.append(td);$('rfq-draft-rows').append(tr);
 }
}
function requestFailure(e,session,view){
 if(!requestAlive(session,view))return;
 if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('rfq-error',e.message);
}
async function loadRequestPage(wanted=0,refresh=false){
 if(!token||buyBusy||!$('rfq-dialog').open)return;
 if(refresh||!rfqFilters)rfqFilters={query:$('rfq-query').value.trim(),status:$('rfq-status').value};
 const session=generation,view=buyView;
 buyLock(true);error('rfq-error','');clearRequestDetail();$('rfq-rows').replaceChildren();$('rfq-empty').hidden=true;$('rfq-count').textContent='Consultando…';$('rfq-page').textContent='';
 try{
  const data=await request('/erp/purchase-request/page',{method:'POST',body:{...rfqFilters,offset:wanted}});
  if(!requestAlive(session,view))return;
  if(rfqDraft.length||rfqProduct){if(rfqRevision!==data.revision)rfqStale=true;}else{rfqRevision=data.revision;rfqStale=false;}
  rfqLoaded=true;rfqOffset=data.offset;rfqTotal=data.total;
  for(const doc of data.records){
   const tr=row([doc.number,doc.status,doc.expectedDate||'—',doc.lineCount,doc.offerCount]),td=document.createElement('td');
   td.append(orderButton('Ver solicitud',()=>loadRequestDetail(doc.id)));
   td.append(orderButton('Ofertas',()=>openOffers(doc.id)));
   if(doc.canCancel)td.append(orderButton('Cancelar solicitud',()=>cancelRequest(doc,data.revision)));
   tr.append(td);$('rfq-rows').append(tr);
  }
  $('rfq-count').textContent=data.total+' solicitudes · Cuenta local';$('rfq-empty').hidden=data.records.length!==0;$('rfq-page').textContent='Página '+(Math.floor(data.offset/50)+1)+' de '+Math.max(1,Math.ceil(data.total/50));
  if(rfqStale)error('rfq-error','La información cambió. Limpia la solicitud y vuelve a verificar los productos.');
 }catch(e){if(requestAlive(session,view)){rfqLoaded=false;rfqFilters=null;rfqOffset=0;rfqTotal=0;$('rfq-count').textContent='No se pudo consultar.';requestFailure(e,session,view);}}
 finally{if(requestAlive(session,view))buyLock(false);}
}
async function searchRequestProducts(){
 if(!token||buyBusy||!$('rfq-dialog').open||!rfqLoaded)return;
 if(rfqProduct||rfqDraft.length>=20||rfqStale){error('rfq-error','Añade la línea actual o limpia la solicitud.');return;}
 const session=generation,view=buyView,area=$('rfq-product-results');
 area.replaceChildren();error('rfq-error','');buyLock(true);
 try{
  const data=await request('/erp/inventory/search',{method:'POST',body:{offset:0,query:$('rfq-product-query').value.trim(),stock:'all'}});
  if(!requestAlive(session,view))return;
  for(const record of data.products)area.append(orderButton((record.code||'')+' · '+record.name,()=>selectRequestProduct(record)));
  if(!data.products.length||data.total>50){const msg=document.createElement('p');msg.className='subtitle';msg.textContent=!data.products.length?'Sin coincidencias disponibles.':'Hasta 50 resultados; refina la búsqueda.';area.append(msg);}
 }catch(e){requestFailure(e,session,view);}
 finally{if(requestAlive(session,view))buyLock(false);}
}
async function selectRequestProduct(record){
 if(!token||buyBusy||!$('rfq-dialog').open)return;
 const session=generation,view=buyView;error('rfq-error','');buyLock(true);
 try{
  if(rfqProduct||rfqDraft.length>=20||rfqStale||rfqDraft.some(x=>x.productId===record.id))throw Error('Producto repetido o límite de líneas alcanzado.');
  const detail=await request('/erp/catalog/detail',{method:'POST',body:{id:record.id}});
  if(!requestAlive(session,view))return;
  if(!detail.product||![0,15,18].includes(detail.product.taxRate)||!Number.isFinite(detail.product.cost)||detail.product.cost<0)throw Error('Producto no disponible para solicitud.');
  if(rfqDraft.some(x=>x.revision&&x.revision!==detail.revision)){rfqStale=true;throw Error('El inventario cambió. Limpia y verifica la solicitud.');}
  rfqProduct={productId:record.id,code:record.code,name:record.name,revision:detail.revision,unitCost:detail.product.cost};
  $('rfq-product-selected').textContent=record.name;$('rfq-product-results').replaceChildren();$('rfq-qty').value='1';$('rfq-tax').value=String(detail.product.taxRate);$('rfq-unit-cost').textContent=money(rfqProduct.unitCost);
 }catch(e){requestFailure(e,session,view);}
 finally{if(requestAlive(session,view))buyLock(false);}
}
async function loadRequestDetail(id){
 if(!token||buyBusy||!$('rfq-dialog').open)return;
 const session=generation,view=buyView;buyLock(true);error('rfq-error','');clearRequestDetail();
 try{
  const {request:doc,revision}=await request('/erp/purchase-request/detail',{method:'POST',body:{id}});
  if(!requestAlive(session,view))return;
  $('rfq-detail-title').textContent=doc.number+' · '+doc.status;
  $('rfq-detail-meta').textContent='Entrega: '+(doc.expectedDate||'Sin fecha')+' · Ofertas: '+doc.offerCount;
  $('rfq-detail-notes').textContent=doc.notes||'';
  for(const line of doc.lines){
   const tr=row([(line.manual?'Sin registrar · ':'')+requestLineDescription(line),line.unit,line.quantity,line.unitCost===null?'—':money(line.unitCost),(line.purchaseTaxRate??0)+' %']),td=document.createElement('td');
   if(line.manual&&doc.status==='Solicitada')td.append(orderButton('Vincular producto',()=>openRequestLink(doc,line,revision)));
   tr.append(td);$('rfq-detail-rows').append(tr);
  }
  requestPrintId=doc.id;$('rfq-detail-panel').hidden=false;
 }catch(e){requestFailure(e,session,view);}
 finally{if(requestAlive(session,view))buyLock(false);}
}
async function cancelRequest(doc,revision){
 if(!token||buyBusy||!$('rfq-dialog').open||!revision)return;
 if(!window.confirm('¿Cancelar la solicitud '+doc.number+'? Se conservará su historial.'))return;
 const session=generation,view=buyView;let done=false;buyLock(true);error('rfq-error','');$('rfq-success').hidden=true;
 try{
  const result=await request('/erp/purchase-request/cancel',{method:'POST',body:{id:doc.id,personalRevision:revision}});
  if(!requestAlive(session,view))return;
  if(result.status!=='Cancelada')throw Error('No se confirmó la cancelación.');
  markPurchaseStale();if(rfqDraft.length||rfqProduct)rfqStale=true;
  $('rfq-success').textContent='Solicitud cancelada · '+doc.number;$('rfq-success').hidden=false;done=true;
 }catch(e){requestFailure(e,session,view);}
 finally{if(requestAlive(session,view))buyLock(false);}
 if(done&&requestAlive(session,view))await loadRequestPage(0);
}
$('buy-requests').addEventListener('click',()=>{
 if(!token||buyBusy||$('purchase-panel').hidden||$('rfq-dialog').open||$('order-dialog').open)return;
 resetRequestWorkspace();$('rfq-dialog').showModal();void loadRequestPage(0,true);
});
function closeRequestWorkspace(){
 if(buyBusy)return;
 if((rfqDraft.length||rfqProduct||$('rfq-notes').value||$('rfq-date').value)&&!window.confirm('¿Descartar la solicitud sin guardar?'))return;
 resetRequestWorkspace();
}
$('rfq-close').addEventListener('click',closeRequestWorkspace);
$('rfq-dialog').addEventListener('cancel',e=>{e.preventDefault();closeRequestWorkspace();});
$('rfq-reset').addEventListener('click',()=>{if(!buyBusy){resetRequestDraft();void loadRequestPage(0,true);}});
$('rfq-detail-close').addEventListener('click',clearRequestDetail);
$('rfq-product-search').addEventListener('submit',e=>{e.preventDefault();void searchRequestProducts();});
$('rfq-filter').addEventListener('submit',e=>{e.preventDefault();void loadRequestPage(0,true);});
$('rfq-prev').addEventListener('click',()=>loadRequestPage(Math.max(0,rfqOffset-50)));
$('rfq-next').addEventListener('click',()=>loadRequestPage(rfqOffset+50));
$('rfq-line-form').addEventListener('submit',e=>{
 e.preventDefault();if(buyBusy||!rfqProduct||rfqStale||rfqDraft.length>=20)return;
 error('rfq-error','');const quantity=Number($('rfq-qty').value),purchaseTaxRate=Number($('rfq-tax').value);
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000||![0,15,18].includes(purchaseTaxRate)){error('rfq-error','Revisa cantidad e ISV.');return;}
 if(rfqDraft.some(x=>x.productId===rfqProduct.productId)){error('rfq-error','El producto ya está incluido.');return;}
 rfqDraft.push({...rfqProduct,quantity,purchaseTaxRate});clearRequestProduct();renderRequestDraft();updateRequestControls();
});
$('rfq-save-form').addEventListener('submit',async e=>{
 e.preventDefault();if(buyBusy||!token||!rfqLoaded||!rfqDraft.length||rfqProduct||rfqStale)return;
 const session=generation,view=buyView;let done=false;
 const catalogRevision=rfqDraft.find(x=>x.revision)?.revision;
 if(catalogRevision&&rfqDraft.some(x=>x.revision&&x.revision!==catalogRevision)){error('rfq-error','Verifica la revisión de inventario.');return;}
 const fields={expectedDate:$('rfq-date').value,notes:$('rfq-notes').value.trim(),items:rfqDraft.map(({productId,manual,quantity,purchaseTaxRate})=>manual?{manual,quantity,purchaseTaxRate}:{productId,quantity,purchaseTaxRate})};
 error('rfq-error','');$('rfq-success').hidden=true;buyLock(true);
 try{
  // Manual-only requests still need the current shared revision, without creating any product.
  const revision=catalogRevision??(await request('/erp/catalog/detail',{method:'POST',body:{id:null}})).revision;
  if(!requestAlive(session,view))return;
  const result=await request('/erp/purchase-request/create',{method:'POST',body:{revision,personalRevision:rfqRevision,fields}});
  if(!requestAlive(session,view))return;
  if(result.status!=='Solicitada')throw Error('No se confirmó la solicitud.');
  markPurchaseStale();resetRequestDraft();rfqRevision=result.personalRevision;$('rfq-success').textContent='Solicitud guardada · '+result.number+' · Pendiente de ofertas';$('rfq-success').hidden=false;done=true;
 }catch(e){if(requestAlive(session,view)&&(e.status===409||!e.status||e.status>=500))rfqStale=true;requestFailure(e,session,view);}
 finally{if(requestAlive(session,view))buyLock(false);}
 if(done&&requestAlive(session,view)){$('rfq-filter').reset();await loadRequestPage(0,true);}
});

function offerAlive(session,view){return requestAlive(session,view)&&$('offer-dialog').open;}
function clearOfferDetail(){
 $('offer-detail').hidden=true;$('offer-detail-heading').textContent='';$('offer-detail-meta').textContent='';$('offer-detail-rows').replaceChildren();
}
function resetOfferWorkspace(){
 resetOfferHistory();clearOfferEditing();clearOfferConversion();
 if($('offer-dialog').open)$('offer-dialog').close();
 offerContext=null;offerSupplier=null;offerStale=false;offerChanged=false;$('offer-unlinked').hidden=true;$('offer-entry').hidden=true;$('offer-form').reset();$('offer-supplier-query').value='';$('offer-supplier-results').replaceChildren();$('offer-supplier-selected').textContent='Sin proveedor seleccionado';$('offer-input-rows').replaceChildren();$('offer-rows').replaceChildren();$('offer-meta').textContent='';$('offer-best').textContent='';$('offer-preview').textContent='';$('offer-empty').hidden=true;error('offer-error','');$('offer-success').hidden=true;$('offer-success').textContent='';clearOfferDetail();updateOfferControls();
}
function offerInputs(){return [...$('offer-input-rows').querySelectorAll('tr')];}
function offerDraftLines(){
 return offerInputs().map(tr=>{
  const quoted=tr.querySelector('[data-field=quoted]').checked;
  return {lineId:tr.dataset.id,quoted,unitCost:quoted?Number(tr.querySelector('[data-field=cost]').value):null,availableQty:quoted?Number(tr.querySelector('[data-field=qty]').value):0};
 });
}
function updateOfferControls(){
 updateConversionControls();
 if(!offerContext){$('offer-save').disabled=true;return;}
 const allowed=offerContext.doc.status==='Solicitada'&&(offerEditing||offerContext.comparison.offers.length<20)&&!offerStale&&!offerConversion;
 let valid=true,complete=true,any=false,total=0n;
 for(const tr of offerInputs()){
  const quoted=tr.querySelector('[data-field=quoted]'),cost=tr.querySelector('[data-field=cost]'),qty=tr.querySelector('[data-field=qty]');
  quoted.disabled=buyBusy||!allowed;cost.disabled=buyBusy||!allowed||!quoted.checked;qty.disabled=cost.disabled;cost.required=quoted.checked;qty.required=quoted.checked;
  if(!quoted.checked){complete=false;continue;}
  any=true;
  const n=Number(qty.value),c=Number(cost.value),amount=purchaseAmounts(Number(tr.dataset.quantity),c,0,Number(tr.dataset.rate));
  if(!cost.value||!qty.value||c<=0||!amount||!Number.isSafeInteger(n)||n<0||n>1000000){valid=false;complete=false;continue;}
  total+=amount.total;if(n<Number(tr.dataset.quantity))complete=false;
 }
 if(total>100000000000000n)valid=false;
 $('offer-preview').textContent=!any?'Selecciona los productos cotizados.':!valid?'Revisa precios y disponibilidad.':complete?'Total comparable previsto: '+money(Number(total)/100):'Oferta incompleta: sin total comparable.';
 $('offer-save').disabled=buyBusy||!allowed||!offerSupplier||!any||!valid||!$('offer-date').value||(offerEditing&&$('offer-edit-reason').value.trim().length<3);
 for(const el of $('offer-supplier-search').querySelectorAll('input,button'))el.disabled=buyBusy||!allowed||!!offerEditing;
 $('offer-edit-cancel').disabled=buyBusy;
}
function buildOfferInputs(){
 $('offer-input-rows').replaceChildren();
 for(const line of offerContext.doc.lines){
  const label=line.manual?requestLineDescription(line):line.name;
  const tr=row([line.manual?'Sin registrar · '+label:label,line.quantity,(line.purchaseTaxRate??0)+' %']);tr.dataset.id=line.lineId;tr.dataset.quantity=String(line.quantity);tr.dataset.rate=String(line.purchaseTaxRate??0);
  for(const [field,type,label] of [['quoted','checkbox','Cotizado'],['cost','number','Costo unitario'],['qty','number','Cantidad disponible']]){
   const td=document.createElement('td'),input=document.createElement('input');input.type=type;input.dataset.field=field;input.setAttribute('aria-label',label+' '+(line.manual?requestLineDescription(line):line.name));
   if(field==='cost'){input.min='0.01';input.max='100000000';input.step='0.01';}
   if(field==='qty'){input.min='0';input.max='1000000';input.step='1';}
   td.append(input);tr.append(td);
  }
  $('offer-input-rows').append(tr);
 }
}
function renderOfferComparison(){
 const data=offerContext.comparison,unlinked=offerContext.doc.lines.some(x=>x.productId==null);$('offer-unlinked').hidden=!unlinked;$('offer-rows').replaceChildren();clearOfferDetail();
 $('offer-best').textContent=data.bestTotal===null?'Sin oferta completa comparable':'Mejor total comparable: '+money(data.bestTotal);
 $('offer-empty').hidden=data.offers.length!==0;
 for(const doc of data.offers){
  const coverage=doc.comparable?'Completa':doc.complete?'Proveedor no disponible':'Incompleta · '+doc.coveredLines+'/'+doc.requestedLines;
  const tr=row([doc.supplier,coverage,doc.subtotal===null?'—':money(doc.subtotal),doc.taxTotal===null?'—':money(doc.taxTotal),doc.total===null?'—':money(doc.total),doc.differenceFromBest===null?'—':money(doc.differenceFromBest)]),td=document.createElement('td');
  if(doc.comparable&&doc.differenceFromBest===0)tr.classList.add('offer-best-row');
  td.append(orderButton('Ver oferta',()=>showOfferDetail(doc)));if(doc.revisionCount>0)td.append(orderButton('Historial de cambios',()=>openOfferHistory(offerContext.id,doc.id)));if(data.status==='Solicitada'&&doc.supplierActive&&doc.revisionCount<10)td.append(orderButton('Editar oferta',()=>startOfferEditing(doc)));if(data.status==='Solicitada'&&doc.comparable&&!unlinked)td.append(orderButton('Convertir en orden',()=>selectOfferConversion(doc)));tr.append(td);$('offer-rows').append(tr);
 }
 $('offer-entry').hidden=data.status!=='Solicitada'||(!offerEditing&&data.offers.length>=20);
}
function showOfferDetail(doc){
 if(buyBusy)return;
 clearOfferDetail();$('offer-detail-heading').textContent=doc.supplier;
 $('offer-detail-meta').textContent='Versión '+(doc.version??1)+' · '+doc.date+' · '+(doc.notes||'Sin notas');
 for(const line of doc.lines){const source=offerContext.doc.lines.find(x=>x.lineId===line.lineId);$('offer-detail-rows').append(row([source?.manual?requestLineDescription(source):line.name,line.quantity,line.availableQty,line.quoted?money(line.unitCost):'No cotizado',(line.purchaseTaxRate??0)+' %',line.covered?'Completa':'Pendiente']));}
 $('offer-detail').hidden=false;
}
async function openOffers(id){
 if(!token||buyBusy||!$('rfq-dialog').open||$('offer-dialog').open)return;
 const session=generation,view=buyView;resetOfferWorkspace();error('rfq-error','');buyLock(true);
 try{
  const detail=await request('/erp/purchase-request/detail',{method:'POST',body:{id}});
  if(!requestAlive(session,view))return;
  const comparison=await request('/erp/purchase-offer/compare',{method:'POST',body:{id}});
  if(!requestAlive(session,view))return;
  if(detail.revision!==comparison.revision||detail.request.status!==comparison.status)throw Error('La solicitud cambió. Vuelve a abrir las ofertas.');
  offerContext={id,doc:detail.request,comparison,revision:comparison.revision};
  const today=new Date().toISOString().slice(0,10);$('offer-date').max=today;$('offer-date').value=today;
  $('offer-meta').textContent=detail.request.number+' · '+detail.request.status;
  buildOfferInputs();renderOfferComparison();$('offer-dialog').showModal();
 }catch(e){if(requestAlive(session,view)){resetOfferWorkspace();requestFailure(e,session,view);}}
 finally{if(requestAlive(session,view))buyLock(false);}
}
async function searchOfferSuppliers(){
 if(!token||buyBusy||!offerContext||offerStale||offerEditing||$('offer-entry').hidden)return;
 const session=generation,view=buyView,ctx=offerContext,area=$('offer-supplier-results');
 offerSupplier=null;$('offer-supplier-selected').textContent='Sin proveedor seleccionado';area.replaceChildren();error('offer-error','');buyLock(true);
 try{
  const data=await request('/erp/directory/page',{method:'POST',body:{kind:'suppliers',query:$('offer-supplier-query').value.trim(),offset:0}});
  if(!offerAlive(session,view)||offerContext!==ctx)return;
  if(data.revision!==ctx.revision){offerStale=true;throw Error('La información cambió. Cierra y vuelve a abrir las ofertas.');}
  const records=data.records.filter(x=>x.active&&!ctx.comparison.offers.some(o=>o.supplierId===x.id));
  for(const record of records)area.append(orderButton(record.code+' · '+record.name,()=>{
   if(buyBusy||offerStale||offerContext!==ctx)return;
   offerSupplier=record;$('offer-supplier-selected').textContent=record.name;area.replaceChildren();updateOfferControls();
  }));
  if(!records.length||data.total>50){const msg=document.createElement('p');msg.className='subtitle';msg.textContent=!records.length?'Sin proveedores disponibles sin oferta.':'Hasta 50 resultados; refina la búsqueda.';area.append(msg);}
 }catch(e){if(offerAlive(session,view)){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('offer-error',e.message);}}
 finally{if(offerAlive(session,view))buyLock(false);}
}
function closeOffers(){
 if(buyBusy)return;
 if((offerEditing||offerConversion||offerSupplier||offerDraftLines().some(x=>x.quoted)||$('offer-notes').value)&&!window.confirm('¿Descartar la oferta sin guardar?'))return;
 const changed=offerChanged||offerStale;resetOfferWorkspace();
 if(changed)void loadRequestPage(rfqOffset);
}
$('offer-close').addEventListener('click',closeOffers);
$('offer-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();closeOffers();});
$('offer-detail-close').addEventListener('click',clearOfferDetail);
$('offer-supplier-search').addEventListener('submit',e=>{e.preventDefault();void searchOfferSuppliers();});
$('offer-form').addEventListener('input',updateOfferControls);
$('offer-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!token||buyBusy||!offerContext||offerStale||offerConversion||!offerSupplier)return;
 updateOfferControls();if($('offer-save').disabled||!$('offer-form').reportValidity())return;
 const session=generation,view=buyView,ctx=offerContext;
 const editing=offerEditing;
 const fields={supplierId:offerSupplier.id,date:$('offer-date').value,notes:$('offer-notes').value.trim(),lines:offerDraftLines(),...(editing?{offerId:editing.id,reason:$('offer-edit-reason').value.trim()}:{})};
 error('offer-error','');$('offer-success').hidden=true;buyLock(true);
 try{
  const result=await request(editing?'/erp/purchase-offer/edit':'/erp/purchase-offer/add',{method:'POST',body:{id:ctx.id,personalRevision:ctx.revision,fields}});
  if(!offerAlive(session,view)||offerContext!==ctx)return;
  if(result.requestId!==ctx.id||!result.id||(editing&&result.id!==editing.id))throw Error('No se confirmó la oferta.');
  offerChanged=true;markPurchaseStale();if(rfqDraft.length||rfqProduct)rfqStale=true;
  offerSupplier=null;$('offer-form').reset();$('offer-supplier-query').value='';$('offer-supplier-results').replaceChildren();$('offer-supplier-selected').textContent='Sin proveedor seleccionado';$('offer-date').value=new Date().toISOString().slice(0,10);
  clearOfferEditing();buildOfferInputs();$('offer-success').textContent=(editing?'Oferta actualizada · ':'Oferta registrada · ')+result.offer.supplier;$('offer-success').hidden=false;
  const comparison=await request('/erp/purchase-offer/compare',{method:'POST',body:{id:ctx.id}});
  if(!offerAlive(session,view)||offerContext!==ctx)return;
  if(comparison.revision!==result.personalRevision){offerStale=true;throw Error('La oferta fue guardada, pero los registros cambiaron. Abre de nuevo las ofertas.');}
  ctx.comparison=comparison;ctx.revision=comparison.revision;ctx.doc.status=comparison.status;renderOfferComparison();
 }catch(e){if(offerAlive(session,view)&&offerContext===ctx){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{if(e.status===409||!e.status||e.status>=500||offerChanged)offerStale=true;error('offer-error',e.message+(offerStale?' Verifica el historial antes de repetir.':''));}}}
 finally{if(offerAlive(session,view))buyLock(false);}
});

function clearOrderOriginDetail(){
 $('order-origin-detail').hidden=true;$('order-origin-title').textContent='';$('order-origin-notes').textContent='';$('order-origin-lines').replaceChildren();
}
function clearOrderOrigin(){
 $('order-origin').hidden=true;$('order-origin-meta').textContent='';$('order-origin-rows').replaceChildren();clearOrderOriginDetail();
}
function renderOrderOrigin(doc){
 clearOrderOrigin();
 if(!Array.isArray(doc.offerHistory)||!doc.offerHistory.length)return;
 $('order-origin-meta').textContent='Solicitud original: '+doc.requestNumber+(doc.convertedAt?' · Convertida: '+doc.convertedAt.slice(0,10):'');
 for(const offer of doc.offerHistory){
  const tr=row([offer.supplier,offer.date,offer.complete?'Completa':'Incompleta · '+offer.coveredLines+'/'+offer.requestedLines,offer.total===null?'—':money(offer.total),offer.id===doc.selectedOfferId?'Seleccionada':'No seleccionada']),td=document.createElement('td');
  if(offer.id===doc.selectedOfferId)tr.classList.add('offer-best-row');
  td.append(orderButton('Ver oferta histórica',()=>{
   if(buyBusy)return;clearOrderOriginDetail();
   $('order-origin-title').textContent=offer.supplier;$('order-origin-notes').textContent=offer.notes||'Sin notas';
   for(const line of offer.lines)$('order-origin-lines').append(row([line.name,line.quantity,line.availableQty,line.quoted?money(line.unitCost):'No cotizado',(line.purchaseTaxRate??0)+' %',line.covered?'Completa':'Pendiente']));
   $('order-origin-detail').hidden=false;
  }));if(offer.revisionCount>0)td.append(orderButton('Historial de cambios',()=>openOfferHistory(doc.id,offer.id)));tr.append(td);$('order-origin-rows').append(tr);
 }
 $('order-origin').hidden=false;
}
$('order-origin-close').addEventListener('click',clearOrderOriginDetail);
function clearOfferConversion(){
 offerConversion=null;$('offer-conversion').hidden=true;$('offer-convert-form').reset();$('offer-convert-summary').textContent='';$('offer-convert-save').disabled=true;
}
function updateConversionControls(){
 $('offer-convert-save').disabled=buyBusy||offerStale||!offerConversion||!offerContext||offerContext.doc.status!=='Solicitada'||!$('offer-convert-confirm').checked;
}
function selectOfferConversion(doc){
 if(!token||buyBusy||offerStale||!offerContext||offerContext.doc.lines.some(x=>x.productId==null)||offerContext.doc.status!=='Solicitada'||!doc.comparable||!offerContext.comparison.offers.some(x=>x.id===doc.id&&x.comparable))return;
 if((offerEditing||offerSupplier||offerDraftLines().some(x=>x.quoted)||$('offer-notes').value)&&!window.confirm('¿Descartar la oferta sin guardar y continuar con la conversión?'))return;
 clearOfferEditing();
 offerSupplier=null;$('offer-form').reset();$('offer-supplier-query').value='';$('offer-supplier-results').replaceChildren();$('offer-supplier-selected').textContent='Sin proveedor seleccionado';$('offer-date').value=new Date().toISOString().slice(0,10);buildOfferInputs();
 clearOfferConversion();offerConversion=doc;
 const today=new Date().toISOString().slice(0,10);$('offer-convert-date').min=today;$('offer-convert-date').value=offerContext.doc.expectedDate>=today?offerContext.doc.expectedDate:'';
 $('offer-convert-summary').textContent='Proveedor: '+doc.supplier+' · Subtotal: '+money(doc.subtotal)+' · ISV: '+money(doc.taxTotal)+' · Total de orden: '+money(doc.total)+(doc.differenceFromBest>0?' · '+money(doc.differenceFromBest)+' por encima de la menor oferta completa':'');
 $('offer-conversion').hidden=false;error('offer-error','');updateOfferControls();$('offer-conversion').scrollIntoView({block:'nearest'});
}
$('offer-convert-cancel').addEventListener('click',()=>{if(!buyBusy){clearOfferConversion();updateOfferControls();}});
$('offer-convert-form').addEventListener('input',updateConversionControls);
$('offer-convert-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!token||buyBusy||offerStale||!offerContext||!offerConversion)return;
 updateConversionControls();if($('offer-convert-save').disabled||!$('offer-convert-form').reportValidity())return;
 const session=generation,view=buyView,ctx=offerContext,selected=offerConversion;
 const fields={offerId:selected.id,expectedDate:$('offer-convert-date').value,paymentMethod:$('offer-convert-method').value};
 error('offer-error','');$('offer-success').hidden=true;buyLock(true);
 let result=null;
 try{
  result=await request('/erp/purchase-offer/convert',{method:'POST',body:{id:ctx.id,personalRevision:ctx.revision,fields}});
  if(!offerAlive(session,view)||offerContext!==ctx)return;
  if(result.id!==ctx.id||result.selectedOfferId!==selected.id||result.status!=='Confirmada'||result.total!==selected.total)throw Error('No se pudo verificar la orden convertida.');
  markPurchaseStale();if(rfqDraft.length||rfqProduct)rfqStale=true;
 }catch(e){result=null;if(offerAlive(session,view)&&offerContext===ctx){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{if(e.status===409||!e.status||e.status>=500)offerStale=true;error('offer-error',e.message+(offerStale?' Verifica órdenes y solicitudes antes de repetir.':''));}}}
 finally{if(offerAlive(session,view))buyLock(false);}
 if(result&&offerAlive(session,view)&&offerContext===ctx){
  resetOfferWorkspace();$('rfq-success').textContent='Orden confirmada · '+result.number+' · '+result.supplier+' · '+money(result.total)+' · Consulta Órdenes de compra';$('rfq-success').hidden=false;
  await loadRequestPage(0);
 }
});

function requestLineDescription(line){
 return [line.name,(line.manual===false&&line.productId!=null)?'':line.strength,line.presentation,line.laboratory].filter(Boolean).join(' · ');
}
function manualRequestKey(line){
 return JSON.stringify(['name','strength','presentation','laboratory','unit'].map(k=>line[k].trim().toLowerCase()));
}
function resetManualRequest(){
 if($('rfq-manual-dialog').open)$('rfq-manual-dialog').close();
 $('rfq-manual-form').reset();error('rfq-manual-error','');
}
$('rfq-manual-open').addEventListener('click',()=>{
 if(!token||buyBusy||rfqStale||!rfqLoaded||rfqProduct||rfqDraft.length>=20||!$('rfq-dialog').open)return;
 resetManualRequest();$('rfq-manual-dialog').showModal();
});
function closeManualRequest(){
 if(buyBusy)return;
 if(['name','strength','presentation','laboratory'].some(k=>$('rfq-manual-'+k).value.trim())&&!window.confirm('¿Descartar el producto manual?'))return;
 resetManualRequest();
}
$('rfq-manual-close').addEventListener('click',closeManualRequest);
$('rfq-manual-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();closeManualRequest();});
$('rfq-manual-form').addEventListener('submit',e=>{
 e.preventDefault();if(!token||buyBusy||rfqStale||!rfqLoaded||rfqProduct||rfqDraft.length>=20||!$('rfq-manual-dialog').open)return;
 error('rfq-manual-error','');
 const manual=Object.fromEntries(['name','strength','presentation','laboratory','unit'].map(k=>[k,$('rfq-manual-'+k).value.trim()]));
 const quantity=Number($('rfq-manual-qty').value),purchaseTaxRate=Number($('rfq-manual-tax').value);
 if(!manual.name||!manual.unit||!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000||![0,15,18].includes(purchaseTaxRate)){error('rfq-manual-error','Revisa nombre, unidad, cantidad e ISV.');return;}
 if(rfqDraft.some(x=>x.manual&&manualRequestKey(x.manual)===manualRequestKey(manual))){error('rfq-manual-error','Este producto manual ya está incluido.');return;}
 rfqDraft.push({manual,quantity,purchaseTaxRate});resetManualRequest();renderRequestDraft();updateRequestControls();
});

function resetRequestLink(){
 if($('rfq-link-dialog').open)$('rfq-link-dialog').close();
 linkContext=null;linkSelected=null;linkStale=false;$('rfq-link-search').reset();$('rfq-link-new-form').reset();$('rfq-link-results').replaceChildren();$('rfq-link-new').hidden=true;$('rfq-link-selected').textContent='Sin producto seleccionado';$('rfq-link-info').textContent='';error('rfq-link-error','');$('rfq-link-save').disabled=true;
}
function linkAlive(session,view,ctx){return requestAlive(session,view)&&$('rfq-link-dialog').open&&ctx===linkContext;}
const linkNorm=v=>String(v??'').trim().toLowerCase();
function linkName(line){return [line.name,line.strength].filter(Boolean).join(' ').trim();}
function linkRegistrationAllowed(ctx){return linkNorm(ctx.line.unit)==='unidad'&&linkName(ctx.line).length<=120;}
function linkMatches(ctx,p){return linkNorm(p.name)===linkNorm(linkName(ctx.line))&&linkNorm(p.presentation)===linkNorm(ctx.line.presentation)&&linkNorm(p.laboratory)===linkNorm(ctx.line.laboratory);}
function updateLinkControls(){
 if(!linkContext)return;
 for(const el of $('rfq-link-dialog').querySelectorAll('input,select,button'))el.disabled=buyBusy||linkStale;
 $('rfq-link-close').disabled=buyBusy;
 $('rfq-link-save').disabled=buyBusy||linkStale||!linkSelected;
 $('rfq-link-register').disabled=buyBusy||linkStale||!!linkSelected||!linkRegistrationAllowed(linkContext);
}
function openRequestLink(doc,line,revision){
 if(!token||buyBusy||!$('rfq-dialog').open||!line.manual||doc.status!=='Solicitada'||!revision)return;
 resetRequestLink();linkContext={doc,line,revision};$('rfq-link-source').textContent=requestLineDescription(line)+' · '+line.unit+' · Cantidad '+line.quantity;
 $('rfq-link-query').value=linkName(line).slice(0,100);
 $('rfq-link-name').value=linkName(line);$('rfq-link-lab').value=line.laboratory;$('rfq-link-presentation').value=line.presentation;$('rfq-link-tax').value=String(line.purchaseTaxRate??0);
 if(!linkRegistrationAllowed(linkContext))$('rfq-link-info').textContent='El alta nativa solo admite Unidad y nombres de hasta 120 caracteres. Busca un producto existente con la unidad exacta; no se convierte automáticamente.';
 $('rfq-link-dialog').showModal();updateLinkControls();
}
function linkError(e,session,view,ctx){
 if(!linkAlive(session,view,ctx))return;
 if(e.status===401){clearSession('Tu sesión ya no está disponible.');return;}
 if(e.status===409||!e.status||e.status>=500)linkStale=true;
 error('rfq-link-error',e.message+(linkStale?' Cierra y vuelve a consultar antes de repetir.':''));
}
function linkLock(locked){buyLock(locked);updateLinkControls();}
$('rfq-link-close').addEventListener('click',()=>{if(!buyBusy)resetRequestLink();});
$('rfq-link-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!buyBusy)resetRequestLink();});
$('rfq-link-search').addEventListener('submit',async e=>{
 e.preventDefault();if(!linkContext||buyBusy||linkStale||!token)return;
 const ctx=linkContext,session=generation,view=buyView;
 linkSelected=null;$('rfq-link-selected').textContent='Sin producto seleccionado';$('rfq-link-results').replaceChildren();$('rfq-link-new').hidden=true;error('rfq-link-error','');linkLock(true);
 try{
  const data=await request('/erp/inventory/search',{method:'POST',body:{offset:0,query:$('rfq-link-query').value.trim(),stock:'all'}});
  if(!linkAlive(session,view,ctx))return;
  for(const p of data.products.filter(p=>linkMatches(ctx,p)))$('rfq-link-results').append(orderButton(p.code+' · '+p.name,()=>selectLinkProduct(p)));
  if(!$('rfq-link-results').children.length||data.total>50){const msg=document.createElement('p');msg.className='subtitle';msg.textContent=data.total>50?'Hasta 50 resultados; refina la búsqueda.':'No se encontraron fichas con la descripción exacta.';$('rfq-link-results').append(msg);}
 }catch(e){linkError(e,session,view,ctx);}
 finally{if(linkAlive(session,view,ctx))linkLock(false);}
});
async function selectLinkProduct(p){
 if(!linkContext||buyBusy||linkStale||!token)return;
 const ctx=linkContext,session=generation,view=buyView;error('rfq-link-error','');linkLock(true);
 try{
  const detail=await request('/erp/catalog/detail',{method:'POST',body:{id:p.id}});
  if(!linkAlive(session,view,ctx))return;
  if(!detail.product||!linkMatches(ctx,detail.product))throw Object.assign(Error('La ficha cambió o no coincide.'),{status:409});
  linkSelected={id:p.id,revision:detail.revision};$('rfq-link-selected').textContent=p.code+' · '+detail.product.name+' · Existencias: '+detail.product.stock;$('rfq-link-new').hidden=true;
 }catch(e){linkError(e,session,view,ctx);}
 finally{if(linkAlive(session,view,ctx))linkLock(false);}
}
$('rfq-link-register').addEventListener('click',()=>{
 if(!linkContext||buyBusy||linkStale||linkSelected||!linkRegistrationAllowed(linkContext))return;
 $('rfq-link-new').hidden=false;error('rfq-link-error','');$('rfq-link-code').focus();
});
$('rfq-link-new-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!linkContext||buyBusy||linkStale||linkSelected||!token||!linkRegistrationAllowed(linkContext))return;
 const ctx=linkContext,session=generation,view=buyView;
 const fields={code:$('rfq-link-code').value.trim(),name:linkName(ctx.line),laboratory:ctx.line.laboratory,presentation:ctx.line.presentation,category:$('rfq-link-category').value.trim(),minStock:Number($('rfq-link-min').value),cost:0,retail:Number($('rfq-link-retail').value),wholesale:Number($('rfq-link-wholesale').value),taxRate:Number($('rfq-link-tax').value)};
 error('rfq-link-error','');linkLock(true);
 try{
  const catalog=await request('/erp/catalog/detail',{method:'POST',body:{id:null}});
  if(!linkAlive(session,view,ctx))return;
  const found=await request('/erp/inventory/search',{method:'POST',body:{offset:0,query:fields.name.slice(0,100),stock:'all'}});
  if(!linkAlive(session,view,ctx))return;
  if(found.total>50||found.products.some(p=>linkMatches(ctx,p)))throw Object.assign(Error('Hay coincidencias o demasiados resultados. Busca y vincula una ficha existente antes de registrar.'),{status:400});
  const result=await request('/erp/catalog/save',{method:'POST',body:{id:null,revision:catalog.revision,fields}});
  if(!linkAlive(session,view,ctx))return;
  if(!Number.isSafeInteger(result.id)||!result.revision)throw Error('No se confirmó el alta. Consulta el catálogo.');
  linkSelected={id:result.id,revision:result.revision};$('rfq-link-new').hidden=true;$('rfq-link-selected').textContent=fields.code+' · '+fields.name+' · Existencias: 0';$('rfq-link-info').textContent='Ficha registrada con stock cero. Falta confirmar el vínculo; si cierras, la ficha seguirá en el catálogo.';
  markPurchaseStale();if(rfqDraft.length||rfqProduct)rfqStale=true;
 }catch(e){linkError(e,session,view,ctx);}
 finally{if(linkAlive(session,view,ctx))linkLock(false);}
});
$('rfq-link-save').addEventListener('click',async()=>{
 if(!linkContext||!linkSelected||buyBusy||linkStale||!token)return;
 const ctx=linkContext,selected=linkSelected,session=generation,view=buyView;let done=false;error('rfq-link-error','');linkLock(true);
 try{
  const result=await request('/erp/purchase-request/link',{method:'POST',body:{id:ctx.doc.id,lineId:ctx.line.lineId,productId:selected.id,revision:selected.revision,personalRevision:ctx.revision}});
  if(!linkAlive(session,view,ctx))return;
  if(result.id!==ctx.doc.id||result.lineId!==ctx.line.lineId||result.productId!==selected.id)throw Error('No se confirmó el vínculo.');
  markPurchaseStale();if(rfqDraft.length||rfqProduct)rfqStale=true;
  $('rfq-success').textContent='Producto vinculado · '+ctx.doc.number+' · Ofertas conservadas';$('rfq-success').hidden=false;done=true;
 }catch(e){linkError(e,session,view,ctx);}
 finally{if(linkAlive(session,view,ctx))linkLock(false);}
 if(done&&linkAlive(session,view,ctx)){resetRequestLink();await loadRequestPage(rfqOffset);if(requestAlive(session,view))await loadRequestDetail(ctx.doc.id);}
});

function clearOfferEditing(){
 offerEditing=null;$('offer-edit-info').hidden=true;$('offer-edit-reason-wrap').hidden=true;$('offer-edit-reason').required=false;$('offer-edit-reason').value='';$('offer-edit-cancel').hidden=true;$('offer-save').textContent='Guardar oferta';
}
function startOfferEditing(doc){
 if(!token||buyBusy||offerStale||!offerContext||offerContext.doc.status!=='Solicitada'||!doc.supplierActive||doc.revisionCount>=10)return;
 if((offerEditing||offerConversion||offerSupplier||offerDraftLines().some(x=>x.quoted)||$('offer-notes').value)&&!window.confirm('¿Descartar los cambios sin guardar?'))return;
 clearOfferConversion();clearOfferEditing();offerEditing=doc;offerSupplier={id:doc.supplierId,name:doc.supplier};
 $('offer-form').reset();$('offer-supplier-results').replaceChildren();$('offer-supplier-query').value='';$('offer-supplier-selected').textContent=doc.supplier;
 $('offer-date').value=doc.date;$('offer-notes').value=doc.notes||'';buildOfferInputs();
 for(const tr of offerInputs()){const line=doc.lines.find(l=>l.lineId===tr.dataset.id);if(!line)continue;tr.querySelector('[data-field=quoted]').checked=line.quoted;tr.querySelector('[data-field=cost]').value=line.unitCost??'';tr.querySelector('[data-field=qty]').value=line.quoted?line.availableQty:'';}
 $('offer-edit-info').textContent='Editando versión '+(doc.version??1)+' · '+doc.supplier+' · El proveedor no cambia y la versión anterior se conserva.';$('offer-edit-info').hidden=false;$('offer-edit-reason-wrap').hidden=false;$('offer-edit-reason').required=true;$('offer-edit-cancel').hidden=false;$('offer-save').textContent='Guardar cambios de oferta';$('offer-entry').hidden=false;error('offer-error','');updateOfferControls();$('offer-entry').scrollIntoView({block:'nearest'});
}
$('offer-edit-cancel').addEventListener('click',()=>{
 if(buyBusy||!offerEditing)return;
 if(!window.confirm('¿Descartar la edición sin guardar?'))return;
 clearOfferEditing();offerSupplier=null;$('offer-form').reset();$('offer-supplier-selected').textContent='Sin proveedor seleccionado';$('offer-date').value=new Date().toISOString().slice(0,10);buildOfferInputs();renderOfferComparison();updateOfferControls();
});
function resetOfferHistory(){
 if($('offer-history-dialog').open)$('offer-history-dialog').close();
 $('offer-history-list').replaceChildren();$('offer-history-meta').textContent='';error('offer-history-error','');
}
async function openOfferHistory(id,offerId){
 if(!token||buyBusy||$('offer-history-dialog').open)return;
 const session=generation,view=buyView;resetOfferHistory();$('offer-history-dialog').showModal();buyLock(true);
 try{
  const result=await request('/erp/purchase-offer/history',{method:'POST',body:{id,offerId}});
  if(session!==generation||view!==buyView||!$('offer-history-dialog').open)return;
  if(result.id!==id||result.offerId!==offerId)throw Error('Historial no confirmado.');
  $('offer-history-meta').textContent=result.current.supplier+' · Versión vigente '+result.current.version;
  for(const entry of [{version:result.current.version,offer:result.current},...result.revisions]){
   const section=document.createElement('section');section.className='buy-section';const title=document.createElement('h3');title.textContent='Versión '+entry.version+(entry.replacedAt?' · Anterior':' · Vigente')+' · '+(entry.offer.total===null?'Incompleta':money(entry.offer.total));section.append(title);
   const p=document.createElement('p');p.className='subtitle';p.textContent=entry.offer.date+' · '+(entry.offer.notes||'Sin notas')+(entry.replacedAt?' · Sustituida: '+entry.replacedAt+' · Motivo: '+entry.reason+' · Autor (ID): '+entry.replacedBy:'');section.append(p);
   const wrap=document.createElement('div');wrap.className='table-wrap';const table=document.createElement('table'),head=document.createElement('thead'),hr=document.createElement('tr'),body=document.createElement('tbody');
   for(const label of ['Producto','Solicitado','Disponible','Costo/u.','ISV']){const th=document.createElement('th');th.textContent=label;hr.append(th);}head.append(hr);
   for(const line of entry.offer.lines)body.append(row([line.name,line.quantity,line.availableQty,line.quoted?money(line.unitCost):'No cotizado',(line.purchaseTaxRate??0)+' %']));
   table.append(head,body);wrap.append(table);section.append(wrap);$('offer-history-list').append(section);
  }
 }catch(e){if(session===generation&&view===buyView){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('offer-history-error',e.message);}}
 finally{if(session===generation&&view===buyView)buyLock(false);}
}
$('offer-history-close').addEventListener('click',()=>{if(!buyBusy)resetOfferHistory();});
$('offer-history-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!buyBusy)resetOfferHistory();});

function resetProcurementPrint(){
 printContext=null;document.body.classList.remove('procurement-printing');
 if($('procurement-print-dialog').open)$('procurement-print-dialog').close();
 $('procurement-print-preview').replaceChildren();$('procurement-print-sheet').replaceChildren();$('procurement-print-sheet').hidden=true;error('procurement-print-error','');
}
function printElement(tag,value,cls){
 const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=String(value);return el;
}
function buildProcurementDocument(kind,doc){
 const order=kind==='order';
 if(!doc||typeof doc.number!=='string'||!doc.number.startsWith(order?'OC-':'SC-')||!Array.isArray(doc.lines)||doc.lines.length<1||doc.lines.length>20)throw Error('Documento guardado incompatible.');
 const section=printElement('article',undefined,'procurement-paper');
 const heading=printElement('header',undefined,'procurement-header'),brand=printElement('div'),identity=printElement('div',undefined,'procurement-identity');
 brand.append(printElement('h2','DIFARMÁS'),printElement('p','Farmacia · Compras'));
 identity.append(printElement('h2',order?'ORDEN DE COMPRA':'SOLICITUD DE COTIZACIÓN'),printElement('p',doc.number));
 heading.append(brand,identity);section.append(heading);
 section.append(printElement('p','Estado: '+doc.status+(doc.status==='Cancelada'?' · DOCUMENTO CANCELADO, SIN VALIDEZ PARA COMPRA':''),'procurement-status'));
 const meta=printElement('dl',undefined,'procurement-meta');
 const fields=[['Fecha de emisión',String(doc.date||'').slice(0,10)||'Sin fecha'],['Entrega deseada',doc.expectedDate||'Por confirmar']];
 if(order)fields.push(['Proveedor',doc.supplier],['Forma de pago',doc.paymentMethod],...(doc.requestNumber?[['Solicitud de origen',doc.requestNumber]]:[]));
 for(const [label,value] of fields){const field=printElement('div');field.append(printElement('dt',label),printElement('dd',value||'—'));meta.append(field);}section.append(meta);
 if(!order)section.append(printElement('p','Favor indicar precio unitario antes de ISV, disponibilidad y condiciones de entrega. Los precios internos de DIFARMÁS no forman parte de esta solicitud.'));
 const table=printElement('table'),head=printElement('thead'),hr=printElement('tr'),body=printElement('tbody');
 const labels=order?['Producto','Unidad','Cantidad','Precio/u.','ISV','Importe']:['Producto','Unidad','Cantidad','ISV referencial'];
 for(const label of labels)hr.append(printElement('th',label));head.append(hr);let subtotal=0n,tax=0n;
 for(const line of doc.lines){
  if(!Number.isSafeInteger(line.quantity)||line.quantity<1||![0,15,18].includes(line.purchaseTaxRate??0))throw Error('Cantidad o ISV no verificable.');
  const values=[order?line.name:requestLineDescription(line),line.unit,line.quantity];
  if(order){
   const amounts=purchaseAmounts(line.quantity,line.unitCost,0,line.purchaseTaxRate??0);
   if(!amounts||line.unitCost<=0)throw Error('Importe de orden no verificable.');
   subtotal+=amounts.net;tax+=amounts.tax;values.push(money(line.unitCost),(line.purchaseTaxRate??0)+' %',money(Number(amounts.total)/100));
  }else values.push((line.purchaseTaxRate??0)+' %');
  body.append(row(values));
 }
 table.append(head,body);section.append(table);
 if(order){
  const total=subtotal+tax;
  if(total>100000000000000n||Number(total)/100!==doc.total)throw Error('El total de las líneas no coincide con la orden guardada.');
  const totals=printElement('dl',undefined,'procurement-totals');
  for(const [label,value] of [['Subtotal',subtotal],['ISV',tax],['Total',total]]){const item=printElement('div');item.append(printElement('dt',label),printElement('dd',money(Number(value)/100)));totals.append(item);}section.append(totals);
 }
 if(doc.notes)section.append(printElement('h3','Observaciones'),printElement('p',doc.notes,'procurement-notes'));
 section.append(printElement('p',order?'Documento comercial de orden de compra. No acredita pago ni recepción de mercancía. No es factura fiscal.':'Solicitud comercial de precios. No constituye orden de compra ni compromiso de pago.','procurement-disclaimer'));
 return section;
}
async function openProcurementPrint(kind){
 const order=kind==='order',id=order?orderPrintId:requestPrintId,session=generation,view=buyView,alive=()=>order?orderAlive(session,view):requestAlive(session,view);
 if(!token||buyBusy||!id||!alive())return;
 resetProcurementPrint();buyLock(true);
 try{
  const result=await request(order?'/erp/purchase-order/detail':'/erp/purchase-request/detail',{method:'POST',body:{id}});
  if(!alive())return;
  const doc=order?result.order:result.request;
  if(doc?.id!==id)throw Error('No se confirmó la identidad del documento.');
  const paper=buildProcurementDocument(kind,doc);$('procurement-print-preview').append(paper);printContext={kind,id,revision:result.revision,session,view};$('procurement-print-dialog').showModal();
 }catch(e){if(alive()){if(order)orderFailure(e,session,view);else requestFailure(e,session,view);}}
 finally{if(alive())buyLock(false);}
}
$('order-print').addEventListener('click',()=>openProcurementPrint('order'));
$('rfq-print').addEventListener('click',()=>openProcurementPrint('request'));
$('procurement-print-close').addEventListener('click',()=>{if(!buyBusy)resetProcurementPrint();});
$('procurement-print-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!buyBusy)resetProcurementPrint();});
$('procurement-print-confirm').addEventListener('click',async()=>{
 if(!printContext||buyBusy||!token)return;
 const ctx=printContext,alive=()=>ctx.session===generation&&ctx.view===buyView&&printContext===ctx&&$('procurement-print-dialog').open;
 buyLock(true);error('procurement-print-error','');
 try{
  const result=await request(ctx.kind==='order'?'/erp/purchase-order/detail':'/erp/purchase-request/detail',{method:'POST',body:{id:ctx.id}});
  if(!alive())return;
  if(result.revision!==ctx.revision)throw Error('Los registros cambiaron. Cierra y vuelve a abrir la vista previa.');
  const doc=ctx.kind==='order'?result.order:result.request;
  if(doc?.id!==ctx.id)throw Error('No se confirmó el documento.');
  const paper=buildProcurementDocument(ctx.kind,doc);
  $('procurement-print-sheet').replaceChildren(paper);$('procurement-print-sheet').hidden=false;document.body.classList.add('procurement-printing');
  // Standard Windows print dialog. No silent printer claims or fiscal operations.
  try{window.print();}finally{document.body.classList.remove('procurement-printing');$('procurement-print-sheet').hidden=true;$('procurement-print-sheet').replaceChildren();}
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('procurement-print-error',e.message);}}
 finally{if(alive())buyLock(false);}
});

function updateSuggestionsControls(){
 $('suggestions-prev').disabled=buyBusy||!suggestionsFilters||suggestionsOffset===0;
 $('suggestions-next').disabled=buyBusy||!suggestionsFilters||suggestionsOffset+50>=suggestionsTotal;
}
function resetSuggestions(){
 if($('suggestions-dialog').open)$('suggestions-dialog').close();
 suggestionsOffset=0;suggestionsTotal=0;suggestionsFilters=null;$('suggestions-filter').reset();$('suggestions-rows').replaceChildren();$('suggestions-summary').textContent='';$('suggestions-page').textContent='';$('suggestions-empty').hidden=true;error('suggestions-error','');updateSuggestionsControls();
}
async function loadSuggestions(offset=0,refresh=false){
 if(!token||buyBusy||!$('suggestions-dialog').open||$('purchase-panel').hidden)return;
 if(refresh||!suggestionsFilters){
  if(!$('suggestions-filter').reportValidity())return;
  suggestionsFilters={days:Number($('suggestions-days').value),coverDays:Number($('suggestions-cover').value),query:$('suggestions-query').value.trim()};
 }
 const session=generation,view=buyView,filters=suggestionsFilters,alive=()=>session===generation&&view===buyView&&$('suggestions-dialog').open&&suggestionsFilters===filters;
 $('suggestions-rows').replaceChildren();$('suggestions-summary').textContent='Consultando…';$('suggestions-page').textContent='';$('suggestions-empty').hidden=true;error('suggestions-error','');buyLock(true);
 try{
  const result=await request('/erp/purchase/suggestions',{method:'POST',body:{...filters,offset}});
  if(!alive())return;
  if(result.days!==filters.days||result.coverDays!==filters.coverDays||result.offset!==offset||!Number.isSafeInteger(result.total)||!Array.isArray(result.records)||result.basis!=='gross-invoiced-company')throw Error('No se pudo verificar la consulta.');
  suggestionsOffset=result.offset;suggestionsTotal=result.total;
  const number=n=>n==null?'—':Number(n).toLocaleString('es-HN',{maximumFractionDigits:4});
  for(const item of result.records){
   const tr=row([item.name+' · '+item.code,number(item.sold),number(item.dailyRate),number(item.stock),number(item.sellable),number(item.minStock),number(item.pending),number(item.coverageDays),item.suggested===null?'Sin cálculo':number(item.suggested),item.status]);
   if(item.suggested>0)tr.classList.add('suggestions-replenish');
   $('suggestions-rows').append(tr);
  }
  $('suggestions-summary').textContent=result.total+' productos · Historial '+result.days+' días · Cobertura '+result.coverDays+' días · Datos al '+result.asOf;
  $('suggestions-page').textContent='Página '+(Math.floor(result.offset/50)+1)+' de '+Math.max(1,Math.ceil(result.total/50));
  $('suggestions-empty').hidden=result.records.length!==0;
 }catch(e){if(alive()){suggestionsFilters=null;suggestionsOffset=0;suggestionsTotal=0;$('suggestions-summary').textContent='No se pudo consultar.';if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('suggestions-error',e.message);}}
 finally{if(session===generation&&view===buyView)buyLock(false);}
}
$('buy-suggestions').addEventListener('click',()=>{
 if(!token||buyBusy||$('purchase-panel').hidden||$('suggestions-dialog').open)return;
 resetSuggestions();$('suggestions-dialog').showModal();void loadSuggestions(0,true);
});
$('suggestions-filter').addEventListener('submit',e=>{e.preventDefault();void loadSuggestions(0,true);});
$('suggestions-prev').addEventListener('click',()=>loadSuggestions(Math.max(0,suggestionsOffset-50)));
$('suggestions-next').addEventListener('click',()=>loadSuggestions(suggestionsOffset+50));
$('suggestions-close').addEventListener('click',()=>{if(!buyBusy)resetSuggestions();});
$('suggestions-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!buyBusy)resetSuggestions();});

function posControls(){
 for(const el of $('pos-dialog').querySelectorAll('input,select,button'))el.disabled=posBusy;
 $('pos-validate').disabled=posBusy||posDraft.length===0||posDraft.some(p=>!Number.isSafeInteger(p.quantity)||p.quantity<1||p.quantity>1000000);
 $('pos-charge').disabled=true;$('pos-cash-open').disabled=posBusy||posCashChecking;$('pos-payment-open').disabled=posBusy||posCashChecking||!posCashReady||!posPreview||!validPaymentCents(posPreview.total);$('pos-prev').disabled=posBusy||posSearch===null||posOffset===0;$('pos-next').disabled=posBusy||posSearch===null||posOffset+50>=posTotal;
 $('pos-clear').disabled=posBusy||!posDraft.length;
 for(const el of $('pos-results').querySelectorAll('button[data-id]'))el.disabled=posBusy||posDraft.length>=30||posDraft.some(p=>p.productId===Number(el.dataset.id));
}
// The native checkout remains a simulation. Reuse the local authenticated
// cash API and fail closed on missing/invalid status; never enable real charges.
function posCashStatus(state){
 posCashReady=state==='open';
 $('pos-cash-banner').dataset.state=state;
 $('pos-cash-status').textContent=({checking:'Verificando caja piloto…',closed:'Abre caja antes de simular un cobro',open:'Caja piloto abierta',error:'No se pudo verificar la caja piloto'})[state]||'Verifica la caja piloto';
 $('pos-cash-open').textContent=state==='open'?'Ver turno':'Abrir caja';
 posControls();
}
function openPosCash(){
 if(!token||!canEdit||!$('pos-dialog').open||$('cash-dialog').open||posBusy||posPaymentBusy||posCashChecking)return;
 resetCashDialog();cashFromPos=true;$('cash-dialog').showModal();void loadCashShift();
}
async function checkPosCash(prompt=false){
 if(!token||!canEdit||!$('pos-dialog').open||posCashChecking)return false;
 const session=generation,version=++posCashVersion,alive=()=>session===generation&&version===posCashVersion&&$('pos-dialog').open;
 posCashChecking=true;posCashStatus('checking');
 let closed=false;
 try{
  const r=await request('/erp/cash/current',{method:'POST',body:{}});
  if(!alive())return false;
  const s=verifyCashResponse(r);closed=s===null;posCashStatus(closed?'closed':'open');
  return !closed;
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else posCashStatus('error');}return false;}
 finally{if(alive()){posCashChecking=false;posControls();if(prompt&&closed)openPosCash();}}
}
$('pos-cash-open').addEventListener('click',openPosCash);
function invalidatePos(){
 resetPosPayment();posPreview=null;for(const id of ['pos-subtotal','pos-tax','pos-total'])$(id).textContent='—';
 $('pos-lots').replaceChildren();$('pos-lots-panel').hidden=true;$('pos-status').textContent=posDraft.length?'Carrito pendiente de verificar.':'';
 for(const tr of $('pos-rows').querySelectorAll('tr'))for(const td of tr.querySelectorAll('[data-preview]'))td.textContent='—';
}
function renderPos(){
 $('pos-rows').replaceChildren();
 for(const item of posDraft){
  const tr=row([item.name+' · '+item.code]);tr.dataset.id=String(item.productId);
  const qtyCell=document.createElement('td'),qty=document.createElement('input');qty.type='number';qty.min='1';qty.max='1000000';qty.step='1';qty.value=String(item.quantity);qty.setAttribute('aria-label','Cantidad de venta '+item.name);
  qty.addEventListener('input',()=>{item.quantity=Number(qty.value);invalidatePos();error('pos-error','');posControls();});qtyCell.append(qty);tr.append(qtyCell);
  const modeCell=document.createElement('td'),mode=document.createElement('select');mode.setAttribute('aria-label','Precio de venta '+item.name);
  for(const [value,name] of [['retail','Detalle'],['wholesale','Mayor']]){const opt=document.createElement('option');opt.value=value;opt.textContent=name;mode.append(opt);}mode.value=item.priceMode;
  mode.addEventListener('change',()=>{item.priceMode=mode.value;invalidatePos();error('pos-error','');posControls();});modeCell.append(mode);tr.append(modeCell);
  for(const field of ['unitPrice','tax','total']){const cell=document.createElement('td');cell.dataset.preview=field;cell.className='number';cell.textContent='—';tr.append(cell);}
  const actions=document.createElement('td');actions.append(orderButton('Quitar de venta',()=>{if(posBusy)return;posDraft=posDraft.filter(p=>p.productId!==item.productId);invalidatePos();renderPos();}));tr.append(actions);$('pos-rows').append(tr);
 }
 $('pos-count').textContent=posDraft.length+' productos';$('pos-empty').hidden=posDraft.length!==0;posControls();
}
function resetPos(){
 posCashVersion++;posCashChecking=false;posCashReady=false;if(cashFromPos)resetCashDialog();posCashStatus('checking');resetPosHistory();resetPosPayment();if($('pos-dialog').open)$('pos-dialog').close();
 posBusy=false;posDraft=[];posPreview=null;posSearch=null;posOffset=0;posTotal=0;$('pos-search').reset();$('pos-results').replaceChildren();$('pos-search-summary').textContent='';$('pos-page').textContent='';error('pos-error','');invalidatePos();renderPos();
}
function closePos(){
 if(posBusy)return;
 if(posDraft.length&&!window.confirm('¿Descartar el carrito sin registrar?'))return;
 resetPos();
}
$('nav-pos').addEventListener('click',()=>{
 if(!token||!canEdit||busy||opening||saving||dirBusy||buyBusy||$('pos-dialog').open||document.querySelector('dialog[open]'))return;
 resetPos();$('pos-dialog').showModal();$('pos-query').focus();void checkPosCash(true);
});
$('pos-close').addEventListener('click',closePos);
$('pos-dialog').addEventListener('cancel',e=>{e.preventDefault();closePos();});
$('pos-clear').addEventListener('click',()=>{if(posBusy||!window.confirm('¿Limpiar el carrito?'))return;posDraft=[];invalidatePos();renderPos();error('pos-error','');});
async function searchPos(wanted=0,refresh=false){
 if(!token||posBusy||!$('pos-dialog').open)return;
 if(refresh){if(!$('pos-search').reportValidity())return;posSearch=$('pos-query').value.trim();if(!posSearch)return;}
 if(posSearch===null)return;
 const session=generation,term=posSearch,alive=()=>session===generation&&$('pos-dialog').open&&posSearch===term;
 posBusy=true;$('pos-results').replaceChildren();$('pos-search-summary').textContent='Consultando…';$('pos-page').textContent='';error('pos-error','');posControls();
 try{
  const result=await request('/erp/inventory/search',{method:'POST',body:{offset:wanted,query:term,stock:'available'}});
  if(!alive())return;
  if(!Array.isArray(result.products)||result.offset!==wanted)throw Error('Búsqueda no confirmada.');
  posOffset=result.offset;posTotal=result.total;
  for(const p of result.products){
   const b=orderButton(p.code+' · '+p.name+' · Stock '+p.stock,()=>{
    if(posBusy||posDraft.length>=30||posDraft.some(x=>x.productId===p.id))return;
    posDraft.push({productId:p.id,name:p.name,code:p.code,quantity:1,priceMode:'retail'});invalidatePos();renderPos();error('pos-error','');
   });b.dataset.id=String(p.id);$('pos-results').append(b);
  }
  $('pos-search-summary').textContent=result.total+' productos con existencias';$('pos-page').textContent='Página '+(Math.floor(wanted/50)+1)+' de '+Math.max(1,Math.ceil(posTotal/50));
 }catch(e){if(alive()){posSearch=null;posTotal=0;posOffset=0;$('pos-search-summary').textContent='No se pudo consultar.';if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('pos-error',e.message);}}
 finally{if(session===generation){posBusy=false;posControls();}}
}
$('pos-search').addEventListener('submit',e=>{e.preventDefault();void searchPos(0,true);});
$('pos-prev').addEventListener('click',()=>searchPos(Math.max(0,posOffset-50)));
$('pos-next').addEventListener('click',()=>searchPos(posOffset+50));
$('pos-validate').addEventListener('click',async()=>{
 if(!token||posBusy||!$('pos-dialog').open||!posDraft.length)return;
 posControls();if($('pos-validate').disabled)return;
 const session=generation,alive=()=>session===generation&&$('pos-dialog').open;
 const items=posDraft.map(({productId,quantity,priceMode})=>({productId,quantity,priceMode}));
 const revision=posPreview?.revision??null;
 invalidatePos();error('pos-error','');posBusy=true;posControls();
 try{
  const result=await request('/erp/pos/preview',{method:'POST',body:{revision,items}});
  if(!alive())return;
  if(result.mode!=='preview-only'||!Array.isArray(result.lines)||result.lines.length!==items.length||!items.every((item,i)=>result.lines[i].productId===item.productId&&result.lines[i].quantity===item.quantity&&result.lines[i].priceMode===item.priceMode))throw Error('Carrito no confirmado.');
  posPreview=result;
  for(const line of result.lines){
   const tr=[...$('pos-rows').children].find(r=>r.dataset.id===String(line.productId));
   if(!tr)throw Error('Línea no encontrada.');
   for(const field of ['unitPrice','tax','total'])tr.querySelector('[data-preview='+field+']').textContent=money(line[field]);
   for(const lot of line.allocations)$('pos-lots').append(row([line.name,lot.lotCode,lot.expiry,lot.quantity]));
  }
  $('pos-subtotal').textContent=money(result.subtotal);$('pos-tax').textContent=money(result.tax);$('pos-total').textContent=money(result.total);$('pos-lots-panel').hidden=false;
  $('pos-status').textContent='Carrito verificado · Precios y lotes al '+result.asOf+' · Sin reserva de inventario';
 }catch(e){if(alive()){invalidatePos();if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('pos-error',e.message);}}
 finally{if(session===generation){posBusy=false;posControls();}}
});

function validPaymentCents(value){
 const n=Number(value),cents=Math.round(n*100);
 return Number.isFinite(n)&&n>0&&n<=1000000000000&&Number.isSafeInteger(cents)&&Math.abs(n*100-cents)<0.02?cents:null;
}
function resetPosPayment(){
 if($('pos-payment-dialog').open)$('pos-payment-dialog').close();
 posPaymentContext=null;posPaymentBusy=false;$('pos-payment-form').reset();$('pos-payment-ref-wrap').hidden=true;$('pos-payment-ref').required=false;
 $('pos-payment-total').textContent='—';$('pos-payment-change').textContent='—';$('pos-payment-status').textContent='';error('pos-payment-error','');
 for(const el of $('pos-payment-dialog').querySelectorAll('input,select,button'))el.disabled=false;
}
function refreshPosPayment(){
 const transfer=$('pos-payment-method').value==='Transferencia';$('pos-payment-ref-wrap').hidden=!transfer;$('pos-payment-ref').required=transfer;if(!transfer)$('pos-payment-ref').value='';
 $('pos-payment-status').textContent='';error('pos-payment-error','');const amount=validPaymentCents($('pos-payment-amount').value),total=posPaymentContext?.cents;
 $('pos-payment-change').textContent=amount!==null&&total&&amount>=total&&(!transfer||amount===total)?money((transfer?0:amount-total)/100):'—';
}
$('pos-payment-open').addEventListener('click',async()=>{
 if(!token||posBusy||!posCashReady||posCashChecking||!posPreview||!$('pos-dialog').open||$('pos-payment-dialog').open)return;
 const selected=posPreview;if(!await checkPosCash()||posPreview!==selected||posBusy||!$('pos-dialog').open)return;
 const cents=validPaymentCents(posPreview.total);if(!cents)return;
 resetPosPayment();posPaymentContext={preview:posPreview,cents,generation};$('pos-payment-total').textContent=money(cents/100);$('pos-payment-amount').value=(cents/100).toFixed(2);refreshPosPayment();$('pos-payment-dialog').showModal();
});
$('pos-payment-method').addEventListener('change',refreshPosPayment);
$('pos-payment-amount').addEventListener('input',refreshPosPayment);
$('pos-payment-ref').addEventListener('input',refreshPosPayment);
$('pos-payment-exact').addEventListener('click',()=>{if(posPaymentBusy||!posPaymentContext)return;$('pos-payment-amount').value=(posPaymentContext.cents/100).toFixed(2);refreshPosPayment();});
$('pos-payment-close').addEventListener('click',()=>{if(!posPaymentBusy)resetPosPayment();});
$('pos-payment-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!posPaymentBusy)resetPosPayment();});
$('pos-payment-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!token||posPaymentBusy||posBusy||!posPaymentContext||posPaymentContext.preview!==posPreview||!$('pos-payment-dialog').open)return;
 const ctx=posPaymentContext,transfer=$('pos-payment-method').value==='Transferencia',amount=validPaymentCents($('pos-payment-amount').value);
 refreshPosPayment();
 if(amount===null||amount<ctx.cents||(transfer&&amount!==ctx.cents)){error('pos-payment-error',transfer?'La transferencia debe coincidir con el total.':'El efectivo debe cubrir el total.');return;}
 if(transfer&&$('pos-payment-ref').value.trim().length<3){error('pos-payment-error','Introduce una referencia ficticia de al menos tres caracteres.');return;}
 const items=posDraft.map(({productId,quantity,priceMode})=>({productId,quantity,priceMode}));
 const alive=()=>ctx.generation===generation&&posPaymentContext===ctx&&$('pos-payment-dialog').open;
 posPaymentBusy=true;for(const el of $('pos-payment-dialog').querySelectorAll('input,select,button'))el.disabled=true;
 try{
  if(!await checkPosCash()){if(alive()){resetPosPayment();error('pos-error','Abre o verifica la caja piloto antes de simular el cobro.');}return;}
  if(!alive())return;
  const verified=await request('/erp/pos/preview',{method:'POST',body:{revision:ctx.preview.revision,items}});
  if(!alive())return;
  if(verified.mode!=='preview-only'||verified.revision!==ctx.preview.revision||validPaymentCents(verified.total)!==ctx.cents||JSON.stringify(verified.lines)!==JSON.stringify(ctx.preview.lines)){resetPosPayment();invalidatePos();posControls();error('pos-error','El carrito cambió. Verifica los productos nuevamente.');return;}
  $('pos-payment-status').textContent='Simulación verificada · '+(transfer?'Transferencia ficticia, sin confirmación bancaria.':'Efectivo simulado; cambio '+money((amount-ctx.cents)/100)+'.')+' No se registró ningún pago.';
 }catch(err){
  if(alive()){if(err.status===401)clearSession('Tu sesión ya no está disponible.');else if(err.status===409){resetPosPayment();invalidatePos();posControls();error('pos-error','El inventario cambió. Verifica el carrito nuevamente.');}else error('pos-payment-error',err.message);}
 }finally{if(alive()){posPaymentBusy=false;for(const el of $('pos-payment-dialog').querySelectorAll('input,select,button'))el.disabled=false;}}
});

function historyDetailClear(){
 resetPosReceipt();posSavedSale=null;$('pos-history-detail').hidden=true;$('pos-history-number').textContent='';$('pos-history-meta').textContent='';$('pos-history-items').replaceChildren();$('pos-history-payment').textContent='';
}
function posHistoryControls(){
 for(const el of $('pos-history-dialog').querySelectorAll('input,select,button'))el.disabled=posHistoryBusy;
 $('pos-history-prev').disabled=posHistoryBusy||!posHistoryFilters||posHistoryOffset===0;
 $('pos-history-next').disabled=posHistoryBusy||!posHistoryFilters||posHistoryOffset+50>=posHistoryTotal;
}
function resetPosHistory(){
 posHistoryVersion++;if($('pos-history-dialog').open)$('pos-history-dialog').close();
 posHistoryBusy=false;posHistoryFilters=null;posHistoryOffset=0;posHistoryTotal=0;$('pos-history-form').reset();$('pos-history-rows').replaceChildren();$('pos-history-summary').textContent='';$('pos-history-page').textContent='';$('pos-history-empty').hidden=true;historyDetailClear();error('pos-history-error','');posHistoryControls();
}
function saleTrialType(t){return ({minorista:'Detalle',mayorista:'Mayor',factura_estandar:'Estándar'})[t]||'—';}
async function loadPosHistory(wanted=0,refresh=false,id=null){
 if(!token||posHistoryBusy||!$('pos-history-dialog').open)return;
 if(refresh)posHistoryFilters={query:$('pos-history-query').value.trim(),kind:$('pos-history-kind').value};
 if(!posHistoryFilters)return;
 const session=generation,version=posHistoryVersion,filters=posHistoryFilters,alive=()=>session===generation&&version===posHistoryVersion&&$('pos-history-dialog').open;
 posHistoryBusy=true;error('pos-history-error','');historyDetailClear();
 if(id===null){$('pos-history-rows').replaceChildren();$('pos-history-summary').textContent='Consultando…';$('pos-history-empty').hidden=true;$('pos-history-page').textContent='';}
 posHistoryControls();
 try{
  const result=await request('/erp/pos/history',{method:'POST',body:{...filters,offset:wanted,id}});
  if(!alive())return;
  if(id!==null){
   const s=result.sale;if(!s||s.id!==id||s.trial!==true||!Array.isArray(s.items))throw Error('Detalle no confirmado.');
   $('pos-history-number').textContent=s.number+' · PILOTO NO FISCAL';$('pos-history-meta').textContent=saleTrialType(s.type)+' · '+s.payment+' · Total '+money(s.total);
   for(const i of s.items)$('pos-history-items').append(row([i.name+' · '+i.code,i.quantity,money(i.unitPrice),money(i.subtotal),money(i.tax),money(i.total)]));
   const p=s.paymentDetail;$('pos-history-payment').textContent=p?'Pago piloto: '+money(p.received)+' · Cambio '+money(p.change)+(p.reference?' · Referencia ficticia: '+p.reference:''):'Sin desglose de pago guardado.';
   posSavedSale=s;$('pos-history-detail').hidden=false;
  }else{
   if(!Array.isArray(result.records)||result.offset!==wanted||!Number.isSafeInteger(result.total))throw Error('Historial no confirmado.');
   posHistoryOffset=result.offset;posHistoryTotal=result.total;
   for(const s of result.records){
    if(s.trial!==true)throw Error('Documento no piloto.');
    const tr=row([s.number,String(s.date||'').slice(0,10),saleTrialType(s.type),s.payment,money(s.tax),money(s.total)]);
    const td=document.createElement('td');td.append(orderButton('Ver venta piloto',()=>loadPosHistory(posHistoryOffset,false,s.id)));tr.append(td);$('pos-history-rows').append(tr);
   }
   $('pos-history-summary').textContent=result.total+' ventas piloto guardadas';$('pos-history-page').textContent='Página '+(Math.floor(wanted/50)+1)+' de '+Math.max(1,Math.ceil(result.total/50));$('pos-history-empty').hidden=result.records.length!==0;
  }
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{if(id===null){posHistoryFilters=null;posHistoryTotal=0;posHistoryOffset=0;$('pos-history-rows').replaceChildren();$('pos-history-summary').textContent='No se pudo consultar.';}error('pos-history-error',e.message);}}}
 finally{if(alive()){posHistoryBusy=false;posHistoryControls();}}
}
$('pos-history-open').addEventListener('click',()=>{if(!token||posBusy||!$('pos-dialog').open||$('pos-history-dialog').open)return;resetPosHistory();$('pos-history-dialog').showModal();void loadPosHistory(0,true);});
$('pos-history-close').addEventListener('click',()=>{if(!posHistoryBusy)resetPosHistory();});
$('pos-history-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!posHistoryBusy)resetPosHistory();});
$('pos-history-form').addEventListener('submit',e=>{e.preventDefault();void loadPosHistory(0,true);});
$('pos-history-prev').addEventListener('click',()=>loadPosHistory(Math.max(0,posHistoryOffset-50)));
$('pos-history-next').addEventListener('click',()=>loadPosHistory(posHistoryOffset+50));
$('pos-history-detail-close').addEventListener('click',historyDetailClear);

function receiptCents(n){
 if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>1000000000000||Math.abs(n*100-Math.round(n*100))>0.02)throw Error('Importe guardado no verificable.');
 return BigInt(Math.round(n*100));
}
function resetPosReceipt(){
 posReceiptContext=null;posReceiptBusy=false;
 if($('pos-receipt-dialog').open)$('pos-receipt-dialog').close();
 $('pos-receipt-preview').replaceChildren();error('pos-receipt-error','');
 $('pos-receipt-close').disabled=false;$('pos-receipt-print').disabled=false;
}
function buildPosReceipt(s){
 if(s?.trial!==true||!Number.isSafeInteger(s.id)||typeof s.number!=='string'||!s.number||!Array.isArray(s.items)||s.items.length<1||s.items.length>30||!['minorista','mayorista','factura_estandar'].includes(s.type)||!['Efectivo','Transferencia'].includes(s.payment))throw Error('Venta piloto no verificable.');
 const paper=printElement('article',undefined,'procurement-paper pos-receipt-paper');
 paper.append(printElement('p','PILOTO · NO FISCAL · SIN VALIDEZ TRIBUTARIA','pos-receipt-warning'));
 const header=printElement('header',undefined,'procurement-header'),brand=printElement('div'),id=printElement('div',undefined,'procurement-identity');
 brand.append(printElement('h2','DIFARMÁS'),printElement('p','Farmi Native · Entorno de prueba'));
 id.append(printElement('h2','COMPROBANTE PILOTO'),printElement('p','Referencia interna: '+s.number));header.append(brand,id);paper.append(header);
 paper.append(printElement('p','Fecha: '+String(s.date||'').slice(0,10)+' · '+saleTrialType(s.type)+' · '+s.payment));
 const table=printElement('table'),head=printElement('thead'),hr=printElement('tr'),body=printElement('tbody');
 for(const col of ['Producto','Cantidad','Precio/u.','Subtotal','ISV','Importe'])hr.append(printElement('th',col));head.append(hr);
 let net=0n,tax=0n,total=0n;
 for(const i of s.items){
  if(!Number.isSafeInteger(i.quantity)||i.quantity<1||typeof i.name!=='string'||typeof i.code!=='string')throw Error('Línea de venta no verificable.');
  const price=receiptCents(i.unitPrice),sub=receiptCents(i.subtotal),isv=receiptCents(i.tax),sum=receiptCents(i.total);
  if(price*BigInt(i.quantity)!==sub||sub+isv!==sum)throw Error('Los importes de la línea no coinciden.');
  net+=sub;tax+=isv;total+=sum;
  body.append(row([i.name+' · '+i.code,i.quantity,money(i.unitPrice),money(i.subtotal),money(i.tax),money(i.total)]));
 }
 if(net!==receiptCents(s.subtotal)||tax!==receiptCents(s.tax)||total!==receiptCents(s.total)||net+tax!==total)throw Error('Los totales guardados no coinciden.');
 table.append(head,body);paper.append(table);
 const totals=printElement('dl',undefined,'procurement-totals');
 for(const [label,value] of [['Subtotal',s.subtotal],['ISV',s.tax],['Total',s.total]]){const item=printElement('div');item.append(printElement('dt',label),printElement('dd',money(value)));totals.append(item);}paper.append(totals);
 if(s.paymentDetail){
  const p=s.paymentDetail,received=receiptCents(p.received),change=receiptCents(p.change);
  if(received-change!==total||(s.payment==='Transferencia'&&(change!==0n||typeof p.reference!=='string'||!p.reference.trim())))throw Error('Desglose de pago no verificable.');
  paper.append(printElement('p','Pago ficticio: '+money(p.received)+' · Cambio: '+money(p.change)));
  if(p.reference)paper.append(printElement('p','Referencia ficticia: '+p.reference));
 }else paper.append(printElement('p','Sin desglose de pago guardado.'));
 paper.append(printElement('p','DOCUMENTO DE PRUEBA. No es factura SAR, no acredita pago real y no tiene validez tributaria.','pos-receipt-warning'));
 return paper;
}
$('pos-receipt-open').addEventListener('click',async()=>{
 if(!token||posHistoryBusy||posReceiptBusy||!posSavedSale||!$('pos-history-dialog').open||$('pos-history-detail').hidden)return;
 const selected=posSavedSale,session=generation,version=posHistoryVersion,alive=()=>session===generation&&version===posHistoryVersion&&posSavedSale===selected&&$('pos-history-dialog').open;
 resetPosReceipt();posHistoryBusy=true;posHistoryControls();error('pos-history-error','');
 try{
  const result=await request('/erp/pos/history',{method:'POST',body:{query:'',kind:'all',offset:0,id:selected.id}});
  if(!alive())return;
  if(result.sale?.id!==selected.id||JSON.stringify(result.sale)!==JSON.stringify(selected))throw Error('El documento cambió. Vuelve a abrir el detalle.');
  $('pos-receipt-preview').append(buildPosReceipt(result.sale));posReceiptContext={sale:result.sale,session,version};$('pos-receipt-dialog').showModal();
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('pos-history-error',e.message);}}
 finally{if(alive()){posHistoryBusy=false;posHistoryControls();}}
});
$('pos-receipt-close').addEventListener('click',()=>{if(!posReceiptBusy)resetPosReceipt();});
$('pos-receipt-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!posReceiptBusy)resetPosReceipt();});
$('pos-receipt-print').addEventListener('click',async()=>{
 if(!token||posReceiptBusy||!posReceiptContext||!$('pos-receipt-dialog').open)return;
 const ctx=posReceiptContext,alive=()=>ctx.session===generation&&ctx.version===posHistoryVersion&&posReceiptContext===ctx&&$('pos-receipt-dialog').open;
 posReceiptBusy=true;$('pos-receipt-close').disabled=true;$('pos-receipt-print').disabled=true;error('pos-receipt-error','');
 try{
  const result=await request('/erp/pos/history',{method:'POST',body:{query:'',kind:'all',offset:0,id:ctx.sale.id}});
  if(!alive())return;
  if(result.sale?.id!==ctx.sale.id||JSON.stringify(result.sale)!==JSON.stringify(ctx.sale))throw Error('El documento cambió. Cierra y vuelve a abrir la vista previa.');
  const paper=buildPosReceipt(result.sale);
  $('procurement-print-sheet').replaceChildren(paper);$('procurement-print-sheet').hidden=false;document.body.classList.add('procurement-printing');
  try{window.print();}finally{document.body.classList.remove('procurement-printing');$('procurement-print-sheet').hidden=true;$('procurement-print-sheet').replaceChildren();}
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('pos-receipt-error',e.message);}}
 finally{if(alive()){posReceiptBusy=false;$('pos-receipt-close').disabled=false;$('pos-receipt-print').disabled=false;}}
});

const fiscalFieldsMap={rtn:'fiscal-rtn',cai:'fiscal-cai',series:'fiscal-series',rangeStart:'fiscal-start',rangeEnd:'fiscal-end',nextNumber:'fiscal-next',expiry:'fiscal-expiry'};
function readFiscalFields(){
 const f=Object.fromEntries(Object.entries(fiscalFieldsMap).map(([k,id])=>[k,$(id).value.trim()]));f.cai=f.cai.toUpperCase();return f;
}
function fiscalKey(f){return JSON.stringify(Object.keys(fiscalFieldsMap).map(k=>f[k]));}
function syntheticFiscal(f){return f.rtn==='00000000000000'&&f.cai==='XXXXXX-XXXXXX-XXXXXX-XXXXXX-XXXXXX-XX'&&f.series==='998-998-01';}
function clearFiscalResult(){
 fiscalVerified=null;$('fiscal-result').hidden=true;for(const id of ['fiscal-state','fiscal-preview','fiscal-remaining','fiscal-days','fiscal-asof'])$(id).textContent='';error('fiscal-error','');fiscalControls();
}
function fiscalControls(){
 for(const el of $('fiscal-dialog').querySelectorAll('input,button'))el.disabled=fiscalBusy;
 const f=readFiscalFields();
 $('fiscal-save').disabled=fiscalBusy||!fiscalLoaded||!syntheticFiscal(f)||fiscalVerified!==fiscalKey(f);
}
function resetFiscal(){
 resetFiscalAudit();fiscalVersion++;if($('fiscal-dialog').open)$('fiscal-dialog').close();
 fiscalBusy=false;fiscalRevision=null;fiscalLoaded=false;fiscalBaseline=null;$('fiscal-form').reset();$('fiscal-storage-status').textContent='';clearFiscalResult();
}
function fiscalDirty(){const f=readFiscalFields();return fiscalBaseline!==null?fiscalKey(f)!==fiscalBaseline:Object.values(f).some(Boolean);}
function closeFiscal(){if(!fiscalBusy){if(fiscalDirty()&&!window.confirm('¿Descartar cambios del formulario sin guardar?'))return;resetFiscal();}}
function validateStoredFiscal(r){
 if(!r||r.issuanceEnabled!==false)throw Error('No se confirmó el almacenamiento.');
 if(r.draft===null&&r.revision===null)return;
 if(typeof r.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(r.revision)||!r.draft||!syntheticFiscal(r.draft)||!Object.keys(fiscalFieldsMap).every(k=>typeof r.draft[k]==='string'))throw Error('Borrador guardado no verificable.');
}
async function loadFiscalDraft(initial=false){
 if(!token||!canEdit||fiscalBusy||!$('fiscal-dialog').open)return;
 if(!initial&&fiscalDirty()&&!window.confirm('¿Reemplazar los cambios del formulario por el borrador guardado?'))return;
 const session=generation,version=fiscalVersion,alive=()=>session===generation&&version===fiscalVersion&&$('fiscal-dialog').open;
 fiscalLoaded=false;fiscalRevision=null;clearFiscalResult();fiscalBusy=true;fiscalControls();$('fiscal-storage-status').textContent='Consultando borrador local…';
 try{
  const result=await request('/erp/fiscal/draft-read',{method:'POST',body:{}});
  if(!alive())return;validateStoredFiscal(result);
  $('fiscal-form').reset();
  if(result.draft)for(const [k,id] of Object.entries(fiscalFieldsMap))$(id).value=result.draft[k];
  fiscalLoaded=true;fiscalRevision=result.revision;fiscalBaseline=fiscalKey(readFiscalFields());
  $('fiscal-storage-status').textContent=result.draft?'Borrador cargado · Comprueba su vigencia nuevamente.':'No hay borrador guardado.';
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{$('fiscal-storage-status').textContent='No se pudo cargar el borrador. Guardado bloqueado.';error('fiscal-error',e.message);}}}
 finally{if(alive()){fiscalBusy=false;fiscalControls();}}
}
$('nav-fiscal').addEventListener('click',()=>{
 if(!token||!canEdit||busy||opening||saving||dirBusy||buyBusy||document.querySelector('dialog[open]'))return;
 resetFiscal();$('fiscal-dialog').showModal();void loadFiscalDraft(true);
});
$('fiscal-close').addEventListener('click',closeFiscal);
$('fiscal-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();closeFiscal();});
$('fiscal-clear').addEventListener('click',()=>{if(!fiscalBusy){$('fiscal-form').reset();clearFiscalResult();$('fiscal-storage-status').textContent='Formulario limpio. El borrador guardado no se elimina.';}});
$('fiscal-load').addEventListener('click',()=>void loadFiscalDraft());
$('fiscal-form').addEventListener('input',()=>{clearFiscalResult();$('fiscal-storage-status').textContent='Cambios sin guardar.';});
$('fiscal-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!token||!canEdit||fiscalBusy||!$('fiscal-dialog').open||!$('fiscal-form').reportValidity())return;
 const fields=readFiscalFields(),session=generation,version=fiscalVersion,alive=()=>session===generation&&version===fiscalVersion&&$('fiscal-dialog').open;
 clearFiscalResult();fiscalBusy=true;fiscalControls();
 try{
  const result=await request('/erp/fiscal/draft-check',{method:'POST',body:{fields}});
  if(!alive())return;
  if(result.mode!=='draft-only'||result.authorized!==false||result.issuanceEnabled!==false||result.registryChecked!==true||!Number.isSafeInteger(result.remaining)||result.remaining<1||!Number.isSafeInteger(result.daysRemaining)||result.daysRemaining<0||typeof result.nextPreview!=='string')throw Error('No se confirmó el borrador.');
  $('fiscal-state').textContent='Comprobación interna correcta · Emisión deshabilitada';$('fiscal-preview').textContent=result.nextPreview;$('fiscal-remaining').textContent=result.remaining.toLocaleString('es-HN');$('fiscal-days').textContent=String(result.daysRemaining);$('fiscal-asof').textContent='Fecha límite: '+result.expiry+' · Consultado: '+result.asOf+' · '+(result.daysRemaining<=30?'Vencimiento próximo.':'Fecha vigente para la comprobación.');
  fiscalVerified=fiscalKey(fields);$('fiscal-result').hidden=false;
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('fiscal-error',e.message);}}
 finally{if(alive()){fiscalBusy=false;fiscalControls();}}
});
$('fiscal-save').addEventListener('click',async()=>{
 if(!token||!canEdit||fiscalBusy||!fiscalLoaded||!$('fiscal-dialog').open)return;
 const fields=readFiscalFields(),key=fiscalKey(fields);if(!syntheticFiscal(fields)||fiscalVerified!==key)return;
 const session=generation,version=fiscalVersion,alive=()=>session===generation&&version===fiscalVersion&&$('fiscal-dialog').open;
 fiscalBusy=true;fiscalControls();error('fiscal-error','');
 try{
  const result=await request('/erp/fiscal/draft-save',{method:'POST',body:{revision:fiscalRevision,fields}});
  if(!alive())return;validateStoredFiscal(result);
  if(!result.draft||fiscalKey(result.draft)!==key)throw Error('No se confirmó el guardado.');
  fiscalRevision=result.revision;fiscalBaseline=key;$('fiscal-storage-status').textContent=result.unchanged?'Borrador ya guardado.':'Borrador ficticio guardado.';
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{fiscalLoaded=false;clearFiscalResult();$('fiscal-storage-status').textContent='Guardado no confirmado. Carga el borrador antes de reintentar.';error('fiscal-error',e.message);}}}
 finally{if(alive()){fiscalBusy=false;fiscalControls();}}
});

const fiscalAuditNames={series:'Serie de facturación',rangeStart:'Rango inicial',rangeEnd:'Rango final',nextNumber:'Próximo correlativo',expiry:'Fecha límite'};
function clearFiscalAuditDetail(){
 $('fiscal-audit-detail').hidden=true;$('fiscal-audit-revision').textContent='';$('fiscal-audit-values').replaceChildren();
}
function fiscalAuditControls(){
 for(const el of $('fiscal-audit-dialog').querySelectorAll('button'))el.disabled=fiscalAuditBusy;
 $('fiscal-audit-prev').disabled=fiscalAuditBusy||fiscalAuditOffset===0;
 $('fiscal-audit-next').disabled=fiscalAuditBusy||fiscalAuditOffset+50>=fiscalAuditTotal;
}
function resetFiscalAudit(){
 fiscalAuditVersion++;if($('fiscal-audit-dialog').open)$('fiscal-audit-dialog').close();
 fiscalAuditBusy=false;fiscalAuditOffset=0;fiscalAuditTotal=0;$('fiscal-audit-rows').replaceChildren();$('fiscal-audit-summary').textContent='';$('fiscal-audit-page').textContent='';$('fiscal-audit-empty').hidden=true;clearFiscalAuditDetail();error('fiscal-audit-error','');fiscalAuditControls();
}
function fiscalAuditEventValid(e){
 const keys=Object.keys(fiscalAuditNames);
 return e&&Number.isSafeInteger(e.id)&&e.id>0&&['created','updated'].includes(e.action)&&typeof e.revision==='string'&&typeof e.occurredAt==='string'&&Number.isFinite(Date.parse(e.occurredAt))&&Array.isArray(e.changes)&&e.changes.length>0&&e.changes.every(k=>Object.hasOwn(fiscalAuditNames,k))&&e.summary&&e.summary.after&&keys.every(k=>typeof e.summary.after[k]==='string')&&(e.action==='created'?e.summary.before===null:e.summary.before&&keys.every(k=>typeof e.summary.before[k]==='string'));
}
function showFiscalAuditDetail(e){
 if(fiscalAuditBusy||!$('fiscal-audit-dialog').open||!fiscalAuditEventValid(e))return;
 clearFiscalAuditDetail();$('fiscal-audit-revision').textContent='Revisión anterior: '+(e.previousRevision||'—')+' · Nueva revisión: '+e.revision;
 for(const k of Object.keys(fiscalAuditNames).filter(k=>e.changes.includes(k))){
  $('fiscal-audit-values').append(row([fiscalAuditNames[k],e.summary.before?.[k]??'—',e.summary.after[k]]));
 }
 $('fiscal-audit-detail').hidden=false;
}
async function loadFiscalAudit(offset=0){
 if(!token||!canEdit||fiscalAuditBusy||!$('fiscal-audit-dialog').open)return;
 const session=generation,version=fiscalAuditVersion,alive=()=>session===generation&&version===fiscalAuditVersion&&$('fiscal-audit-dialog').open;
 fiscalAuditBusy=true;clearFiscalAuditDetail();$('fiscal-audit-rows').replaceChildren();$('fiscal-audit-empty').hidden=true;$('fiscal-audit-summary').textContent='Consultando historial…';$('fiscal-audit-page').textContent='';error('fiscal-audit-error','');fiscalAuditControls();
 try{
  const result=await request('/erp/fiscal/draft-audit',{method:'POST',body:{offset}});
  if(!alive())return;
  if(result.mode!=='draft-audit-only'||result.issuanceEnabled!==false||result.offset!==offset||!Number.isSafeInteger(result.total)||result.total<0||!Array.isArray(result.records)||result.records.length>50||!result.records.every(fiscalAuditEventValid))throw Error('No se confirmó el historial fiscal.');
  fiscalAuditOffset=offset;fiscalAuditTotal=result.total;
  for(const e of result.records){
   const date=new Date(e.occurredAt).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',dateStyle:'short',timeStyle:'short'});
   const tr=row([date,e.action==='created'?'Creación':'Modificación',e.changes.map(k=>fiscalAuditNames[k]).join(', ')]);
   const td=document.createElement('td');td.append(orderButton('Ver cambio fiscal',()=>showFiscalAuditDetail(e)));tr.append(td);$('fiscal-audit-rows').append(tr);
  }
  $('fiscal-audit-summary').textContent=result.total+' cambios registrados · Hora de Honduras';$('fiscal-audit-page').textContent='Página '+(Math.floor(offset/50)+1)+' de '+Math.max(1,Math.ceil(result.total/50));$('fiscal-audit-empty').hidden=result.records.length!==0;
 }catch(e){if(alive()){fiscalAuditOffset=0;fiscalAuditTotal=0;$('fiscal-audit-rows').replaceChildren();$('fiscal-audit-summary').textContent='No se pudo consultar.';if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('fiscal-audit-error',e.message);}}
 finally{if(alive()){fiscalAuditBusy=false;fiscalAuditControls();}}
}
$('fiscal-audit-open').addEventListener('click',()=>{if(!token||!canEdit||fiscalBusy||!$('fiscal-dialog').open||$('fiscal-audit-dialog').open)return;resetFiscalAudit();$('fiscal-audit-dialog').showModal();void loadFiscalAudit(0);});
$('fiscal-audit-close').addEventListener('click',()=>{if(!fiscalAuditBusy)resetFiscalAudit();});
$('fiscal-audit-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!fiscalAuditBusy)resetFiscalAudit();});
$('fiscal-audit-refresh').addEventListener('click',()=>void loadFiscalAudit(0));
$('fiscal-audit-prev').addEventListener('click',()=>void loadFiscalAudit(Math.max(0,fiscalAuditOffset-50)));
$('fiscal-audit-next').addEventListener('click',()=>void loadFiscalAudit(fiscalAuditOffset+50));
$('fiscal-audit-detail-close').addEventListener('click',clearFiscalAuditDetail);

const financeValueIds=['finance-sales-total','finance-sales-count','finance-sales-tax','finance-sales-cash','finance-sales-transfer','finance-sales-other','finance-purchases-total','finance-purchases-count','finance-purchases-cash','finance-purchases-transfer','finance-purchases-credit','finance-purchases-other','finance-payables-total','finance-payables-count','finance-payables-overdue','finance-payables-overpaid'];
function financeToday(){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');
}
function financeControls(){for(const el of $('finance-dialog').querySelectorAll('input,button'))el.disabled=financeBusy;}
function clearFinanceResults(){
 $('finance-results').hidden=true;for(const id of financeValueIds)$(id).textContent='—';$('finance-status').textContent='';error('finance-error','');
}
function resetFinance(){
 resetDebt();resetCashDialog();financeVersion++;if($('finance-dialog').open)$('finance-dialog').close();
 financeBusy=false;$('finance-form').reset();clearFinanceResults();financeControls();
}
function financePeriod(month=false){
 const today=financeToday();$('finance-start').max=today;$('finance-end').max=today;$('finance-start').value=month?today.slice(0,7)+'-01':today;$('finance-end').value=today;clearFinanceResults();
}
function financeAmountValid(n){return typeof n==='number'&&Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<0.02;}
function financeCountValid(n){return Number.isSafeInteger(n)&&n>=0;}
function verifyFinance(r,start,end){
 const s=r.salesTrial,p=r.purchases,d=r.payables;
 if(r.mode!=='recorded-pilot-overview'||r.currency!=='HNL'||r.start!==start||r.end!==end||r.cashBalance!==null||r.cashReconciled!==false||!s||!p||!d||d.basis!=='current-all-dates')throw Error('Resumen financiero no confirmado.');
 if(![s.total,s.tax,s.cash,s.transfer,s.other,p.total,p.cashMethod,p.transferMethod,p.creditMethod,p.other,d.outstanding,d.overdue].every(financeAmountValid)||![s.count,p.count,d.openCount,d.overpaidCount].every(financeCountValid))throw Error('Importes del resumen no verificables.');
 const cents=n=>Math.round(n*100);
 if(cents(s.total)!==cents(s.cash)+cents(s.transfer)+cents(s.other)||cents(p.total)!==cents(p.cashMethod)+cents(p.transferMethod)+cents(p.creditMethod)+cents(p.other)||s.tax>s.total||d.overdue>d.outstanding)throw Error('El resumen no concilia.');
}
async function loadFinance(){
 if(!token||!canEdit||financeBusy||!$('finance-dialog').open||!$('finance-form').reportValidity())return;
 const start=$('finance-start').value,end=$('finance-end').value;
 clearFinanceResults();if(start>end){error('finance-error','La fecha inicial debe ser anterior o igual a la final.');return;}
 const session=generation,version=financeVersion,alive=()=>session===generation&&version===financeVersion&&$('finance-dialog').open;
 financeBusy=true;financeControls();$('finance-status').textContent='Consultando registros locales…';
 try{
  const result=await request('/erp/finance/overview',{method:'POST',body:{start,end}});
  if(!alive())return;verifyFinance(result,start,end);const s=result.salesTrial,p=result.purchases,d=result.payables;
  const values={'finance-sales-total':s.total,'finance-sales-tax':s.tax,'finance-sales-cash':s.cash,'finance-sales-transfer':s.transfer,'finance-sales-other':s.other,'finance-purchases-total':p.total,'finance-purchases-cash':p.cashMethod,'finance-purchases-transfer':p.transferMethod,'finance-purchases-credit':p.creditMethod,'finance-purchases-other':p.other,'finance-payables-total':d.outstanding,'finance-payables-overdue':d.overdue};
  for(const [id,value] of Object.entries(values))$(id).textContent=money(value);
  $('finance-sales-count').textContent=s.count+' ventas piloto';$('finance-purchases-count').textContent=p.count+' compras registradas';$('finance-payables-count').textContent=d.openCount+' cuentas pendientes';$('finance-payables-overpaid').textContent=String(d.overpaidCount);
  $('finance-status').textContent='Período '+start+' a '+end+' · Saldos actuales al '+result.asOf+' · Honduras';$('finance-results').hidden=false;
 }catch(e){if(alive()){clearFinanceResults();if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('finance-error',e.message);}}
 finally{if(alive()){financeBusy=false;financeControls();}}
}
$('nav-finance').addEventListener('click',()=>{if(!token||!canEdit||busy||opening||saving||dirBusy||buyBusy||document.querySelector('dialog[open]'))return;resetFinance();$('finance-dialog').showModal();financePeriod(true);void loadFinance();});
$('finance-close').addEventListener('click',()=>{if(!financeBusy)resetFinance();});
$('finance-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!financeBusy)resetFinance();});
$('finance-form').addEventListener('input',clearFinanceResults);
$('finance-form').addEventListener('submit',e=>{e.preventDefault();void loadFinance();});
$('finance-today').addEventListener('click',()=>{if(!financeBusy){financePeriod(false);void loadFinance();}});
$('finance-month').addEventListener('click',()=>{if(!financeBusy){financePeriod(true);void loadFinance();}});

function cashControls(){
 for(const el of $('cash-dialog').querySelectorAll('button,input,select'))el.disabled=cashBusy;
 $('cash-opening-submit').disabled=cashBusy||!cashLoaded||cashShift!==null||!$('cash-opening-confirm').checked;
 const blocked=cashBusy||!cashLedgerLoaded||cashEntryPending!==null;
 for(const el of $('cash-entry-form').querySelectorAll('input,select,button'))el.disabled=blocked;
 $('cash-entry-submit').disabled=blocked||!$('cash-entry-confirm').checked;
 $('cash-entry-prev').disabled=cashBusy||!cashLedgerLoaded||cashLedgerOffset===0;
 $('cash-entry-next').disabled=cashBusy||!cashLedgerLoaded||cashLedgerOffset+50>=(cashLedgerTotals?.count??0);
 $('cash-entry-retry').disabled=cashBusy||cashEntryPending===null;
 $('cash-close').disabled=cashBusy||cashEntryPending!==null;
 $('cash-refresh').disabled=cashBusy||cashEntryPending!==null;
 $('cash-reconcile-open').disabled=blocked||!cashShift;
 $('cash-history-open').disabled=cashBusy||cashEntryPending!==null;
}
function clearCashView(){
 clearCashLedger();
 $('cash-opening-form').hidden=true;$('cash-shift-view').hidden=true;$('cash-opening-value').textContent='—';$('cash-opened-at').textContent='—';$('cash-shift-id').textContent='';error('cash-error','');
}
function resetCashDialog(){
 resetCashReconcile();resetCashHistory();cashVersion++;cashFromPos=false;$('cash-dialog').classList.remove('cash-opening-compact');$('cash-heading').textContent='Caja piloto';if($('cash-dialog').open)$('cash-dialog').close();
 cashBusy=false;cashLoaded=false;cashShift=null;cashPending=null;cashEntryPending=null;$('cash-entry-form').reset();$('cash-entry-status').textContent='';$('cash-entry-recovery').hidden=true;$('cash-opening-form').reset();$('cash-status').textContent='';clearCashView();cashControls();
}
function verifyCashResponse(r){
 if(r?.mode!=='synthetic-cash-only'||r.realCashEnabled!==false)throw Error('Caja piloto no confirmada.');
 const s=r.shift;if(s===null)return null;
 const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
 if(!s||s.synthetic!==true||s.status!=='open'||s.closedAt!==null||!uuid(s.id)||!uuid(s.revision)||!financeAmountValid(s.openingAmount)||s.openingAmount>1000000||!Number.isFinite(Date.parse(s.openedAt)))throw Error('Turno piloto no verificable.');
 return s;
}
function showCashShift(s){
 clearCashView();cashShift=s;cashLoaded=true;
 if(s===null){$('cash-dialog').classList.add('cash-opening-compact');$('cash-heading').textContent='Apertura de caja piloto';$('cash-status').textContent='No hay caja piloto abierta.';$('cash-opening-form').hidden=false;}
 else{
  $('cash-dialog').classList.remove('cash-opening-compact');$('cash-heading').textContent='Caja piloto';$('cash-status').textContent='Caja piloto abierta.';$('cash-opening-value').textContent=money(s.openingAmount);$('cash-opened-at').textContent=new Date(s.openedAt).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',dateStyle:'short',timeStyle:'short'});$('cash-shift-id').textContent='Turno: '+s.id;$('cash-shift-view').hidden=false;
 }
}
async function loadCashShift(){
 if(!token||!canEdit||cashBusy||cashEntryPending||!$('cash-dialog').open)return;
 const session=generation,version=cashVersion,alive=()=>session===generation&&version===cashVersion&&$('cash-dialog').open;
 cashBusy=true;cashLoaded=false;clearCashView();$('cash-status').textContent='Consultando caja local…';cashControls();
 try{
  const result=await request('/erp/cash/current',{method:'POST',body:{}});
  if(!alive())return;const s=verifyCashResponse(result);if(s!==null)cashPending=null;showCashShift(s);if(s!==null)await fetchCashLedger(s.id,0,alive);
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{$('cash-status').textContent='No se confirmó la caja. Actualiza antes de operar.';error('cash-error',e.message);}}}
 finally{if(alive()){cashBusy=false;cashControls();if(cashFromPos&&cashLoaded&&!cashShift)$('cash-opening-amount').focus();}}
}
$('cash-open-dialog').addEventListener('click',()=>{if(!token||!canEdit||financeBusy||!$('finance-dialog').open||$('cash-dialog').open)return;resetCashDialog();$('cash-dialog').showModal();void loadCashShift();});
$('cash-refresh').addEventListener('click',()=>void loadCashShift());
function closeCashDialog(){
 if(cashBusy||cashEntryPending)return;
 const fromPos=cashFromPos;resetCashDialog();
 if(fromPos&&$('pos-dialog').open)void checkPosCash();
}
$('cash-close').addEventListener('click',closeCashDialog);
$('cash-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();closeCashDialog();});
$('cash-opening-form').addEventListener('input',()=>{error('cash-error','');cashControls();});
$('cash-opening-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!token||!canEdit||cashBusy||!cashLoaded||cashShift!==null||!$('cash-dialog').open||!$('cash-opening-form').reportValidity()||!$('cash-opening-confirm').checked)return;
 const amount=Number($('cash-opening-amount').value);
 if(!financeAmountValid(amount)||amount>1000000||Math.abs(amount*100-Math.round(amount*100))>0.000001){error('cash-error','Importe ficticio inválido.');return;}
 if(cashPending&&cashPending.amount!==amount){error('cash-error','Existe un intento pendiente. Actualiza la caja y conserva el importe anterior.');return;}
 if(!cashPending)cashPending={operation:crypto.randomUUID(),amount};
 const session=generation,version=cashVersion,alive=()=>session===generation&&version===cashVersion&&$('cash-dialog').open;
 cashBusy=true;cashControls();error('cash-error','');
 try{
  const result=await request('/erp/cash/open',{method:'POST',body:{...cashPending,synthetic:true}});
  if(!alive())return;const s=verifyCashResponse(result);
  if(!s||s.openingAmount!==amount)throw Error('No se confirmó el saldo inicial.');
  cashPending=null;$('cash-opening-form').reset();showCashShift(s);if(cashFromPos&&$('pos-dialog').open){resetCashDialog();posCashStatus('open');$('pos-query').focus();return;}await fetchCashLedger(s.id,0,alive);
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{cashLoaded=false;clearCashView();$('cash-status').textContent='Apertura no confirmada. Actualiza caja antes de reintentar.';error('cash-error',e.message);}}}
 finally{if(alive()){cashBusy=false;cashControls();}}
});

function clearCashLedger(){
 cashLedgerLoaded=false;cashLedgerOffset=0;cashLedgerTotals=null;
 $('cash-ledger').hidden=true;for(const id of ['cash-income','cash-expense','cash-balance'])$(id).textContent='—';
 $('cash-entry-rows').replaceChildren();$('cash-entry-page').textContent='';$('cash-entry-empty').hidden=true;
}
function verifyLedgerTotals(t,s){
 if(!t||![t.income,t.expense,t.balance].every(financeAmountValid)||!financeCountValid(t.count)||t.balance>1000000||Math.round(s.openingAmount*100)+Math.round(t.income*100)-Math.round(t.expense*100)!==Math.round(t.balance*100))throw Error('Saldo de caja no verificable.');
 return t;
}
function verifyLedgerEntry(e){
 return e&&Number.isSafeInteger(e.id)&&e.id>0&&['income','expense'].includes(e.kind)&&financeAmountValid(e.amount)&&e.amount>0&&typeof e.concept==='string'&&e.concept.length>=3&&e.concept.length<=120&&financeAmountValid(e.balanceAfter)&&e.balanceAfter<=1000000&&Number.isFinite(Date.parse(e.occurredAt));
}
async function fetchCashLedger(id,offset,alive){
 const r=await request('/erp/cash/entries',{method:'POST',body:{id,offset}});
 if(!alive())return;
 const s=verifyCashResponse(r);
 if(!s||s.id!==id||r.offset!==offset||!Array.isArray(r.records)||r.records.length>50||!r.records.every(verifyLedgerEntry))throw Error('Historial de caja no confirmado.');
 const t=verifyLedgerTotals(r.totals,s);
 if(r.records.length!==Math.min(50,Math.max(0,t.count-offset)))throw Error('Página de movimientos incompleta.');
 for(let i=0;i<r.records.length-1;i++){const e=r.records[i],previous=r.records[i+1];if(e.id<=previous.id||Math.round(previous.balanceAfter*100)+(e.kind==='income'?1:-1)*Math.round(e.amount*100)!==Math.round(e.balanceAfter*100))throw Error('Historial de caja no conciliado.');}
 if(offset===0&&r.records.length&&Math.round(r.records[0].balanceAfter*100)!==Math.round(t.balance*100))throw Error('Saldo final no conciliado.');
 cashShift=s;cashLedgerTotals=t;cashLedgerOffset=offset;cashLedgerLoaded=true;
 $('cash-income').textContent=money(t.income);$('cash-expense').textContent=money(t.expense);$('cash-balance').textContent=money(t.balance);
 $('cash-entry-rows').replaceChildren();
 for(const e of r.records){const date=new Date(e.occurredAt).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',dateStyle:'short',timeStyle:'short'});$('cash-entry-rows').append(row([date,e.kind==='income'?'Ingreso':'Egreso',e.concept,money(e.amount),money(e.balanceAfter)]));}
 $('cash-entry-page').textContent='Página '+(Math.floor(offset/50)+1)+' de '+Math.max(1,Math.ceil(t.count/50))+' · '+t.count+' movimientos';
 $('cash-entry-empty').hidden=r.records.length!==0;$('cash-ledger').hidden=false;
 $('cash-entry-recovery').hidden=cashEntryPending===null;
}
async function pageCashLedger(offset){
 if(cashBusy||!cashShift||!$('cash-dialog').open)return;
 const session=generation,version=cashVersion,id=cashShift.id,alive=()=>session===generation&&version===cashVersion&&$('cash-dialog').open;
 cashBusy=true;cashLedgerLoaded=false;cashControls();error('cash-error','');
 try{await fetchCashLedger(id,offset,alive);}
 catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{clearCashLedger();error('cash-error',e.message+' Actualiza caja.');}}}
 finally{if(alive()){cashBusy=false;cashControls();}}
}
async function submitCashEntry(retry=false){
 if(!token||!canEdit||cashBusy||!cashShift||!$('cash-dialog').open)return;
 if(!retry){
  if(!cashLedgerLoaded||cashEntryPending||!$('cash-entry-confirm').checked||!$('cash-entry-form').reportValidity())return;
  const amount=Number($('cash-entry-amount').value),kind=$('cash-entry-kind').value,concept=$('cash-entry-concept').value.trim();
  if(!financeAmountValid(amount)||amount<=0||amount>1000000||Math.abs(amount*100-Math.round(amount*100))>0.000001||!['income','expense'].includes(kind)||concept.length<3||concept.length>120||/[\x00-\x1f\x7f]/.test(concept)){error('cash-error','Movimiento ficticio inválido.');return;}
  if(kind==='expense'&&Math.round(amount*100)>Math.round(cashLedgerTotals.balance*100)){error('cash-error','Saldo ficticio insuficiente.');return;}
  cashEntryPending={id:cashShift.id,revision:cashShift.revision,operation:crypto.randomUUID(),kind,amount,concept,synthetic:true};
 }else if(!cashEntryPending)return;
 const payload=cashEntryPending,session=generation,version=cashVersion,alive=()=>session===generation&&version===cashVersion&&$('cash-dialog').open;
 cashBusy=true;cashControls();error('cash-error','');$('cash-entry-status').textContent='Registrando movimiento ficticio…';
 try{
  const result=await request('/erp/cash/entry-add',{method:'POST',body:payload});
  if(!alive())return;
  const s=verifyCashResponse(result),e=result.entry;
  if(!s||s.id!==payload.id||!verifyLedgerEntry(e)||e.kind!==payload.kind||e.amount!==payload.amount||e.concept!==payload.concept||typeof result.duplicate!=='boolean')throw Error('Movimiento no confirmado.');
  verifyLedgerTotals(result.totals,s);
  cashEntryPending=null;cashShift=s;cashLedgerLoaded=false;$('cash-entry-recovery').hidden=true;$('cash-entry-form').reset();$('cash-entry-status').textContent='Movimiento ficticio confirmado.';
  try{await fetchCashLedger(s.id,0,alive);}catch(err){if(alive()){if(err.status===401)clearSession('Tu sesión ya no está disponible.');else{clearCashLedger();error('cash-error','Movimiento confirmado; actualiza para consultar el saldo.');}}}
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{
  cashLedgerLoaded=false;
  if([400,403,404,409].includes(e.status)){cashEntryPending=null;$('cash-entry-recovery').hidden=true;$('cash-entry-status').textContent='Movimiento rechazado. Actualiza caja antes de continuar.';}
  else{$('cash-entry-recovery').hidden=false;$('cash-entry-status').textContent='Resultado incierto. Confirma el mismo intento.';}
  error('cash-error',e.message);
 }}}
 finally{if(alive()){cashBusy=false;cashControls();}}
}
$('cash-entry-form').addEventListener('input',()=>{error('cash-error','');cashControls();});
$('cash-entry-form').addEventListener('submit',e=>{e.preventDefault();void submitCashEntry();});
$('cash-entry-retry').addEventListener('click',()=>void submitCashEntry(true));
$('cash-entry-prev').addEventListener('click',()=>void pageCashLedger(Math.max(0,cashLedgerOffset-50)));
$('cash-entry-next').addEventListener('click',()=>void pageCashLedger(cashLedgerOffset+50));

function cashDate(value){return new Date(value).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',dateStyle:'short',timeStyle:'short'});}
function validCashCount(v){return v!==''&&financeAmountValid(Number(v))&&Number(v)<=1000000&&Math.abs(Number(v)*100-Math.round(Number(v)*100))<=0.000001;}
function cashDiffLabel(n){return n===0?'Sin diferencia':n<0?'Faltante: '+money(Math.abs(n)):'Sobrante: '+money(n);}
function verifyCashClosure(r){
 const s=r?.shift,c=r?.closure,uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
 if(!s||!c||s.synthetic!==true||c.synthetic!==true||s.status!=='closed'||!uuid(s.id)||!uuid(s.revision)||c.shiftId!==s.id||!Number.isFinite(Date.parse(s.openedAt))||!Number.isFinite(Date.parse(s.closedAt))||s.closedAt!==c.closedAt||Date.parse(s.closedAt)<Date.parse(s.openedAt)||!financeAmountValid(s.openingAmount)||s.openingAmount>1000000||!financeAmountValid(c.expected)||c.expected>1000000||!financeAmountValid(c.counted)||c.counted>1000000||typeof c.difference!=='number'||!Number.isFinite(c.difference)||Math.round(c.difference*100)!==Math.round(c.counted*100)-Math.round(c.expected*100)||typeof c.reason!=='string'||c.reason.length>240||(c.difference!==0&&c.reason.length<3))throw Error('Cierre piloto no verificable.');
 const t=verifyLedgerTotals(c.totals,s);if(Math.round(t.balance*100)!==Math.round(c.expected*100))throw Error('Cierre no conciliado.');
 return {s,c};
}
function resetCashReconcile(){
 cashReconcileVersion++;if($('cash-reconcile-dialog').open)$('cash-reconcile-dialog').close();
 cashReconcileBusy=false;cashReconcileContext=null;cashReconcilePending=null;cashReconcileDone=false;cashReconcileStale=false;
 $('cash-reconcile-form').reset();$('cash-reconcile-form').hidden=false;$('cash-reconcile-result').hidden=true;$('cash-reconcile-retry').hidden=true;
 for(const id of ['cash-reconcile-opening','cash-reconcile-income','cash-reconcile-expense','cash-reconcile-expected','cash-closed-expected','cash-closed-counted','cash-closed-difference'])$(id).textContent='—';
 for(const id of ['cash-reconcile-difference','cash-reconcile-status','cash-closed-reason','cash-closed-at'])$(id).textContent='';
 error('cash-reconcile-error','');cashReconcileControls();
}
function denominationTotal(){
 let cents=0;
 for(const el of $('cash-denomination-fields').querySelectorAll('[data-denomination]')){
  const count=el.value===''?0:Number(el.value),denomination=Number(el.dataset.denomination);
  if(el.validity.badInput||!Number.isSafeInteger(count)||count<0||count>1000000)return null;
  cents+=count*denomination*100;
 }
 const coins=$('cash-coins');if(coins.validity.badInput||coins.value!==''&&!validCashCount(coins.value))return null;
 cents+=Math.round(Number(coins.value||0)*100);
 return Number.isSafeInteger(cents)&&cents>=0&&cents<=100000000?cents/100:null;
}
function cashReconcileControls(){
 const locked=cashReconcileBusy||!!cashReconcilePending||cashReconcileDone||cashReconcileStale;
 for(const el of $('cash-reconcile-form').querySelectorAll('input,button'))el.disabled=locked;
 const byDenomination=$('cash-count-denominations').checked,counted=$('cash-reconcile-counted');
 $('cash-denomination-fields').hidden=!byDenomination;counted.readOnly=byDenomination;
 for(const el of $('cash-denomination-fields').querySelectorAll('input'))el.disabled=locked||!byDenomination;
 if(byDenomination&&!locked){const amount=denominationTotal();counted.value=amount===null?'':amount.toFixed(2);}

 const raw=$('cash-reconcile-counted').value,valid=validCashCount(raw),diff=valid&&cashReconcileContext?Math.round(Number(raw)*100)-Math.round(cashReconcileContext.totals.balance*100):null;
 $('cash-reconcile-difference').textContent=diff===null?'':cashDiffLabel(diff/100);
 $('cash-reconcile-reason').required=diff!==null&&diff!==0;
 $('cash-reconcile-submit').disabled=cashReconcileBusy||!!cashReconcilePending||cashReconcileDone||cashReconcileStale||!valid||!cashReconcileContext||!$('cash-reconcile-confirm').checked||(diff!==null&&diff!==0&&$('cash-reconcile-reason').value.trim().length<3);
 $('cash-reconcile-close').disabled=cashReconcileBusy||!!cashReconcilePending;
 $('cash-reconcile-retry').disabled=cashReconcileBusy||!cashReconcilePending;
}
function closeCashReconcile(){
 if(cashReconcileBusy||cashReconcilePending)return;
 const refresh=cashReconcileDone||cashReconcileStale;
 resetCashReconcile();if(refresh)void loadCashShift();
}
$('cash-reconcile-open').addEventListener('click',()=>{
 if(!token||!canEdit||cashBusy||cashEntryPending||!cashLedgerLoaded||!cashShift||!$('cash-dialog').open)return;
 resetCashReconcile();cashReconcileContext={shift:{...cashShift},totals:{...cashLedgerTotals}};
 $('cash-reconcile-opening').textContent=money(cashShift.openingAmount);$('cash-reconcile-income').textContent=money(cashLedgerTotals.income);$('cash-reconcile-expense').textContent=money(cashLedgerTotals.expense);$('cash-reconcile-expected').textContent=money(cashLedgerTotals.balance);
 $('cash-reconcile-dialog').showModal();cashReconcileControls();
});
$('cash-reconcile-close').addEventListener('click',closeCashReconcile);
$('cash-reconcile-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();closeCashReconcile();});
$('cash-reconcile-form').addEventListener('input',()=>{error('cash-reconcile-error','');cashReconcileControls();});
async function submitCashReconcile(retry=false){
 if(!token||!canEdit||cashReconcileBusy||!cashReconcileContext||cashReconcileDone||cashReconcileStale||!$('cash-reconcile-dialog').open)return;
 const ctx=cashReconcileContext;
 if(!retry){
  if(cashReconcilePending||!$('cash-reconcile-confirm').checked||!$('cash-reconcile-form').reportValidity()||!validCashCount($('cash-reconcile-counted').value))return;
  const counted=Number($('cash-reconcile-counted').value),reason=$('cash-reconcile-reason').value.trim();
  if(reason.length>240||/[\x00-\x1f\x7f]/.test(reason)||(Math.round(counted*100)!==Math.round(ctx.totals.balance*100)&&reason.length<3)){error('cash-reconcile-error','Indica el motivo de la diferencia.');return;}
  cashReconcilePending={id:ctx.shift.id,revision:ctx.shift.revision,operation:crypto.randomUUID(),counted,reason,synthetic:true};
 }else if(!cashReconcilePending)return;
 const payload=cashReconcilePending,session=generation,version=cashReconcileVersion,alive=()=>session===generation&&version===cashReconcileVersion&&$('cash-reconcile-dialog').open;
 cashReconcileBusy=true;cashReconcileControls();error('cash-reconcile-error','');$('cash-reconcile-status').textContent='Registrando cierre ficticio…';
 try{
  const result=await request('/erp/cash/close',{method:'POST',body:payload});
  if(!alive())return;
  if(result.mode!=='synthetic-cash-only'||result.realCashEnabled!==false||typeof result.duplicate!=='boolean')throw Error('Cierre no confirmado.');
  const {s,c}=verifyCashClosure(result);
  if(s.id!==payload.id||c.counted!==payload.counted||c.reason!==payload.reason||c.expected!==ctx.totals.balance)throw Error('El arqueo confirmado no coincide.');
  cashReconcilePending=null;cashReconcileDone=true;$('cash-reconcile-retry').hidden=true;$('cash-reconcile-form').hidden=true;
  $('cash-closed-expected').textContent=money(c.expected);$('cash-closed-counted').textContent=money(c.counted);$('cash-closed-difference').textContent=cashDiffLabel(c.difference);$('cash-closed-reason').textContent='Motivo: '+(c.reason||'Sin diferencia');$('cash-closed-at').textContent='Cierre (Honduras): '+cashDate(c.closedAt);
  $('cash-reconcile-result').hidden=false;$('cash-reconcile-status').textContent='Cierre ficticio confirmado.';
  cashLoaded=false;cashShift=null;clearCashView();$('cash-status').textContent='Turno cerrado. Actualizando al regresar.';cashControls();
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{
  if([400,403,404,409].includes(e.status)){cashReconcilePending=null;cashReconcileStale=true;$('cash-reconcile-retry').hidden=true;$('cash-reconcile-status').textContent='Cierre rechazado. Cierra la ventana y actualiza la caja.';}
  else{$('cash-reconcile-retry').hidden=false;$('cash-reconcile-status').textContent='Resultado incierto. Confirma el mismo intento.';}
  error('cash-reconcile-error',e.message);
 }}}
 finally{if(alive()){cashReconcileBusy=false;cashReconcileControls();}}
}
$('cash-reconcile-form').addEventListener('submit',e=>{e.preventDefault();void submitCashReconcile();});
$('cash-reconcile-retry').addEventListener('click',()=>void submitCashReconcile(true));
function clearCashHistoryDetail(){
 resetCashReceipt();cashHistorySelected=null;
 $('cash-history-detail').hidden=true;$('cash-history-id').textContent='';$('cash-history-values').replaceChildren();$('cash-history-reason').textContent='';
}
function cashHistoryControls(){
 for(const el of $('cash-history-dialog').querySelectorAll('button'))el.disabled=cashHistoryBusy;
 $('cash-history-prev').disabled=cashHistoryBusy||cashHistoryOffset===0;
 $('cash-history-next').disabled=cashHistoryBusy||cashHistoryOffset+50>=cashHistoryTotal;
}
function resetCashHistory(){
 cashHistoryVersion++;if($('cash-history-dialog').open)$('cash-history-dialog').close();
 cashHistoryBusy=false;cashHistoryOffset=0;cashHistoryTotal=0;$('cash-history-rows').replaceChildren();$('cash-history-summary').textContent='';$('cash-history-page').textContent='';$('cash-history-empty').hidden=true;clearCashHistoryDetail();error('cash-history-error','');cashHistoryControls();
}
function showCashHistoryDetail(r){
 if(cashHistoryBusy||!$('cash-history-dialog').open)return;
 const {s,c}=verifyCashClosure(r);clearCashHistoryDetail();cashHistorySelected=r;$('cash-history-id').textContent='Turno: '+s.id+' · Apertura: '+cashDate(s.openedAt);
 for(const [label,value] of [['Saldo inicial',money(s.openingAmount)],['Ingresos',money(c.totals.income)],['Egresos',money(c.totals.expense)],['Movimientos',String(c.totals.count)],['Esperado',money(c.expected)],['Contado',money(c.counted)],['Diferencia',cashDiffLabel(c.difference)]]){
  const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;div.append(dt,dd);$('cash-history-values').append(div);
 }
 $('cash-history-reason').textContent='Motivo: '+(c.reason||'Sin diferencia');$('cash-history-detail').hidden=false;
}
async function loadCashHistory(offset=0){
 if(!token||!canEdit||cashHistoryBusy||!$('cash-history-dialog').open)return;
 const session=generation,version=cashHistoryVersion,alive=()=>session===generation&&version===cashHistoryVersion&&$('cash-history-dialog').open;
 cashHistoryBusy=true;clearCashHistoryDetail();$('cash-history-rows').replaceChildren();$('cash-history-empty').hidden=true;$('cash-history-summary').textContent='Consultando cierres…';$('cash-history-page').textContent='';error('cash-history-error','');cashHistoryControls();
 try{
  const r=await request('/erp/cash/closures',{method:'POST',body:{offset}});if(!alive())return;
  if(r.mode!=='synthetic-cash-only'||r.realCashEnabled!==false||r.offset!==offset||!financeCountValid(r.total)||!Array.isArray(r.records)||r.records.length!==Math.min(50,Math.max(0,r.total-offset)))throw Error('Historial de cierres no confirmado.');
  for(const record of r.records){const {c}=verifyCashClosure(record),tr=row([cashDate(c.closedAt),money(c.expected),money(c.counted),cashDiffLabel(c.difference)]),td=document.createElement('td');td.append(orderButton('Ver cierre de caja',()=>showCashHistoryDetail(record)));tr.append(td);$('cash-history-rows').append(tr);}
  cashHistoryOffset=offset;cashHistoryTotal=r.total;$('cash-history-summary').textContent=r.total+' cierres piloto registrados';$('cash-history-page').textContent='Página '+(Math.floor(offset/50)+1)+' de '+Math.max(1,Math.ceil(r.total/50));$('cash-history-empty').hidden=r.records.length!==0;
 }catch(e){if(alive()){cashHistoryOffset=0;cashHistoryTotal=0;$('cash-history-rows').replaceChildren();$('cash-history-summary').textContent='No se pudo consultar.';if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('cash-history-error',e.message);}}
 finally{if(alive()){cashHistoryBusy=false;cashHistoryControls();}}
}
$('cash-history-open').addEventListener('click',()=>{if(!token||!canEdit||cashBusy||cashEntryPending||!$('cash-dialog').open)return;resetCashHistory();$('cash-history-dialog').showModal();void loadCashHistory(0);});
$('cash-history-close').addEventListener('click',()=>{if(!cashHistoryBusy)resetCashHistory();});
$('cash-history-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!cashHistoryBusy)resetCashHistory();});
$('cash-history-refresh').addEventListener('click',()=>void loadCashHistory(0));
$('cash-history-prev').addEventListener('click',()=>void loadCashHistory(Math.max(0,cashHistoryOffset-50)));
$('cash-history-next').addEventListener('click',()=>void loadCashHistory(cashHistoryOffset+50));
$('cash-history-detail-close').addEventListener('click',clearCashHistoryDetail);

function resetCashReceipt(){
 if($('cash-receipt-dialog').open)$('cash-receipt-dialog').close();
 cashReceiptContext=null;cashReceiptBusy=false;$('cash-receipt-preview').replaceChildren();error('cash-receipt-error','');$('cash-receipt-print').disabled=false;$('cash-receipt-close').disabled=false;
}
function buildCashReceipt(record){
 const {s,c}=verifyCashClosure(record),paper=printElement('article',undefined,'procurement-paper pos-receipt-paper cash-receipt-paper');
 paper.append(printElement('p','PILOTO · NO FISCAL · SIN VALIDEZ TRIBUTARIA','pos-receipt-warning'));
 const header=printElement('header',undefined,'procurement-header'),brand=printElement('div'),id=printElement('div',undefined,'procurement-identity');
 brand.append(printElement('h2','DIFARMÁS'),printElement('p','Farmi Native · Entorno de prueba'));
 id.append(printElement('h2','CIERRE DE CAJA PILOTO'),printElement('p','Turno: '+s.id));header.append(brand,id);paper.append(header);
 paper.append(printElement('p','Apertura (Honduras): '+cashDate(s.openedAt)),printElement('p','Cierre (Honduras): '+cashDate(c.closedAt)));
 const table=printElement('table'),head=printElement('thead'),hr=printElement('tr'),body=printElement('tbody');
 for(const col of ['Concepto','Importe / resultado'])hr.append(printElement('th',col));head.append(hr);
 for(const values of [['Saldo inicial ficticio',money(s.openingAmount)],['Ingresos ficticios',money(c.totals.income)],['Egresos ficticios',money(c.totals.expense)],['Cantidad de movimientos',String(c.totals.count)],['Saldo esperado ficticio',money(c.expected)],['Efectivo contado ficticio',money(c.counted)],['Diferencia',cashDiffLabel(c.difference)]])body.append(row(values));
 table.append(head,body);paper.append(table);
 paper.append(printElement('p','Motivo: '+(c.reason||'Sin diferencia')),printElement('p','DOCUMENTO DE PRUEBA. No acredita dinero real, pago, conciliación bancaria ni autorización fiscal.','pos-receipt-warning'));
 return paper;
}
async function rereadCashReceipt(selected,offset){
 const r=await request('/erp/cash/closures',{method:'POST',body:{offset}});
 if(r.mode!=='synthetic-cash-only'||r.realCashEnabled!==false||r.offset!==offset||!financeCountValid(r.total)||!Array.isArray(r.records)||r.records.length!==Math.min(50,Math.max(0,r.total-offset)))throw Error('Historial de cierres no confirmado.');
 const record=r.records.find(x=>x?.shift?.id===selected.shift.id);
 if(!record||JSON.stringify(record)!==JSON.stringify(selected))throw Error('El registro cambió de página o no coincide. Actualiza el historial y vuelve a seleccionar.');
 verifyCashClosure(record);return record;
}
$('cash-receipt-open').addEventListener('click',async()=>{
 if(!token||!canEdit||cashHistoryBusy||cashReceiptBusy||!cashHistorySelected||!$('cash-history-dialog').open||$('cash-history-detail').hidden)return;
 const selected=cashHistorySelected,offset=cashHistoryOffset,session=generation,version=cashHistoryVersion,alive=()=>session===generation&&version===cashHistoryVersion&&cashHistorySelected===selected&&$('cash-history-dialog').open;
 resetCashReceipt();cashHistoryBusy=true;cashHistoryControls();error('cash-history-error','');
 try{
  const record=await rereadCashReceipt(selected,offset);if(!alive())return;
  $('cash-receipt-preview').append(buildCashReceipt(record));cashReceiptContext={record,offset,session,version};$('cash-receipt-dialog').showModal();
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('cash-history-error',e.message);}}
 finally{if(alive()){cashHistoryBusy=false;cashHistoryControls();}}
});
$('cash-receipt-close').addEventListener('click',()=>{if(!cashReceiptBusy)resetCashReceipt();});
$('cash-receipt-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!cashReceiptBusy)resetCashReceipt();});
$('cash-receipt-print').addEventListener('click',async()=>{
 if(!token||!canEdit||cashReceiptBusy||!cashReceiptContext||!$('cash-receipt-dialog').open)return;
 const ctx=cashReceiptContext,alive=()=>ctx.session===generation&&ctx.version===cashHistoryVersion&&cashReceiptContext===ctx&&$('cash-receipt-dialog').open;
 cashReceiptBusy=true;$('cash-receipt-close').disabled=true;$('cash-receipt-print').disabled=true;error('cash-receipt-error','');
 try{
  const record=await rereadCashReceipt(ctx.record,ctx.offset);if(!alive())return;
  const paper=buildCashReceipt(record);
  $('procurement-print-sheet').replaceChildren(paper);$('procurement-print-sheet').hidden=false;document.body.classList.add('procurement-printing');
  try{window.print();}finally{document.body.classList.remove('procurement-printing');$('procurement-print-sheet').hidden=true;$('procurement-print-sheet').replaceChildren();}
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('cash-receipt-error',e.message);}}
 finally{if(alive()){cashReceiptBusy=false;$('cash-receipt-close').disabled=false;$('cash-receipt-print').disabled=false;}}
});

 
// N03.10f.2: debt accounts are read-only and scoped to the current native session.
let debtTrialEligible=false;
let debtKind=null,debtBusy=false,debtVersion=0,debtOffset=0,debtTotal=0,debtFilters=null,debtSelected=null,debtHistoryOffset=0,debtHistoryTotal=0;
const debtLabels={pending:'Pendiente',overdue:'Vencido',settled:'Pagado',undated:'Sin vencimiento',review:'Revisión'};
function debtControls(){
 for(const el of $('debt-dialog').querySelectorAll('button,input,select'))el.disabled=debtBusy;
 for(const id of ['debt-prev','debt-prev-top'])$(id).disabled=debtBusy||debtOffset===0;
 for(const id of ['debt-next','debt-next-top'])$(id).disabled=debtBusy||debtOffset+50>=debtTotal;
 $('debt-trial-history-open').disabled=debtBusy||debtSelected===null;
 $('debt-trial-open').disabled=debtBusy||!debtTrialEligible||debtSelected===null;
 $('debt-history-prev').disabled=debtBusy||debtHistoryOffset===0;
 $('debt-history-next').disabled=debtBusy||debtHistoryOffset+50>=debtHistoryTotal;
}
function clearDebtDetail(){
 debtTrialEligible=false;debtSelected=null;debtHistoryOffset=0;debtHistoryTotal=0;$('debt-detail').hidden=true;$('debt-detail-title').textContent='Detalle de cuenta';$('debt-values').replaceChildren();$('debt-history-rows').replaceChildren();$('debt-history-page').textContent='';$('debt-history-empty').hidden=true;$('debt-warning').textContent='';$('debt-warning').hidden=true;
}
function clearDebtList(){
 clearDebtDetail();debtOffset=0;debtTotal=0;debtFilters=null;$('debt-results').hidden=true;$('debt-rows').replaceChildren();$('debt-empty').hidden=true;for(const id of ['debt-outstanding','debt-overdue','debt-review'])$(id).textContent='—';for(const id of ['debt-page','debt-page-top','debt-status'])$(id).textContent='';error('debt-error','');
}
function resetDebt(){
 resetDebtTrialHistory();resetDebtTrial();debtVersion++;debtBusy=false;debtKind=null;if($('debt-dialog').open)$('debt-dialog').close();$('debt-form').reset();clearDebtList();debtControls();
}
function verifyDebtRecord(a){
 if(!a||!Number.isSafeInteger(a.id)||a.id<1||typeof a.party!=='string'||!a.party.trim()||!Object.hasOwn(debtLabels,a.status)||typeof a.documentLinked!=='boolean'||![a.total,a.paid,a.creditNotes,a.debitNotes,a.balance,a.excess].every(financeAmountValid))throw Error('Registro de cuenta no verificable.');
 const cents=n=>Math.round(n*100),raw=cents(a.total)+cents(a.debitNotes)-cents(a.paid)-cents(a.creditNotes);
 if(cents(a.balance)!==Math.max(0,raw)||cents(a.excess)!==Math.max(0,-raw))throw Error('Saldo de cuenta no conciliado.');
}
function verifyDebtResponse(r,kind){
 if(!r||r.mode!=='recorded-debt-read-only'||r.kind!==kind||r.writesEnabled!==false||typeof r.asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.asOf))throw Error('Consulta de cuentas no confirmada.');
}
function debtPageLabel(off,n){return 'Página '+(Math.floor(off/50)+1)+' de '+Math.max(1,Math.ceil(n/50));}
async function loadDebtList(wanted=0,filters=null){
 if(!token||!canEdit||debtBusy||!debtKind||!$('debt-dialog').open)return;
 const kind=debtKind,session=generation,version=debtVersion,alive=()=>session===generation&&version===debtVersion&&kind===debtKind&&$('debt-dialog').open;
 const current=filters||{query:$('debt-query').value.trim(),status:$('debt-status-filter').value};
 clearDebtList();debtBusy=true;debtControls();$('debt-status').textContent='Consultando cuentas locales…';
 try{
  const r=await request('/erp/finance/debts',{method:'POST',body:{kind,...current,offset:wanted,id:null,historyOffset:0}});
  if(!alive())return;verifyDebtResponse(r,kind);
  if(r.offset!==wanted||!financeCountValid(r.total)||!Array.isArray(r.records)||r.records.length!==Math.min(50,Math.max(0,r.total-wanted))||!r.summary||![r.summary.outstanding,r.summary.overdue].every(financeAmountValid)||r.summary.overdue>r.summary.outstanding||!financeCountValid(r.summary.reviewCount)||r.summary.reviewCount>r.total)throw Error('Resumen de cuentas no verificable.');
  r.records.forEach(verifyDebtRecord);
  for(const a of r.records){
   const tr=row([a.party,a.documentNumber??(a.documentId?'#'+a.documentId:'—'),a.dueDate,money(a.balance),debtLabels[a.status]+(!a.documentLinked?' · Sin vínculo':'')]),td=document.createElement('td');
   td.append(orderButton('Ver cuenta',()=>void loadDebtDetail(a.id,0)));tr.append(td);$('debt-rows').append(tr);
  }
  debtOffset=wanted;debtTotal=r.total;debtFilters=current;
  $('debt-outstanding').textContent=money(r.summary.outstanding);$('debt-overdue').textContent=money(r.summary.overdue);$('debt-review').textContent=String(r.summary.reviewCount);
  $('debt-page').textContent=$('debt-page-top').textContent=debtPageLabel(wanted,r.total);$('debt-empty').hidden=r.records.length!==0;$('debt-status').textContent=r.total+' cuentas · Al '+r.asOf+' · Honduras';$('debt-results').hidden=false;
 }catch(e){if(alive()){clearDebtList();if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('debt-error',e.message);}}
 finally{if(alive()){debtBusy=false;debtControls();}}
}
async function loadDebtDetail(id,wanted=0){
 if(!token||!canEdit||debtBusy||!debtKind||!debtFilters||!$('debt-dialog').open)return;
 const kind=debtKind,session=generation,version=debtVersion,alive=()=>session===generation&&version===debtVersion&&kind===debtKind&&$('debt-dialog').open;
 clearDebtDetail();error('debt-error','');debtBusy=true;debtControls();
 try{
  const r=await request('/erp/finance/debts',{method:'POST',body:{kind,query:'',status:'all',offset:0,id,historyOffset:wanted}});
  if(!alive())return;verifyDebtResponse(r,kind);verifyDebtRecord(r.account);
  if(r.account.id!==id||r.historyOffset!==wanted||!financeCountValid(r.historyTotal)||!Array.isArray(r.history)||r.history.length!==Math.min(50,Math.max(0,r.historyTotal-wanted))||!financeAmountValid(r.recordedPayments)||typeof r.paymentHistoryMatches!=='boolean')throw Error('Historial de cuenta no verificable.');
  const types=kind==='receivable'?['Cobro','Nota de crédito','Nota de débito']:['Pago proveedor'];
  if(r.history.some(x=>!x||!types.includes(x.type)||!financeAmountValid(x.amount)))throw Error('Movimiento no verificable.');
  const a=r.account;
  $('debt-detail-title').textContent=a.party+' · Cuenta #'+a.id;
  const fields=[['Documento',a.documentNumber??(a.documentId?'#'+a.documentId:'—')],['Vencimiento',a.dueDate??'Sin fecha'],['Estado',debtLabels[a.status]],['Total',money(a.total)],['Pagado',money(a.paid)],...(kind==='receivable'?[['Notas de crédito',money(a.creditNotes)],['Notas de débito',money(a.debitNotes)]]:[]),['Saldo',money(a.balance)],['Pagos con historial',money(r.recordedPayments)]];
  for(const [label,value] of fields){const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;div.append(dt,dd);$('debt-values').append(div);}
  const warnings=[];if(!a.documentLinked)warnings.push('Documento sin vínculo.');if(a.excess>0)warnings.push('Exceso por revisar: '+money(a.excess)+'.');if(!r.paymentHistoryMatches)warnings.push('El importe pagado no coincide con el historial registrado.');if(r.history.some(x=>x.partyMatches!==true))warnings.push('Hay movimientos en esta página cuyo titular requiere revisión.');
  $('debt-warning').textContent=warnings.join(' ');$('debt-warning').hidden=warnings.length===0;
  for(const x of r.history)$('debt-history-rows').append(row([x.date,x.type,x.paymentMethod,x.reference,money(x.amount),x.partyMatches===true?'Coincide':'Revisar']));
  debtTrialEligible=a.documentLinked&&a.balance>0&&a.excess===0&&r.paymentHistoryMatches&&r.history.every(x=>x.partyMatches===true);
  debtSelected=id;debtHistoryOffset=wanted;debtHistoryTotal=r.historyTotal;$('debt-history-page').textContent=debtPageLabel(wanted,r.historyTotal);$('debt-history-empty').hidden=r.history.length!==0;$('debt-detail').hidden=false;
 }catch(e){if(alive()){clearDebtDetail();if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('debt-error',e.message);}}
 finally{if(alive()){debtBusy=false;debtControls();}}
}
function openDebt(kind){
 if(!token||!canEdit||financeBusy||!$('finance-dialog').open||$('debt-dialog').open)return;
 resetDebt();debtKind=kind;$('debt-heading').textContent=kind==='receivable'?'Cuentas por cobrar':'Cuentas por pagar';$('debt-party-heading').textContent=kind==='receivable'?'Cliente':'Proveedor';$('debt-dialog').showModal();void loadDebtList();
}
$('debt-receivable-open').addEventListener('click',()=>openDebt('receivable'));
$('debt-payable-open').addEventListener('click',()=>openDebt('payable'));
$('debt-close').addEventListener('click',()=>{if(!debtTrialPending&&!debtTrialBusy)resetDebt();});
$('debt-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!debtTrialPending&&!debtTrialBusy)resetDebt();});
$('debt-form').addEventListener('submit',e=>{e.preventDefault();void loadDebtList();});
$('debt-form').addEventListener('input',()=>{if(!debtBusy){clearDebtList();debtControls();}});
$('debt-clear').addEventListener('click',()=>{if(!debtBusy){$('debt-form').reset();void loadDebtList();}});
for(const id of ['debt-prev','debt-prev-top'])$(id).addEventListener('click',()=>{if(debtFilters)void loadDebtList(Math.max(0,debtOffset-50),debtFilters);});
for(const id of ['debt-next','debt-next-top'])$(id).addEventListener('click',()=>{if(debtFilters)void loadDebtList(debtOffset+50,debtFilters);});
$('debt-detail-close').addEventListener('click',()=>{clearDebtDetail();debtControls();});
$('debt-history-prev').addEventListener('click',()=>{if(debtSelected!==null)void loadDebtDetail(debtSelected,Math.max(0,debtHistoryOffset-50));});
$('debt-history-next').addEventListener('click',()=>{if(debtSelected!==null)void loadDebtDetail(debtSelected,debtHistoryOffset+50);});

 
// N03.10f.4: trial payment UI. Original account history and balances remain read-only.
let debtTrialCashSnapshot=null,debtTrialCashMessage='';
let debtTrialContext=null,debtTrialView=null,debtTrialPending=null,debtTrialBusy=false,debtTrialVersion=0;
function debtTrialCents(n){return Math.round(n*100);}
function debtTrialAmount(){
 const raw=$('debt-trial-amount').value,n=Number(raw);
 return raw!==''&&financeAmountValid(n)&&n>0&&n<=1000000&&Math.abs(n*100-debtTrialCents(n))<=0.000001?n:null;
}
function debtTrialControls(){
 const blocked=debtTrialBusy||debtTrialPending!==null,ready=!!debtTrialView&&debtTrialView.balance>0;
 const method=$('debt-trial-method').value,ref=$('debt-trial-reference').value.trim(),amount=debtTrialAmount();
 $('debt-trial-reference').required=method==='Transferencia';$('debt-trial-reference').minLength=method==='Transferencia'?3:0;
 for(const el of $('debt-trial-form').querySelectorAll('input,select,button'))el.disabled=blocked||!ready;
 const valid=ready&&amount!==null&&debtTrialCents(amount)<=debtTrialCents(debtTrialView.balance)&&['Efectivo','Transferencia'].includes(method)&&ref.length<=100&&!/[\x00-\x1f\x7f]/.test(ref)&&(method!=='Transferencia'||ref.length>=3);
 const cashOk=method!=='Efectivo'||(debtTrialCashSnapshot!==null&&amount!==null&&(debtTrialContext?.kind==='payable'?debtTrialCents(amount)<=debtTrialCents(debtTrialCashSnapshot.balance):debtTrialCents(debtTrialCashSnapshot.balance)+debtTrialCents(amount)<=100000000));
 $('debt-trial-cash-status').textContent=method==='Transferencia'?'Transferencia ficticia: no afecta caja.':debtTrialCashSnapshot?'Caja piloto abierta: '+money(debtTrialCashSnapshot.balance)+(amount!==null&&!cashOk?' · Saldo o límite de caja insuficiente.':''):debtTrialCashMessage||'Consulta el turno de caja piloto.';
 $('debt-trial-submit').disabled=blocked||!valid||!cashOk||!$('debt-trial-confirm').checked;
 $('debt-trial-exact').disabled=blocked||!ready||debtTrialView.balance>1000000;
 $('debt-trial-after').textContent=valid?money((debtTrialCents(debtTrialView.balance)-debtTrialCents(amount))/100):'—';
 $('debt-trial-close').disabled=blocked;$('debt-trial-refresh').disabled=blocked;
 $('debt-trial-retry').hidden=debtTrialPending===null;$('debt-trial-retry').disabled=debtTrialBusy;
}
function clearDebtTrialView(){
 debtTrialCashSnapshot=null;debtTrialCashMessage='';debtTrialView=null;$('debt-trial-view').hidden=true;for(const id of ['debt-trial-source','debt-trial-paid','debt-trial-balance','debt-trial-after'])$(id).textContent='—';$('debt-trial-form').reset();
}
function resetDebtTrial(){
 debtTrialVersion++;debtTrialContext=null;debtTrialPending=null;debtTrialBusy=false;
 if($('debt-trial-dialog').open)$('debt-trial-dialog').close();
 clearDebtTrialView();$('debt-trial-party').textContent='';$('debt-trial-status').textContent='';$('debt-trial-result').hidden=true;$('debt-trial-result-values').replaceChildren();error('debt-trial-error','');debtTrialControls();
}
function verifyDebtTrialMode(r){
 if(!r||r.mode!=='synthetic-debt-only'||r.realPaymentsEnabled!==false||r.cashAffected!==false)throw Error('Respuesta ficticia no confirmada.');
}
function verifyDebtTrialView(r,ctx){
 verifyDebtTrialMode(r);
 if(r.kind!==ctx.kind||r.accountId!==ctx.id||typeof r.revision!=='string'||!/^[0-9a-f]{64}$/.test(r.revision)||![r.sourceBalance,r.simulatedPaid,r.balance].every(financeAmountValid)||!financeCountValid(r.paymentCount)||debtTrialCents(r.sourceBalance)-debtTrialCents(r.simulatedPaid)!==debtTrialCents(r.balance))throw Error('Saldo ficticio no conciliado.');
}
function debtTrialAlive(ctx,version,session){return ctx===debtTrialContext&&version===debtTrialVersion&&session===generation&&debtKind===ctx.kind&&debtSelected===ctx.id&&$('debt-dialog').open&&$('debt-trial-dialog').open;}
async function fetchDebtTrialView(ctx,alive){
 const r=await request('/erp/finance/debt-trial',{method:'POST',body:{action:'view',synthetic:true,kind:ctx.kind,id:ctx.id}});
 if(!alive())return;
 verifyDebtTrialView(r,ctx);
 debtTrialCashSnapshot=null;debtTrialCashMessage='';
 try{
  const c=await request('/erp/cash/current',{method:'POST',body:{}});if(!alive())return;
  const s=verifyCashResponse(c);
  if(!s)debtTrialCashMessage='No hay turno abierto. Abre caja piloto para usar efectivo.';
  else{
   const ledger=await request('/erp/cash/entries',{method:'POST',body:{id:s.id,offset:0}});if(!alive())return;
   const shift=verifyCashResponse(ledger);
   if(!shift||shift.id!==s.id||shift.revision!==s.revision)throw Error('Turno cambió; actualiza saldo.');
   const totals=verifyLedgerTotals(ledger.totals,shift);
   debtTrialCashSnapshot={id:shift.id,revision:shift.revision,balance:totals.balance};
  }
 }catch(e){if(!alive())return;if(e.status===401)throw e;debtTrialCashMessage='Caja no confirmada. Actualiza para usar efectivo.';}
 debtTrialView=r;
 for(const [id,n] of [['debt-trial-source',r.sourceBalance],['debt-trial-paid',r.simulatedPaid],['debt-trial-balance',r.balance]])$(id).textContent=money(n);
 $('debt-trial-view').hidden=false;$('debt-trial-amount').max=String(Math.min(1000000,r.balance));$('debt-trial-status').textContent=r.balance===0?'Cuenta liquidada en el piloto.':'Saldo ficticio consultado.';
}
async function loadDebtTrial(){
 if(!token||!canEdit||!debtTrialContext||debtTrialBusy||debtTrialPending||!$('debt-trial-dialog').open)return;
 const ctx=debtTrialContext,version=debtTrialVersion,session=generation,alive=()=>debtTrialAlive(ctx,version,session);
 clearDebtTrialView();error('debt-trial-error','');debtTrialBusy=true;debtTrialControls();$('debt-trial-status').textContent='Consultando saldo ficticio…';
 try{await fetchDebtTrialView(ctx,alive);}catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{error('debt-trial-error',e.message);$('debt-trial-status').textContent='No se pudo confirmar el saldo ficticio.';}}}
 finally{if(alive()){debtTrialBusy=false;debtTrialControls();}}
}
async function submitDebtTrial(retry=false){
 if(!token||!canEdit||!debtTrialContext||debtTrialBusy||!$('debt-trial-dialog').open)return;
 const ctx=debtTrialContext,version=debtTrialVersion,session=generation,alive=()=>debtTrialAlive(ctx,version,session);
 if(!retry){
  if(debtTrialPending||!debtTrialView||!$('debt-trial-confirm').checked||!$('debt-trial-form').reportValidity())return;
  debtTrialControls();if($('debt-trial-submit').disabled)return;
  debtTrialPending={action:'pay',synthetic:true,kind:ctx.kind,id:ctx.id,revision:debtTrialView.revision,operation:crypto.randomUUID(),amount:debtTrialAmount(),method:$('debt-trial-method').value,reference:$('debt-trial-reference').value.trim()};
  if(debtTrialPending.method==='Efectivo'){if(!debtTrialCashSnapshot){debtTrialPending=null;return;}debtTrialPending.shift=debtTrialCashSnapshot.id;debtTrialPending.shiftRevision=debtTrialCashSnapshot.revision;}
 }else if(!debtTrialPending)return;
 const payload=debtTrialPending;
 debtTrialBusy=true;debtTrialControls();error('debt-trial-error','');$('debt-trial-status').textContent='Registrando abono ficticio…';$('debt-trial-result').hidden=true;$('debt-trial-result-values').replaceChildren();
 try{
  const cashLinked=payload.method==='Efectivo';
  const r=await request(cashLinked?'/erp/finance/debt-trial-cash':'/erp/finance/debt-trial',{method:'POST',body:payload});if(!alive())return;
  if(cashLinked){
   if(!r||r.mode!=='synthetic-debt-cash'||r.realPaymentsEnabled!==false||r.pilotCashAffected!==true||r.shiftId!==payload.shift||!verifyLedgerEntry(r.cashEntry)||r.cashEntry.kind!==(ctx.kind==='receivable'?'income':'expense')||r.cashEntry.amount!==payload.amount||!debtTrialCashSnapshot||debtTrialCents(r.cashEntry.balanceAfter)!==debtTrialCents(debtTrialCashSnapshot.balance)+(ctx.kind==='receivable'?1:-1)*debtTrialCents(payload.amount))throw Error('Movimiento de caja no confirmado.');
  }else verifyDebtTrialMode(r);
  const p=r.payment;
  if(!p||p.synthetic!==true||p.operation!==payload.operation||p.kind!==payload.kind||p.accountId!==payload.id||p.amount!==payload.amount||p.method!==payload.method||p.reference!==payload.reference||typeof r.duplicate!=='boolean'||!Number.isSafeInteger(p.id)||p.id<1||![p.balanceBefore,p.balanceAfter].every(financeAmountValid)||debtTrialCents(p.balanceBefore)-debtTrialCents(p.amount)!==debtTrialCents(p.balanceAfter)||!debtTrialView||debtTrialCents(p.balanceBefore)!==debtTrialCents(debtTrialView.balance))throw Error('Abono no confirmado.');
  debtTrialPending=null;clearDebtTrialView();
  for(const [label,value] of [['Registro ficticio','#'+p.id],['Método',p.method],['Importe',money(p.amount)],['Saldo anterior',money(p.balanceBefore)],['Saldo posterior',money(p.balanceAfter)],...(cashLinked?[['Movimiento de caja piloto','#'+r.cashEntry.id],['Saldo de caja tras movimiento',money(r.cashEntry.balanceAfter)]]:[['Caja piloto','Sin movimiento']])]){
   const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;div.append(dt,dd);$('debt-trial-result-values').append(div);
  }
  $('debt-trial-result').hidden=false;$('debt-trial-status').textContent='Abono ficticio confirmado.';
  try{await fetchDebtTrialView(ctx,alive);}catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{error('debt-trial-error','Abono confirmado; actualiza el saldo ficticio antes de continuar.');}}}
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else{
  if([400,403,404,409].includes(e.status)){debtTrialPending=null;clearDebtTrialView();$('debt-trial-status').textContent='Abono rechazado. Actualiza el saldo ficticio.';}
  else $('debt-trial-status').textContent='Resultado incierto. Confirma el mismo intento; no registres otro abono.';
  error('debt-trial-error',e.message);
 }}}
 finally{if(alive()){debtTrialBusy=false;debtTrialControls();}}
}
$('debt-trial-open').addEventListener('click',()=>{
 if(!token||!canEdit||debtBusy||!debtTrialEligible||debtSelected===null||!$('debt-dialog').open)return;
 resetDebtTrial();debtTrialContext={kind:debtKind,id:debtSelected};$('debt-trial-heading').textContent=debtKind==='receivable'?'Cobro ficticio a cliente':'Pago ficticio a proveedor';$('debt-trial-party').textContent=$('debt-detail-title').textContent;$('debt-trial-dialog').showModal();void loadDebtTrial();
});
$('debt-trial-close').addEventListener('click',()=>{if(!debtTrialBusy&&!debtTrialPending)resetDebtTrial();});
$('debt-trial-dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!debtTrialBusy&&!debtTrialPending)resetDebtTrial();});
$('debt-trial-refresh').addEventListener('click',()=>void loadDebtTrial());
$('debt-trial-form').addEventListener('input',()=>{if(!debtTrialPending&&!debtTrialBusy){error('debt-trial-error','');debtTrialControls();}});
$('debt-trial-exact').addEventListener('click',()=>{if(debtTrialView&&!debtTrialBusy&&!debtTrialPending&&debtTrialView.balance<=1000000){$('debt-trial-amount').value=debtTrialView.balance.toFixed(2);$('debt-trial-confirm').checked=false;debtTrialControls();}});
$('debt-trial-form').addEventListener('submit',e=>{e.preventDefault();void submitDebtTrial();});
$('debt-trial-retry').addEventListener('click',()=>void submitDebtTrial(true));

 
// N03.10f.5: immutable synthetic history.
let trialHistCtx=null,trialHistBusy=false,trialHistVersion=0,trialHistOffset=0,trialHistTotal=0,trialHistSelected=null;
const th=id=>$('debt-trial-history-'+id);
function trialHistControls(){
 for(const el of th('dialog').querySelectorAll('button'))el.disabled=trialHistBusy;
 $('debt-trial-receipt-open').disabled=trialHistBusy||!trialHistSelected;
 for(const id of ['prev','prev-top'])th(id).disabled=trialHistBusy||trialHistOffset===0;
 for(const id of ['next','next-top'])th(id).disabled=trialHistBusy||trialHistOffset+50>=trialHistTotal;
}
function clearTrialHistDetail(){resetDebtTrialReceipt();trialHistSelected=null;th('detail').hidden=true;th('values').replaceChildren();}
function clearTrialHistList(){
 clearTrialHistDetail();trialHistOffset=0;trialHistTotal=0;th('results').hidden=true;th('rows').replaceChildren();th('empty').hidden=true;
 for(const id of ['paid','count'])th(id).textContent='—';
 for(const id of ['status','page','page-top'])th(id).textContent='';
 error('debt-trial-history-error','');
}
function resetDebtTrialHistory(){
 trialHistVersion++;trialHistCtx=null;trialHistBusy=false;if(th('dialog').open)th('dialog').close();
 th('party').textContent='';clearTrialHistList();trialHistControls();
}
function verifyTrialHistEnvelope(r,ctx){
 if(!r||r.mode!=='synthetic-debt-history'||r.realPaymentsEnabled!==false||r.writesEnabled!==false||r.kind!==ctx.kind||r.accountId!==ctx.id)throw Error('Historial ficticio no confirmado.');
}
function verifyTrialHistPayment(p,ctx){
 if(!p||p.synthetic!==true||p.kind!==ctx.kind||p.accountId!==ctx.id||!Number.isSafeInteger(p.id)||p.id<1||typeof p.operation!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(p.operation)||!['Efectivo','Transferencia'].includes(p.method)||typeof p.reference!=='string'||typeof p.occurredAt!=='string'||!Number.isFinite(Date.parse(p.occurredAt))||![p.amount,p.balanceBefore,p.balanceAfter].every(financeAmountValid)||p.amount<=0||debtTrialCents(p.balanceBefore)-debtTrialCents(p.amount)!==debtTrialCents(p.balanceAfter))throw Error('Registro ficticio no conciliado.');
}
function trialHistAlive(ctx,version,session){return ctx===trialHistCtx&&version===trialHistVersion&&session===generation&&debtKind===ctx.kind&&debtSelected===ctx.id&&$('debt-dialog').open&&th('dialog').open;}
async function loadTrialHist(wanted=0){
 if(!token||!canEdit||!trialHistCtx||trialHistBusy||!th('dialog').open)return;
 const ctx=trialHistCtx,version=trialHistVersion,session=generation,alive=()=>trialHistAlive(ctx,version,session);
 clearTrialHistList();trialHistBusy=true;trialHistControls();th('status').textContent='Consultando historial ficticio…';
 try{
  const r=await request('/erp/finance/debt-trial-history',{method:'POST',body:{kind:ctx.kind,id:ctx.id,offset:wanted,payment:null}});
  if(!alive())return;verifyTrialHistEnvelope(r,ctx);
  if(r.offset!==wanted||!financeCountValid(r.total)||!financeAmountValid(r.simulatedPaid)||!Array.isArray(r.records)||r.records.length!==Math.min(50,Math.max(0,r.total-wanted)))throw Error('Página de historial no confirmada.');
  r.records.forEach(p=>verifyTrialHistPayment(p,ctx));
  if(r.records.some((p,i)=>i>0&&p.id>=r.records[i-1].id))throw Error('Orden de historial no verificable.');
  for(const p of r.records){const tr=row([cashDate(p.occurredAt),p.method,p.reference||'—',money(p.amount),money(p.balanceAfter)]),td=document.createElement('td');td.append(orderButton('Ver abono ficticio',()=>void loadTrialHistDetail(p)));tr.append(td);th('rows').append(tr);}
  trialHistOffset=wanted;trialHistTotal=r.total;th('paid').textContent=money(r.simulatedPaid);th('count').textContent=String(r.total);
  th('page').textContent=th('page-top').textContent=debtPageLabel(wanted,r.total);th('empty').hidden=r.records.length!==0;th('status').textContent='Historial ficticio · Solo lectura';th('results').hidden=false;
 }catch(e){if(alive()){clearTrialHistList();if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('debt-trial-history-error',e.message);}}
 finally{if(alive()){trialHistBusy=false;trialHistControls();}}
}
async function loadTrialHistDetail(expected){
 if(!token||!canEdit||!trialHistCtx||trialHistBusy||!th('dialog').open)return;
 const ctx=trialHistCtx,version=trialHistVersion,session=generation,alive=()=>trialHistAlive(ctx,version,session);
 clearTrialHistDetail();error('debt-trial-history-error','');trialHistBusy=true;trialHistControls();
 try{
  const r=await request('/erp/finance/debt-trial-history',{method:'POST',body:{kind:ctx.kind,id:ctx.id,offset:0,payment:expected.id}});
  if(!alive())return;verifyTrialHistEnvelope(r,ctx);verifyTrialHistPayment(r.payment,ctx);const p=r.payment;
  if(JSON.stringify(p)!==JSON.stringify(expected))throw Error('El registro no coincide con el historial. Actualiza la consulta.');
  for(const [label,value] of [['Registro ficticio','#'+p.id],['Operación',p.operation],['Fecha (Honduras)',cashDate(p.occurredAt)],['Método',p.method],['Referencia',p.reference||'—'],['Importe',money(p.amount)],['Saldo anterior',money(p.balanceBefore)],['Saldo posterior',money(p.balanceAfter)]]){
   const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;div.append(dt,dd);th('values').append(div);
  }
  const link=await request('/erp/finance/debt-trial-cash-link',{method:'POST',body:{kind:ctx.kind,id:ctx.id,payment:p.id}});
  if(!alive())return;
  verifyDebtTrialCashLink(link,p,ctx);
  const fields=link.linked?[['Movimiento de caja piloto','#'+link.cashEntry.id],['Turno',link.shiftId],['Saldo de caja tras movimiento',money(link.cashEntry.balanceAfter)]]:[['Caja piloto','Sin movimiento vinculado']];
  for(const [label,value] of fields){const div=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=value;div.append(dt,dd);th('values').append(div);}
  trialHistSelected=p;th('detail').hidden=false;
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('debt-trial-history-error',e.message);}}
 finally{if(alive()){trialHistBusy=false;trialHistControls();}}
}
th('open').addEventListener('click',()=>{
 if(!token||!canEdit||debtBusy||debtSelected===null||!$('debt-dialog').open)return;
 resetDebtTrialHistory();trialHistCtx={kind:debtKind,id:debtSelected};th('party').textContent=$('debt-detail-title').textContent;th('dialog').showModal();void loadTrialHist();
});
th('close').addEventListener('click',()=>{if(!trialHistBusy)resetDebtTrialHistory();});
th('dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!trialHistBusy)resetDebtTrialHistory();});
th('refresh').addEventListener('click',()=>void loadTrialHist());
for(const id of ['prev','prev-top'])th(id).addEventListener('click',()=>void loadTrialHist(Math.max(0,trialHistOffset-50)));
for(const id of ['next','next-top'])th(id).addEventListener('click',()=>void loadTrialHist(trialHistOffset+50));
th('detail-close').addEventListener('click',()=>{clearTrialHistDetail();trialHistControls();});

 
// N03.10f.6: receipt uses the same immutable ledger record for preview and printing.
let trialReceiptCtx=null,trialReceiptBusy=false;
const trc=id=>$('debt-trial-receipt-'+id);
function resetDebtTrialReceipt(){
 trialReceiptCtx=null;trialReceiptBusy=false;if(trc('dialog').open)trc('dialog').close();
 trc('preview').replaceChildren();error('debt-trial-receipt-error','');trc('close').disabled=false;trc('print').disabled=false;
}
function verifyDebtTrialCashLink(link,p,ctx){
if(!link||link.mode!=='synthetic-debt-cash-link'||link.realPaymentsEnabled!==false||link.paymentId!==p.id||typeof link.linked!=='boolean'||(link.linked&&(!verifyLedgerEntry(link.cashEntry)||link.cashEntry.amount!==p.amount||link.cashEntry.kind!==(ctx.kind==='receivable'?'income':'expense')||p.method!=='Efectivo'||typeof link.shiftId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(link.shiftId))))throw Error('Vínculo de caja no confirmado.');
 return link;
}
function buildDebtTrialReceipt(p,ctx,link){
 verifyDebtTrialCashLink(link,p,ctx);
 verifyTrialHistPayment(p,ctx);
 const paper=printElement('article',undefined,'procurement-paper pos-receipt-paper debt-trial-receipt-paper');
 paper.append(printElement('p','PILOTO · NO FISCAL · SIN VALIDEZ TRIBUTARIA','pos-receipt-warning'));
 const header=printElement('header',undefined,'procurement-header'),brand=printElement('div'),id=printElement('div',undefined,'procurement-identity');
 brand.append(printElement('h2','DIFARMÁS'),printElement('p','Farmi Native · Entorno de prueba'));
 id.append(printElement('h2',p.kind==='receivable'?'RECIBO DE COBRO FICTICIO':'RECIBO DE PAGO FICTICIO'),printElement('p','Registro de prueba: #'+p.id));
 header.append(brand,id);paper.append(header);
 paper.append(printElement('p','Fecha del registro (Honduras): '+cashDate(p.occurredAt)),printElement('p','Operación: '+p.operation));
 // Historical party name is not stored in the ledger. Print only the immutable account identifier.
 const table=printElement('table'),head=printElement('thead'),hr=printElement('tr'),body=printElement('tbody');
 for(const col of ['Concepto','Detalle'])hr.append(printElement('th',col));head.append(hr);
 for(const values of [['Tipo de cuenta',p.kind==='receivable'?'Cuenta por cobrar':'Cuenta por pagar'],['Cuenta de origen','#'+p.accountId],['Método ficticio',p.method],['Referencia ficticia',p.reference||'—'],['Saldo anterior ficticio',money(p.balanceBefore)],['Importe del abono ficticio',money(p.amount)],['Saldo posterior ficticio',money(p.balanceAfter)]])body.append(row(values));
 body.append(row(['Caja piloto',link.linked?'Movimiento #'+link.cashEntry.id+' · '+(link.cashEntry.kind==='income'?'Ingreso':'Egreso'):'Sin movimiento vinculado']));
 if(link.linked){body.append(row(['Turno piloto',link.shiftId]),row(['Saldo de caja tras movimiento',money(link.cashEntry.balanceAfter)]));}
 table.append(head,body);paper.append(table);
 paper.append(printElement('p','DOCUMENTO DE PRUEBA. No acredita pago real, movimiento bancario, ingreso o egreso de caja real ni autorización fiscal.','pos-receipt-warning'));
 return paper;
}
async function rereadDebtTrialReceipt(expected,ctx){
 const r=await request('/erp/finance/debt-trial-history',{method:'POST',body:{kind:ctx.kind,id:ctx.id,offset:0,payment:expected.id}});
 verifyTrialHistEnvelope(r,ctx);verifyTrialHistPayment(r.payment,ctx);
 if(JSON.stringify(r.payment)!==JSON.stringify(expected))throw Error('El registro no coincide. Actualiza el historial antes de imprimir.');
 const link=await request('/erp/finance/debt-trial-cash-link',{method:'POST',body:{kind:ctx.kind,id:ctx.id,payment:expected.id}});
 verifyDebtTrialCashLink(link,r.payment,ctx);
 return {payment:r.payment,link};
}
trc('open').addEventListener('click',async()=>{
 if(!token||!canEdit||trialHistBusy||trialReceiptBusy||!trialHistCtx||!trialHistSelected||!th('dialog').open||th('detail').hidden)return;
 const ctx=trialHistCtx,selected=trialHistSelected,session=generation,version=trialHistVersion,alive=()=>trialHistAlive(ctx,version,session)&&trialHistSelected===selected;
 resetDebtTrialReceipt();trialHistBusy=true;trialHistControls();error('debt-trial-history-error','');
 try{
  const record=await rereadDebtTrialReceipt(selected,ctx);if(!alive())return;
  trc('preview').append(buildDebtTrialReceipt(record.payment,ctx,record.link));trialReceiptCtx={ctx,selected,session,version,link:record.link};trc('dialog').showModal();
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('debt-trial-history-error',e.message);}}
 finally{if(alive()){trialHistBusy=false;trialHistControls();}}
});
trc('close').addEventListener('click',()=>{if(!trialReceiptBusy)resetDebtTrialReceipt();});
trc('dialog').addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!trialReceiptBusy)resetDebtTrialReceipt();});
trc('print').addEventListener('click',async()=>{
 if(!token||!canEdit||trialReceiptBusy||!trialReceiptCtx||!trc('dialog').open)return;
 const c=trialReceiptCtx,alive=()=>trialReceiptCtx===c&&trialHistAlive(c.ctx,c.version,c.session)&&trialHistSelected===c.selected&&trc('dialog').open;
 trialReceiptBusy=true;trc('close').disabled=true;trc('print').disabled=true;error('debt-trial-receipt-error','');
 try{
  const record=await rereadDebtTrialReceipt(c.selected,c.ctx);if(!alive())return;
  if(JSON.stringify(record.link)!==JSON.stringify(c.link))throw Error('El vínculo de caja cambió; abre nuevamente el recibo.');
  const paper=buildDebtTrialReceipt(record.payment,c.ctx,record.link);
  $('procurement-print-sheet').replaceChildren(paper);$('procurement-print-sheet').hidden=false;document.body.classList.add('procurement-printing');
  try{window.print();}finally{document.body.classList.remove('procurement-printing');$('procurement-print-sheet').hidden=true;$('procurement-print-sheet').replaceChildren();}
 }catch(e){if(alive()){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('debt-trial-receipt-error',e.message);}}
 finally{if(alive()){trialReceiptBusy=false;trc('close').disabled=false;trc('print').disabled=false;}}
});
