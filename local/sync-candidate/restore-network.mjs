// Candidate read-only guard for the distinct restore profile. It does not
// configure the host firewall, start or stop Docker, or touch an existing ERP.
// Only the literal local project, network and ports are accepted.
import {spawnSync} from 'node:child_process';
import {networkInterfaces} from 'node:os';
import {connect} from 'node:net';
import {pathToFileURL} from 'node:url';
import {checkDockerEndpoint,localChildEnv} from '../local-lib.mjs';
export const RESTORE_NETWORK='farmi-restore-loopback-v1';
export const RESTORE_PROJECT='farmi-testing-restore-isolated-v1';
export const RESTORE_PORTS=[15421,15422,15423,15424];
const suffix='_'+RESTORE_PROJECT;
const loopback=ip=>ip==='127.0.0.1'||ip==='::1';
function requireCondition(ok,msg){if(!ok)throw Error(msg)}
export function verifyRestoreNetworkInspection(network,containers){
 requireCondition(network?.Name===RESTORE_NETWORK&&network.Driver==='bridge'&&network.Options?.['com.docker.network.bridge.host_binding_ipv4']==='127.0.0.1','Dedicated loopback Docker network required');
 requireCondition(Array.isArray(containers)&&containers.length>0,'No restore containers found');
 const names=Object.values(network.Containers??{}).map(c=>c.Name).sort();
 const inspected=containers.map(c=>String(c.Name??'').replace(/^\//,'')).sort();
 requireCondition(names.length===inspected.length&&names.every((n,i)=>n===inspected[i]&&n.startsWith('supabase_')&&n.endsWith(suffix)),'Unexpected container in restore network');
 requireCondition(inspected.includes('supabase_db'+suffix)&&inspected.includes('supabase_kong'+suffix),'Restore database or API missing');
 const seen=new Set();
 for(const c of containers){
  requireCondition(c.State?.Running===true&&Object.keys(c.NetworkSettings?.Networks??{}).length===1&&c.NetworkSettings.Networks[RESTORE_NETWORK]?.NetworkID===network.Id,'Container is not isolated');
  for(const binds of Object.values(c.NetworkSettings.Ports??{})){
   if(binds===null)continue;
   requireCondition(Array.isArray(binds)&&binds.length>0,'Unknown port binding');
   for(const b of binds){
    const port=Number(b.HostPort);
    requireCondition(loopback(b.HostIp)&&RESTORE_PORTS.includes(port),'Restore service published outside the expected loopback ports');
    seen.add(port);
   }
  }
 }
 requireCondition(RESTORE_PORTS.every(x=>seen.has(x)),'Restore port mapping missing');
 return {verified:true,ports:[...seen].sort((a,b)=>a-b)};
}
function docker(args){
 const r=spawnSync('docker',args,{env:localChildEnv(),encoding:'utf8',timeout:30000,windowsHide:true,maxBuffer:4*1024*1024});
 if(r.status!==0)throw Error('Unable to inspect the exact local Docker profile');
 return r.stdout.trim();
}
function probe(host,port){
 return new Promise(resolve=>{
  const c=connect({host,port});let done=false;
  const finish=x=>{if(done)return;done=true;c.destroy();resolve(x)};
  c.setTimeout(1200);
  c.once('connect',()=>finish('reachable'));c.once('timeout',()=>finish('timeout'));c.once('error',e=>finish(e.code==='ECONNREFUSED'?'refused':'unknown'));
 });
}
export function assertLocalDockerEngine(){
 // DOCKER_HOST may override the context. Reject an explicitly remote engine
 // even if the effective context is a different one.
 if(process.env.DOCKER_HOST)checkDockerEndpoint(process.env.DOCKER_HOST);
 const ctx=docker(['context','show']),context=JSON.parse(docker(['context','inspect',ctx]));
 requireCondition(context.length===1,'Docker context ambiguous');
 checkDockerEndpoint(context[0]?.Endpoints?.docker?.Host);
 return true;
}
// Docker Desktop on Windows may silently drop connections to host LAN or WSL
// addresses rather than reject them. A timeout alone is NOT evidence of safety.
// Require complete OS-level loopback listener evidence before AND after
// probes, in addition to the unchanged Docker metadata check. Never accept
// a successful non-loopback connection or an unknown connection error.
function verifyWindowsListeners(sockets){
 requireCondition(Array.isArray(sockets)&&sockets.length>=RESTORE_PORTS.length&&sockets.every(s=>s&&loopback(s.LocalAddress)&&RESTORE_PORTS.includes(s.LocalPort))&&RESTORE_PORTS.every(p=>sockets.some(s=>s.LocalPort===p)),'Windows listeners missing or not exclusively loopback');
}
function readWindowsListeners(){
 const ps=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in @(15421,15422,15423,15424) } | Select-Object LocalAddress,LocalPort | ConvertTo-Json -Compress'],{encoding:'utf8',timeout:30000,windowsHide:true});
 requireCondition(ps.status===0,'Windows listening address check failed');
 const sockets=ps.stdout.trim()?JSON.parse(ps.stdout):[];
 const records=Array.isArray(sockets)?sockets:[sockets];
 verifyWindowsListeners(records);return records;
}
export function verifyRestoreHostProof({platform,windowsBefore,windowsAfter,local,other}){
 requireCondition(Array.isArray(local)&&local.length===RESTORE_PORTS.length&&local.every(x=>x==='reachable'),'Restore loopback port unavailable');
 if(platform==='win32'){verifyWindowsListeners(windowsBefore);verifyWindowsListeners(windowsAfter);}
 requireCondition(Array.isArray(other)&&other.length%RESTORE_PORTS.length===0&&other.every(x=>x==='refused'||(platform==='win32'&&x==='timeout')),'Restore ports reachable or unverified on another host interface');
 return {verified:true,nonLoopbackTimeouts:other.filter(x=>x==='timeout').length};
}
export async function auditRestoreNetwork(){
 assertLocalDockerEngine();
 const network=JSON.parse(docker(['network','inspect',RESTORE_NETWORK]));
 requireCondition(network.length===1,'Docker network ambiguous');
 const names=Object.values(network[0].Containers??{}).map(c=>c.Name);
 requireCondition(names.length>0&&names.every(n=>n.startsWith('supabase_')&&n.endsWith(suffix)),'Unexpected Docker profile');
 const result=verifyRestoreNetworkInspection(network[0],JSON.parse(docker(['inspect',...names])));
 const windowsBefore=process.platform==='win32'?readWindowsListeners():null;
 const addresses=new Set(Object.values(networkInterfaces()).flat().filter(a=>a&&!a.internal&&a.family==='IPv4').map(a=>a.address));
 const local=await Promise.all(RESTORE_PORTS.map(p=>probe('127.0.0.1',p)));
 const other=await Promise.all([...addresses].flatMap(a=>RESTORE_PORTS.map(p=>probe(a,p))));
 const windowsAfter=process.platform==='win32'?readWindowsListeners():null;
 const proof=verifyRestoreHostProof({platform:process.platform,windowsBefore,windowsAfter,local,other});
 return {...result,nonLoopbackInterfacesChecked:addresses.size,nonLoopbackTimeouts:proof.nonLoopbackTimeouts};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const r=await auditRestoreNetwork();console.log('Dedicated restore loopback ports verified: '+r.ports.join(', ')+'; non-loopback IPv4 interfaces checked: '+r.nonLoopbackInterfacesChecked+'; timeouts with verified Windows loopback listeners: '+r.nonLoopbackTimeouts);}
 catch(e){console.error(e.message);process.exitCode=1}
}
