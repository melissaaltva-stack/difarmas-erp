// Candidate signed device handoff requests. The administrator must also
// authenticate for a new lease; recovery only returns that device's existing
// active lease, never assigns a new one.
import {createPublicKey,randomUUID,sign,verify} from 'node:crypto';
import {canonical,publicFingerprint} from './signed-frame.mjs';
const format='farmi-sync-handoff-request-v1';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===keys.slice().sort().join('\0');
const common=['device','audience','requestId','action','issuedAt','expiresAt'];
function validate(b){
 if(!b||!uuid(b.device)||!uuid(b.requestId)||typeof b.audience!=='string'||!(/^[A-Za-z0-9._-]{3,100}$/).test(b.audience)||!int(b.issuedAt)||!int(b.expiresAt)||b.expiresAt<=b.issuedAt||b.expiresAt-b.issuedAt>60000)throw Error('Invalid handoff request');
 if(b.action==='acquire'||b.action==='cancel'){
  if(!fields(b,[...common,'admin','epoch','lastSequence','baselineDigest'])||!uuid(b.admin)||!int(b.epoch)||!int(b.lastSequence)||!hex(b.baselineDigest))throw Error('Invalid handoff acquisition');
 }else if(b.action==='recover'){if(!fields(b,common))throw Error('Invalid handoff recovery');}
 else throw Error('Invalid handoff action');
}
function signed(body,key){validate(body);if(key?.type!=='private'||key.asymmetricKeyType!=='ed25519')throw Error('Invalid device key');const frame={format,body};return {...frame,signature:sign(null,Buffer.from(canonical(frame)),key).toString('base64url')};}
export function signHandoffAcquire(input,key,now){if(!fields(input,['device','audience','admin','epoch','lastSequence','baselineDigest']))throw Error('Invalid handoff acquisition');return signed({...input,requestId:randomUUID(),action:'acquire',issuedAt:now,expiresAt:now+60000},key);}
export function signHandoffRecovery(input,key,now){if(!fields(input,['device','audience','requestId']))throw Error('Invalid handoff recovery');return signed({...input,action:'recover',issuedAt:now,expiresAt:now+60000},key);}
export function verifyHandoffRequest(frame,trust){
 if(!fields(frame,['format','body','signature'])||frame.format!==format||typeof frame.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(frame.signature))throw Error('Invalid handoff frame');
 const p=trust.publicKey?.type==='public'?trust.publicKey:createPublicKey(trust.publicKey);
 if(p.asymmetricKeyType!=='ed25519'||publicFingerprint(p)!==trust.fingerprint)throw Error('Pinned device key mismatch');
 const sig=Buffer.from(frame.signature,'base64url');if(sig.length!==64||sig.toString('base64url')!==frame.signature||!verify(null,Buffer.from(canonical({format,body:frame.body})),p,sig))throw Error('Invalid handoff signature');
 const b=frame.body;validate(b);
 if(b.device!==trust.device||b.audience!==trust.audience)throw Error('Handoff context mismatch');
 if(!int(trust.now)||trust.now<b.issuedAt||trust.now>=b.expiresAt)throw Error('Handoff request expired');
 return b;
}

// Re-sign only the exact previously authenticated, durable acquisition.
// No changed request ID or baseline and no automatic new grant.
export function refreshHandoffAcquire(frame,key,now){
 const b=verifyHandoffRequest(frame,{device:frame?.body?.device,audience:frame?.body?.audience,publicKey:createPublicKey(key),fingerprint:publicFingerprint(createPublicKey(key)),now:frame?.body?.issuedAt});
 if(b.action!=='acquire')throw Error('Expected stored acquisition');
 return signed({...b,issuedAt:now,expiresAt:now+60000},key);
}

export function signHandoffCancel(frame,key,now){
 const b=verifyHandoffRequest(frame,{device:frame?.body?.device,audience:frame?.body?.audience,publicKey:createPublicKey(key),fingerprint:publicFingerprint(createPublicKey(key)),now:frame?.body?.issuedAt});
 if(b.action!=='acquire')throw Error('Expected stored acquisition');
 return signed({...b,action:'cancel',issuedAt:now,expiresAt:now+60000},key);
}
