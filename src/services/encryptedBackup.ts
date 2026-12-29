import {verifyCurrentBackup,type CurrentBackupExport} from './verifiedBackupExport';
// Versioned interoperable format. All business data and source metadata are
// encrypted on the operator's device; passphrase never enters any RPC.
export const encryptedBackupFormat='farmi-local-encrypted-backup-v1';
export const backupKdfIterations=600000;
export const maxEncryptedBackupFileBytes=96*1024*1024;
const maxPlain=64*1024*1024;
const aad=new TextEncoder().encode(encryptedBackupFormat);
export type EncryptedCurrentBackup={format:typeof encryptedBackupFormat;kdf:'PBKDF2-SHA256';iterations:number;cipher:'AES-256-GCM';salt:string;iv:string;ciphertext:string};
const validPass=(pass:string)=>typeof pass==='string'&&Array.from(pass).length>=12&&pass.length<=1024;
function cryptoApi(){if(!globalThis.crypto?.subtle)throw Error('El cifrado necesita un navegador seguro.');return globalThis.crypto;}
function encode(bytes:Uint8Array){const parts:string[]=[];for(let i=0;i<bytes.length;i+=32768)parts.push(String.fromCharCode(...bytes.subarray(i,i+32768)));return btoa(parts.join(''));}
function decode(text:unknown,max:number){
 if(typeof text!=='string'||!text.length||text.length>4*Math.ceil(max/3)||text.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(text))throw Error('Formato de copia cifrada inválido.');
 const raw=atob(text);if(raw.length>max)throw Error('Copia demasiado grande.');
 const bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes;
}
async function derive(pass:string,salt:Uint8Array<ArrayBuffer>){
 if(!validPass(pass))throw Error('Usa una frase de al menos 12 caracteres y guárdala por separado.');
 const crypto=cryptoApi(),material=new TextEncoder().encode(pass);
 try{const key=await crypto.subtle.importKey('raw',material,'PBKDF2',false,['deriveKey']);return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:backupKdfIterations},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}finally{material.fill(0);}
}
export async function encryptCurrentBackup(value:CurrentBackupExport,pass:string):Promise<EncryptedCurrentBackup>{
 if(!validPass(pass))throw Error('Usa una frase de al menos 12 caracteres.');
 const verified=await verifyCurrentBackup(value),bytes=new TextEncoder().encode(JSON.stringify(verified));
 if(bytes.length>maxPlain)throw Error('Copia demasiado grande para cifrar en el navegador.');
 const crypto=cryptoApi(),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 try{
  const key=await derive(pass,salt),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,bytes);
  const result={format:encryptedBackupFormat,kdf:'PBKDF2-SHA256',iterations:backupKdfIterations,cipher:'AES-256-GCM',salt:encode(salt),iv:encode(iv),ciphertext:encode(new Uint8Array(cipher))} as const;
  // Prove the actual generated ciphertext can decrypt and preserves exact text.
  const restored=await decryptCurrentBackup(result,pass);
  if(restored.checksum!==verified.checksum||restored.id!==verified.id||restored.payloadText!==verified.payloadText||restored.invoiceCount!==verified.invoiceCount)throw Error('No se confirmó la copia cifrada.');
  return result;
 }finally{bytes.fill(0);}
}
export async function decryptCurrentBackup(value:unknown,pass:string):Promise<CurrentBackupExport>{
 try{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error();
  const r=value as Record<string,unknown>;
  if(r.format!==encryptedBackupFormat||r.kdf!=='PBKDF2-SHA256'||r.iterations!==backupKdfIterations||r.cipher!=='AES-256-GCM')throw Error();
  const salt=decode(r.salt,16),iv=decode(r.iv,12),cipher=decode(r.ciphertext,maxPlain+16);
  if(salt.length!==16||iv.length!==12||cipher.length<17)throw Error();
  const key=await derive(pass,salt);
  const data=new Uint8Array(await cryptoApi().subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,cipher));
  try{return await verifyCurrentBackup(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data)));}finally{data.fill(0);}
 }catch{throw Error('No se pudo verificar la copia cifrada. Comprueba la frase y el archivo.');}
}
