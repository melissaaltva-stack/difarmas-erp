// Candidate active UI entry point, disabled by default. This does not
// provision a database, remove restore holds, pair a device or grant
// authority. Only the already-authorized Windows profile can be opened.
import {spawnSync} from 'node:child_process';
import {existsSync,lstatSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {localChildEnv,localFrontendEnv,publicKey,prepareRestoreProfile} from '../local-lib.mjs';
import {createLocalServer} from '../http-server.mjs';
import {openWindowsBoundSyncRuntime} from './sync-worker-runtime.mjs';
import {auditRestoreNetwork} from './restore-network.mjs';
const root=process.cwd(),api='http://127.0.0.1:15421',web='http://127.0.0.1:4181',env=localChildEnv();
const sha=x=>createHash('sha256').update(x).digest('hex');
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
function run(bin,args,cwd,childEnv=env){
 const r=spawnSync(bin,args,{cwd,env:childEnv,encoding:'utf8',timeout:240000,windowsHide:true,maxBuffer:24*1024*1024});
 ensure(r.status===0,'Operación de perfil candidato fallida.');
 return r.stdout;
}
function keyForProfile(cwd){
 const s=JSON.parse(run('supabase',['status','-o','json'],cwd)),u=new URL(s.API_URL??s.api_url);
 ensure(['127.0.0.1','localhost'].includes(u.hostname)&&u.port==='15421'&&u.protocol==='http:'&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash,'API de perfil candidato inválida.');
 return publicKey(s.PUBLISHABLE_KEY??s.ANON_KEY??s.anon_key);
}
function files(dir,current=dir,out={}){
 for(const name of readdirSync(current).sort()){
  const p=join(current,name),st=lstatSync(p);
  ensure(!st.isSymbolicLink(),'Archivos enlazados no autorizados.');
  if(st.isDirectory())files(dir,p,out);
  else if(st.isFile())out[relative(dir,p).replaceAll('\\','/')]=sha(readFileSync(p));
  else throw Error('Archivo no autorizado.');
 }
 return out;
}
async function main(){
 const [command,...extra]=process.argv.slice(2);
 ensure(process.platform==='win32'&&process.env.FARMI_SYNC_ACTIVE_UI_CANDIDATE_ENABLED==='true'&&!extra.length&&['build','serve'].includes(command),'Interfaz activa candidata deshabilitada.');
 ensure(!['.env','.env.local','.env.production','.env.production.local','.vercel'].some(p=>existsSync(join(root,p))),'Usa el perfil independiente sin entorno remoto.');
 const st=lstatSync(join(root,'.farmi-local-restore-v1','manifest.json'));ensure(st.isFile()&&!st.isSymbolicLink(),'Perfil separado requerido');
 ensure((await auditRestoreNetwork()).verified===true,'Red local separada no confirmada');
 const cwd=prepareRestoreProfile(root),dist=join(cwd,'web-active-candidate'),manifest=join(cwd,'web-active-candidate-manifest.json'),key=keyForProfile(cwd),commit=run('git',['rev-parse','HEAD'],root).trim();
 ensure(/^[a-f0-9]{40}$/.test(commit),'Versión del código no confirmada');
 if(command==='build'){
  const child={...localFrontendEnv('http://127.0.0.1:57421',key,env),VITE_SUPABASE_URL:api,VITE_FARMI_SYNC_PREVIEW:'false',VITE_FARMI_SYNC_CANDIDATE:'true',VITE_FARMI_SYNC_CANDIDATE_MODE:'local',VITE_FARMI_VERIFIED_BACKUPS:'false',VITE_FARMI_CURRENT_BACKUP_EXPORT:'false',VITE_FARMI_SYNC_BOOTSTRAP_CANDIDATE:'false'};
  run(process.execPath,[join(root,'node_modules','typescript','bin','tsc'),'-b'],root,child);
  run(process.execPath,[join(root,'node_modules','vite','bin','vite.js'),'build','--outDir',dist,'--emptyOutDir'],root,child);
  ensure(existsSync(join(dist,'index.html')),'No se generó la interfaz.');
  writeFileSync(manifest,JSON.stringify({version:2,commit,key:sha(key),files:files(dist)})+'\n');
  console.log('Interfaz candidata compilada. No se inició ninguna sincronización.');
  return;
 }
 ensure(existsSync(manifest)&&readFileSync(manifest,'utf8')===JSON.stringify({version:2,commit,key:sha(key),files:files(dist)})+'\n','Compila y verifica la interfaz activa primero.');
 const runtime=await openWindowsBoundSyncRuntime(root);
 const controller=new AbortController();
 const server=createLocalServer({staticRoot:dist,syncCandidate:true,handlers:{
  'farmi-sync-local-candidate':async(req,res)=>{
   const contentType=req.headers['content-type'];
   if(req.method!=='POST'||typeof contentType!=='string'||!/^application\/json(?:\s*;|$)/i.test(contentType))return res.status(400).json({error:'Solicitud inválida.'});
   const result=await runtime.mutate({method:req.method,authorization:req.headers.authorization,body:req.body});
   return res.status(result.status).json(result.body);
  }
 }});
 const shutdown=()=>{controller.abort();server.close()};
 process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
 server.once('close',()=>controller.abort());
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(4181,'127.0.0.1',resolve)});
 console.log('Interfaz candidata local disponible en '+web+'.');
 try{await runtime.run({signal:controller.signal,report:s=>{if(s.state==='blocked')console.log('Sincronización candidata bloqueada: '+s.reason);}})}
 finally{shutdown()}
}
try{await main();}catch{console.error('La interfaz activa candidata no está disponible. No se modificó la instalación original.');process.exitCode=1;}
