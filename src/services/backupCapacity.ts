import {requireSupabase} from './supabaseClient';
import {fiscalRegistryEnabled} from './fiscalRegistryClient';
export type BackupCapacity={scope:'backup-capacity-estimate';asOf:string;storedBytes:number;expiredBytes:number;retainedAfterExpiryBytes:number;databaseBytes:number;backupLimitBytes:number;databaseLimitBytes:number;estimatedNextBytes:number|null;estimateBasis:'last-stored-backup';backupHeadroomAfterExpiryBytes:number|null;databaseHeadroomBytes:number|null;status:'unknown'|'blocked'|'low'|'estimated-fit';latestBackupAt:string|null;stale:boolean;independentCopyVerified:false};
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&Math.abs(v)<=1000000000000000;
const unsigned=(v:unknown):v is number=>integer(v)&&v>=0;
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&/T/.test(v);
export function parseBackupCapacity(value:unknown):BackupCapacity{
 const fail=()=>{throw Error('Respuesta de capacidad de respaldo inválida.');};
 if(!value||typeof value!=='object'||Array.isArray(value))return fail();
 const r=value as Record<string,unknown>;
 const {storedBytes,expiredBytes,retainedAfterExpiryBytes,databaseBytes,backupLimitBytes,databaseLimitBytes,estimatedNextBytes,backupHeadroomAfterExpiryBytes,databaseHeadroomBytes,asOf,latestBackupAt}=r;
 if(r.scope!=='backup-capacity-estimate'||r.estimateBasis!=='last-stored-backup'||r.independentCopyVerified!==false||!date(asOf)||!unsigned(storedBytes)||!unsigned(expiredBytes)||expiredBytes>storedBytes||!unsigned(retainedAfterExpiryBytes)||retainedAfterExpiryBytes!==storedBytes-expiredBytes||!unsigned(databaseBytes)||!unsigned(backupLimitBytes)||backupLimitBytes===0||!unsigned(databaseLimitBytes)||databaseLimitBytes===0)return fail();
 if(latestBackupAt!==null&&(!date(latestBackupAt)||Date.parse(latestBackupAt)>Date.parse(asOf)))return fail();
 if(r.stale!==(latestBackupAt===null||Date.parse(asOf)-Date.parse(latestBackupAt as string)>8*3600000))return fail();
 if(estimatedNextBytes===null){
  if(latestBackupAt!==null||backupHeadroomAfterExpiryBytes!==null||databaseHeadroomBytes!==null||r.status!=='unknown')return fail();
 }else{
  if(!unsigned(estimatedNextBytes)||estimatedNextBytes===0||latestBackupAt===null||!integer(backupHeadroomAfterExpiryBytes)||!integer(databaseHeadroomBytes)||backupHeadroomAfterExpiryBytes!==backupLimitBytes-retainedAfterExpiryBytes-estimatedNextBytes||databaseHeadroomBytes!==databaseLimitBytes-databaseBytes-estimatedNextBytes)return fail();
  const margin=Math.min(backupHeadroomAfterExpiryBytes,databaseHeadroomBytes);
  if(r.status!==(margin<0?'blocked':margin<estimatedNextBytes?'low':'estimated-fit'))return fail();
 }
 return r as unknown as BackupCapacity;
}
export async function readBackupCapacity(userId:string,signal:AbortSignal):Promise<BackupCapacity>{
 if(!fiscalRegistryEnabled()||!userId)throw Error('Diagnóstico avanzado no habilitado en este entorno.');
 const client=requireSupabase();
 const verify=async()=>{const {data,error}=await client.auth.getSession();if(error||data.session?.user.id!==userId||signal.aborted)throw Error('Consulta cancelada o sesión modificada.');};
 await verify();
 const {data,error}=await client.rpc('farmi_backup_capacity').abortSignal(signal);
 await verify();
 if(error)throw Error('No se pudo confirmar la capacidad estimada.');
 return parseBackupCapacity(data);
}
export function localBackupWarning(stored:number,limit:number,automaticStatus:string|null){
 if(!unsigned(stored)||!unsigned(limit)||limit===0)return 'Capacidad no confirmada.';
 if(automaticStatus==='failed')return 'La última copia automática falló. Verifica los respaldos antes de continuar.';
 if(stored>=limit)return 'Límite de respaldos alcanzado.';
 if(stored/limit>=0.9)return 'Almacenamiento de respaldos próximo al límite.';
 return '';
}
