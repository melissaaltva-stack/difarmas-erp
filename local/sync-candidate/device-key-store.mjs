// Candidate device key custody. Windows DPAPI CurrentUser protects the
// private key; there is deliberately no plaintext/non-Windows fallback.
import {generateKeyPairSync,createPrivateKey,createPublicKey,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {publicFingerprint} from './signed-frame.mjs';
const file='device-key.json',format='farmi-sync-protected-device-v1';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
async function directorySafe(path,create=false){
 const dir=resolve(path);
 if(create)await mkdir(dir,{recursive:true,mode:0o700});
 const st=await lstat(dir);ensure(st.isDirectory()&&!st.isSymbolicLink(),'Invalid protected device directory');return dir;
}
function dpapi(bytes,decrypt){
 ensure(process.platform==='win32','Windows DPAPI is required');
 const method=decrypt?'Unprotect':'Protect';
 const script=`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $data=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $entropy=[Text.Encoding]::UTF8.GetBytes('DIFARMAS-FarmiSync-v1'); $result=$null; try { $result=[Security.Cryptography.ProtectedData]::${method}($data,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($result)) } finally { [Array]::Clear($data,0,$data.Length); if($result -ne $null){[Array]::Clear($result,0,$result.Length)} }`;
 const encoded=Buffer.from(script,'utf16le').toString('base64');
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',encoded],{input:bytes.toString('base64'),encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:65536});
 ensure(r.status===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(r.stdout??''),'DPAPI could not protect device material');
 const result=Buffer.from(r.stdout,'base64');ensure(result.length>0&&result.length<=8192,'Invalid protected device material');return result;
}
export const protectWindowsDeviceKey=bytes=>dpapi(bytes,false);
export const unprotectWindowsDeviceKey=bytes=>dpapi(bytes,true);
export function windowsDeviceDirectory(){
 ensure(process.platform==='win32'&&process.env.LOCALAPPDATA,'Windows local profile unavailable');
 return join(process.env.LOCALAPPDATA,'DIFARMAS-FarmiSync-v1');
}
export async function createProtectedDevice({directory,protect=protectWindowsDeviceKey}){
 const dir=await directorySafe(directory,true);
 const path=join(dir,file);
 try{await lstat(path);throw Error('Device record already exists; rotation requires authorization');}catch(e){if(e.code!=='ENOENT')throw e;}
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),device=randomUUID(),fingerprint=publicFingerprint(publicKey);
 const raw=privateKey.export({format:'der',type:'pkcs8'});let encrypted;
 try{encrypted=await protect(raw);ensure(Buffer.isBuffer(encrypted)&&encrypted.length>0&&encrypted.length<=8192&&!encrypted.equals(raw),'Device key was not protected');}
 finally{raw.fill(0);}
 const record={format,device,publicSpkiHex:publicKey.export({format:'der',type:'spki'}).toString('hex'),fingerprint,encryptedPrivateKey:encrypted.toString('base64')};
 await writeFile(path,JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
 return {device,fingerprint,publicKey,privateKey};
}
export async function loadProtectedDevice({directory,unprotect=unprotectWindowsDeviceKey}){
 const dir=await directorySafe(directory),path=join(dir,file),st=await lstat(path);
 ensure(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<20000,'Invalid protected device file');
 const record=JSON.parse(await readFile(path,'utf8'));
 ensure(record?.format===format&&uuid(record.device)&&typeof record.encryptedPrivateKey==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(record.encryptedPrivateKey),'Invalid protected record');
 const cipher=Buffer.from(record.encryptedPrivateKey,'base64');ensure(cipher.length<=8192&&cipher.toString('base64')===record.encryptedPrivateKey,'Invalid protected key encoding');
 const raw=await unprotect(cipher);let privateKey;
 try{privateKey=createPrivateKey({key:raw,format:'der',type:'pkcs8'});}finally{raw.fill(0);}
 const publicKey=createPublicKey(privateKey),fingerprint=publicFingerprint(publicKey);
 ensure(fingerprint===record.fingerprint&&publicKey.export({format:'der',type:'spki'}).toString('hex')===record.publicSpkiHex,'Device public key mismatch');
 return {device:record.device,fingerprint,publicKey,privateKey};
}
