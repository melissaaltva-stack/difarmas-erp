// Candidate mutual proof for pairing. The trusted server verifies a real
// administrator session before issuance and consumes the nonce in the same
// SQL transaction that registers the device. This module performs no I/O.
import {createHash,createPublicKey,randomBytes,randomUUID,sign,verify} from 'node:crypto';
import {canonical,publicFingerprint} from './signed-frame.mjs';
const challengeFormat='farmi-sync-device-challenge-v1',responseFormat='farmi-sync-device-response-v1',ttl=5*60*1000;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const issuer=x=>typeof x==='string'&&/^[a-zA-Z0-9._-]{3,100}$/.test(x);
const fields=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('\0')===keys.slice().sort().join('\0');
const time=x=>Number.isSafeInteger(x)&&x>=0;
const hash=x=>createHash('sha256').update(x).digest('hex');
const data=x=>Buffer.from(canonical(x),'utf8');
function pub(k){const p=k?.type==='public'?k:createPublicKey(k);if(p.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519 public key');return p;}
function priv(k){if(k?.type!=='private'||k.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519 private key');return k;}
function nonce(x){if(typeof x!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(x))throw Error('Invalid challenge nonce');const b=Buffer.from(x,'base64url');if(b.length!==32||b.toString('base64url')!==x)throw Error('Invalid challenge nonce');return b;}
function signed(format,body,key){const frame={format,body};return {...frame,signature:sign(null,data(frame),priv(key)).toString('base64url')};}
function validateSignature(frame,key,format){
 if(!fields(frame,['format','body','signature'])||frame.format!==format||typeof frame.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(frame.signature))throw Error('Invalid pairing frame shape');
 const sig=Buffer.from(frame.signature,'base64url');if(sig.length!==64||sig.toString('base64url')!==frame.signature||!verify(null,data({format,body:frame.body}),pub(key),sig))throw Error('Invalid pairing signature');
}
function validateChallenge(challenge,trust){
 const cloud=pub(trust?.cloudPublicKey);
 if(!hex(trust.cloudFingerprint)||publicFingerprint(cloud)!==trust.cloudFingerprint)throw Error('Pinned cloud key mismatch');
 validateSignature(challenge,cloud,challengeFormat);
 const b=challenge.body;
 if(!fields(b,['issuer','admin','device','challengeId','nonce','fingerprint','issuedAt','expiresAt'])||!issuer(b.issuer)||!uuid(b.admin)||!uuid(b.device)||!uuid(b.challengeId)||!hex(b.fingerprint)||!time(b.issuedAt)||!time(b.expiresAt)||b.expiresAt<=b.issuedAt||b.expiresAt-b.issuedAt>ttl)throw Error('Invalid pairing challenge');
 if(b.admin!==trust.admin||b.device!==trust.device||b.issuer!==trust.issuer)throw Error('Pairing context mismatch');
 if(!time(trust.now)||trust.now<b.issuedAt||trust.now>=b.expiresAt)throw Error('Pairing challenge expired or not yet valid');
 return {body:b,nonce:nonce(b.nonce)};
}
export function issuePairingChallenge(request,cloudPrivateKey,now){
 if(!fields(request,['issuer','admin','device','publicKey'])||!issuer(request.issuer)||!uuid(request.admin)||!uuid(request.device)||!time(now)||!time(now+ttl))throw Error('Invalid pairing request');
 const deviceKey=pub(request.publicKey),raw=randomBytes(32),body={issuer:request.issuer,admin:request.admin,device:request.device,challengeId:randomUUID(),nonce:raw.toString('base64url'),fingerprint:publicFingerprint(deviceKey),issuedAt:now,expiresAt:now+ttl};
 return {challenge:signed(challengeFormat,body,cloudPrivateKey),nonceHash:createHash('sha256').update(raw).digest(),publicSpki:deviceKey.export({format:'der',type:'spki'})};
}
export function answerPairingChallenge(challenge,trust,devicePrivateKey){
 const {body}=validateChallenge(challenge,trust),key=priv(devicePrivateKey);
 if(publicFingerprint(createPublicKey(key))!==body.fingerprint)throw Error('Device key mismatch');
 const response={issuer:body.issuer,admin:body.admin,device:body.device,challengeId:body.challengeId,nonce:body.nonce,challengeDigest:hash(data(challenge))};
 return signed(responseFormat,response,key);
}
export function verifyPairingResponse(challenge,response,trust,proposedDevicePublicKey){
 const {body,nonce:raw}=validateChallenge(challenge,trust),key=pub(proposedDevicePublicKey);
 if(publicFingerprint(key)!==body.fingerprint)throw Error('Device key mismatch');
 validateSignature(response,key,responseFormat);
 const expected={issuer:body.issuer,admin:body.admin,device:body.device,challengeId:body.challengeId,nonce:body.nonce,challengeDigest:hash(data(challenge))};
 if(canonical(response.body)!==canonical(expected))throw Error('Pairing challenge response context mismatch');
 return {admin:body.admin,device:body.device,challengeId:body.challengeId,nonce:raw,fingerprint:body.fingerprint};
}
