// Shared closed manifest vocabulary; browser stages UTF-8 bytes, never a
// partial business transaction. A final whole-content SHA-256 is verified
// by the SQL dispatcher before any commercial mutation.
export const chunkBytes=196608,maxStagedBytes=67108864;
const kinds=new Set(['catalog.batch','catalog.save','pos.product.edit','pos.sale','purchase.receive','workspace.records','workspace.personal','document.commit','inventory.maintenance','inventory.transfer','inventory.lots','inventory.loss','finance.patch','settlement.record','supplier.return','sale.return','customer.create']);
export const stagedKind=k=>kinds.has(k);
export function validManifest(m){return !!m&&typeof m==='object'&&!Array.isArray(m)&&Object.keys(m).sort().join(',')==='bytes,chunks,sha256'&&typeof m.sha256==='string'&&/^[a-f0-9]{64}$/.test(m.sha256)&&Number.isSafeInteger(m.bytes)&&m.bytes>=1&&m.bytes<=maxStagedBytes&&m.chunks===Math.ceil(m.bytes/chunkBytes);}
export function validChunk(m,i,chunk){
 if(!validManifest(m)||!Number.isSafeInteger(i)||i<0||i>=m.chunks||typeof chunk!=='string'||! /^[A-Za-z0-9+/]+={0,2}$/.test(chunk))return false;
 const bytes=Math.min(chunkBytes,m.bytes-i*chunkBytes),padding=bytes%3===0?0:3-bytes%3;
 return chunk.length===Math.ceil(bytes/3)*4&&(padding===0?!chunk.endsWith('='):padding===1?chunk.endsWith('=')&&!chunk.endsWith('=='):chunk.endsWith('=='));
}
export function manifestOf(packet){
 const p=packet?.payload;if(!p||!Object.prototype.hasOwnProperty.call(p,'staged'))return null;
 if(!stagedKind(packet.kind)||Object.keys(p).join(',')!=='staged'||!validManifest(p.staged))throw Error('Invalid staged packet');return p.staged;
}
