import {sameCutoverManifest,validCutoverManifest} from './cutover-proof.mjs';
const ensure=(v,m)=>{if(!v)throw Error(m)},uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
export function validTransferReceipt(r){return !!(r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).sort().join(',')==='actorId,bytes,checksum,createdAt,exportId'&&uuid(r.actorId)&&uuid(r.exportId)&&typeof r.checksum==='string'&&/^[a-f0-9]{64}$/.test(r.checksum)&&Number.isSafeInteger(r.bytes)&&r.bytes>0&&r.bytes<=64*1024*1024&&Number.isFinite(Date.parse(r.createdAt)));}
export async function activateRestoredProfile({cloud,admin,receipt,accessToken,devicePublicSpkiHex,openLocal}){
 ensure(uuid(admin)&&validTransferReceipt(receipt)&&receipt.actorId===admin,'Comprobante no corresponde a la cuenta autorizada');
 ensure(typeof accessToken==='string'&&accessToken.length>0&&typeof openLocal==='function'&&/^302a300506032b6570032100[a-f0-9]{64}$/.test(devicePublicSpkiHex),'Credenciales del equipo no confirmadas');
 const m=await cloud.cutoverManifest(admin,receipt.exportId,accessToken);
 ensure(validCutoverManifest(m)&&m.admin===admin&&m.exportId===receipt.exportId&&m.bytes===receipt.bytes&&m.checksum===receipt.checksum,'Comprobante no coincide con el manifiesto firmado');
 const rpc=await openLocal(m);
 const ready=await rpc('farmi_sync_cutover_local_prepare_candidate',{p_manifest:m,p_spki_hex:devicePublicSpkiHex});
 ensure(sameCutoverManifest(m,ready),'La preparación local no fue confirmada');
 // The only call that can release the cloud freeze is AFTER durable exact
 // target prepare. If a response is lost, repeat same manifest on restart.
 const active=await cloud.activateCutover(m,accessToken);
 ensure(sameCutoverManifest(m,active),'Confirmación de la nube no coincide');
 const completed=await rpc('farmi_sync_cutover_local_complete_candidate',{p_manifest:active});
 ensure(sameCutoverManifest(m,completed),'Confirmación local no coincide');
 const state=await rpc('farmi_sync_cutover_local_state_candidate');
 ensure(state?.phase==='active'&&sameCutoverManifest(state.manifest,m),'La activación local aún no se confirmó');
 return {active:true,manifest:m};
}
