// Per-user copy installation, no database changes, no upgrades in this phase.
import {existsSync,mkdtempSync,renameSync,rmSync} from 'node:fs';
import {join,dirname,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {packageDir,verifyPackage,copyPackage} from './package-lib.mjs';
try{
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 requerido.');
 const source=dirname(fileURLToPath(import.meta.url)),action=process.argv[2]||'--verify';
 if(process.argv.length!==3||!['--verify','--install'].includes(action))throw Error('Acción no reconocida.');
 verifyPackage(source);
 if(action==='--verify'){console.log('Paquete verificado: integridad y plan; no firma de código.');}
 else{
  const parent=process.env.LOCALAPPDATA;if(!parent||!isAbsolute(parent))throw Error('Perfil Windows no identificado.');
  packageDir(parent);
  const target=join(parent,'DIFARMAS-FarmiNativeProgram-v1');
  if(existsSync(target))throw Error('Ya existe una instalación de programa. No se sobrescribe.');
  const temp=mkdtempSync(join(parent,'.farmi-program-'));
  try{
   copyPackage(source,temp);
   if(existsSync(target))throw Error('Destino ocupado.');
   renameSync(temp,target);
   console.log('Programa instalado en '+target+'. Base de datos intacta. Ejecuta PREPARAR_BASE_NATIVA.cmd solo si no existe base local.');
  }finally{if(existsSync(temp))rmSync(temp,{recursive:true,force:true});}
 }
}catch(error){console.error(error.message);process.exitCode=1;}
