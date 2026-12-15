// Stage a narrow desktop-only update. Never renames the installed program or touches the database.
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {packageDir,verifyPackage,copyPackage,createPackageManifest,MANIFEST} from '../package-lib.mjs';

const programName='DIFARMAS-FarmiNativeProgram-v1';
const dataName='DIFARMAS-FarmiNativePilot-v1';
const allowed=new Set(['Farmi.exe','Farmi.dll','Farmi.deps.json','Farmi.runtimeconfig.json','native/BACKUPS.md','native/DESKTOP.md']);
const digest=b=>createHash('sha256').update(b).digest('hex');
const manifestHash=root=>digest(readFileSync(join(root,MANIFEST)));
function within(path,base){
 const r=relative(base,path);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));
}
function checkCompatibility(old,next){
 if(old.plan!==next.plan||old.architecture!==next.architecture||old.nodeMajor!==next.nodeMajor||old.postgresMajor!==next.postgresMajor||old.dotnetMajor!==next.dotnetMajor)
  throw Error('Plan o runtime incompatible; no se prepara actualización.');
 const a=new Map(old.files.map(f=>[f.path,f])),b=new Map(next.files.map(f=>[f.path,f]));
 if(a.size!==b.size||[...a.keys()].some(k=>!b.has(k)))throw Error('Inventario de archivos distinto.');
 const changed=[...a.keys()].filter(k=>a.get(k).sha256!==b.get(k).sha256||a.get(k).bytes!==b.get(k).bytes);
 if(changed.some(k=>!allowed.has(k)))throw Error('Cambio fuera del alcance de la actualización de escritorio.');
 if(!changed.some(k=>k==='Farmi.exe'||k==='Farmi.dll'))throw Error('No hay cambio de binario de escritorio.');
 return changed.sort();
}
function stage(parent,source,oldHash,newHash){
 parent=packageDir(parent);source=packageDir(source);
 const target=packageDir(join(parent,programName)),data=join(parent,dataName);
 if(within(source,target)||within(target,source)||within(source,data)||within(data,source))
  throw Error('El candidato debe estar separado del programa y los datos.');
 if(![oldHash,newHash].every(h=>/^[a-f0-9]{64}$/.test(h)))throw Error('Huellas SHA-256 explícitas requeridas.');
 const old=verifyPackage(target),next=verifyPackage(source);
 if(manifestHash(target)!==oldHash||manifestHash(source)!==newHash)throw Error('Manifiesto no coincide con la huella esperada.');
 const changed=checkCompatibility(old,next);
 const folder=mkdtempSync(join(parent,'FarmiNativeProgramUpdate-'));
 try{
  const previous=join(folder,'previous'),candidate=join(folder,'candidate');
  mkdirSync(previous);mkdirSync(candidate);
  copyPackage(target,previous);copyPackage(source,candidate);
  if(manifestHash(previous)!==oldHash||manifestHash(candidate)!==newHash||manifestHash(target)!==oldHash)
   throw Error('La copia o el programa cambió durante preparación.');
  verifyPackage(target);
  const receipt={kind:'FARMI_NATIVE_PROGRAM_UPDATE_STAGE',format:1,plan:old.plan,oldManifestSha256:oldHash,newManifestSha256:newHash,changed,activated:false};
  writeFileSync(join(folder,'stage-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  return folder;
 }catch(e){ // Retain partial copies for diagnosis; never delete the live program or data.
  throw Error('Preparación no completada; carpeta independiente conservada. '+e.message);
 }
}
function ci(source){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.platform!=='win32')throw Error('CI sintética Windows requerida.');
 const parent=mkdtempSync(join(packageDir(process.env.RUNNER_TEMP),'farmi-program-update-ci-'));
 try{
  const target=join(parent,programName),data=join(parent,dataName),candidate=join(parent,'incoming');
  mkdirSync(target);mkdirSync(data);mkdirSync(candidate);
  copyPackage(source,target);copyPackage(source,candidate);
  mkdirSync(join(data,'backups'));writeFileSync(join(data,'installation.json'),'synthetic-data');writeFileSync(join(data,'backups','marker.txt'),'synthetic-backup');
  const oldHash=manifestHash(target);
  // Synthetic file mutation only: never execute this deliberately modified DLL.
  const dll=join(candidate,'Farmi.dll');writeFileSync(dll,Buffer.concat([readFileSync(dll),Buffer.from('synthetic-update')]));
  rmSync(join(candidate,MANIFEST));createPackageManifest(candidate);
  const newHash=manifestHash(candidate);
  assert.throws(()=>stage(parent,candidate,'0'.repeat(64),newHash),/huella esperada/);
  const folder=stage(parent,candidate,oldHash,newHash);
  assert.equal(manifestHash(target),oldHash);
  assert.equal(manifestHash(join(folder,'previous')),oldHash);
  assert.equal(manifestHash(join(folder,'candidate')),newHash);
  // Rehearse directory replacement and rollback exclusively in disposable fixture.
  const parked=join(folder,'parked');
  renameSync(target,parked);renameSync(join(folder,'candidate'),target);
  assert.equal(manifestHash(target),newHash);verifyPackage(target);
  renameSync(target,join(folder,'candidate'));renameSync(parked,target);
  assert.equal(manifestHash(target),oldHash);verifyPackage(target);
  assert.equal(readFileSync(join(data,'installation.json'),'utf8'),'synthetic-data');
  assert.equal(readFileSync(join(data,'backups','marker.txt'),'utf8'),'synthetic-backup');
  const forbidden=join(candidate,'native','launcher.mjs');
  writeFileSync(forbidden,Buffer.concat([readFileSync(forbidden),Buffer.from('\n// synthetic forbidden change\n')]));
  rmSync(join(candidate,MANIFEST));createPackageManifest(candidate);
  assert.throws(()=>stage(parent,candidate,oldHash,manifestHash(candidate)),/fuera del alcance/);
  assert.equal(manifestHash(target),oldHash);
  console.log('Program update staging, protected-file rejection, synthetic swap/rollback and data markers verified.');
 }finally{rmSync(parent,{recursive:true,force:true});}
}
try{
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 requerido.');
 const [action,source,oldHash,newHash]=process.argv.slice(2);
 if(action==='--ci'&&process.argv.length===4)ci(source);
 else if(action==='--stage'&&process.argv.length===6){
  const folder=stage(process.env.LOCALAPPDATA,source,oldHash,newHash);
  console.log('Actualización preparada (NO activada): '+folder);
 }else throw Error('Uso: node native/program-update-stage.mjs --stage RUTA_CANDIDATO SHA_ANTERIOR SHA_NUEVO');
}catch(e){console.error(e.message);process.exitCode=1;}
