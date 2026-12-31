import {randomUUID,createPublicKey,sign,verify} from 'node:crypto';
import {canonical,publicFingerprint} from './signed-frame.mjs';
const format='farmi-sync-mirror-chunk-v1',uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x),int=x=>Number.isSafeInteger(x)&&x>=0;
const fields=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k.slice().sort().join(',');
const ensure=(ok)=>{if(!ok)throw Error('Invalid signed mirror chunk request');};
function check(b){ensure(fields(b,['device','audience','epoch','operationId','index','requestId','issuedAt','expiresAt'])&&uuid(b.device)&&uuid(b.operationId)&&uuid(b.requestId)&&typeof b.audience==='string'&&/^[A-Za-z0-9._-]{3,100}$/.test(b.audience)&&int(b.epoch)&&int(b.index)&&b.index<342&&int(b.issuedAt)&&int(b.expiresAt)&&b.expiresAt>b.issuedAt&&b.expiresAt-b.issuedAt<=60000);}
export function signMirrorChunk(input,key,now){
 ensure(fields(input,['device','audience','epoch','operationId','index'])&&key?.type==='private'&&key.asymmetricKeyType==='ed25519');
 const body={...input,requestId:randomUUID(),issuedAt:now,expiresAt:now+60000};check(body);const frame={format,body};return {...frame,signature:sign(null,Buffer.from(canonical(frame)),key).toString('base64url')};
}
export function verifyMirrorChunk(frame,trust){
 ensure(fields(frame,['format','body','signature'])&&frame.format===format&&typeof frame.signature==='string'&&/^[A-Za-z0-9_-]{86}$/.test(frame.signature));check(frame.body);
 const key=trust.publicKey?.type==='public'?trust.publicKey:createPublicKey(trust.publicKey),sig=Buffer.from(frame.signature,'base64url');
 ensure(key.asymmetricKeyType==='ed25519'&&publicFingerprint(key)===trust.fingerprint&&sig.length===64&&sig.toString('base64url')===frame.signature&&verify(null,Buffer.from(canonical({format,body:frame.body})),key,sig));
 ensure(frame.body.device===trust.device&&frame.body.audience===trust.audience&&int(trust.now)&&trust.now>=frame.body.issuedAt&&trust.now<frame.body.expiresAt);return frame.body;
}
