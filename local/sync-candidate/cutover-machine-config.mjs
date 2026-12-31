// Local trust package contains only verified public trust and administrator UUID.
// Private key and cloud refresh tokens are kept with Windows DPAPI.
import {lstat,readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {publicKey} from '../local-lib.mjs';
import {parseMachineTrust} from './sync-worker-runtime.mjs';
import {canonical} from './signed-frame.mjs';
import {validCutoverManifest} from './cutover-proof.mjs';
import {createProtectedDevice,loadProtectedDevice} from './device-key-store.mjs';
const ensure=(ok,m)=>{if(!ok)throw Error(m)},uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const fields=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k.slice().sort().join(',');
export function validateInstallTrust(x){
 ensure(fields(x,['format','admin','trust','auth'])&&x.format==='farmi-sync-install-trust-v1'&&uuid(x.admin),'Paquete de confianza inválido');
 const trust=parseMachineTrust(x.trust);
 ensure(fields(x.auth,['format','authOrigin','publicKey'])&&x.auth.format==='farmi-sync-cloud-auth-v1'&&x.auth.authOrigin==='https://euqvcpoicbyzdhemzlwu.supabase.co','Proyecto Testing no corresponde');
 publicKey(x.auth.publicKey);return {admin:x.admin,trust,auth:x.auth};
}
async function readStrict(path){
 const st=await lstat(path);ensure(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<12000,'Registro de confianza inválido');return JSON.parse(await readFile(path,'utf8'));
}
async function writeOnce(path,value){
 try{await writeFile(path,canonical(value)+'\n',{flag:'wx',mode:0o600});}
 catch(e){if(e.code!=='EEXIST')throw e;ensure(canonical(await readStrict(path))===canonical(value),'Registro de confianza diferente; no se sustituye');}
}
export async function prepareMachineTrust(directory,bundle,{protect,unprotect}={}){
 const config=validateInstallTrust(bundle);
 await mkdir(directory,{recursive:true,mode:0o700});const dir=await lstat(directory);ensure(dir.isDirectory()&&!dir.isSymbolicLink(),'Directorio de confianza inválido');
 await writeOnce(join(directory,'install-trust.json'),bundle);
 await writeOnce(join(directory,'cloud-trust.json'),bundle.trust);
 await writeOnce(join(directory,'cloud-auth.json'),bundle.auth);
 let identity;
 try{await lstat(join(directory,'device-key.json'));identity=await loadProtectedDevice({directory,unprotect});}
 catch(e){if(e.code!=='ENOENT')throw e;identity=await createProtectedDevice({directory,protect});}
 return {...config,identity};
}
export async function loadMachineTrust(directory,{unprotect}={}){
 const bundle=await readStrict(join(directory,'install-trust.json')),config=validateInstallTrust(bundle);
 ensure(canonical(await readStrict(join(directory,'cloud-trust.json')))===canonical(bundle.trust)&&canonical(await readStrict(join(directory,'cloud-auth.json')))===canonical(bundle.auth),'Archivos de confianza cambiaron');
 return {...config,identity:await loadProtectedDevice({directory,unprotect})};
}

export function validateActiveReceipt(config,m){
 ensure(validCutoverManifest(m)&&m.admin===config.admin&&m.device===config.identity.device&&m.deviceFingerprint===config.identity.fingerprint&&m.cloudFingerprint===config.trust.cloudFingerprint&&m.cloudOrigin===config.trust.cloudOrigin,'Comprobante activo no corresponde al equipo');
 return m;
}
export async function storeActiveReceipt(directory,config,manifest){validateActiveReceipt(config,manifest);await writeOnce(join(directory,'activation-receipt.json'),manifest);}
export async function readActiveReceipt(directory,config){return validateActiveReceipt(config,await readStrict(join(directory,'activation-receipt.json')));}
