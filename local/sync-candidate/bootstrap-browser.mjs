// Browser-safe candidate custody. No Node APIs, output contains ciphertext
// only. Deliberately no download/UI or endpoint activation yet.
import {tableClasses} from './bootstrap-coverage.mjs';
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const max=64*1024*1024,format='farmi-sync-bootstrap-encrypted-v1',iterations=600000;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===keys.slice().sort().join('\0');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
function cryptoApi(){if(!globalThis.crypto?.subtle)throw Error('Secure browser required');return globalThis.crypto;}
async function sha(text){const b=encoder.encode(text);try{return Array.from(new Uint8Array(await cryptoApi().subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');}finally{b.fill(0);}}
function b64(bytes){const pieces=[];for(let i=0;i<bytes.length;i+=32768)pieces.push(String.fromCharCode(...bytes.subarray(i,i+32768)));return btoa(pieces.join(''));}
async function checkSection(s,included){
 if(!exact(s,included?['count','sha256','rowsText']:['count','sha256'])||!Number.isSafeInteger(s.count)||s.count<0||!hex(s.sha256))throw Error('Section integrity mismatch');
 if(included&&(typeof s.rowsText!=='string'||encoder.encode(s.rowsText).length>max||await sha(s.rowsText)!==s.sha256))throw Error('Section integrity mismatch');
 if(included){const rows=JSON.parse(s.rowsText);if(!Array.isArray(rows)||rows.length!==s.count||rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Section integrity mismatch');}
}
export async function encryptBrowserBootstrap(response,receipt,phrase){
 if(!exact(response,['exportId','envelope'])||!uuid(response.exportId)||!exact(receipt,['exportId','actorId','checksum','bytes','createdAt'])||receipt.exportId!==response.exportId||!uuid(receipt.actorId)||!hex(receipt.checksum)||!Number.isSafeInteger(receipt.bytes)||receipt.bytes<1||receipt.bytes>max||!Number.isFinite(Date.parse(receipt.createdAt)))throw Error('Export receipt mismatch');
 const e=response.envelope;
 if(!exact(e,['format','payloadText','checksum'])||e.format!=='farmi-sync-bootstrap-envelope-v1'||e.checksum!==receipt.checksum||typeof e.payloadText!=='string'||encoder.encode(e.payloadText).length!==receipt.bytes||await sha(e.payloadText)!==receipt.checksum)throw Error('Bootstrap integrity mismatch');
 const p=JSON.parse(e.payloadText);
 if(!exact(p,['format','createdAt','createdBy','tables','derived','policy','excluded','accounts'])||p.format!=='farmi-sync-bootstrap-v1'||p.createdBy!==receipt.actorId||!Number.isFinite(Date.parse(p.createdAt))||!exact(p.tables,tableClasses.authoritative)||!exact(p.derived,tableClasses.derived)||!exact(p.policy,tableClasses.localPolicy)||!Array.isArray(p.excluded)||p.excluded.slice().sort().join('\0')!==tableClasses.excluded.slice().sort().join('\0'))throw Error('Schema coverage mismatch');
 for(const s of Object.values(p.tables))await checkSection(s,true);
 for(const s of Object.values(p.policy))await checkSection(s,true);
 for(const s of Object.values(p.derived))await checkSection(s,false);
 await checkSection(p.accounts,true);
 if(typeof phrase!=='string'||Array.from(phrase).length<12||phrase.length>1024)throw Error('Use a private phrase of at least 12 characters');
 const c=cryptoApi(),salt=c.getRandomValues(new Uint8Array(16)),iv=c.getRandomValues(new Uint8Array(12)),material=encoder.encode(phrase);
 let plaintext,restored;
 try{
  const imported=await c.subtle.importKey('raw',material,'PBKDF2',false,['deriveKey']);
  const key=await c.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},imported,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const encoded=JSON.stringify(e);plaintext=encoder.encode(encoded);
  if(plaintext.length>max*2)throw Error('Encrypted snapshot exceeds limit');
  const params={name:'AES-GCM',iv,tagLength:128,additionalData:encoder.encode(format)};
  const ciphertext=new Uint8Array(await c.subtle.encrypt(params,key,plaintext));
  restored=new Uint8Array(await c.subtle.decrypt(params,key,ciphertext));
  if(decoder.decode(restored)!==encoded)throw Error('Encrypted custody roundtrip mismatch');
  return {format,kdf:'PBKDF2-SHA256',iterations,cipher:'AES-256-GCM',salt:b64(salt),iv:b64(iv),ciphertext:b64(ciphertext)};
 }finally{material.fill(0);plaintext?.fill(0);restored?.fill(0);}
}

// Client is the authenticated source only. No service key, data upload, or
// passphrase in a network call. The caller may save this result, not plaintext.
export async function readAndEncryptBootstrap(client,userId,phrase){
 if(!uuid(userId))throw Error('Invalid session');
 if(typeof phrase!=='string'||Array.from(phrase).length<12||phrase.length>1024)throw Error('Use a private phrase of at least 12 characters');
 const checkSession=async()=>{
  const r=await client.auth.getUser();
  if(r.error||r.data?.user?.id!==userId)throw Error('Source session changed');
 };
 await checkSession();
 const r=await client.rpc('farmi_sync_bootstrap_export_candidate');
 await checkSession();
 if(r.error||!uuid(r.data?.exportId))throw Error('Unable to prepare authorized source export');
 const m=await client.rpc('farmi_sync_bootstrap_receipt_candidate',{p_export_id:r.data.exportId});
 await checkSession();
 if(m.error||m.data?.actorId!==userId)throw Error('Unable to confirm source receipt');
 const encrypted=await encryptBrowserBootstrap(r.data,m.data,phrase);
 await checkSession();
 return {format:'farmi-sync-transfer-file-v1',receipt:m.data,encrypted};
}
