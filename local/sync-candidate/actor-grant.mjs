// Candidate actor delegation contract, not a login system. The caller MUST
// obtain verified session identity and live policy from the central server.
// A device signature alone never authorizes a commercial action.
import {createPublicKey,randomUUID,sign,verify} from 'node:crypto';
import {canonical,publicFingerprint} from './signed-frame.mjs';
const FORMAT='farmi-sync-actor-grant-v1',TTL=24*60*60*1000;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===keys.slice().sort().join('\0');
const roleModules={
 Supervisor:['ventas','facturacion_estandar','clientes','cotizaciones','compras','finanzas','cuentas_cobrar','cuentas_pagar','inventario','proveedores','contabilidad','reportes','rrhh'],
 Ventas:['ventas','facturacion_estandar','clientes','cotizaciones'],
 Compras:['compras','proveedores','inventario'],Finanzas:['facturacion_estandar','compras','finanzas','cuentas_cobrar','cuentas_pagar','contabilidad','reportes'],'Solo lectura':[]
};
const commandModules={'pos.sale':['ventas'],'customer.create':['clientes','ventas','facturacion_estandar','cotizaciones'],'purchase.receive':['compras'],'cash.open':['ventas'],'cash.close':['ventas'],'cash.movement':['ventas','finanzas'],'inventory.loss':[],'sale.return':['ventas','facturacion_estandar'],'settlement.record':['finanzas','cuentas_cobrar','cuentas_pagar','clientes','ventas'],'workspace.records':['clientes','cotizaciones','proveedores','compras','finanzas','contabilidad','ventas','inventario','configuracion','dashboard'],'catalog.save':['inventario'],'pos.product.edit':['ventas'],'document.commit':['ventas','facturacion_estandar'],'inventory.transfer':['inventario'],'inventory.maintenance':['inventario'],'supplier.return':['compras','proveedores']};
const bodyKeys=['grantId','actor','device','epoch','allowedKinds','issuedAt','expiresAt'];
function active(p){if(!p||!uuid(p.id)||p.active!==true||p.banned===true||!['Administrador',...Object.keys(roleModules)].includes(p.role))throw Error('Actor inactive or unavailable')}
function permits(p,kind){const needs=commandModules[kind];return !!needs&&(p.role==='Administrador'||needs.some(k=>roleModules[p.role]?.includes(k)&&Array.isArray(p.permissions)&&p.permissions.includes(k)))}
function time(t){return Number.isSafeInteger(t)&&t>=0;}
function validBody(b){
 if(!fields(b,bodyKeys)||!uuid(b.grantId)||!uuid(b.actor)||!uuid(b.device)||!time(b.epoch)||!time(b.issuedAt)||!time(b.expiresAt)||b.expiresAt<=b.issuedAt||b.expiresAt-b.issuedAt>TTL||!Array.isArray(b.allowedKinds)||b.allowedKinds.length===0||new Set(b.allowedKinds).size!==b.allowedKinds.length||b.allowedKinds.some(k=>!Object.hasOwn(commandModules,k)))throw Error('Invalid actor grant');
}
export function issueActorGrant(verifiedPrincipal,request,privateKey,now){
 active(verifiedPrincipal);
 if(!fields(request,['actor','device','epoch','allowedKinds'])||request.actor!==verifiedPrincipal.id)throw Error('Actor mismatch');
 if(!Array.isArray(request.allowedKinds)||!request.allowedKinds.length||request.allowedKinds.some(k=>!permits(verifiedPrincipal,k)))throw Error('Command not permitted');
 if(!time(now)||!time(now+TTL)||privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')throw Error('Invalid grant issuer');
 const body={grantId:randomUUID(),actor:request.actor,device:request.device,epoch:request.epoch,allowedKinds:[...request.allowedKinds].sort(),issuedAt:now,expiresAt:now+TTL};
 return signRegisteredActorGrant(body,privateKey);
}
// The trusted gateway signs exactly the body returned by the database.
export function signRegisteredActorGrant(body,privateKey){
 validBody(body);if(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')throw Error('Invalid grant issuer');
 const message={format:FORMAT,body};return {...message,signature:sign(null,Buffer.from(canonical(message),'utf8'),privateKey).toString('base64url')};
}
// Cryptographic verification ONLY. The gateway must additionally make the
// transaction-bound database check before accepting any operation.
export function verifyActorGrantSignature(packet,grant,trust){
 if(!fields(grant,['format','body','signature'])||grant.format!==FORMAT||typeof grant.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(grant.signature))throw Error('Invalid actor grant signature');
 const pub=trust?.publicKey?.type==='public'?trust.publicKey:createPublicKey(trust?.publicKey);
 if(pub.asymmetricKeyType!=='ed25519'||publicFingerprint(pub)!==trust.fingerprint)throw Error('Pinned actor grant key mismatch');
 const sig=Buffer.from(grant.signature,'base64url');
 if(sig.length!==64||sig.toString('base64url')!==grant.signature||!verify(null,Buffer.from(canonical({format:FORMAT,body:grant.body}),'utf8'),pub,sig))throw Error('Invalid actor grant signature');
 const b=grant.body;validBody(b);
 if(!time(trust.now)||trust.now<b.issuedAt||trust.now>b.expiresAt)throw Error('Actor grant expired or not yet valid; request renewed authorization');
 if(packet.actor!==b.actor)throw Error('Actor mismatch');
 if(packet.device!==b.device||trust.expectedDevice!==b.device)throw Error('Device mismatch');
 if(packet.epoch!==b.epoch||trust.expectedEpoch!==b.epoch)throw Error('Epoch mismatch');
 if(!b.allowedKinds.includes(packet.kind))throw Error('Command not permitted');
 return b;
}
export function authorizeActorPacket(packet,grant,trust,livePrincipal,isRevoked){
 const b=verifyActorGrantSignature(packet,grant,trust);
 if(typeof isRevoked!=='function')throw Error('Revocation check required');
 const revoked=isRevoked(b.grantId,b.actor,b.device);
 if(revoked!==false)throw Error('Actor grant revoked or status unavailable');
 active(livePrincipal);if(livePrincipal.id!==b.actor)throw Error('Actor mismatch');
 if(!b.allowedKinds.includes(packet.kind)||!permits(livePrincipal,packet.kind))throw Error('Command not permitted');
 return {actor:b.actor,grantId:b.grantId,device:b.device,epoch:b.epoch};
}
