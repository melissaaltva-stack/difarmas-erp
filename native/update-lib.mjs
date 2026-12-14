// N03.12a: offline signed UI update verification and staging only.
// No code execution, file replacement, SQL migrations, networking or auto-installation.
import {createPublicKey,verify,createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,realpathSync,readFileSync,writeFileSync,mkdirSync,readdirSync,renameSync,rmSync,rmdirSync,openSync,closeSync,fsyncSync} from 'node:fs';
import {join,resolve,isAbsolute} from 'node:path';
import {normalizedPath} from './native-lib.mjs';
export const UPDATE_FILES=Object.freeze(['index.html','ui.css','ui.js']);
export const INSTALLED_RELEASE=1;
const hex=/^[a-f0-9]{64}$/;
const digest=b=>createHash('sha256').update(b).digest('hex');
function dir(p){
 if(!isAbsolute(p))throw Error('Ruta absoluta requerida.');
 const s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p)))throw Error('Directorio redirigido o inválido.');
 return p;
}
function readSafe(p,max){
 const s=lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p))||s.size<1||s.size>max)throw Error('Archivo de actualización inválido.');
 const bytes=readFileSync(p);if(bytes.length!==s.size||bytes.length>max)throw Error('Archivo cambió durante lectura.');return bytes;
}
function exactKeys(o,names){return !!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...names].sort().join(',');}
function exactNames(p,names){
 if(readdirSync(dir(p)).sort().join('\n')!==[...names].sort().join('\n'))throw Error('Contenido inesperado en paquete.');
}
function publicKey(bytes){
 let key;try{key=createPublicKey(bytes);}catch{throw Error('Clave pública no reconocida.');}
 if(key.asymmetricKeyType!=='ed25519')throw Error('Clave de firma Ed25519 requerida.');
 return key;
}
export function keyFingerprint(bytes){return digest(publicKey(bytes).export({format:'der',type:'spki'}));}
export function pinUpdateKey(home,source,expected){
 dir(home);
 if(!isAbsolute(source)||!hex.test(expected))throw Error('Ruta de clave y huella SHA-256 confiable requeridas.');
 const key=publicKey(readSafe(source,8192)),fp=digest(key.export({format:'der',type:'spki'}));
 if(fp!==expected)throw Error('Huella de clave pública no coincide.');
 writeFileSync(join(home,'update-trusted-public.pem'),key.export({format:'pem',type:'spki'}),{mode:0o600,flag:'wx'});
 return fp;
}
export function readTrustedUpdateKey(home){dir(home);return publicKey(readSafe(join(home,'update-trusted-public.pem'),8192));}
function contentIdentity(contents){
 const h=createHash('sha256');for(const path of UPDATE_FILES)h.update(path+'\0'+digest(contents.get(path))+'\n');return h.digest('hex');
}
function readUi(uiDir){dir(uiDir);return new Map(UPDATE_FILES.map(path=>[path,readSafe(join(uiDir,path),8*1024*1024)]));}
export function uiIdentity(uiDir){return contentIdentity(readUi(uiDir));}
export function verifyUpdatePackage({packageDir,key,current=INSTALLED_RELEASE,plan,baseUiSha256,staged=false}){
 exactNames(packageDir,['manifest.json','manifest.sig','payload',...(staged?['stage.json']:[])]);
 const raw=readSafe(join(packageDir,'manifest.json'),32768),sig=readSafe(join(packageDir,'manifest.sig'),64);
 if(sig.length!==64||key?.asymmetricKeyType!=='ed25519'||!verify(null,raw,key,sig))throw Error('Firma de actualización inválida.');
 const m=JSON.parse(raw.toString('utf8'));
 if(!exactKeys(m,['kind','format','channel','platform','scope','fromRelease','release','version','plan','baseUiSha256','files'])||m.kind!=='FARMI_NATIVE_UPDATE'||m.format!==1||m.channel!=='pilot'||m.platform!=='win32'||m.scope!=='ui-only'||!Number.isSafeInteger(current)||current<1||m.fromRelease!==current||!Number.isSafeInteger(m.release)||m.release<=current||typeof m.version!=='string'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-pilot)?$/.test(m.version)||!hex.test(plan)||m.plan!==plan||!hex.test(baseUiSha256)||m.baseUiSha256!==baseUiSha256||!Array.isArray(m.files)||m.files.length!==UPDATE_FILES.length)throw Error('Versión, canal o compatibilidad de actualización inválidos.');
 const payload=join(packageDir,'payload');exactNames(payload,UPDATE_FILES);
 const contents=new Map();
 for(const f of m.files){
  if(!exactKeys(f,['path','bytes','sha256'])||!UPDATE_FILES.includes(f.path)||contents.has(f.path)||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>8*1024*1024||typeof f.sha256!=='string'||!hex.test(f.sha256))throw Error('Archivo no permitido en actualización.');
  const bytes=readSafe(join(payload,f.path),8*1024*1024);
  if(bytes.length!==f.bytes||digest(bytes)!==f.sha256)throw Error('Contenido firmado no coincide.');
  contents.set(f.path,bytes);
 }
 if(UPDATE_FILES.some(f=>!contents.has(f)))throw Error('Paquete incompleto.');
 return {manifest:m,manifestSha256:digest(raw),raw,sig,contents};
}
export function stageUpdate({home,verified,backup,confirmBackup}){
 dir(home);
 if(!verified||!hex.test(verified.manifestSha256)||typeof confirmBackup!=='function'||!backup||typeof backup.id!=='string'||!/^farmi-\d{4}-\d{2}-\d{2}-\d{6}Z-[a-f0-9]{32}$/.test(backup.id)||!hex.test(backup.sha256)||backup.plan!==verified.manifest.plan)throw Error('Respaldo previo no confirmado.');
 confirmBackup(backup);
 const updates=join(home,'updates');if(!existsSync(updates))try{mkdirSync(updates,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 dir(updates);
 const lock=join(updates,'.stage-lock');try{mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('Preparación anterior o concurrente; revisa el bloqueo.');throw e;}
 let temp=null;
 try{
  const target=join(updates,'release-'+verified.manifest.release);
  if(existsSync(target))throw Error('Versión ya preparada; no se sobrescribe.');
  temp=join(updates,'.partial-'+randomUUID());mkdirSync(temp,{mode:0o700});const payload=join(temp,'payload');mkdirSync(payload,{mode:0o700});
  writeFileSync(join(temp,'manifest.json'),verified.raw,{mode:0o600,flag:'wx'});
  writeFileSync(join(temp,'manifest.sig'),verified.sig,{mode:0o600,flag:'wx'});
  for(const name of UPDATE_FILES)writeFileSync(join(payload,name),verified.contents.get(name),{mode:0o600,flag:'wx'});
  const receipt={kind:'FARMI_NATIVE_UPDATE_STAGED',format:1,release:verified.manifest.release,manifestSha256:verified.manifestSha256,backupId:backup.id,backupSha256:backup.sha256,stagedAt:new Date().toISOString(),installed:false,databaseModified:false};
  writeFileSync(join(temp,'stage.json'),JSON.stringify(receipt,null,2)+'\n',{mode:0o600,flag:'wx'});
  if(existsSync(target))throw Error('Versión ya preparada.');
  renameSync(temp,target);temp=null;return receipt;
 }finally{if(temp!==null)rmSync(temp,{recursive:true,force:true});try{rmdirSync(lock);}catch{}}
}


// Active selection is a single atomically replaced file. Payloads and baseline
// remain untouched. Running servers serve the already verified in-memory snapshot.
function updateRoot(home){
 dir(home);const p=join(home,'updates');
 if(!existsSync(p))try{mkdirSync(p,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 return dir(p);
}
function descriptorValid(d){
 return exactKeys(d,['release','fromRelease','baseUiSha256','uiSha256','manifestSha256'])&&Number.isSafeInteger(d.release)&&d.release>=INSTALLED_RELEASE&&Number.isSafeInteger(d.fromRelease)&&hex.test(d.uiSha256)&&(d.release===INSTALLED_RELEASE?d.fromRelease===0&&d.baseUiSha256===null&&d.manifestSha256===null:d.fromRelease>=INSTALLED_RELEASE&&d.fromRelease<d.release&&hex.test(d.baseUiSha256)&&hex.test(d.manifestSha256));
}
function readActivation({home,uiDir,plan}){
 if(!hex.test(plan))throw Error('Plan inválido.');
 const base=readUi(uiDir),baseline=contentIdentity(base),updates=join(home,'updates');
 dir(home);if(existsSync(updates))dir(updates);
 const path=join(updates,'active.json');
 if(!existsSync(path))return {base,state:{kind:'FARMI_NATIVE_UI_ACTIVATION',format:1,plan,baseline,highWater:INSTALLED_RELEASE,active:{release:INSTALLED_RELEASE,fromRelease:0,baseUiSha256:null,uiSha256:baseline,manifestSha256:null},previous:null}};
 const state=JSON.parse(readSafe(path,32768).toString('utf8'));
 if(!exactKeys(state,['kind','format','plan','baseline','highWater','active','previous'])||state.kind!=='FARMI_NATIVE_UI_ACTIVATION'||state.format!==1||state.plan!==plan||state.baseline!==baseline||!descriptorValid(state.active)||!Number.isSafeInteger(state.highWater)||state.highWater<state.active.release||(state.active.release===INSTALLED_RELEASE&&state.active.uiSha256!==baseline)||(state.previous!==null&&(!descriptorValid(state.previous)||state.previous.release>=state.active.release||state.active.fromRelease!==state.previous.release||state.active.baseUiSha256!==state.previous.uiSha256||(state.previous.release===INSTALLED_RELEASE&&state.previous.uiSha256!==baseline))))throw Error('Registro de activación incompatible; no se inicia la interfaz.');
 return {base,state};
}
function loadRelease({home,plan,key,descriptor,base}){
 if(descriptor.release===INSTALLED_RELEASE){if(contentIdentity(base)!==descriptor.uiSha256)throw Error('Interfaz base alterada.');return base;}
 const v=verifyUpdatePackage({packageDir:join(home,'updates','release-'+descriptor.release),key:key||readTrustedUpdateKey(home),current:descriptor.fromRelease,plan,baseUiSha256:descriptor.baseUiSha256,staged:true});
 if(v.manifest.release!==descriptor.release||v.manifestSha256!==descriptor.manifestSha256||contentIdentity(v.contents)!==descriptor.uiSha256)throw Error('Versión activa alterada.');
 return v.contents;
}
export function activeUi(options){
 const {base,state}=readActivation(options);
 return {state,contents:loadRelease({...options,descriptor:state.active,base})};
}
function underActivationLock(home,fn){
 const updates=updateRoot(home),lock=join(updates,'.activation-lock');
 try{mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('Activación concurrente o interrumpida; revisa el bloqueo.');throw e;}
 try{return fn(updates);}finally{try{rmdirSync(lock);}catch{}}
}
function publishActivation(updates,state){
 const temp=join(updates,'.active-'+randomUUID()+'.tmp'),target=join(updates,'active.json');
 let fd;
 try{
  fd=openSync(temp,'wx',0o600);writeFileSync(fd,JSON.stringify(state,null,2)+'\n');fsyncSync(fd);closeSync(fd);fd=undefined;
  renameSync(temp,target);
 }finally{if(fd!==undefined)closeSync(fd);if(existsSync(temp))rmSync(temp,{force:true});}
 return state;
}
export function activateUpdate({home,uiDir,plan,release,confirmBackup,preflight}){
 if(!Number.isSafeInteger(release)||release<=INSTALLED_RELEASE||typeof confirmBackup!=='function'||typeof preflight!=='function')throw Error('Activación inválida.');
 return underActivationLock(home,updates=>{
  const {state}=activeUi({home,uiDir,plan});
  if(release<=state.highWater)throw Error('Versión ya utilizada o anterior; actualización bloqueada.');
  const packageDir=join(updates,'release-'+release),v=verifyUpdatePackage({packageDir,key:readTrustedUpdateKey(home),current:state.active.release,plan,baseUiSha256:state.active.uiSha256,staged:true});
  if(v.manifest.release!==release)throw Error('Versión preparada no coincide.');
  const receipt=JSON.parse(readSafe(join(packageDir,'stage.json'),32768).toString('utf8'));
  if(!exactKeys(receipt,['kind','format','release','manifestSha256','backupId','backupSha256','stagedAt','installed','databaseModified'])||receipt.kind!=='FARMI_NATIVE_UPDATE_STAGED'||receipt.format!==1||receipt.release!==release||receipt.manifestSha256!==v.manifestSha256||receipt.installed!==false||receipt.databaseModified!==false||typeof receipt.backupId!=='string'||!/^farmi-\d{4}-\d{2}-\d{2}-\d{6}Z-[a-f0-9]{32}$/.test(receipt.backupId)||!hex.test(receipt.backupSha256))throw Error('Registro de preparación inválido.');
  confirmBackup(receipt);preflight(v.contents);
  const next={...state,highWater:release,previous:state.active,active:{release,fromRelease:state.active.release,baseUiSha256:state.active.uiSha256,uiSha256:contentIdentity(v.contents),manifestSha256:v.manifestSha256}};
  // Check disk again, including content, before committing selection.
  loadRelease({home,plan,descriptor:next.active});
  return publishActivation(updates,next);
 });
}
export function rollbackUpdate({home,uiDir,plan}){
 return underActivationLock(home,updates=>{
  const {state,base}=readActivation({home,uiDir,plan});
  if(!state.previous)throw Error('No hay versión anterior disponible.');
  // The failed active payload need not be readable. The previous one must verify.
  loadRelease({home,plan,descriptor:state.previous,base});
  return publishActivation(updates,{...state,active:state.previous,previous:null});
 });
}


// Explicit recovery: valid activation record and verified previous release required.
export function recoverActiveUi(options){
 const first=readActivation(options);
 try{return {state:first.state,contents:loadRelease({...options,descriptor:first.state.active,base:first.base}),recovered:false};}
 catch(error){if(!first.state.previous)throw error;}
 return underActivationLock(options.home,updates=>{
  const {state,base}=readActivation(options);
  try{return {state,contents:loadRelease({...options,descriptor:state.active,base}),recovered:false};}
  catch(error){if(!state.previous)throw error;}
  const contents=loadRelease({...options,descriptor:state.previous,base});
  const next=publishActivation(updates,{...state,active:state.previous,previous:null});
  return {state:next,contents,recovered:true,failedRelease:state.active.release};
 });
}
