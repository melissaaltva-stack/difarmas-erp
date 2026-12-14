// Local logical backup packages. No credentials, uploads, deletion of completed copies or restore.
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,lstatSync,realpathSync,readFileSync,writeFileSync,openSync,readSync,closeSync,readdirSync,renameSync,rmSync,rmdirSync,chmodSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {DATABASE,normalizedPath} from './native-lib.mjs';
const PACKAGE=/^farmi-(\d{4}-\d{2}-\d{2})-\d{6}Z-[a-f0-9]{32}$/;
function directory(p){
 const s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p)))throw Error('Directorio de respaldo redirigido o inválido.');
 return p;
}
function regular(p){
 const s=lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p)))throw Error('Archivo de respaldo redirigido o inválido.');
 return s;
}
export function localBackupRoot(home){
 directory(home);const p=join(home,'backups');
 if(!existsSync(p))try{mkdirSync(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 return directory(p);
}
export function hondurasBackupDay(date=new Date()){
 if(!Number.isFinite(date.getTime()))throw Error('Fecha inválida.');
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
}
export function archiveDigest(file){
 regular(file);const fd=openSync(file,'r'),h=createHash('sha256'),buf=Buffer.alloc(1024*1024);let size=0;
 try{let n;while((n=readSync(fd,buf,0,buf.length,null))>0){h.update(buf.subarray(0,n));size+=n;}}finally{closeSync(fd);}
 if(size===0)throw Error('Archivo de respaldo vacío.');
 return {bytes:size,sha256:h.digest('hex')};
}
function verifyToc(toc){
 if(typeof toc!=='string'||!/^;\s*Archive created at/m.test(toc)||!/^\d+;.* TABLE DATA public erp_state /m.test(toc)||!/^\d+;.* TABLE DATA private farmi_shared_inventory /m.test(toc)||!/^\d+;.* TABLE DATA farmi_native installation /m.test(toc))throw Error('Contenido esperado no localizado en el archivo PostgreSQL.');
}
function checkPlan(plan){if(typeof plan!=='string'||!/^[a-f0-9]{64}$/.test(plan))throw Error('Manifiesto de instalación inválido.');}
export function verifyBackup(root,name,listArchive){
 directory(root);
 if(typeof name!=='string'||!PACKAGE.test(name))throw Error('Identificador de respaldo inválido.');
 const dir=directory(join(root,name)),manifestPath=join(dir,'manifest.json'),archive=join(dir,'database.dump');
 if(regular(manifestPath).size>16384)throw Error('Manifiesto de respaldo inválido.');
 const m=JSON.parse(readFileSync(manifestPath,'utf8'));
 if(m.kind!=='FARMI_NATIVE_LOGICAL_BACKUP'||m.version!==1||m.database!==DATABASE||m.postgresMajor!==17||m.id!==name||m.archive!=='database.dump'||m.scope!=='database-only'||m.encrypted!==false||m.restoreVerified!==false||typeof m.createdAt!=='string'||!Number.isFinite(Date.parse(m.createdAt))||m.localDay!==hondurasBackupDay(new Date(m.createdAt))||m.localDay!==PACKAGE.exec(name)[1])throw Error('Manifiesto de respaldo no reconocido.');
 checkPlan(m.plan);
 const actual=archiveDigest(archive);
 if(actual.bytes!==m.bytes||actual.sha256!==m.sha256)throw Error('El archivo no coincide con su SHA-256 o tamaño.');
 verifyToc(listArchive(archive));return m;
}
export function backupNames(root){directory(root);return readdirSync(root).filter(n=>PACKAGE.test(n)).sort().reverse();}
export function createLocalBackup({root,plan,dumpArchive,listArchive,now=new Date(),daily=false}){
 directory(root);checkPlan(plan);const day=hondurasBackupDay(now);
 // Serialize manual and daily backup commands. A stale lock is deliberately fail-closed.
 const lock=join(root,'.backup-lock');
 try{mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('Otro respaldo está en curso o dejó un bloqueo. Revisa antes de reintentar.');throw e;}
 let temp=null;
 try{
  if(daily){
   for(const name of backupNames(root).filter(n=>n.startsWith('farmi-'+day+'-'))){
    const m=verifyBackup(root,name,listArchive);if(m.plan===plan)return {created:false,manifest:m};
   }
  }
  const time=now.toISOString().slice(11,19).replaceAll(':','');
  const id='farmi-'+day+'-'+time+'Z-'+randomUUID().replaceAll('-','');
  const target=join(root,id);if(existsSync(target))throw Error('El respaldo ya existe.');
  temp=join(root,'.partial-'+randomUUID());mkdirSync(temp,{mode:0o700});
  const archive=join(temp,'database.dump');dumpArchive(archive);
  regular(archive);if(process.platform!=='win32')chmodSync(archive,0o600);
  const digest=archiveDigest(archive);verifyToc(listArchive(archive));
  const manifest={kind:'FARMI_NATIVE_LOGICAL_BACKUP',version:1,id,database:DATABASE,postgresMajor:17,plan,createdAt:now.toISOString(),localDay:day,scope:'database-only',encrypted:false,restoreVerified:false,archive:'database.dump',...digest};
  writeFileSync(join(temp,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
  if(existsSync(target))throw Error('El respaldo ya existe.');
  renameSync(temp,target);temp=null;
  return {created:true,manifest};
 }finally{
  if(temp!==null)try{rmSync(temp,{recursive:true,force:true});}catch{}
  // Only release the empty lock we created; never remove a completed backup.
  try{rmdirSync(lock);}catch{}
 }
}
