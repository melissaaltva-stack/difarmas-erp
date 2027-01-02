import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyRestoreNetworkInspection,RESTORE_NETWORK,RESTORE_PROJECT,RESTORE_PORTS} from './restore-network.mjs';
function fixture(){
 const name=x=>'supabase_'+x+'_'+RESTORE_PROJECT;
 const names=['db','kong','studio','inbucket'].map(name);
 const n={Name:RESTORE_NETWORK,Id:'synthetic-loopback-network',Driver:'bridge',Options:{'com.docker.network.bridge.host_binding_ipv4':'127.0.0.1'},Containers:Object.fromEntries(names.map((Name,i)=>[i,{Name}]))};
 const c=names.map((Name,i)=>({Name:'/'+Name,State:{Running:true},NetworkSettings:{Networks:{[RESTORE_NETWORK]:{NetworkID:n.Id}},Ports:{'1234/tcp':[{HostIp:'127.0.0.1',HostPort:String(RESTORE_PORTS[i])}]}}}));
 return [n,c];
}
test('exact separate restore profile and loopback-only published ports',()=>{assert.deepEqual(verifyRestoreNetworkInspection(...fixture()).ports,RESTORE_PORTS)});
test('wildcard, missing port, unexpected container or second network blocks import',()=>{
 for(const mutate of [
  (n,c)=>c[0].NetworkSettings.Ports['1234/tcp'][0].HostIp='0.0.0.0',
  (n,c)=>c[1].NetworkSettings.Ports['1234/tcp'][0].HostIp='::',
  (n,c)=>c[2].NetworkSettings.Ports={},
  (n,c)=>n.Containers[4]={Name:'unrelated'},
  (n,c)=>c[0].NetworkSettings.Networks.other={NetworkID:'unexpected'},
  (n,c)=>n.Options={}
 ]){
  const [n,c]=fixture();mutate(n,c);
  assert.throws(()=>verifyRestoreNetworkInspection(n,c));
 }
});

test('Windows timeouts are accepted only with complete loopback listener proof before and after probes',async()=>{
 const {verifyRestoreHostProof}=await import('./restore-network.mjs');
 const sockets=RESTORE_PORTS.flatMap(LocalPort=>['127.0.0.1','::1'].map(LocalAddress=>({LocalPort,LocalAddress})));
 const proof={platform:'win32',windowsBefore:sockets,windowsAfter:sockets,local:RESTORE_PORTS.map(()=> 'reachable'),other:Array(8).fill('timeout')};
 assert.doesNotThrow(()=>verifyRestoreHostProof(proof));
 for(const override of [
  {platform:'linux'},
  {windowsBefore:[]},
  {windowsBefore:sockets.filter(s=>s.LocalPort!==15422)},
  {windowsAfter:[...sockets,{LocalAddress:'0.0.0.0',LocalPort:15421}]},
  {windowsAfter:[...sockets,{LocalAddress:'::',LocalPort:15424}]},
  {windowsAfter:sockets.filter(s=>s.LocalPort!==15424)},
  {other:['reachable',...proof.other.slice(1)]},
  {other:['unknown',...proof.other.slice(1)]},
  {local:['timeout',...proof.local.slice(1)]}
 ])assert.throws(()=>verifyRestoreHostProof({...proof,...override}));
 assert.doesNotThrow(()=>verifyRestoreHostProof({...proof,platform:'linux',other:Array(8).fill('refused')}));
});
