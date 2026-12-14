'use strict';
// Access token lives only in this page's memory. Never localStorage, URL or logs.
let token=null,offset=0,total=0,busy=false;
const $=id=>document.getElementById(id);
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
 token=null;offset=0;total=0;$('products').replaceChildren();$('account').textContent='';$('total').textContent='';$('page').textContent='';error('inventory-error','');$('workspace').hidden=true;$('login-screen').hidden=false;$('password').value='';error('login-error',message);
}
function row(values){
 const tr=document.createElement('tr');values.forEach((value,i)=>{const td=document.createElement('td');td.textContent=value==null?'—':String(value);if(i===2)td.className='number';tr.append(td);});return tr;
}
async function loadInventory(wanted=offset){
 if(busy||!token)return;
 busy=true;for(const id of ['refresh','previous','next'])$(id).disabled=true;
 error('inventory-error','');$('products').replaceChildren();$('empty').hidden=true;$('total').textContent='Consultando base local…';$('page').textContent='';
 try{
  const data=await request('/erp/inventory?offset='+wanted);
  offset=data.offset;total=data.total;
  for(const p of data.products)$('products').append(row([p.code,p.name,p.stock]));
  $('empty').hidden=data.products.length!==0;
  $('total').textContent=total+' productos · Base local';
  $('page').textContent='Página '+(Math.floor(offset/50)+1)+' de '+Math.max(1,Math.ceil(total/50));
 }catch(e){if(e.status===401){clearSession('Tu sesión ya no está disponible. Inicia sesión de nuevo.');}else{$('total').textContent='No se pudo consultar el inventario.';error('inventory-error',e.message);}}
 finally{busy=false;$('refresh').disabled=false;$('previous').disabled=offset===0;$('next').disabled=offset+50>=total;}
}
$('login').addEventListener('submit',async event=>{
 event.preventDefault();$('submit').disabled=true;error('login-error','');
 try{
  const data=await request('/auth/login',{method:'POST',body:{username:$('username').value,password:$('password').value}});
  token=data.access_token;$('account').textContent=(data.user.email||'').split('@')[0]+' · '+data.user.app_metadata.farmi_role;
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
$('refresh').addEventListener('click',()=>loadInventory(offset));
$('previous').addEventListener('click',()=>loadInventory(Math.max(0,offset-50)));
$('next').addEventListener('click',()=>loadInventory(offset+50));
