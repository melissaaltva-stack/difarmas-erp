import {requireSupabase} from './supabaseClient';
import {localActiveSyncEnvironment} from './localEnvironment';
type ConnectionStatus={configured:boolean;connected:boolean;authority:'cloud'|'local'|'returning'};
type ConnectionHealth={pendingWrites:number;pendingAcks:number;handoffPending:boolean;workerState:'connected'|'retrying'|'blocked'|'busy'|'checking';lastChecked:string|null};
type ConnectionResult={connected:boolean};
const exact=(raw:unknown,keys:string[]):raw is Record<string,unknown>=>!!raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.keys(raw).sort().join(',')===keys.slice().sort().join(',');
async function request(body:Record<string,unknown>):Promise<unknown>{
 if(!localActiveSyncEnvironment()||location.origin!=='http://127.0.0.1:4181')throw new Error('Perfil local no autorizado.');
 const {data,error}=await requireSupabase().auth.getSession();
 const session=data.session;if(error||!session?.user?.id||!session.access_token)throw new Error('Sesión local no verificada.');
 const r=await fetch('/api/farmi-sync-local-candidate',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify(body),redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw new Error(r.status===403?'No se confirmó la misma cuenta de Farmi Testing.':'La conexión con Farmi Testing no está disponible.');
 return r.json();
}
async function connection(action:'online.authenticate'|'online.disconnect',payload:Record<string,unknown>={}):Promise<ConnectionResult>{
 const result=await request({action,...payload});
 if(!exact(result,['connected'])||typeof result.connected!=='boolean')throw new Error('Respuesta de conexión no válida.');
 return {connected:result.connected};
}
export const localCloudConnection={
 async health():Promise<ConnectionHealth>{
  const r=await request({action:'sync.health'});
  if(!exact(r,['pendingWrites','pendingAcks','handoffPending','workerState','lastChecked'])||![r.pendingWrites,r.pendingAcks].every(v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)||typeof r.handoffPending!=='boolean'||!['connected','retrying','blocked','busy','checking'].includes(String(r.workerState))||!(r.lastChecked===null||typeof r.lastChecked==='string'&&Number.isFinite(Date.parse(r.lastChecked))))throw new Error('Estado de cola no confirmado.');
  return r as ConnectionHealth;
 },
 async status():Promise<ConnectionStatus>{
  const r=await request({action:'online.status'});
  if(!exact(r,['configured','connected','authority'])||typeof r.configured!=='boolean'||typeof r.connected!=='boolean'||!['cloud','local','returning'].includes(String(r.authority)))throw new Error('Respuesta de estado no válida.');
  return {configured:r.configured,connected:r.connected,authority:r.authority as ConnectionStatus['authority']};
 },
 authenticate:(email:string,password:string)=>connection('online.authenticate',{email,password}),
 disconnect:()=>connection('online.disconnect'),
 async offline(action:'acquire'|'authorize'|'return',confirmation:boolean):Promise<{authority:'cloud'|'local';authorized:boolean}>{
  if(confirmation!==true)throw new Error('Se requiere confirmación explícita.');
  const r=await request({action:'offline.'+action,confirmation:true});
  if(!exact(r,['authority','authorized'])||!['cloud','local'].includes(String(r.authority))||typeof r.authorized!=='boolean')throw new Error('Respuesta de autoridad no válida.');
  return {authority:r.authority as 'cloud'|'local',authorized:r.authorized};
 },
};
export type {ConnectionStatus,ConnectionHealth};
