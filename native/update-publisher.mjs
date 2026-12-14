// Offline publisher for Farmi Native pilot UI packages; no distribution or installation.
import {createHash,createPublicKey,createPrivateKey,sign} from 'node:crypto';
import {existsSync,lstatSync,realpathSync,readFileSync,writeFileSync,mkdtempSync,mkdirSync,renameSync,rmSync,readdirSync} from 'node:fs';
import {join,resolve,dirname,relative,isAbsolute,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import {normalizedPath,readSchema} from './native-lib.mjs';
import {UPDATE_FILES,keyFingerprint,uiIdentity,verifyUpdatePackage} from './update-lib.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex'),hex=/^[a-f0-9]{64}$/;
function safeDir(p){
 if(typeof p!=='string'||!isAbsolute(p))throw Error('Ruta absoluta requerida.');
 const s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p)))throw Error('Directorio inválido o redirigido.');
 return resolve(p);
}
function safeFile(p,max){
 if(typeof p!=='string'||!isAbsolute(p))throw Error('Ruta absoluta requerida.');
 const s=lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p))||s.size<1||s.size>max)throw Error('Archivo inválido o redirigido.');
 const bytes=readFileSync(p);if(bytes.length!==s.size||bytes.length>max)throw Error('Archivo cambió durante lectura.');return bytes;
}
function inside(base,p){
 const rel=relative(normalizedPath(base),normalizedPath(p));
 return rel===''||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep));
}
function uiBytes(p){
 p=safeDir(p);
 if(readdirSync(p).sort().join('\n')!==[...UPDATE_FILES].sort().join('\n'))throw Error('La interfaz debe contener exactamente los tres archivos permitidos.');
 return new Map(UPDATE_FILES.map(f=>[f,safeFile(join(p,f),8*1024*1024)]));
}
export function readPublisherKey({file,repository,outputParent}){
 safeDir(repository);safeDir(outputParent);
 if(!isAbsolute(file)||inside(repository,file)||inside(outputParent,file))throw Error('La clave privada debe permanecer fuera del repositorio y del destino de distribución.');
 const raw=safeFile(file,16384);
 try{
  const key=createPrivateKey(raw);
  if(key.asymmetricKeyType!=='ed25519')throw Error('Clave Ed25519 requerida.');
  return key;
 }catch{throw Error('Clave privada Ed25519 PEM no reconocida; utiliza un archivo de firma protegido.');}
 finally{raw.fill(0);}
}
export function buildUpdatePackage({baseUi,candidateUi,outputParent,privateKey,expectedFingerprint,plan,fromRelease,release,version}){
 baseUi=safeDir(baseUi);candidateUi=safeDir(candidateUi);outputParent=safeDir(outputParent);
 if(inside(baseUi,outputParent)||inside(candidateUi,outputParent)||inside(outputParent,baseUi)||inside(outputParent,candidateUi))throw Error('Destino debe ser independiente de ambas interfaces.');
 if(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')throw Error('Clave de firma Ed25519 requerida.');
 const pub=createPublicKey(privateKey),fp=keyFingerprint(pub.export({format:'pem',type:'spki'}));
 if(!hex.test(expectedFingerprint)||fp!==expectedFingerprint)throw Error('La clave de firma no coincide con la huella autorizada.');
 if(!hex.test(plan)||!Number.isSafeInteger(fromRelease)||fromRelease<1||!Number.isSafeInteger(release)||release<=fromRelease||typeof version!=='string'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-pilot)?$/.test(version))throw Error('Versión o plan no admitido.');
 const base=uiBytes(baseUi),candidate=uiBytes(candidateUi),baseUiSha256=uiIdentity(baseUi);
 const computedBase=hash(Buffer.from(UPDATE_FILES.map(f=>f+'\0'+hash(base.get(f))+'\n').join('')));
 if(computedBase!==baseUiSha256)throw Error('Interfaz base cambió.');
 if(UPDATE_FILES.every(f=>base.get(f).equals(candidate.get(f))))throw Error('No hay cambios de interfaz.');
 // Syntax check only. Never run the candidate JavaScript.
 const check=spawnSync(process.execPath,['--check','-'],{input:candidate.get('ui.js'),stdio:['pipe','ignore','ignore'],timeout:30000,windowsHide:true,env:{...process.env,NODE_OPTIONS:''}});
 if(check.error||check.status!==0)throw Error('Sintaxis JavaScript inválida.');
 const target=join(outputParent,'farmi-native-release-'+release);
 if(existsSync(target))throw Error('Paquete de esa versión ya existe.');
 const temp=mkdtempSync(join(outputParent,'.farmi-publish-'));
 try{
  const payload=join(temp,'payload');mkdirSync(payload,{mode:0o700});
  const files=UPDATE_FILES.map(path=>{const bytes=candidate.get(path);writeFileSync(join(payload,path),bytes,{flag:'wx',mode:0o600});return {path,bytes:bytes.length,sha256:hash(bytes)};});
  const manifest={kind:'FARMI_NATIVE_UPDATE',format:1,channel:'pilot',platform:'win32',scope:'ui-only',fromRelease,release,version,plan,baseUiSha256,files};
  const raw=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
  writeFileSync(join(temp,'manifest.json'),raw,{flag:'wx',mode:0o600});
  writeFileSync(join(temp,'manifest.sig'),sign(null,raw,privateKey),{flag:'wx',mode:0o600});
  const checked=verifyUpdatePackage({packageDir:temp,key:pub,current:fromRelease,plan,baseUiSha256});
  if(checked.manifest.release!==release||UPDATE_FILES.some(f=>!checked.contents.get(f).equals(candidate.get(f))))throw Error('Paquete generado no coincide.');
  if(existsSync(target))throw Error('Paquete de esa versión ya existe.');
  renameSync(temp,target);
  return {directory:target,release,version,manifestSha256:checked.manifestSha256,keyFingerprint:fp,baseUiSha256,published:false};
 }finally{if(existsSync(temp))rmSync(temp,{recursive:true,force:true});}
}
// Resolve and compare both source plans before signing. No database connection.
export function publisherSourcePlan(baseRepo,candidateRepo){
 const base=readSchema(safeDir(baseRepo)),candidate=readSchema(safeDir(candidateRepo));
 if(base.hash!==candidate.hash)throw Error('El esquema cambió; no se puede distribuir como actualización de interfaz.');
 return base.hash;
}
