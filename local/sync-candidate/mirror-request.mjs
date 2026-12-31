// Signed, bounded READ request for the cloud outbox. Replays cannot mutate
// data; every response packet is separately signed and checked by the device.
import {createPublicKey,randomUUID,sign,verify} from 'node:crypto';
import {canonical,publicFingerprint} from './signed-frame.mjs';
const format='farmi-sync-mirror-pull-v1';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const int=(v,min=0)=>Number.isSafeInteger(v)&&v>=min;
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===keys.slice().sort().join('\0');
const keys=['device','audience','epoch','after','limit','requestId','issuedAt','expiresAt'];
function check(b){
 if(!fields(b,keys)||!uuid(b.device)||typeof b.audience!=='string'||!(/^[A-Za-z0-9._-]{3,100}$/).test(b.audience)||!int(b.epoch)||!int(b.after)||!int(b.limit,1)||b.limit>50||!uuid(b.requestId)||!int(b.issuedAt)||!int(b.expiresAt)||b.expiresAt<=b.issuedAt||b.expiresAt-b.issuedAt>60000)throw Error('Invalid mirror pull');
}
export function signMirrorPull(input,privateKey,now){
 if(!fields(input,['device','audience','epoch','after','limit'])||privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')throw Error('Invalid mirror pull signer');
 const body={...input,requestId:randomUUID(),issuedAt:now,expiresAt:now+60000};check(body);
 const frame={format,body};return {...frame,signature:sign(null,Buffer.from(canonical(frame)),privateKey).toString('base64url')};
}
export function verifyMirrorPull(frame,trust){
 if(!fields(frame,['format','body','signature'])||frame.format!==format||typeof frame.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(frame.signature))throw Error('Invalid mirror pull frame');
 const p=trust.publicKey?.type==='public'?trust.publicKey:createPublicKey(trust.publicKey);
 if(p.asymmetricKeyType!=='ed25519'||publicFingerprint(p)!==trust.fingerprint)throw Error('Pinned device key mismatch');
 const sig=Buffer.from(frame.signature,'base64url');
 if(sig.length!==64||sig.toString('base64url')!==frame.signature||!verify(null,Buffer.from(canonical({format,body:frame.body})),p,sig))throw Error('Invalid mirror pull signature');
 const b=frame.body;check(b);
 if(b.device!==trust.device||b.audience!==trust.audience)throw Error('Mirror pull context mismatch');
 if(!int(trust.now)||trust.now<b.issuedAt||trust.now>=b.expiresAt)throw Error('Mirror pull expired');
 return b;
}
