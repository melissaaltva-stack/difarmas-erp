// Restart only an already-activated isolated Docker profile. No restore,
// reset, creation of a blank DB, deletion of volumes, or operation on 4180.
import {spawnSync,spawn} from 'node:child_process';
import {lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {prepareRestoreProfile,localChildEnv} from '../local-lib.mjs';
import {auditRestoreNetwork,assertLocalDockerEngine,RESTORE_NETWORK,RESTORE_PROJECT} from './restore-network.mjs';
import {loadMachineTrust,readActiveReceipt} from './cutover-machine-config.mjs';
import {windowsDeviceDirectory} from './device-key-store.mjs';
import {openWindowsBoundSyncRuntime} from './sync-worker-runtime.mjs';
const root=process.cwd(),env=localChildEnv(),web='http://127.0.0.1:4181';
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
function cmd(bin,args,options={}){
 const r=spawnSync(bin,args,{env,cwd:root,encoding:'utf8',timeout:30000,windowsHide:true,maxBuffer:4*1024*1024,...options});
 ensure(r.status===0,'No se confirmó el comando del perfil activado');return r.stdout.trim();
}
async function main(){
 ensure(process.platform==='win32','Usa el perfil Windows');
 const directory=windowsDeviceDirectory(),config=await loadMachineTrust(directory);
 await readActiveReceipt(directory,config);
 const marker=await lstat(join(root,'.farmi-local-restore-v1','manifest.json'));ensure(marker.isFile()&&!marker.isSymbolicLink(),'No se encuentra el perfil activado');
 const cwd=prepareRestoreProfile(root);assertLocalDockerEngine();
 const names=cmd('docker',['volume','ls','--format','{{.Name}}']).split(/\r?\n/);
 ensure(names.includes('supabase_db_'+RESTORE_PROJECT),'No existe el volumen original activado; no se iniciará una base vacía');
 const networkName=cmd('docker',['network','ls','--filter','name=^'+RESTORE_NETWORK+'$','--format','{{.Name}}']);
 if(!networkName)cmd('docker',['network','create','--driver','bridge','--opt','com.docker.network.bridge.host_binding_ipv4=127.0.0.1',RESTORE_NETWORK]);
 else ensure(networkName===RESTORE_NETWORK,'Red local ambigua');
 const [network]=JSON.parse(cmd('docker',['network','inspect',RESTORE_NETWORK]));
 ensure(network.Name===RESTORE_NETWORK&&network.Driver==='bridge'&&network.Options?.['com.docker.network.bridge.host_binding_ipv4']==='127.0.0.1','Red de Docker no aislada');
 let started=false;
 try{
  if(!Object.keys(network.Containers??{}).length){started=true;cmd('supabase',['start','--network-id',RESTORE_NETWORK],{cwd,timeout:600000});}
  await auditRestoreNetwork();
  // This validates matching device, pinned source, and active cutover in DB;
  // it does not require internet, so an authorized offline turn can resume.
  await openWindowsBoundSyncRuntime(root);
 }catch(e){if(started)try{cmd('supabase',['stop'],{cwd,timeout:120000})}catch{}throw e;}
 const manifestPath=join(cwd,'web-active-candidate-manifest.json');
 let built=false;
 try{
  const r=JSON.parse(await readFile(manifestPath,'utf8')),commit=cmd('git',['rev-parse','HEAD']);
  built=r?.version===2&&r.commit===commit;
 }catch{}
 const activeEnv={...env,FARMI_SYNC_ACTIVE_UI_CANDIDATE_ENABLED:'true'};
 if(!built)cmd(process.execPath,['local/sync-candidate/active-preview.mjs','build'],{env:activeEnv,timeout:240000});
 // Refuse an occupied port before starting. Never open another process's UI.
 await new Promise((resolve,reject)=>{const probe=createServer();probe.once('error',reject);probe.listen(4181,'127.0.0.1',()=>probe.close(e=>e?reject(e):resolve()));});
 const child=spawn(process.execPath,['local/sync-candidate/active-preview.mjs','serve'],{cwd:root,env:activeEnv,stdio:'inherit',windowsHide:false});
 let spawnError;
 const exited=new Promise(resolve=>{child.once('error',e=>{spawnError=e;resolve();});child.once('exit',resolve);});
 const stop=()=>child.kill('SIGTERM');process.once('SIGINT',stop);process.once('SIGTERM',stop);
 try{
  let ready=false;for(let i=0;i<60&&child.exitCode===null&&!spawnError;i++){const r=await fetch(web,{signal:AbortSignal.timeout(1000),redirect:'error'}).catch(()=>null);if(r?.ok){ready=true;break;}await delay(500);}
  ensure(ready&&!spawnError&&child.exitCode===null,'La interfaz local activada no respondió');
  // Open only the literal Local URL; no sensitive values are passed to shell.
  cmd('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Start-Process 'http://127.0.0.1:4181'"]);
  await exited;if(spawnError)throw spawnError;
 }finally{if(child.exitCode===null)child.kill('SIGTERM');}
}
try{await main()}catch{console.error('Farmi Local no se pudo iniciar de forma segura. Conserva la base y comprueba Docker Desktop o solicita revisión. No se eliminó ningún volumen.');process.exitCode=1;}
