// Read-only gate for program update. A restore proof is local evidence, not a signature.
import {existsSync,lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve,dirname,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {backupNames,verifyBackup} from './backup-lib.mjs';
import {PILOT_TABLES,verifyFingerprint} from './restore-lib.mjs';
import {readSchema} from './native-lib.mjs';
import {packageDir} from '../package-lib.mjs';

const MAX_AGE=60*60*1000;
const proofName=/^restore-proof-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$/;
export function verifyUpdateBackup({root,id,plan,listArchive,now=new Date()}){
 root=packageDir(root);
 const time=now.getTime();
 if(!Number.isFinite(time)||!id||!/^[a-f0-9]{64}$/.test(plan))throw Error('Contexto de actualización inválido.');
 const m=verifyBackup(root,id,listArchive),created=Date.parse(m.createdAt);
 if(m.plan!==plan)throw Error('Respaldo de otro plan.');
 if(created>time||time-created>MAX_AGE)throw Error('Respaldo anterior a una hora o fecha futura; crea uno nuevo.');
 const dir=packageDir(join(root,m.id));
 let proof=null;
 for(const name of readdirSync(dir).filter(n=>proofName.test(n))){
  const p=join(dir,name),st=lstatSync(p);
  if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size<1||st.size>65536)throw Error('Evidencia de restauración no reconocida.');
  const q=JSON.parse(readFileSync(p,'utf8')),verified=Date.parse(q.verifiedAt);
  if(q.kind!=='FARMI_NATIVE_RESTORE_CHECK'||q.version!==1||q.backupId!==m.id||q.archiveSha256!==m.sha256||
     q.isolated!==true||typeof q.sourceCompared!=='boolean'||q.applicationLoginVerified!==false||q.operationalReplacement!==false||
     !Number.isFinite(verified)||verified<created||verified>time||!q.tables||typeof q.tables!=='object'||
     Object.keys(q.tables).length!==PILOT_TABLES.length||PILOT_TABLES.some(t=>!Object.hasOwn(q.tables,t)))continue;
  for(const t of PILOT_TABLES)verifyFingerprint(q.tables[t]);
  if(!proof||verified>Date.parse(proof.verifiedAt))proof=q;
 }
 if(!proof)throw Error('Falta restauración aislada coincidente de las 11 tablas.');
 return {id:m.id,sha256:m.sha256,plan:m.plan,createdAt:m.createdAt,verifiedAt:proof.verifiedAt,tableCount:PILOT_TABLES.length};
}

function localCheck(){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 requerido.');
 const repo=dirname(dirname(fileURLToPath(import.meta.url))),parent=packageDir(process.env.LOCALAPPDATA);
 const home=packageDir(join(parent,'DIFARMAS-FarmiNativePilot-v1')),root=packageDir(join(home,'backups'));
 const pg=process.env.FARMI_PG_BIN||join(process.env.ProgramFiles,'PostgreSQL','17','bin');
 const exe=join(packageDir(pg),'pg_restore.exe');
 const call=args=>{
  const r=spawnSync(exe,args,{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:16*1024*1024});
  if(r.error||r.status!==0)throw Error('pg_restore no confirmó el catálogo.');
  return r.stdout;
 };
 if(!/^pg_restore \(PostgreSQL\) 17\./.test(call(['--version']).trim()))throw Error('pg_restore 17 requerido.');
 const id=process.argv[3]||backupNames(root)[0];
 const result=verifyUpdateBackup({root,id,plan:readSchema(repo).hash,listArchive:file=>call(['--list',file])});
 console.log('Respaldo de actualización comprobado: '+result.id+' · '+result.tableCount+' tablas. No se modificaron datos.');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  if(process.argv[2]!=='--check-local'||![3,4].includes(process.argv.length))throw Error('Uso: node native/program-update-backup.mjs --check-local [ID]');
  localCheck();
 }catch(e){console.error(e.message);process.exitCode=1;}
}
