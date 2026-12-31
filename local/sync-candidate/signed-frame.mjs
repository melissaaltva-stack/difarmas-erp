// Candidate network framing; private keys never travel in frames. This module
// alone is NOT device enrollment, TLS, actor delegation, or activation.
import {createHash,createPublicKey,sign,verify} from 'node:crypto';
const format='farmi-sync-signed-frame-v1';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hex=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const int=(v,min=0)=>Number.isSafeInteger(v)&&v>=min;
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===keys.slice().sort().join('\0');
export function canonical(value){
 function c(v,depth){
  if(depth>40)throw Error('Frame body exceeds nesting limit');
  if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);
  if(typeof v==='number'){
   if(!Number.isFinite(v)||Math.abs(v)>Number.MAX_SAFE_INTEGER)throw Error('Unsafe numeric value');return JSON.stringify(v);
  }
  if(Array.isArray(v)){if(Object.keys(v).length!==v.length||Array.from({length:v.length},(_,i)=>i).some(i=>!Object.hasOwn(v,i)))throw Error('Non-JSON array');return '['+v.map(x=>c(x,depth+1)).join(',')+']';}
  if(v&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)){
   const keys=Object.keys(v).sort();
   if(keys.some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('Non-JSON key');
   return '{'+keys.map(k=>JSON.stringify(k)+':'+c(v[k],depth+1)).join(',')+'}';
  }
  throw Error('Non-JSON value');
 }
 const out=c(value,0);if(Buffer.byteLength(out)>2*1024*1024)throw Error('Frame exceeds size limit');return out;
}
function edPublic(k){const p=k?.type==='public'?k:createPublicKey(k);if(p.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519 key');return p;}
export function publicFingerprint(k){return createHash('sha256').update(edPublic(k).export({format:'der',type:'spki'})).digest('hex')}
function context(o){
 if(!o||!['operation','receipt','grant','seal','release'].includes(o.kind)||!['cloud-to-local','local-to-cloud'].includes(o.direction)||!['issuer','audience'].every(k=>typeof o[k]==='string'&&/^[A-Za-z0-9._-]{3,100}$/.test(o[k]))||o.issuer===o.audience)throw Error('Invalid frame context');
 return {format,issuer:o.issuer,audience:o.audience,kind:o.kind,direction:o.direction};
}
function bodyCheck(b,o){
 const forward=o.direction==='local-to-cloud',device=o.kind==='operation'?(forward?o.issuer:o.audience):o.kind==='receipt'?(forward?o.audience:o.issuer):o.kind==='seal'?o.issuer:o.audience;
 if(!b||!uuid(b.device)||b.device!==device)throw Error('Device mismatch');
 if(!int(b.epoch))throw Error('Invalid frame body epoch');
 if(o.kind==='operation'){
  const expected=['operationId','device','epoch','sequence','actor','kind','payload','preDigest','postDigest',...(!forward?['direction']:[])];
  if(!fields(b,expected)||(!forward&&b.direction!=='cloud-to-local')||!uuid(b.operationId)||!uuid(b.actor)||!int(b.sequence,1)||!['pos.sale','customer.create','purchase.receive','cash.open','cash.close','cash.movement','inventory.loss','settlement.record','sale.return','workspace.records','catalog.save','pos.product.edit','document.commit','inventory.transfer'].includes(b.kind)||!b.payload||typeof b.payload!=='object'||Array.isArray(b.payload)||!hex(b.preDigest)||!hex(b.postDigest))throw Error('Invalid frame body operation');
 }else if(o.kind==='receipt'){
  if(!fields(b,['operationId','device','epoch','sequence','packetHash','postDigest'])||!uuid(b.operationId)||!int(b.sequence,1)||!hex(b.packetHash)||!hex(b.postDigest))throw Error('Invalid frame body receipt');
 }else if(o.kind==='grant'){
  if(!forward||!fields(b,['device','epoch','requestId','admin','baselineDigest','lastSequence'])||!uuid(b.requestId)||!uuid(b.admin)||!hex(b.baselineDigest)||!int(b.lastSequence))throw Error('Invalid frame body grant');
 }else if(o.kind==='seal'){
  if(!forward||!fields(b,['device','epoch','lastSequence','packetDigest','stateDigests','globalDigest'])||!int(b.lastSequence)||!hex(b.packetDigest)||!hex(b.globalDigest)||!b.stateDigests||Object.entries(b.stateDigests).some(([k,v])=>!uuid(k)||!hex(v)))throw Error('Invalid frame body seal');
 }else if(!forward||!fields(b,['device','epoch','releasedEpoch','sealHash'])||!int(b.releasedEpoch)||b.releasedEpoch!==b.epoch+1||!hex(b.sealHash))throw Error('Invalid frame body release');
}
export function signFrame(body,opts,privateKey){
 const ctx=context(opts);bodyCheck(body,ctx);
 if(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519 private key');
 const frame={...ctx,body};return {...frame,signature:sign(null,Buffer.from(canonical(frame),'utf8'),privateKey).toString('base64url')};
}
export function verifyFrame(frame,expected){
 const ctx=context(expected);
 if(!fields(frame,['format','issuer','audience','kind','direction','body','signature']))throw Error('Invalid frame shape');
 for(const k of Object.keys(ctx))if(frame[k]!==ctx[k])throw Error('Frame context mismatch');
 const pub=edPublic(expected.publicKey);if(!hex(expected.fingerprint)||publicFingerprint(pub)!==expected.fingerprint)throw Error('Pinned key mismatch');
 if(typeof frame.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(frame.signature))throw Error('Invalid frame signature');
 const sig=Buffer.from(frame.signature,'base64url');if(sig.length!==64||sig.toString('base64url')!==frame.signature)throw Error('Invalid frame signature');
 if(!verify(null,Buffer.from(canonical({...ctx,body:frame.body}),'utf8'),pub,sig))throw Error('Invalid frame signature');
 bodyCheck(frame.body,ctx);return frame.body;
}
