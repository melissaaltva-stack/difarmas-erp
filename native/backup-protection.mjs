// Portable encrypted backup export/import. No network, no automatic deletion.
import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,realpathSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,openSync,closeSync,readSync,writeSync,fstatSync,fsyncSync,renameSync,rmSync} from 'node:fs';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {normalizedPath,DATABASE} from './native-lib.mjs';
import {backupNames,verifyBackup,hondurasBackupDay} from './backup-lib.mjs';
const MAGIC=Buffer.from('FARMIENC1'), ID=/^farmi-\d{4}-\d{2}-\d{2}-\d{6}Z-[a-f0-9]{32}$/;
function safeDir(p){
 if(!isAbsolute(p)||!lstatSync(p).isDirectory()||lstatSync(p).isSymbolicLink()||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p)))throw Error('Directorio no reconocido o redirigido.');
 return resolve(p);
}
function safeFile(p){
 if(!isAbsolute(p))throw Error('Se requiere ruta absoluta.');
 const s=lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p)))throw Error('Archivo no reconocido o redirigido.');
 return s;
}
export function outsideTree(base,path){
 const rel=relative(normalizedPath(base),normalizedPath(path));return rel!==''&&(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel));
}
export function newRecoveryKey(file){
 if(!isAbsolute(file))throw Error('Ruta de clave absoluta requerida.');
 safeDir(resolve(file,'..'));
 writeFileSync(file,randomBytes(32),{flag:'wx',mode:0o600});
}
export function readRecoveryKey(file){
 if(safeFile(file).size!==32)throw Error('Clave de recuperación inválida.');
 const key=readFileSync(file);if(key.length!==32)throw Error('Clave de recuperación inválida.');return key;
}
function writeAll(fd,b){let offset=0;while(offset<b.length){const n=writeSync(fd,b,offset,b.length-offset);if(n<=0)throw Error('Escritura incompleta.');offset+=n;}}
function exact(fd,n){const b=Buffer.alloc(n);let i=0;while(i<n){const k=readSync(fd,b,i,n-i,null);if(!k)throw Error('Archivo cifrado incompleto.');i+=k;}return b;}
function keyCheck(key){if(!Buffer.isBuffer(key)||key.length!==32)throw Error('Clave inválida.');}
function manifestCheck(m){
 if(!m||m.kind!=='FARMI_NATIVE_LOGICAL_BACKUP'||m.version!==1||!ID.test(m.id)||m.database!==DATABASE||m.postgresMajor!==17||m.archive!=='database.dump'||m.scope!=='database-only'||m.encrypted!==false||m.restoreVerified!==false||!Number.isSafeInteger(m.bytes)||m.bytes<=0||typeof m.sha256!=='string'||!/^[a-f0-9]{64}$/.test(m.sha256)||typeof m.plan!=='string'||!/^[a-f0-9]{64}$/.test(m.plan)||!Number.isFinite(Date.parse(m.createdAt))||m.localDay!==hondurasBackupDay(new Date(m.createdAt))||!m.id.startsWith('farmi-'+m.localDay+'-'))throw Error('Manifiesto cifrado inválido.');
 return m;
}
function encryptArchive(input,out,key,m){
 keyCheck(key);manifestCheck(m);safeFile(input);
 const meta=Buffer.from(JSON.stringify(m),'utf8');if(meta.length>16384)throw Error('Manifiesto demasiado grande.');
 const nonce=randomBytes(12),length=Buffer.alloc(4);length.writeUInt32BE(meta.length);
 const aad=Buffer.concat([MAGIC,nonce,length,meta]),cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(aad);
 const hash=createHash('sha256'),buf=Buffer.alloc(1024*1024);let src=null,dst=null,bytes=0;
 try{
  src=openSync(input,'r');dst=openSync(out,'wx',0o600);writeAll(dst,aad);
  let n;while((n=readSync(src,buf,0,buf.length,null))>0){const part=buf.subarray(0,n);bytes+=n;hash.update(part);writeAll(dst,cipher.update(part));}
  if(bytes!==m.bytes||hash.digest('hex')!==m.sha256)throw Error('El respaldo cambió durante el cifrado.');
  writeAll(dst,cipher.final());writeAll(dst,cipher.getAuthTag());fsyncSync(dst);
 }finally{if(src!==null)closeSync(src);if(dst!==null)closeSync(dst);}
}
export function decryptArchive(file,key,out=null){
 keyCheck(key);safeFile(file);let src=null,dst=null,completed=false,createdOutput=false;
 try{
  src=openSync(file,'r');const size=fstatSync(src).size;
  const prefix=exact(src,MAGIC.length+12+4);
  if(!prefix.subarray(0,MAGIC.length).equals(MAGIC))throw Error('Formato cifrado no reconocido.');
  const nonce=prefix.subarray(MAGIC.length,MAGIC.length+12),length=prefix.readUInt32BE(MAGIC.length+12);
  if(length<1||length>16384)throw Error('Cabecera cifrada inválida.');
  const meta=exact(src,length),m=manifestCheck(JSON.parse(meta.toString('utf8')));
  if(size!==prefix.length+length+m.bytes+16)throw Error('Tamaño cifrado inválido.');
  const decipher=createDecipheriv('aes-256-gcm',key,nonce);decipher.setAAD(Buffer.concat([prefix,meta]));
  if(out!==null){dst=openSync(out,'wx',0o600);createdOutput=true;}
  const hash=createHash('sha256');let left=m.bytes,bytes=0;
  const consume=b=>{bytes+=b.length;hash.update(b);if(dst!==null)writeAll(dst,b);};
  while(left>0){const n=Math.min(left,1024*1024);consume(decipher.update(exact(src,n)));left-=n;}
  decipher.setAuthTag(exact(src,16));
  try{consume(decipher.final());}catch{throw Error('Clave incorrecta o archivo cifrado alterado.');}
  if(bytes!==m.bytes||hash.digest('hex')!==m.sha256)throw Error('Huella del respaldo recuperado no coincide.');
  if(dst!==null)fsyncSync(dst);completed=true;return m;
 }finally{if(src!==null)closeSync(src);if(dst!==null)closeSync(dst);if(createdOutput&&!completed)rmSync(out,{force:true});}
}
export function exportEncrypted({root,name,destination,key,listArchive}){
 safeDir(root);safeDir(destination);
 if(!outsideTree(root,destination)||!outsideTree(destination,root))throw Error('El destino debe ser independiente del directorio de respaldos.');
 const m=verifyBackup(root,name,listArchive),target=join(destination,m.id+'.encrypted');
 if(existsSync(target))throw Error('La copia externa ya existe; no se sobrescribe.');
 const temp=mkdtempSync(join(destination,'.farmi-export-'));
 try{
  const output=join(temp,'database.farmi');encryptArchive(join(root,m.id,m.archive),output,key,m);
  const verified=decryptArchive(output,key);if(verified.sha256!==m.sha256||verified.id!==m.id)throw Error('Exportación no confirmada.');
  if(existsSync(target))throw Error('La copia externa ya existe; no se sobrescribe.');
  renameSync(temp,target);return {id:m.id,bytes:m.bytes,sha256:m.sha256};
 }finally{if(existsSync(temp))rmSync(temp,{recursive:true,force:true});}
}
export function importEncrypted({root,file,key,listArchive}){
 safeDir(root);const staging=mkdtempSync(join(root,'.farmi-import-'));
 try{
  const archive=join(staging,'database.dump'),m=decryptArchive(file,key,archive);
  const target=join(root,m.id);if(existsSync(target))throw Error('El respaldo local ya existe; no se sobrescribe.');
  const pkg=join(staging,m.id);mkdirSync(pkg,{mode:0o700});renameSync(archive,join(pkg,m.archive));
  writeFileSync(join(pkg,'manifest.json'),JSON.stringify(m,null,2)+'\n',{flag:'wx',mode:0o600});
  verifyBackup(staging,m.id,listArchive);
  if(existsSync(target))throw Error('El respaldo local ya existe; no se sobrescribe.');
  renameSync(pkg,target);return m;
 }finally{rmSync(staging,{recursive:true,force:true});}
}
export function retentionReport({root,days=30,now=new Date(),listArchive}){
 if(!Number.isInteger(days)||days<7||days>3650)throw Error('Conservación entre 7 y 3650 días.');
 const today=Date.parse(hondurasBackupDay(now)+'T00:00:00Z');
 const entries=backupNames(root).map(name=>{try{
  const m=verifyBackup(root,name,listArchive),age=Math.floor((today-Date.parse(m.localDay+'T00:00:00Z'))/86400000);
  return {id:name,ageDays:age,bytes:m.bytes,status:age>=days?'review-retention':'keep'};
 }catch{return {id:name,status:'review-invalid'};}});
 // Never recommend deleting the newest verified copy. No deletion command exists.
 const newest=entries.filter(e=>e.status!=='review-invalid').sort((a,b)=>a.ageDays-b.ageDays)[0];
 if(newest)newest.status='keep-latest';
 return {days,entries,automaticDeletion:false};
}
