// Package layout and integrity. SHA-256 detects corruption, not publisher identity.
import {createHash} from 'node:crypto';
import {lstatSync,realpathSync,readFileSync,readdirSync,writeFileSync,mkdirSync,copyFileSync,constants} from 'node:fs';
import {join,resolve,dirname,relative,isAbsolute,sep} from 'node:path';
import {normalizedPath,readSchema} from './native/native-lib.mjs';
export const MANIFEST='package-manifest.json';
const runtimeFiles=Object.freeze(["native/BACKUPS.md","native/DESKTOP.md","native/UPDATES.md","native/auth-core.mjs","native/auth-schema.sql","native/auth-service-schema.sql","native/auth-service.mjs","native/backup-lib.mjs","native/backup-protection.mjs","native/backup-schedule.ps1","native/bootstrap.sql","native/cash-closing.sql","native/cash-entries.sql","native/cash-shift.sql","native/catalog-write.sql","native/debt-accounts.sql","native/debt-trial-cash-link.sql","native/debt-trial-cash.sql","native/debt-trial-history.sql","native/debt-trial.sql","native/directory.sql","native/finance-overview.sql","native/fiscal-audit.sql","native/fiscal-draft.sql","native/fiscal-store.sql","native/inventory-search.sql","native/launcher.mjs","native/lot-adjustment.sql","native/lot-opening.sql","native/native-lib.mjs","native/pos-preview.sql","native/pos-trial.sql","native/purchase-history.sql","native/purchase-initial.sql","native/purchase-multi.sql","native/purchase-offer-convert.sql","native/purchase-offer-edit.sql","native/purchase-offer-history.sql","native/purchase-offers.sql","native/purchase-order-initial.sql","native/purchase-order-partial.sql","native/purchase-order-receipt.sql","native/purchase-orders.sql","native/purchase-priced.sql","native/purchase-receipt.sql","native/purchase-request-link.sql","native/purchase-request-manual.sql","native/purchase-requests.sql","native/purchase-suggestions.sql","native/restore-lib.mjs","native/sales-history.sql","native/standard-trial.sql","native/supplier-comparison.sql","native/trial-rounding.sql","native/ui-schema.sql","native/ui/index.html","native/ui/ui.css","native/ui/ui.js","native/update-lib.mjs"]);
const setupFiles=Object.freeze(['package-lib.mjs','package-install.mjs','INSTALAR_FARMI.cmd','PREPARAR_BASE_NATIVA.cmd','CREAR_ADMIN_NATIVO.cmd','CREAR_ACCESO_DIRECTO.ps1','INSTALACION_NATIVE.md']);
export const binaryFiles=Object.freeze(['Farmi.exe','Farmi.dll','Farmi.deps.json','Farmi.runtimeconfig.json','runtime/node.exe','runtime/LICENSE']);
export function sourceFiles(root){
 readSchema(root);
 const plan=JSON.parse(safeFile(join(root,'local','migration-plan.json'),1024*1024).toString('utf8'));
 return [...new Set([...runtimeFiles,...plan.files,'local/migration-plan.json',...setupFiles])].sort();
}
function expectedFiles(root){return [...binaryFiles,...sourceFiles(root)].sort();}
const safePath=/^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/;
export function packageDir(p){
 if(!isAbsolute(p))throw Error('Ruta absoluta requerida.');
 const s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p)))throw Error('Directorio redirigido o inválido.');
 return resolve(p);
}
function safeFile(p,max=128*1024*1024){
 const s=lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||normalizedPath(realpathSync(p))!==normalizedPath(resolve(p))||s.size<1||s.size>max)throw Error('Archivo de paquete inválido.');
 const data=readFileSync(p);if(data.length!==s.size||data.length>max)throw Error('Archivo cambió durante lectura.');return data;
}
function validatePath(p){
 if(typeof p!=='string'||!safePath.test(p)||p.split('/').some(x=>x==='.'||x==='..'||x.endsWith('.')||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(x)))throw Error('Ruta de paquete inválida.');
 return p;
}
export function listPackage(root){
 root=packageDir(root);const out=[];
 const walk=(folder,prefix='')=>{
  for(const name of readdirSync(folder)){
   const rel=validatePath(prefix+name),abs=join(folder,name),st=lstatSync(abs);
   if(st.isSymbolicLink())throw Error('Redirección no admitida en paquete.');
   if(st.isDirectory()){packageDir(abs);walk(abs,rel+'/');}
   else if(st.isFile()){safeFile(abs);out.push(rel);}
   else throw Error('Elemento no admitido.');
  }
 };
 walk(root);const unique=new Set(out.map(s=>s.toLowerCase()));if(unique.size!==out.length)throw Error('Rutas duplicadas.');
 return out.sort();
}
const digest=data=>createHash('sha256').update(data).digest('hex');
export function describeFile(root,path){const data=safeFile(join(root,validatePath(path)));return {path,bytes:data.length,sha256:digest(data)};}
function verifyDesktopRuntime(root){
 const config=JSON.parse(safeFile(join(root,'Farmi.runtimeconfig.json'),1024*1024).toString('utf8')).runtimeOptions;
 const frameworks=config?.frameworks;
 if(config?.tfm!=='net10.0'||!Array.isArray(frameworks)||frameworks.length!==2||!['Microsoft.NETCore.App','Microsoft.WindowsDesktop.App'].every(name=>frameworks.some(f=>f.name===name&&/^10\.\d+\.\d+$/.test(f.version))))throw Error('El lanzador requiere .NET 10 Desktop.');
}
export function createPackageManifest(root){
 verifyDesktopRuntime(root);
 const plan=readSchema(root).hash;
 const actual=listPackage(root);
 if(JSON.stringify(actual)!==JSON.stringify(expectedFiles(root)))throw Error('El paquete contiene archivos no autorizados o faltantes.');
 const files=actual.map(path=>describeFile(root,path));
 const m={kind:'FARMI_NATIVE_WINDOWS_PILOT',format:1,version:'0.1.0-pilot',architecture:'win-x64',nodeMajor:22,postgresMajor:17,dotnetMajor:10,plan,files};
 writeFileSync(join(root,MANIFEST),JSON.stringify(m,null,2)+'\n',{flag:'wx',mode:0o600});return m;
}
export function verifyPackage(root){
 root=packageDir(root);const m=JSON.parse(safeFile(join(root,MANIFEST),1024*1024).toString('utf8'));
 if(m.kind!=='FARMI_NATIVE_WINDOWS_PILOT'||m.format!==1||m.version!=='0.1.0-pilot'||m.architecture!=='win-x64'||m.nodeMajor!==22||m.postgresMajor!==17||m.dotnetMajor!==10||!/^[a-f0-9]{64}$/.test(m.plan)||!Array.isArray(m.files)||m.files.length<10||m.files.length>500)throw Error('Manifiesto de paquete inválido.');
 if(Object.keys(m).sort().join(',')!=='architecture,dotnetMajor,files,format,kind,nodeMajor,plan,postgresMajor,version'||m.files.some(f=>!f||Object.keys(f).sort().join(',')!=='bytes,path,sha256'||!Number.isSafeInteger(f.bytes)||f.bytes<1||typeof f.sha256!=='string'||!/^[a-f0-9]{64}$/.test(f.sha256)))throw Error('Metadatos de paquete inválidos.');
 const paths=m.files.map(f=>validatePath(f.path));
 if(JSON.stringify([...paths].sort())!==JSON.stringify(expectedFiles(root)))throw Error('El paquete contiene archivos no autorizados o faltantes.');
 if(paths.includes(MANIFEST)||new Set(paths.map(s=>s.toLowerCase())).size!==paths.length||JSON.stringify([...paths,MANIFEST].sort())!==JSON.stringify(listPackage(root)))throw Error('Archivos inesperados o faltantes.');
 for(const required of ['Farmi.exe','Farmi.dll','Farmi.deps.json','Farmi.runtimeconfig.json','runtime/node.exe','runtime/LICENSE','native/launcher.mjs','native/native-lib.mjs','native/ui/index.html','native/ui/ui.css','native/ui/ui.js','local/migration-plan.json','package-lib.mjs','package-install.mjs','INSTALAR_FARMI.cmd','PREPARAR_BASE_NATIVA.cmd','CREAR_ADMIN_NATIVO.cmd'])if(!paths.includes(required))throw Error('Componente requerido ausente: '+required);
 for(const f of m.files){const got=describeFile(root,f.path);if(got.bytes!==f.bytes||got.sha256!==f.sha256)throw Error('Archivo no coincide: '+f.path);}
 verifyDesktopRuntime(root);
 if(readSchema(root).hash!==m.plan)throw Error('Plan de instalación no coincide.');
 return m;
}
export function copyPackage(source,target){
 const m=verifyPackage(source);packageDir(target);
 for(const path of [...m.files.map(f=>f.path),MANIFEST]){
  const to=join(target,path);mkdirSync(dirname(to),{recursive:true,mode:0o700});
  copyFileSync(join(source,path),to,constants.COPYFILE_EXCL);
 }
 const copied=verifyPackage(target);if(JSON.stringify(copied)!==JSON.stringify(m))throw Error('Copia de instalación distinta.');return copied;
}
