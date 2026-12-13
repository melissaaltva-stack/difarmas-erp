import {requireSupabase} from './supabaseClient';
import {fiscalRegistryEnabled} from './fiscalRegistryClient';
export const verifiedBackupExportEnabled=()=>fiscalRegistryEnabled()||import.meta.env.VITE_FARMI_VERIFIED_BACKUPS==='true';
export type VerifiedBackupExport={format:'farmi-verified-export-v1';id:string;checksum:string;payloadText:string;payloadFormat:'farmi-logical-backup-v1'|'farmi-logical-backup-v2'};
type Expected={id:string;checksum:string};
export async function sha256Text(text:string):Promise<string>{
 if(!globalThis.crypto?.subtle)throw Error('La verificación de integridad necesita un navegador seguro.');
 const hash=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function verifyBackupExport(value:unknown,expected:Expected,digest=sha256Text):Promise<VerifiedBackupExport>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Respuesta de respaldo inválida.');
 const r=value as Record<string,unknown>;
 if(r.format!=='farmi-verified-export-v1'||r.id!==expected.id||r.checksum!==expected.checksum||typeof r.checksum!=='string'||!/^[a-f0-9]{64}$/.test(r.checksum)||typeof r.payloadText!=='string'||!r.payloadText||(r.payloadFormat!=='farmi-logical-backup-v1'&&r.payloadFormat!=='farmi-logical-backup-v2'))throw Error('No se confirmó la identidad del respaldo.');
 if(await digest(r.payloadText)!==r.checksum)throw Error('El checksum de la copia no coincide. No se descargó.');
 return {format:r.format,id:expected.id,checksum:r.checksum,payloadText:r.payloadText,payloadFormat:r.payloadFormat};
}
export async function readVerifiedBackup(expected:Expected,userId:string):Promise<VerifiedBackupExport>{
 if(!verifiedBackupExportEnabled()||!userId)throw Error('Descarga verificable no habilitada.');
 const client=requireSupabase();
 const verifySession=async()=>{const {data,error}=await client.auth.getSession();if(error||data.session?.user.id!==userId)throw Error('La sesión cambió. Vuelve a abrir Copias de seguridad.');};
 await verifySession();
 const {data,error}=await client.rpc('farmi_download_backup_verified',{p_id:expected.id});
 await verifySession();
 if(error)throw Error('No se pudo confirmar la descarga verificable. Revisa permisos y versión de Testing.');
 const result=await verifyBackupExport(data,expected);
 await verifySession();
 return result;
}

export const currentBackupExportEnabled=()=>import.meta.env.VITE_FARMI_CURRENT_BACKUP_EXPORT==='true';
export type CurrentBackupExport=VerifiedBackupExport&{createdAt:string;invoiceCount:number};
export async function verifyCurrentBackup(value:unknown,digest=sha256Text):Promise<CurrentBackupExport>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Respuesta de respaldo actual inválida.');
 const r=value as Record<string,unknown>;
 if(typeof r.id!=='string'||!/^[a-f0-9-]{36}$/.test(r.id)||typeof r.checksum!=='string'||typeof r.createdAt!=='string'||!Number.isFinite(Date.parse(r.createdAt))||typeof r.invoiceCount!=='number'||!Number.isSafeInteger(r.invoiceCount)||r.invoiceCount<0||(r.payloadFormat!=='farmi-logical-backup-v1'&&r.payloadFormat!=='farmi-logical-backup-v2'))throw Error('No se confirmó el respaldo actual.');
 const result=await verifyBackupExport(r,{id:r.id,checksum:r.checksum},digest);
 return {...result,createdAt:r.createdAt,invoiceCount:r.invoiceCount};
}
export async function readCurrentBackup(userId:string):Promise<CurrentBackupExport>{
 if(!currentBackupExportEnabled()||!userId)throw Error('Exportación actual no habilitada.');
 const client=requireSupabase();
 const verifySession=async()=>{const {data,error}=await client.auth.getSession();if(error||data.session?.user.id!==userId)throw Error('La sesión cambió.');};
 await verifySession();
 const {data,error}=await client.rpc('farmi_export_current_backup_verified');
 await verifySession();
 if(error)throw Error('No se pudo exportar la copia actual. Verifica permisos, espera cinco minutos entre exportaciones y comprueba la versión de Testing.');
 const result=await verifyCurrentBackup(data);
 await verifySession();
 return result;
}
