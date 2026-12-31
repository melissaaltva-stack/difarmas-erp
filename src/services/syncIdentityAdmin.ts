import {requireSupabase} from './supabaseClient';
import {syncCandidateRpc,syncCandidateRequested} from './syncCandidateRpc';
import {localActiveSyncEnvironment} from './localEnvironment';
import {localCloudConnection} from './localCloudConnection';

type Value=Record<string,unknown>;
type Plan={email:string;username:string;name:string;role:string;permissions:string[]};
type Dependencies={
 read:(action:string)=>Promise<Value>;
 write:(name:string,args:Value)=>Promise<unknown>;
 localStatus?:()=>Promise<{authority:string;connected:boolean}>;
 resetLocal?:(id:string,password:string)=>Promise<Value>;
 create?:(plan:Plan,password:string,requestId?:string)=>Promise<{userId:string}>;
 manage?:(action:'identity.pending'|'identity.cancel'|'identity.invite-mail',requestId?:string)=>Promise<Value>;
};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const hex=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const object=(x:unknown):x is Value=>!!x&&typeof x==='object'&&!Array.isArray(x);
export function createSyncIdentityAdmin({read,write,localStatus,resetLocal,create,manage}:Dependencies){
 return async(payload:Value):Promise<Value>=>{
  const action=payload.action;
  if(action==='status'||action==='list'||action==='list-sellers')return read(action);
  if(action==='identity.pending'||action==='identity.cancel'){
   if(!manage||action==='identity.cancel'&&!uuid(payload.operationId))throw new Error('Solicitud de alta no válida.');
   if(localStatus){const s=await localStatus();if(s.authority!=='cloud'||!s.connected)throw new Error('Vincula Farmi Testing para revisar las altas pendientes.');}
   return action==='identity.cancel'?manage(action,payload.operationId as string):manage(action);
  }
  if(action==='reset-password'){
   if(!resetLocal||!uuid(payload.userId)||typeof payload.password!=='string'||payload.password.length<12)throw new Error('La contraseña pertenece a la instancia donde se inició sesión.');
   return resetLocal(payload.userId,payload.password);
  }
  if(action==='create'||action==='create-username'||action==='invite'){
   const invite=action==='invite';
   if(!create||invite&&!manage||!invite&&(typeof payload.password!=='string'||payload.password.length<12||payload.password.length>2048)||typeof payload.name!=='string'||typeof payload.role!=='string'||!Array.isArray(payload.permissions)||!payload.permissions.every(p=>typeof p==='string'))throw new Error('Completa los datos y la contraseña de Farmi Testing.');
   const username=action==='create-username'&&typeof payload.username==='string'?payload.username.trim().toLowerCase():'';
   const email=action==='create-username'?username+'@users.farmi.invalid':typeof payload.email==='string'?payload.email.trim().toLowerCase():'';
   if(action==='create-username'&&!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)||!email.includes('@'))throw new Error('Nombre de usuario o correo inválido.');
   const status=await read('status');
   if(status.canManageAccess!==true)throw new Error('El alta requiere autoridad de Farmi Testing.');
   if(localStatus){const s=await localStatus();if(s.authority!=='cloud'||!s.connected)throw new Error('El alta requiere autoridad de Farmi Testing y la cuenta vinculada.');}
   const plan={email,username,name:payload.name.trim(),role:payload.role,permissions:[...new Set(payload.permissions)].sort()};
   if(payload.operationId!==undefined&&!uuid(payload.operationId))throw new Error('Identificador de alta inválido.');
   const password=invite?'Fl!'+Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')+'9':payload.password as string;
   const {userId}=await (uuid(payload.operationId)?create(plan,password,payload.operationId):create(plan,password));
   if(!uuid(userId))throw new Error('No se confirmó la nueva cuenta.');
   const listing=await read('list'),user=Array.isArray(listing.users)?listing.users.find((u:unknown)=>object(u)&&u.id===userId):null;
   if(!user)throw new Error('La cuenta está pendiente de confirmación. Reintenta con los mismos datos.');
   if(invite){
    let submitted=false;try{submitted=(await manage!('identity.invite-mail',userId)).status==='submitted';}catch{}
    return {user,message:submitted?'Cuenta registrada. Se solicitó el correo para establecer la contraseña de Farmi Testing. Asigna una contraseña independiente en Farmi Local.':'Cuenta registrada. No se confirmó el envío del correo; verifica antes de solicitar otro desde Farmi Testing.'};
   }
   return {user};
  }
  if(action!=='update')throw new Error('Acción de identidad no admitida en el perfil sincronizado.');
  if('password' in payload||'email' in payload||'bootstrapToken' in payload)throw new Error('No se permiten credenciales en el registro de sincronización.');
  if(!uuid(payload.userId)||!hex(payload.accessRevision))throw new Error('No se confirmó la revisión de la cuenta. Actualiza el listado de usuarios.');
  const status=await read('status');
  if(status.canManageAccess!==true)throw new Error('Los permisos se administran con autoridad de Farmi Testing y ambas bases conectadas.');
  if(localStatus){const s=await localStatus();if(s.authority!=='cloud'||!s.connected)throw new Error('Vincula la cuenta de Farmi Testing y devuelve la autoridad antes de cambiar permisos.');}
  const changes=payload.posEditProduct!==undefined?{posEditProduct:payload.posEditProduct}:{role:payload.role,permissions:payload.permissions,active:payload.active};
  await write('farmi_sync_identity_write_candidate',{p_target:payload.userId,p_expected:payload.accessRevision,p_changes:changes});
  const listing=await read('list'),user=Array.isArray(listing.users)?listing.users.find((u:unknown)=>object(u)&&u.id===payload.userId):null;
  if(!user)throw new Error('No se pudo consultar la cuenta confirmada. Actualiza el listado.');
  return {user};
 };
}
// An exact retry can recover from a lost response, browser storage reset,
 // or using the other instance with the same ERP identity. No password is
 // part of the request identity, and the server binds it to the live admin.
export async function provisionRequestId(actor:string,plan:Plan){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['farmi-testing-identity-v1',actor,plan.email,plan.username,plan.name,plan.role,[...plan.permissions].sort()])))).slice(0,16);
 bytes[6]=(bytes[6]&15)|128;bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export function candidateAdminHandled(action:unknown){
 return syncCandidateRequested()&&(action!=='reset-password'||localActiveSyncEnvironment());
}
export async function callSyncIdentityAdmin(payload:Value):Promise<Value>{
 if(!candidateAdminHandled(payload.action))throw new Error('Ruta de identidad no habilitada.');
 const client=requireSupabase();
 const isLocal=localActiveSyncEnvironment();
 const resetLocal=isLocal?async(id:string,password:string)=>{
  if(location.origin!=='http://127.0.0.1:4181')throw new Error('Perfil local no autorizado.');
  const {data,error}=await client.auth.getSession();
  if(error||!data.session?.access_token)throw new Error('Sesión local no verificada.');
  const response=await fetch('/api/farmi-sync-local-candidate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({action:'identity.local-password',targetId:id,password}),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(30000)});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!object(result)||typeof result.message!=='string')throw new Error('No se confirmó el cambio de contraseña local. Verifica el permiso y la conexión.');
  return {message:result.message};
 }:undefined;
 const ensureProfile=()=>{if(isLocal?location.origin!=='http://127.0.0.1:4181':location.protocol!=='https:'||import.meta.env.VITE_SUPABASE_URL?.trim()!=='https://euqvcpoicbyzdhemzlwu.supabase.co'||import.meta.env.VITE_FARMI_SYNC_CANDIDATE_MODE!=='cloud')throw new Error('Perfil de sincronización no autorizado.');};
 const manage=async(action:'identity.pending'|'identity.cancel'|'identity.invite-mail',operationId?:string)=>{
  ensureProfile();
  const {data,error}=await client.auth.getSession();
  if(error||!data.session?.access_token)throw new Error('Sesión no verificada.');
  const response=await fetch(isLocal?'/api/farmi-sync-local-candidate':'/api/farmi-sync-candidate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(action==='identity.cancel'?{action,operationId}:action==='identity.invite-mail'?{action,targetId:operationId}:{action}),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(30000)});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!object(result)||(action==='identity.pending'?!Array.isArray(result.pending):action==='identity.invite-mail'?result.targetId!==operationId||!['submitted','unknown'].includes(String(result.status)):result.status!=='cancelled'||result.operationId!==operationId))throw new Error('No se confirmó la operación. Si la cuenta ya se preparó, continúa su registro.');
  return result;
 };
 const create=async(plan:Plan,password:string,requestId?:string)=>{
  if(!navigator.locks||!globalThis.crypto?.subtle)throw new Error('El navegador no permite proteger el alta de usuarios.');
  ensureProfile();
  const {data,error}=await client.auth.getSession();
  if(error||!data.session?.access_token||!uuid(data.session.user.id))throw new Error('Sesión no verificada.');
  const session=data.session;
  const operationId=requestId??await provisionRequestId(session.user.id,plan);
  const key='farmi-sync-provision:'+operationId;
  return navigator.locks.request(key,async()=>{
   const response=await fetch(isLocal?'/api/farmi-sync-local-candidate':'/api/farmi-sync-candidate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({action:'identity.create',operationId,plan,password}),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(60000)});
   const result=await response.json().catch(()=>null);
   const body=object(result)&&object(result.operation)&&object(result.operation.body)?result.operation.body:null;
   if(!response.ok||!object(result)||(isLocal?result.userId!==operationId:!body||body.actor!==session.user.id||body.operationId!==operationId||body.kind!=='identity.provision'||!object(body.payload)||body.payload.targetId!==operationId))throw new Error('Alta no confirmada. Reintenta con los mismos datos; no crees otra cuenta.');
   return {userId:operationId};
  });
 };
 return createSyncIdentityAdmin({
  read:async action=>{const {data,error}=await client.rpc('farmi_sync_identity_read_candidate',{p_action:action});if(error||!object(data))throw new Error('No se confirmó la consulta de usuarios.');return data;},
  write:async(name,args)=>{const result=await syncCandidateRpc(name,args);if(result.error)throw new Error(result.error.message??'No se confirmó el cambio de acceso.');return result.data;},
  localStatus:isLocal?localCloudConnection.status:undefined,resetLocal,create,manage
 })(payload);
}
