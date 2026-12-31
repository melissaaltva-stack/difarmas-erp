// Persistent, domain-separated, metadata-only cutover proofs. No passwords,
// business records, time-based releases, or generic signing instructions.
import {createPublicKey,sign,verify} from 'node:crypto';
import {canonical,publicFingerprint} from './signed-frame.mjs';
const FORMAT='farmi-sync-cutover-proof-v1',MANIFEST='farmi-sync-cutover-manifest-v1';
const fields=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('\0')===k.slice().sort().join('\0');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const ensure=(ok,msg='Invalid cutover proof')=>{if(!ok)throw Error(msg)};
const issuer=x=>typeof x==='string'&&/^[a-zA-Z0-9._-]{3,100}$/.test(x);
const type=x=>['manifest','ready','active'].includes(x);
function exactOrigin(x){try{const u=new URL(x);return u.protocol==='https:'&&u.origin===x&&!u.username&&!u.password&&!u.search&&!u.hash&&/^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/.test(x)}catch{return false}}
export function validCutoverManifest(m){
 return !!(fields(m,['format','ticket','admin','device','deviceFingerprint','cloudFingerprint','cloudOrigin','epoch','digest','exportId','checksum','bytes'])
 &&m.format===MANIFEST&&uuid(m.ticket)&&uuid(m.admin)&&uuid(m.device)&&uuid(m.exportId)&&hex(m.deviceFingerprint)&&hex(m.cloudFingerprint)&&hex(m.digest)&&hex(m.checksum)&&exactOrigin(m.cloudOrigin)&&m.epoch===0&&Number.isSafeInteger(m.bytes)&&m.bytes>=1&&m.bytes<=64*1024*1024);
}
export function sameCutoverManifest(a,b){return validCutoverManifest(a)&&validCutoverManifest(b)&&canonical(a)===canonical(b);}
function frameBody(kind,cloudIssuer,manifest){
 ensure(type(kind)&&issuer(cloudIssuer)&&validCutoverManifest(manifest)&&cloudIssuer!==manifest.device);
 return {format:FORMAT,kind,issuer:kind==='ready'?manifest.device:cloudIssuer,audience:kind==='ready'?cloudIssuer:manifest.device,manifest};
}
export function signCutoverProof(kind,cloudIssuer,manifest,key){
 const body=frameBody(kind,cloudIssuer,manifest);
 ensure(key?.type==='private'&&key.asymmetricKeyType==='ed25519');
 ensure(publicFingerprint(createPublicKey(key))===(kind==='ready'?manifest.deviceFingerprint:manifest.cloudFingerprint),'Cutover signer mismatch');
 return {...body,signature:sign(null,Buffer.from(canonical(body)),key).toString('base64url')};
}
export function verifyCutoverProof(frame,{kind,issuer:cloudIssuer,device,cloudFingerprint,deviceFingerprint,cloudOrigin,expectedManifest,publicKey}){
 ensure(fields(frame,['format','kind','issuer','audience','manifest','signature'])&&frame.format===FORMAT&&frame.kind===kind&&typeof frame.signature==='string'&&/^[a-zA-Z0-9_-]{86}$/.test(frame.signature));
 const m=frame.manifest,body=frameBody(kind,cloudIssuer,m);
 ensure(frame.issuer===body.issuer&&frame.audience===body.audience&&m.device===device&&m.cloudFingerprint===cloudFingerprint&&m.deviceFingerprint===deviceFingerprint&&m.cloudOrigin===cloudOrigin);
 if(expectedManifest!==undefined)ensure(sameCutoverManifest(expectedManifest,m),'Cutover manifest mismatch');
 const key=publicKey?.type==='public'?publicKey:createPublicKey(publicKey),sig=Buffer.from(frame.signature,'base64url');
 ensure(key.asymmetricKeyType==='ed25519'&&publicFingerprint(key)===(kind==='ready'?deviceFingerprint:cloudFingerprint)&&sig.length===64&&sig.toString('base64url')===frame.signature&&verify(null,Buffer.from(canonical(body)),key,sig),'Invalid cutover signature');
 return m;
}
