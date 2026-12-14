// Run from a reviewed Windows checkout; output only an offline pilot package.
import {existsSync,readFileSync,mkdirSync,mkdtempSync,copyFileSync,constants,renameSync,rmSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,dirname,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readSchema,normalizedPath} from './native-lib.mjs';
import {createPackageManifest,verifyPackage,packageDir} from '../package-lib.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const runtimeFiles=["native/BACKUPS.md","native/DESKTOP.md","native/UPDATES.md","native/auth-core.mjs","native/auth-schema.sql","native/auth-service-schema.sql","native/auth-service.mjs","native/backup-lib.mjs","native/backup-protection.mjs","native/backup-schedule.ps1","native/bootstrap.sql","native/cash-closing.sql","native/cash-entries.sql","native/cash-shift.sql","native/catalog-write.sql","native/debt-accounts.sql","native/debt-trial-cash-link.sql","native/debt-trial-cash.sql","native/debt-trial-history.sql","native/debt-trial.sql","native/directory.sql","native/finance-overview.sql","native/fiscal-audit.sql","native/fiscal-draft.sql","native/fiscal-store.sql","native/inventory-search.sql","native/launcher.mjs","native/lot-adjustment.sql","native/lot-opening.sql","native/native-lib.mjs","native/pos-preview.sql","native/pos-trial.sql","native/purchase-history.sql","native/purchase-initial.sql","native/purchase-multi.sql","native/purchase-offer-convert.sql","native/purchase-offer-edit.sql","native/purchase-offer-history.sql","native/purchase-offers.sql","native/purchase-order-initial.sql","native/purchase-order-partial.sql","native/purchase-order-receipt.sql","native/purchase-orders.sql","native/purchase-priced.sql","native/purchase-receipt.sql","native/purchase-request-link.sql","native/purchase-request-manual.sql","native/purchase-requests.sql","native/purchase-suggestions.sql","native/restore-lib.mjs","native/sales-history.sql","native/standard-trial.sql","native/supplier-comparison.sql","native/trial-rounding.sql","native/ui-schema.sql","native/ui/index.html","native/ui/ui.css","native/ui/ui.js","native/update-lib.mjs"];
const setupFiles=['package-lib.mjs','package-install.mjs','INSTALAR_FARMI.cmd','PREPARAR_BASE_NATIVA.cmd','CREAR_ADMIN_NATIVO.cmd','CREAR_ACCESO_DIRECTO.ps1','INSTALACION_NATIVE.md'];
function copy(from,to){
 const s=lstatSync(from);if(!s.isFile()||s.isSymbolicLink()||normalizedPath(realpathSync(from))!==normalizedPath(resolve(from)))throw Error('Origen no reconocido.');
 mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to,constants.COPYFILE_EXCL);
}
try{
 if(process.platform!=='win32'||process.arch!=='x64'||Number(process.versions.node.split('.')[0])!==22)throw Error('Construcción requiere Node 22 x64 Windows.');
 const [published,output,license]=process.argv.slice(2);
 if(process.argv.length!==5||![published,output,license].every(p=>typeof p==='string'&&isAbsolute(p)))throw Error('Uso: node native/package-build.mjs PUBLISH_DIR OUTPUT_DIR NODE_LICENSE');
 packageDir(published);const parent=packageDir(dirname(output));if(existsSync(output))throw Error('Destino ya existe.');
 const plan=JSON.parse(readFileSync(join(root,'local','migration-plan.json'),'utf8'));
 const sourcePlan=readSchema(root).hash;
 const temp=mkdtempSync(join(parent,'.farmi-package-'));
 try{
  for(const f of ['Farmi.exe','Farmi.dll','Farmi.deps.json','Farmi.runtimeconfig.json'])copy(join(published,f),join(temp,f));
  for(const f of [...new Set([...runtimeFiles,...plan.files,'local/migration-plan.json',...setupFiles])])copy(join(root,f),join(temp,f));
  copy(process.execPath,join(temp,'runtime','node.exe'));copy(license,join(temp,'runtime','LICENSE'));
  if(readSchema(temp).hash!==sourcePlan)throw Error('Plan de paquete distinto.');
  createPackageManifest(temp);verifyPackage(temp);
  if(existsSync(output))throw Error('Destino ya existe.');
  renameSync(temp,output);
  console.log('Paquete piloto construido y verificado. No publicado: '+output);
 }finally{if(existsSync(temp))rmSync(temp,{recursive:true,force:true});}
}catch(error){console.error(error.message);process.exitCode=1;}
