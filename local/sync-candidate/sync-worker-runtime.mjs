// Windows machine-side runtime assembly. Never provisions, pairs, grants,
// starts a database or changes the original 4180 installation. The dedicated
// restored profile must already have been authorized and bound to this device.
import {spawnSync} from 'node:child_process';
import {createPublicKey} from 'node:crypto';
import {readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {localChildEnv,prepareRestoreProfile} from '../local-lib.mjs';
import {auditRestoreNetwork} from './restore-network.mjs';
import {windowsDeviceDirectory,loadProtectedDevice} from './device-key-store.mjs';
import {openTestingCloudSessionVault} from './cloud-session-vault.mjs';
import {publicFingerprint} from './signed-frame.mjs';
import {createGatewayClient} from './gateway-client.mjs';
import {createBoundLocalRuntime} from './sync-worker.mjs';
import {validCutoverManifest,sameCutoverManifest} from './cutover-proof.mjs';
const api='http://127.0.0.1:15421',issuer='farmi-testing-sync';
const ensure=(ok,message)=>{if(!ok)throw Error(message)};
export function parseMachineTrust(record){
 ensure(record&&typeof record==='object'&&Object.keys(record).sort().join(',')==='cloudFingerprint,cloudOrigin,cloudSpkiHex,format'&&record.format==='farmi-sync-trust-v1','Invalid machine trust configuration');
 const url=new URL(record.cloudOrigin);
 ensure(url.protocol==='https:'&&url.origin===record.cloudOrigin&&typeof record.cloudSpkiHex==='string'&&/^302a300506032b6570032100[a-f0-9]{64}$/.test(record.cloudSpkiHex),'Invalid pinned HTTPS origin or public key');
 const cloudPublicKey=createPublicKey({key:Buffer.from(record.cloudSpkiHex,'hex'),format:'der',type:'spki'});
 ensure(publicFingerprint(cloudPublicKey)===record.cloudFingerprint,'Pinned cloud key mismatch');
 return {cloudOrigin:url.origin,cloudFingerprint:record.cloudFingerprint,cloudPublicKey};
}
async function readTrust(dir){
 const p=join(dir,'cloud-trust.json'),st=await lstat(p);
 ensure(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<4096,'Invalid machine trust file');
 return parseMachineTrust(JSON.parse(await readFile(p,'utf8')));
}
function localCredentials(cwd){
 const r=spawnSync('supabase',['status','-o','json'],{cwd,encoding:'utf8',env:localChildEnv(),windowsHide:true,timeout:30000,maxBuffer:1024*1024});
 ensure(r.status===0,'Dedicated local profile unavailable');
 const info=JSON.parse(r.stdout),url=new URL(info.API_URL??info.api_url);
 ensure(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)&&url.port==='15421'&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash,'Unexpected local synchronization API');
 const secret=info.SECRET_KEY??info.SERVICE_ROLE_KEY??info.service_role_key;
 ensure(typeof secret==='string'&&secret.length>20,'Local service credentials unavailable');
 return secret;
}
async function readCloudAuthConfig(dir){
 const p=join(dir,'cloud-auth.json');let st;
 try{st=await lstat(p)}catch(e){if(e.code==='ENOENT')return null;throw e}
 ensure(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<4096,'Invalid cloud Auth configuration');
 const record=JSON.parse(await readFile(p,'utf8'));
 ensure(record?.format==='farmi-sync-cloud-auth-v1'&&Object.keys(record).sort().join(',')==='authOrigin,format,publicKey','Invalid cloud Auth configuration');
 return record;
}
export async function openWindowsBoundSyncRuntime(root){
 const directory=windowsDeviceDirectory(),identity=await loadProtectedDevice({directory});
 const trust=await readTrust(directory);
 const existing=join(root,'.farmi-local-restore-v1','manifest.json'),st=await lstat(existing);
 ensure(st.isFile()&&!st.isSymbolicLink(),'Dedicated restored profile required');
 const cwd=prepareRestoreProfile(root);
 let verifiedAt=0,pending;
 async function audit(){
  if(Date.now()-verifiedAt<15000)return true;
  if(!pending)pending=auditRestoreNetwork().then(result=>{ensure(result.verified===true,'Dedicated network not verified');verifiedAt=Date.now();return true;}).finally(()=>{pending=undefined});
  return pending;
 }
 await audit();
 const {openLocalWorkerAdapter,createLocalSupabaseMutationGateway}=await import('./local-worker-adapter.mjs');
 const serviceKey=localCredentials(cwd),local=openLocalWorkerAdapter(api,serviceKey);
 const activation=await local.cutoverState();
 ensure(activation?.phase==='active'&&validCutoverManifest(activation.manifest)&&activation.manifest.device===identity.device&&activation.manifest.deviceFingerprint===identity.fingerprint&&activation.manifest.cloudFingerprint===trust.cloudFingerprint&&activation.manifest.cloudOrigin===trust.cloudOrigin,'Signed initial cutover must be completed before the active UI starts');
 const receiptPath=join(directory,'activation-receipt.json'),receiptStat=await lstat(receiptPath);
 ensure(receiptStat.isFile()&&!receiptStat.isSymbolicLink()&&receiptStat.size>0&&receiptStat.size<12000,'Activation receipt missing or invalid');
 ensure(sameCutoverManifest(JSON.parse(await readFile(receiptPath,'utf8')),activation.manifest),'Activation receipt does not match database');
 const cloud=createGatewayClient({origin:trust.cloudOrigin,issuer,device:identity.device,devicePrivateKey:identity.privateKey,cloudPublicKey:trust.cloudPublicKey,cloudFingerprint:trust.cloudFingerprint});
 const cloudAuth=await readCloudAuthConfig(directory);
 const vault=cloudAuth?await openTestingCloudSessionVault({directory,device:identity.device,authOrigin:cloudAuth.authOrigin,publicKey:cloudAuth.publicKey}):undefined;
 const mutation=createLocalSupabaseMutationGateway({apiUrl:api,serviceKey,device:identity.device,cloudPublicKey:trust.cloudPublicKey,cloudFingerprint:trust.cloudFingerprint});
 return createBoundLocalRuntime({identity,...trust,local,cloud,mutation,audit,vault,getCloudAccessToken:vault?.getAccessToken});
}
