// Run from a reviewed Windows checkout; output only an offline pilot package.
import {existsSync,readFileSync,mkdirSync,mkdtempSync,copyFileSync,constants,renameSync,rmSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,dirname,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readSchema,normalizedPath} from './native-lib.mjs';
import {createPackageManifest,verifyPackage,packageDir,sourceFiles,binaryFiles} from '../package-lib.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
function copy(from,to){
 const s=lstatSync(from);if(!s.isFile()||s.isSymbolicLink()||normalizedPath(realpathSync(from))!==normalizedPath(resolve(from)))throw Error('Origen no reconocido.');
 mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to,constants.COPYFILE_EXCL);
}
try{
 if(process.platform!=='win32'||process.arch!=='x64'||Number(process.versions.node.split('.')[0])!==22)throw Error('Construcción requiere Node 22 x64 Windows.');
 const [published,output,license]=process.argv.slice(2);
 if(process.argv.length!==5||![published,output,license].every(p=>typeof p==='string'&&isAbsolute(p)))throw Error('Uso: node native/package-build.mjs PUBLISH_DIR OUTPUT_DIR NODE_LICENSE');
 packageDir(published);const parent=packageDir(dirname(output));if(existsSync(output))throw Error('Destino ya existe.');
 const sourcePlan=readSchema(root).hash;
 const temp=mkdtempSync(join(parent,'.farmi-package-'));
 try{
  for(const f of binaryFiles.filter(f=>!f.startsWith('runtime/')))copy(join(published,f),join(temp,f));
  for(const f of sourceFiles(root))copy(join(root,f),join(temp,f));
  copy(process.execPath,join(temp,'runtime','node.exe'));copy(license,join(temp,'runtime','LICENSE'));
  if(readSchema(temp).hash!==sourcePlan)throw Error('Plan de paquete distinto.');
  createPackageManifest(temp);verifyPackage(temp);
  if(existsSync(output))throw Error('Destino ya existe.');
  renameSync(temp,output);
  console.log('Paquete piloto construido y verificado. No publicado: '+output);
 }finally{if(existsSync(temp))rmSync(temp,{recursive:true,force:true});}
}catch(error){console.error(error.message);process.exitCode=1;}
