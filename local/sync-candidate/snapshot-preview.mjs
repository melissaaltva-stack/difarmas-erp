// Exact Farmi UI for the dedicated *read-only* restored copy. The original
// Local 4180 build and server are never changed; no admin API is exposed.
import {spawnSync} from 'node:child_process';
import {existsSync,lstatSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {localChildEnv,localFrontendEnv,publicKey} from '../local-lib.mjs';
import {createLocalServer} from '../http-server.mjs';
import {verifyHeldRestoreProfile} from './restore-orchestrator.mjs';
const root=process.cwd(),api='http://127.0.0.1:15421',web='http://127.0.0.1:4181',env=localChildEnv();
const sha=x=>createHash('sha256').update(x).digest('hex');
function run(bin,args,cwd,childEnv=env){
 const r=spawnSync(bin,args,{cwd,env:childEnv,encoding:'utf8',timeout:240000,windowsHide:true,maxBuffer:24*1024*1024});
 if(r.status!==0)throw Error('No se completó la compilación o consulta de la copia local.');
 return r.stdout;
}
function keyForProfile(cwd){
 const s=JSON.parse(run('supabase',['status','-o','json'],cwd)),u=new URL(s.API_URL??s.api_url);
 if(!['127.0.0.1','localhost'].includes(u.hostname)||u.port!=='15421'||u.protocol!=='http:'||u.pathname!=='/'||u.username||u.password||u.search||u.hash)throw Error('API distinta del perfil de consulta.');
 return publicKey(s.PUBLISHABLE_KEY??s.ANON_KEY??s.anon_key);
}
function files(dir,current=dir,out={}){
 for(const name of readdirSync(current).sort()){
  const p=join(current,name),st=lstatSync(p);
  if(st.isSymbolicLink())throw Error('Archivos enlazados no permitidos.');
  if(st.isDirectory())files(dir,p,out);
  else if(st.isFile())out[relative(dir,p).replaceAll('\\','/')]=sha(readFileSync(p));
  else throw Error('Archivo no autorizado.');
 }
 return out;
}
function noLinkedSecrets(){
 if(['.env','.env.local','.env.production','.env.production.local','.vercel'].some(p=>existsSync(join(root,p))))throw Error('Usa una copia independiente del código sin archivos de entorno ni enlace cloud.');
}
async function main(){
 const command=process.argv[2];if(!['build','serve'].includes(command))throw Error('Comando de copia local no permitido.');
 noLinkedSecrets();
 const {cwd,checksum}=await verifyHeldRestoreProfile(root),dist=join(cwd,'web-preview'),manifest=join(cwd,'web-preview-manifest.json');
 const key=keyForProfile(cwd);
 if(command==='build'){
  const child={...localFrontendEnv('http://127.0.0.1:57421',key,env),VITE_SUPABASE_URL:api,VITE_FARMI_SYNC_PREVIEW:'true',VITE_FARMI_VERIFIED_BACKUPS:'false',VITE_FARMI_CURRENT_BACKUP_EXPORT:'false',VITE_FARMI_SYNC_BOOTSTRAP_CANDIDATE:'false'};
  // Typecheck and compile only into this separate profile's generated web folder.
  run(process.execPath,[join(root,'node_modules','typescript','bin','tsc'),'-b'],root,child);
  run(process.execPath,[join(root,'node_modules','vite','bin','vite.js'),'build','--outDir',dist,'--emptyOutDir'],root,child);
  if(!existsSync(join(dist,'index.html')))throw Error('No se generó interfaz.');
  writeFileSync(manifest,JSON.stringify({version:1,checksum,key:sha(key),files:files(dist)})+'\n');
  console.log('Interfaz de copia local compilada. No se activó la sincronización.');
  return;
 }
 const expected=JSON.stringify({version:1,checksum,key:sha(key),files:files(dist)})+'\n';
 if(!existsSync(manifest)||readFileSync(manifest,'utf8')!==expected)throw Error('Compila y verifica esta copia antes de abrirla.');
 const server=createLocalServer({staticRoot:dist,snapshotPreview:true});
 server.on('error',()=>{console.error('El puerto 4181 no está disponible.');process.exitCode=1;});
 server.listen(4181,'127.0.0.1',()=>console.log('Abre '+web+' · Copia inicial de solo lectura. Sincronización pendiente.'));
 let checking=false;
 const check=setInterval(async()=>{
  if(checking)return;checking=true;
  try{await verifyHeldRestoreProfile(root);}
  catch{
   clearInterval(check);server.close();
   // Only stop this exact separate profile. Do not delete its volumes.
   spawnSync('supabase',['stop'],{cwd,env,encoding:'utf8',timeout:120000,windowsHide:true});
   console.error('La copia dejó de cumplir el aislamiento. Se solicitó detener el perfil separado.');process.exitCode=1;
  }finally{checking=false;}
 },60000);
 server.on('close',()=>clearInterval(check));
}
try{await main();}catch{console.error('La vista de copia local no se inició. Comprueba el perfil, la red y la compilación.');process.exitCode=1;}
