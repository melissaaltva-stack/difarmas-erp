// Stage a narrow desktop-only update. Never renames the installed program or touches the database.
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,rmdirSync,readdirSync,lstatSync,copyFileSync,constants} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createLocalBackup,backupNames} from './backup-lib.mjs';
import {PILOT_TABLES} from './restore-lib.mjs';
import {verifyUpdateBackup} from './program-update-backup.mjs';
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
function inspectCandidate(parent,source,oldHash,newHash){
 parent=packageDir(parent);source=packageDir(source);
 const target=packageDir(join(parent,programName)),data=join(parent,dataName);
 if(within(source,target)||within(target,source)||within(source,data)||within(data,source))
  throw Error('El candidato debe estar separado del programa y los datos.');
 if(![oldHash,newHash].every(h=>/^[a-f0-9]{64}$/.test(h)))throw Error('Huellas SHA-256 explícitas requeridas.');
 const old=verifyPackage(target),next=verifyPackage(source);
 if(manifestHash(target)!==oldHash||manifestHash(source)!==newHash)throw Error('Manifiesto no coincide con la huella esperada.');
 const changed=checkCompatibility(old,next);
 return {parent,source,target,plan:old.plan,oldHash,newHash,changed};
}
function stage(parent,source,oldHash,newHash){
 const checked=inspectCandidate(parent,source,oldHash,newHash);
 ({parent,source}=checked);
 const {target,plan,changed}=checked;
 const folder=mkdtempSync(join(parent,'FarmiNativeProgramUpdate-'));
 try{
  const previous=join(folder,'previous'),candidate=join(folder,'candidate');
  mkdirSync(previous);mkdirSync(candidate);
  copyPackage(target,previous);copyPackage(source,candidate);
  if(manifestHash(previous)!==oldHash||manifestHash(candidate)!==newHash||manifestHash(target)!==oldHash)
   throw Error('La copia o el programa cambió durante preparación.');
  verifyPackage(target);
  const receipt={kind:'FARMI_NATIVE_PROGRAM_UPDATE_STAGE',format:1,plan,oldManifestSha256:oldHash,newManifestSha256:newHash,changed,activated:false};
  writeFileSync(join(folder,'stage-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  return folder;
 }catch(e){ // Retain partial copies for diagnosis; never delete the live program or data.
  throw Error('Preparación no completada; carpeta independiente conservada. '+e.message);
 }
}
// Transaction core is intentionally exercised only in hosted Windows CI.
// No production activation command is exposed until process/task exclusion is verified.
function transaction(parent,folder,mode,interrupt='',backupGate=null){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.platform!=='win32')
  throw Error('Activación operativa aún no habilitada.');
 parent=packageDir(parent);folder=packageDir(folder);
 const temp=packageDir(process.env.RUNNER_TEMP);
 if(!within(parent,temp)||parent===temp||!within(folder,parent)||folder===parent||
    relative(parent,folder).includes(sep)||!relative(parent,folder).startsWith('FarmiNativeProgramUpdate-'))
  throw Error('Transacción fuera de fixture CI.');
 const target=join(parent,programName),previous=join(folder,'previous'),candidate=join(folder,'candidate'),parked=join(folder,'parked');
 const lock=join(parent,'.farmi-program-update-lock'),intent=join(folder,'activation-intent.json');
 // An existing lock is never removed or stolen by this call.
 mkdirSync(lock);
 try{
  const receipt=JSON.parse(readFileSync(join(folder,'stage-receipt.json'),'utf8'));
  const {oldManifestSha256:oldHash,newManifestSha256:newHash}=receipt;
  if(receipt.kind!=='FARMI_NATIVE_PROGRAM_UPDATE_STAGE'||receipt.format!==1||receipt.activated!==false||
     ![oldHash,newHash].every(h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h))||oldHash===newHash)
   throw Error('Recibo de preparación inválido.');
  const checked=(p,h)=>{
   const m=verifyPackage(p);
   if(manifestHash(p)!==h||m.plan!==receipt.plan)throw Error('Paquete de transacción no reconocido.');
   return m;
  };
  const old=checked(previous,oldHash);
  const state=()=>({
   target:existsSync(target)?manifestHash(target):null,
   candidate:existsSync(candidate)?manifestHash(candidate):null,
   parked:existsSync(parked)?manifestHash(parked):null
  });
  const expectedIntent=JSON.stringify({kind:'FARMI_NATIVE_PROGRAM_ACTIVATION_INTENT',format:1,oldHash,newHash,plan:receipt.plan})+'\n';
  const validateState=()=>{
   const v=state();
   if(v.target!==null&&v.target!==oldHash&&v.target!==newHash)throw Error('Programa activo desconocido; no se modifica.');
   if(v.candidate!==null&&v.candidate!==newHash)throw Error('Candidato desconocido; no se modifica.');
   if(v.parked!==null&&v.parked!==oldHash)throw Error('Programa anterior desconocido; no se modifica.');
   if(v.target!==null)checked(target,v.target);
   if(v.candidate!==null)checked(candidate,newHash);
   if(v.parked!==null)checked(parked,oldHash);
   const nextPath=v.candidate===newHash?candidate:v.target===newHash?target:null;
   if(!nextPath)throw Error('No se encuentra el candidato íntegro.');
   const changed=checkCompatibility(old,checked(nextPath,newHash));
   if(JSON.stringify(changed)!==JSON.stringify(receipt.changed))throw Error('Recibo no coincide con los cambios.');
   return v;
  };
  const v=validateState();
  if(mode==='activate'){
   if(existsSync(intent)||v.target!==oldHash||v.candidate!==newHash||v.parked!==null)
    throw Error('Activación no elegible; requiere revisión.');
   if(typeof backupGate!=='function')throw Error('Respaldo previo no comprobado.');
   backupGate(receipt.plan);
   // Persist intent before the first rename. Preserve the independent previous copy.
   writeFileSync(intent,expectedIntent,{flag:'wx',flush:true});
   if(interrupt==='after-intent')throw Error('Interrupción sintética.');
   renameSync(target,parked);
   if(interrupt==='after-park')throw Error('Interrupción sintética.');
   renameSync(candidate,target);
   if(interrupt==='after-activate')throw Error('Interrupción sintética.');
   checked(target,newHash);checked(parked,oldHash);
   return 'activated';
  }
  if(mode!=='recover'||!existsSync(intent)||readFileSync(intent,'utf8')!==expectedIntent)
   throw Error('Intención de recuperación no reconocida.');
  // Recover conservatively to the known previous program. Never delete packages.
  if(v.target===oldHash&&v.candidate===newHash&&v.parked===null)return 'restored';
  if(v.target===newHash&&v.candidate===null&&v.parked===oldHash){
   renameSync(target,candidate);
   if(interrupt==='during-rollback')throw Error('Interrupción sintética.');
  }else if(v.target!==null||v.candidate!==newHash||v.parked!==oldHash){
   throw Error('Estado ambiguo; no se modifica.');
  }
  renameSync(parked,target);
  checked(target,oldHash);checked(candidate,newHash);
  return 'restored';
 }finally{rmdirSync(lock);}
}
function ci(source){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.platform!=='win32')throw Error('CI sintética Windows requerida.');
 const parent=mkdtempSync(join(packageDir(process.env.RUNNER_TEMP),'farmi-program-update-ci-'));
 try{
  const target=join(parent,programName),data=join(parent,dataName),candidate=join(parent,'incoming');
  mkdirSync(target);mkdirSync(data);mkdirSync(candidate);
  copyPackage(source,target);copyPackage(source,candidate);
  mkdirSync(join(data,'backups'));writeFileSync(join(data,'installation.json'),'synthetic-data');writeFileSync(join(data,'backups','marker.txt'),'synthetic-backup');
  const backupRoot=join(data,'backups'),plan=verifyPackage(target).plan;
  // A synthetic archive and proof exercise the gate, never pretending to be PostgreSQL.
  const toc='; Archive created at synthetic\n1; TABLE DATA public erp_state synthetic\n2; TABLE DATA private farmi_shared_inventory synthetic\n3; TABLE DATA farmi_native installation synthetic';
  const listArchive=()=>toc;
  const {manifest}=createLocalBackup({root:backupRoot,plan,dumpArchive:p=>writeFileSync(p,'synthetic logical archive'),listArchive});
  const proofPath=join(backupRoot,manifest.id,'restore-proof-'+randomUUID()+'.json');
  const proof={kind:'FARMI_NATIVE_RESTORE_CHECK',version:1,backupId:manifest.id,archiveSha256:manifest.sha256,verifiedAt:new Date().toISOString(),isolated:true,sourceCompared:false,applicationLoginVerified:false,operationalReplacement:false,tables:Object.fromEntries(PILOT_TABLES.map(t=>[t,{count:0,sha256:'0'.repeat(64)}]))};
  const backupGate=p=>verifyUpdateBackup({root:backupRoot,id:manifest.id,plan:p,listArchive});
  assert.throws(()=>backupGate(plan),/Falta restauración/);
  writeFileSync(proofPath,JSON.stringify({...proof,archiveSha256:'1'.repeat(64)}));
  assert.throws(()=>backupGate(plan),/Falta restauración/);
  writeFileSync(proofPath,JSON.stringify(proof));
  assert.equal(backupGate(plan).id,manifest.id);
  assert.throws(()=>verifyUpdateBackup({root:backupRoot,id:manifest.id,plan,listArchive,now:new Date(Date.parse(manifest.createdAt)+3600001)}),/anterior a una hora/);
  const oldHash=manifestHash(target);
  // Synthetic file mutation only: never execute this deliberately modified DLL.
  const dll=join(candidate,'Farmi.dll');writeFileSync(dll,Buffer.concat([readFileSync(dll),Buffer.from('synthetic-update')]));
  rmSync(join(candidate,MANIFEST));createPackageManifest(candidate);
  const newHash=manifestHash(candidate);
  assert.throws(()=>stage(parent,candidate,'0'.repeat(64),newHash),/huella esperada/);
  const beforeCheck=readdirSync(parent).sort();
  const checked=inspectCandidate(parent,candidate,oldHash,newHash);
  assert.deepEqual(checked.changed,['Farmi.dll']);
  assert.deepEqual(readdirSync(parent).sort(),beforeCheck);
  assert.equal(manifestHash(target),oldHash);
  const folder=stage(parent,candidate,oldHash,newHash);
  assert.equal(manifestHash(target),oldHash);
  assert.equal(manifestHash(join(folder,'previous')),oldHash);
  assert.equal(manifestHash(join(folder,'candidate')),newHash);
  // Test normal activation and explicit rollback without executing the modified DLL.
  assert.throws(()=>transaction(parent,folder,'activate'),/Respaldo previo no comprobado/);
  assert.equal(manifestHash(target),oldHash);
  assert.equal(transaction(parent,folder,'activate','',backupGate),'activated');
  assert.equal(manifestHash(target),newHash);verifyPackage(target);
  assert.equal(transaction(parent,folder,'recover'),'restored');
  assert.equal(manifestHash(target),oldHash);verifyPackage(target);
  for(const stop of ['after-intent','after-park','after-activate']){
   const interrupted=stage(parent,candidate,oldHash,newHash);
   assert.throws(()=>transaction(parent,interrupted,'activate',stop,backupGate),/Interrupción sintética/);
   if(stop==='after-activate')assert.throws(()=>transaction(parent,interrupted,'recover','during-rollback'),/Interrupción sintética/);
   assert.equal(transaction(parent,interrupted,'recover'),'restored');
   assert.equal(manifestHash(target),oldHash);verifyPackage(target);
   assert.equal(transaction(parent,interrupted,'recover'),'restored');
  }
  const blocked=stage(parent,candidate,oldHash,newHash);
  const lock=join(parent,'.farmi-program-update-lock');
  // Simulate an exited owner leaving an orphaned directory. A missing process
  // alone is not authorization to remove a lock on a user's machine.
  const owner=spawnSync(process.execPath,['-e',"require('node:fs').mkdirSync(process.argv[1]);process.exit(77)",lock],{windowsHide:true,timeout:10000});
  assert.equal(owner.status,77);
  assert.throws(()=>transaction(parent,blocked,'activate','',backupGate),/EEXIST/);
  assert.equal(existsSync(lock),true);
  assert.equal(existsSync(join(blocked,'activation-intent.json')),false);
  // Remove only the orphan deliberately created in this disposable fixture.
  rmdirSync(lock);
  assert.equal(transaction(parent,blocked,'activate','',backupGate),'activated');
  assert.equal(transaction(parent,blocked,'recover'),'restored');
  assert.equal(manifestHash(target),oldHash);
  assert.equal(readFileSync(join(data,'installation.json'),'utf8'),'synthetic-data');
  assert.equal(readFileSync(join(data,'backups','marker.txt'),'utf8'),'synthetic-backup');
  const forbidden=join(candidate,'native','launcher.mjs');
  writeFileSync(forbidden,Buffer.concat([readFileSync(forbidden),Buffer.from('\n// synthetic forbidden change\n')]));
  rmSync(join(candidate,MANIFEST));createPackageManifest(candidate);
  assert.throws(()=>stage(parent,candidate,oldHash,manifestHash(candidate)),/fuera del alcance/);
  assert.equal(manifestHash(target),oldHash);
  console.log('Program update: staging, recent backup and matching restore proof, protected files, exclusive lock, interrupted activation/rollback and data markers verified.');
 }finally{rmSync(parent,{recursive:true,force:true});}
}
// Hosted-only real executable rehearsal. The actual program and database profile
// are outside the disposable fixture, and are never renamed or opened.
function realCatalog(){
 const pg=process.env.FARMI_PG_BIN||join(process.env.ProgramFiles,'PostgreSQL','17','bin');
 const exe=join(packageDir(pg),'pg_restore.exe');
 const call=args=>{
  const r=spawnSync(exe,args,{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:16*1024*1024});
  if(r.error||r.status!==0)throw Error('pg_restore no confirmó el catálogo.');
  return r.stdout;
 };
 if(!/^pg_restore \(PostgreSQL\) 17\./.test(call(['--version']).trim()))throw Error('pg_restore 17 requerido.');
 return file=>call(['--list',file]);
}
function ciReal(source,oldSource,coordinator,real=false){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted'||process.platform!=='win32')throw Error('CI sintética Windows requerida.');
 const parent=mkdtempSync(join(packageDir(process.env.RUNNER_TEMP),'farmi-real-update-ci-'));
 try{
  const target=join(parent,programName),data=join(parent,dataName),root=join(data,'backups');
  mkdirSync(target);mkdirSync(data);mkdirSync(root);
  copyPackage(oldSource,target);
  writeFileSync(join(data,'installation.json'),'synthetic-data');writeFileSync(join(root,'marker.txt'),'synthetic-backup');
  const plan=verifyPackage(target).plan;
  const listArchive=()=>'; Archive created at synthetic\n1; TABLE DATA public erp_state synthetic\n2; TABLE DATA private farmi_shared_inventory synthetic\n3; TABLE DATA farmi_native installation synthetic';
  let evidence;
  if(real){
   // Only hosted runner's synthetic database backup, never a user path.
   const origin=packageDir(join(packageDir(process.env.LOCALAPPDATA),dataName,'backups'));
   const id=backupNames(origin)[0],catalog=realCatalog();
   evidence=verifyUpdateBackup({root:origin,id,plan,listArchive:catalog});
   const from=packageDir(join(origin,id)),to=join(root,id);mkdirSync(to);
   for(const name of readdirSync(from).filter(n=>n==='database.dump'||n==='manifest.json'||/^restore-proof-[a-f0-9-]{36}\.json$/.test(n))){
    const file=join(from,name),st=lstatSync(file);
    if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw Error('Archivo de respaldo no regular.');
    copyFileSync(file,join(to,name),constants.COPYFILE_EXCL);
   }
   assert.deepEqual(verifyUpdateBackup({root,id,plan,listArchive:catalog}),evidence);
  }else{
   const {manifest}=createLocalBackup({root,plan,dumpArchive:p=>writeFileSync(p,'synthetic logical archive'),listArchive});
   writeFileSync(join(root,manifest.id,'restore-proof-'+randomUUID()+'.json'),JSON.stringify({kind:'FARMI_NATIVE_RESTORE_CHECK',version:1,backupId:manifest.id,archiveSha256:manifest.sha256,verifiedAt:new Date().toISOString(),isolated:true,sourceCompared:false,applicationLoginVerified:false,operationalReplacement:false,tables:Object.fromEntries(PILOT_TABLES.map(t=>[t,{count:0,sha256:'0'.repeat(64)}]))}));
   evidence=verifyUpdateBackup({root,id:manifest.id,plan,listArchive});
  }
  const oldHash=manifestHash(target),newHash=manifestHash(source);
  const folder=stage(parent,source,oldHash,newHash);
  const call=(exe,args)=>{const r=spawnSync(exe,args,{windowsHide:true,timeout:120000,stdio:'inherit'});if(r.error||r.status!==0)throw Error('Ensayo ejecutable falló: '+r.status);};
  const smoke=()=>call(join(target,'Farmi.exe'),['--startup-self-test']);
  const guarded=mode=>call(join(coordinator,'Farmi.exe'),real
   ?['--update-ci-manual',parent,folder,mode,oldHash,newHash,evidence.id]
   :['--update-ci-guard',parent,folder,mode]);
  smoke();
  guarded('activate');assert.equal(manifestHash(target),newHash);verifyPackage(target);smoke();
  guarded('recover');assert.equal(manifestHash(target),oldHash);verifyPackage(target);smoke();
  assert.equal(readFileSync(join(data,'installation.json'),'utf8'),'synthetic-data');
  assert.equal(readFileSync(join(root,'marker.txt'),'utf8'),'synthetic-backup');
  assert.equal(existsSync(join(root,'.backup-lock')),false);
  assert.deepEqual(verifyUpdateBackup({root,id:evidence.id,plan,listArchive:real?realCatalog():listArchive}),evidence);
  if(real)assert.deepEqual(verifyUpdateBackup({root:join(process.env.LOCALAPPDATA,dataName,'backups'),id:evidence.id,plan,listArchive:realCatalog()}),evidence);
  console.log('Real compiled old and new Farmi executables: guarded activation, startup self-test and rollback verified in disposable fixture. Backup: '+(real?'real PostgreSQL archive':'synthetic archive')+'.');
 }finally{rmSync(parent,{recursive:true,force:true});}
}
// Read-only validation for the local Windows supervisor. No rename, lock removal
// or database operation is performed by this command.
function localInspect(folder,mode,oldHash,newHash,id,coordinator){
 const parent=packageDir(process.env.LOCALAPPDATA);
 folder=packageDir(folder);coordinator=packageDir(coordinator);
 if(relative(parent,folder).includes(sep)||!relative(parent,folder).startsWith('FarmiNativeProgramUpdate-')||!within(folder,parent))
  throw Error('Carpeta de preparación no reconocida.');
 const target=join(parent,programName),data=packageDir(join(parent,dataName));
 for(const forbidden of [target,data,folder])if(within(coordinator,forbidden)||within(forbidden,coordinator))throw Error('Coordinador debe estar separado.');
 const receipt=JSON.parse(readFileSync(join(folder,'stage-receipt.json'),'utf8'));
 if(![oldHash,newHash].every(h=>/^[a-f0-9]{64}$/.test(h))||oldHash===newHash||
    receipt.kind!=='FARMI_NATIVE_PROGRAM_UPDATE_STAGE'||receipt.format!==1||receipt.activated!==false||
    receipt.oldManifestSha256!==oldHash||receipt.newManifestSha256!==newHash)throw Error('Recibo no coincide con huellas autorizadas.');
 const checked=(p,h)=>{
  const m=verifyPackage(p);
  if(manifestHash(p)!==h||m.plan!==receipt.plan)throw Error('Paquete no reconocido.');
  return m;
 };
 checked(coordinator,newHash);
 const previous=checked(join(folder,'previous'),oldHash);
 const state=(p,allowedHashes)=>{
  // lstat also detects dangling links, which must not be interpreted as absent.
  try{lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}
  packageDir(p);
  const h=manifestHash(p);
  if(!allowedHashes.includes(h))throw Error('Estado desconocido; no se modifica.');
  checked(p,h);return h;
 };
 const candidate=join(folder,'candidate'),parked=join(folder,'parked');
 const v={target:state(target,[oldHash,newHash]),candidate:state(candidate,[newHash]),parked:state(parked,[oldHash])};
 const next=v.candidate===newHash?candidate:v.target===newHash?target:null;
 if(!next||JSON.stringify(checkCompatibility(previous,checked(next,newHash)))!==JSON.stringify(receipt.changed))throw Error('Candidato incompatible.');
 const intent=join(folder,'activation-intent.json');
 const expected=JSON.stringify({kind:'FARMI_NATIVE_PROGRAM_ACTIVATION_INTENT',format:1,oldHash,newHash,plan:receipt.plan})+'\n';
 let registered=false;
 try{
  const st=lstatSync(intent);
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>4096||readFileSync(intent,'utf8')!==expected)throw Error('Intención no reconocida.');
  registered=true;
 }catch(e){if(e.code!=='ENOENT')throw e;}
 const initial=v.target===oldHash&&v.candidate===newHash&&v.parked===null;
 const parkedOnly=v.target===null&&v.candidate===newHash&&v.parked===oldHash;
 const active=v.target===newHash&&v.candidate===null&&v.parked===oldHash;
 if(mode==='activate'){
  if(registered||!initial)throw Error('Estado inicial no elegible.');
  verifyUpdateBackup({root:join(data,'backups'),id,plan:receipt.plan,listArchive:realCatalog()});
 }else if(mode==='recover'){
  if(!registered||!(initial||parkedOnly||active))throw Error('Recuperación no elegible.');
 }else if(mode==='verify-active'){
  if(!registered||!active)throw Error('Activación no confirmada.');
 }else if(mode==='verify-restored'){
  if(!registered||!initial)throw Error('Reversión no confirmada.');
 }else throw Error('Modo de comprobación no reconocido.');
 return {state:initial?'initial':parkedOnly?'parked':active?'active':'unknown',intent:expected};
}

function ciTransaction(parent,folder,mode){
 const root=packageDir(join(parent,dataName,'backups'));
 if(!existsSync(join(root,'.backup-lock')))throw Error('Guardia externa no adquirida.');
 const id=backupNames(root)[0];
 // Only the synthetic fixture uses a fake archive; the full database CI tests real pg_restore separately.
 const listArchive=()=>'; Archive created at synthetic\n1; TABLE DATA public erp_state synthetic\n2; TABLE DATA private farmi_shared_inventory synthetic\n3; TABLE DATA farmi_native installation synthetic';
 const real=mode==='activate-real'||mode==='recover-real';
 const action=real?mode.slice(0,-5):mode;
 const result=transaction(parent,folder,action,'',plan=>verifyUpdateBackup({root,id,plan,listArchive:real?realCatalog():listArchive}));
 console.log(result);
}
try{
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 requerido.');
 const [action,source,oldHash,newHash]=process.argv.slice(2);
 if(action==='--ci'&&process.argv.length===4)ci(source);
 else if(['--ci-real','--ci-real-backup'].includes(action)&&process.argv.length===6)ciReal(source,oldHash,newHash,action==='--ci-real-backup');
 else if(action==='--ci-transaction'&&process.argv.length===6){
  if(process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('CI alojada requerida.');
  ciTransaction(source,oldHash,newHash);
 }
 else if(action==='--local-inspect'&&process.argv.length===9){
  const [,folder,mode,oldHash,newHash,id,coordinator]=process.argv.slice(2);
  console.log(JSON.stringify(localInspect(folder,mode,oldHash,newHash,id,coordinator)));
 }
 else if(action==='--check'&&process.argv.length===6){
  const checked=inspectCandidate(process.env.LOCALAPPDATA,source,oldHash,newHash);
  console.log(JSON.stringify({kind:'FARMI_NATIVE_UPDATE_COMPATIBILITY',plan:checked.plan,oldManifestSha256:checked.oldHash,newManifestSha256:checked.newHash,changed:checked.changed,activated:false},null,2));
 }
 else if(action==='--stage'&&process.argv.length===6){
  const folder=stage(process.env.LOCALAPPDATA,source,oldHash,newHash);
  console.log('Actualización preparada (NO activada): '+folder);
 }else throw Error('Uso: node native/program-update-stage.mjs --check|--stage RUTA_CANDIDATO SHA_ANTERIOR SHA_NUEVO');
}catch(e){console.error(e.message);process.exitCode=1;}
