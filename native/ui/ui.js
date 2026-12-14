'use strict';
// Access token lives only in this page's memory. Never localStorage, URL or logs.
let token=null,offset=0,total=0,busy=false,query='',stock='all',generation=0;
const $=id=>document.getElementById(id);
let canEdit=false,editing=null,opening=false,saving=false;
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
 generation++;canEdit=false;editing=null;opening=false;saving=false;if($('product-dialog').open)$('product-dialog').close();$('product-form').reset();$('new-product').hidden=true;$('actions-heading').hidden=true;token=null;offset=0;total=0;busy=false;query='';stock='all';$('query').value='';$('stock-filter').value='all';$('products').replaceChildren();$('account').textContent='';$('total').textContent='';$('page').textContent='';error('inventory-error','');$('workspace').hidden=true;$('login-screen').hidden=false;$('password').value='';error('login-error',message);
}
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
   if(canEdit){const td=document.createElement('td');if(!p.archived){const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Editar';button.addEventListener('click',()=>openProduct(p.id));td.append(button);}tr.append(td);}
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
  token=data.access_token;canEdit=data.user.app_metadata.farmi_role==='Administrador';$('new-product').hidden=!canEdit;$('actions-heading').hidden=!canEdit;$('account').textContent=(data.user.email||'').split('@')[0]+' · '+data.user.app_metadata.farmi_role;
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
  $('product-dialog').close();editing=null;await loadInventory(0);
 }catch(e){if(current===generation){if(e.status===401)clearSession('Tu sesión ya no está disponible.');else error('product-error',e.message);}}
 finally{if(current===generation){saving=false;$('save-product').disabled=false;$('cancel-product').disabled=false;}}
});
