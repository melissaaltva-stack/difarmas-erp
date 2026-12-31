// A device-signed request bound to the verified cloud actor and frozen
// semantic baseline; timestamps allow re-signing the same durable intent.
import {createPublicKey,sign,verify} from 'node:crypto';
import {canonical,publicFingerprint} from './signed-frame.mjs';
import {commandKinds} from './command-kinds.mjs';
const format='farmi-sync-online-intent-v1';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const safeInt=n=>Number.isSafeInteger(n)&&n>=0;
const fields=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===ks.slice().sort().join('\0');
function checkIntent(t){
 if(!fields(t,['operationId','actor','device','epoch','lastSequence','baselineDigest','kind','payload'])||![t.operationId,t.actor,t.device].every(uuid)||!safeInt(t.epoch)||!safeInt(t.lastSequence)||!(/^[a-f0-9]{64}$/).test(t.baselineDigest)||!commandKinds.includes(t.kind)||!t.payload||typeof t.payload!=='object'||Array.isArray(t.payload)||Buffer.byteLength(canonical(t))>1100000)throw Error('Invalid online intent');
}
function checkBody(b){
 if(!fields(b,['intent','audience','purpose','issuedAt','expiresAt'])||!['enqueue','cancel'].includes(b.purpose)||typeof b.audience!=='string'||!(/^[A-Za-z0-9._-]{3,100}$/).test(b.audience)||!safeInt(b.issuedAt)||!safeInt(b.expiresAt)||b.expiresAt<=b.issuedAt||b.expiresAt-b.issuedAt>60000)throw Error('Invalid online request');
 checkIntent(b.intent);
}
export function signOnlineIntent(intent,audience,privateKey,now,purpose='enqueue'){
 if(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')throw Error('Invalid online signer');
 const body={intent,audience,purpose,issuedAt:now,expiresAt:now+60000};checkBody(body);
 const frame={format,body};return {...frame,signature:sign(null,Buffer.from(canonical(frame)),privateKey).toString('base64url')};
}
export function verifyOnlineIntent(frame,trust){
 if(!fields(frame,['format','body','signature'])||frame.format!==format||typeof frame.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(frame.signature))throw Error('Invalid online frame');
 checkBody(frame.body);
 const p=trust.publicKey?.type==='public'?trust.publicKey:createPublicKey(trust.publicKey);
 if(p.asymmetricKeyType!=='ed25519'||publicFingerprint(p)!==trust.fingerprint)throw Error('Pinned device mismatch');
 const sig=Buffer.from(frame.signature,'base64url');if(sig.length!==64||sig.toString('base64url')!==frame.signature||!verify(null,Buffer.from(canonical({format,body:frame.body})),p,sig))throw Error('Invalid online device proof');
 const {intent,audience,purpose,issuedAt,expiresAt}=frame.body;
 if(intent.device!==trust.device||intent.actor!==trust.actor||audience!==trust.audience||purpose!==(trust.purpose??'enqueue')||!safeInt(trust.now)||trust.now<issuedAt||trust.now>=expiresAt)throw Error('Online request context mismatch');
 return intent;
}

const dispositionFormat='farmi-sync-online-cancellation-v1';
export function signOnlineCancellation(intent,issuer,privateKey){
 checkIntent(intent);
 const frame={format:dispositionFormat,issuer,audience:intent.device,intent};
 return {...frame,signature:sign(null,Buffer.from(canonical(frame)),privateKey).toString('base64url')};
}
export function verifyOnlineCancellation(frame,intent,trust){
 checkIntent(intent);
 if(!fields(frame,['format','issuer','audience','intent','signature'])||frame.format!==dispositionFormat||frame.issuer!==trust.issuer||frame.audience!==intent.device||canonical(frame.intent)!==canonical(intent)||typeof frame.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(frame.signature))throw Error('Online cancellation mismatch');
 const p=trust.publicKey?.type==='public'?trust.publicKey:createPublicKey(trust.publicKey),sig=Buffer.from(frame.signature,'base64url');
 if(p.asymmetricKeyType!=='ed25519'||publicFingerprint(p)!==trust.fingerprint||sig.length!==64||sig.toString('base64url')!==frame.signature||!verify(null,Buffer.from(canonical({format:frame.format,issuer:frame.issuer,audience:frame.audience,intent:frame.intent})),p,sig))throw Error('Invalid cancellation proof');
 return frame.intent;
}
