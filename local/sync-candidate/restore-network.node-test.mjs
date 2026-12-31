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
