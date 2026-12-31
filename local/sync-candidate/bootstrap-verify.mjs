// Offline custody verification only. No filesystem, network, database writes,
// or printed source records. A validated manifest is NOT a restored database.
import {createHash,randomBytes,webcrypto} from 'node:crypto';
import {tableClasses} from './bootstrap-coverage.mjs';
import {planLocalIdentities} from './identity-plan.mjs';
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const max=64*1024*1024;
const format='farmi-sync-bootstrap-encrypted-v1',iterations=600000;
const utf8=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const fields=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('\0')===keys.slice().sort().join('\0');
const distinct=xs=>new Set(xs).size===xs.length;
const name=x=>String(x??'');
function cents(value){
 const s=String(value??'');if(!/^-?\d{1,12}(?:\.\d{1,2})?$/.test(s))throw Error('Invalid cash shift amount');
 const negative=s.startsWith('-'),[whole,decimal='']=s.replace(/^-/,'').split('.');return (negative?-1n:1n)*(BigInt(whole)*100n+BigInt(decimal.padEnd(2,'0')));
}
function readSection(s,include=true){
 if(!fields(s,include?['count','sha256','rowsText']:['count','sha256'])||!Number.isSafeInteger(s.count)||s.count<0||!hex(s.sha256))throw Error('Invalid section manifest');
 if(!include)return null;
 if(typeof s.rowsText!=='string'||Buffer.byteLength(s.rowsText)>max||hash(s.rowsText)!==s.sha256)throw Error('Section checksum mismatch');
 const rows=JSON.parse(s.rowsText);
 if(!Array.isArray(rows)||rows.length!==s.count||rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Section row mismatch');
 return rows;
}
export function verifyBootstrapEnvelope(envelope,expectedChecksum){
 if(!fields(envelope,['format','payloadText','checksum'])||envelope.format!=='farmi-sync-bootstrap-envelope-v1'||!hex(expectedChecksum)||expectedChecksum!==envelope.checksum||typeof envelope.payloadText!=='string'||Buffer.byteLength(envelope.payloadText)>max||hash(envelope.payloadText)!==expectedChecksum)throw Error('Bootstrap checksum mismatch');
 const p=JSON.parse(envelope.payloadText);
 if(!fields(p,['format','createdAt','createdBy','tables','derived','policy','excluded','accounts'])||p.format!=='farmi-sync-bootstrap-v1'||!uuid(p.createdBy)||!Number.isFinite(Date.parse(p.createdAt)))throw Error('Invalid bootstrap payload');
 if(!fields(p.tables,tableClasses.authoritative)||!fields(p.derived,tableClasses.derived)||!fields(p.policy,tableClasses.localPolicy)||!Array.isArray(p.excluded)||!distinct(p.excluded)||p.excluded.slice().sort().join()!==tableClasses.excluded.slice().sort().join())throw Error('Schema coverage mismatch');
 const rows=Object.fromEntries(Object.entries(p.tables).map(([k,s])=>[k,readSection(s)]));
 for(const s of Object.values(p.derived))readSection(s,false);
 for(const s of Object.values(p.policy))readSection(s);
 const accounts=readSection(p.accounts);
 if(accounts.some(a=>!a.id||Object.keys(a).some(k=>!['id','email','username','name','role','active','permissions','posEditProduct','banned'].includes(k)))||!distinct(accounts.map(a=>a.id)))throw Error('Invalid account identity mapping');
 const accountIds=new Set(accounts.map(a=>a.id)),erp=rows['public.erp_state'];
 if(!accountIds.has(p.createdBy))throw Error('Unmapped source export actor');
 if(!distinct(erp.map(x=>x.user_id))||erp.some(x=>!accountIds.has(x.user_id)||!x.state||typeof x.state!=='object'||Array.isArray(x.state)))throw Error('Unmapped account workspace');
 const shared=rows['private.farmi_shared_inventory'];
 if(shared.length!==1||shared[0].singleton!==true||!Array.isArray(shared[0].state?.products)||!Array.isArray(shared[0].state?.inventoryMovements)||shared[0].state.products.some(x=>x?.id===undefined)||!distinct(shared[0].state.products.map(x=>name(x.id))))throw Error('Invalid shared inventory');
 const registry=rows['private.farmi_invoice_registry'],sales=new Map(),review=[];
 for(const owner of erp){
  if(owner.state.sales!==undefined&&!Array.isArray(owner.state.sales))throw Error('Invalid sales array');
  for(const sale of owner.state.sales??[]){const k=owner.user_id+'|'+name(sale.id);if(!sale.id||sales.has(k))throw Error('Duplicate sale');sales.set(k,sale);}
 }
 if(registry.some(r=>!r.invoice_number||!r.owner_id||!r.sale_id)||!distinct(registry.map(r=>name(r.invoice_number).trim().toLowerCase()))||!distinct(registry.map(r=>r.owner_id+'|'+name(r.sale_id))))throw Error('Invoice registry conflict');
 for(const r of registry){const sale=sales.get(r.owner_id+'|'+name(r.sale_id));if(!sale||name(sale.invoiceNumber).trim().toLowerCase()!==name(r.invoice_number).trim().toLowerCase())review.push('unlinked-invoice');}
 const shifts=rows['private.farmi_cash_shifts'],entries=rows['private.farmi_cash_shift_entries'],shiftMap=new Map(),net=new Map();
 if(shifts.some(s=>!s.id||!s.owner_id)||!distinct(shifts.map(s=>s.id))||!distinct(entries.map(e=>name(e.id))))throw Error('Invalid cash shift identifiers');
 for(const s of shifts){shiftMap.set(s.id,s);net.set(s.id,0n);}
 for(const e of entries){if(!e.id||!shiftMap.has(e.shift_id))throw Error('Unresolved cash shift entry');net.set(e.shift_id,net.get(e.shift_id)+cents(e.amount));}
 if(!distinct(shifts.filter(s=>!s.closed_at).map(s=>s.owner_id)))throw Error('Duplicate open cash shift');
 for(const s of shifts){if(!accountIds.has(s.owner_id))review.push('historic-cash-owner');if(cents(s.opening)<0n)throw Error('Negative cash shift opening');
   if(s.closed_at&&(cents(s.expected)!==cents(s.opening)+net.get(s.id)||cents(s.difference)!==cents(s.counted)-cents(s.expected)))throw Error('Closed cash shift not reconciled');
 }
 for(const sale of sales.values())if(sale.cashShiftId&&!shiftMap.has(sale.cashShiftId))review.push('unlinked-sale-shift');
 return {verified:true,databaseRestored:false,reviewRequired:review.length>0,reviewReasons:[...new Set(review)],counts:{products:shared[0].state.products.length,movements:shared[0].state.inventoryMovements.length,invoices:registry.length,cashShifts:shifts.length,cashEntries:entries.length,accounts:accounts.length},checksum:expectedChecksum};
}
async function key(phrase,salt){
 if(typeof phrase!=='string'||phrase.length<12||phrase.length>1024)throw Error('Invalid encryption phrase');
 const material=utf8.encode(phrase);
 try{const k=await webcrypto.subtle.importKey('raw',material,'PBKDF2',false,['deriveKey']);return await webcrypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}finally{material.fill(0)}
}
function b64(s,maxBytes){if(typeof s!=='string'||s.length>4*Math.ceil(maxBytes/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('Invalid encrypted envelope');const b=Buffer.from(s,'base64');if(b.toString('base64')!==s||b.length>maxBytes)throw Error('Invalid encrypted envelope');return b}
export async function encryptBootstrap(envelope,checksum,phrase){
 verifyBootstrapEnvelope(envelope,checksum);const salt=randomBytes(16),iv=randomBytes(12),k=await key(phrase,salt);
 const plaintext=utf8.encode(JSON.stringify(envelope));if(plaintext.byteLength>max*2)throw Error('Encrypted snapshot exceeds limit');
 try{const cipher=await webcrypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(format),tagLength:128},k,plaintext);return {format,kdf:'PBKDF2-SHA256',iterations,cipher:'AES-256-GCM',salt:salt.toString('base64'),iv:iv.toString('base64'),ciphertext:Buffer.from(cipher).toString('base64')};}finally{plaintext.fill(0)}
}
async function decryptEnvelope(e,checksum,phrase){
 if(!fields(e,['format','kdf','iterations','cipher','salt','iv','ciphertext'])||e.format!==format||e.kdf!=='PBKDF2-SHA256'||e.iterations!==iterations||e.cipher!=='AES-256-GCM')throw Error('Invalid encrypted envelope');
 let plain;
 try{const salt=b64(e.salt,16),iv=b64(e.iv,12),cipher=b64(e.ciphertext,max*2+16);if(salt.length!==16||iv.length!==12||cipher.length<17)throw Error();const k=await key(phrase,salt);plain=new Uint8Array(await webcrypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:utf8.encode(format),tagLength:128},k,cipher));}
 catch{throw Error('Unable to decrypt bootstrap snapshot');}
 try{const envelope=JSON.parse(decoder.decode(plain));const assessment=verifyBootstrapEnvelope(envelope,checksum);return {envelope,assessment};}finally{plain.fill(0)}
}

export async function decryptBootstrap(e,checksum,phrase){return (await decryptEnvelope(e,checksum,phrase)).assessment}
// Local transfer preflight; no database write. Consumer is intentionally
// explicit (future restore transaction) and never receives an unverified file.
async function openTransferFile(file,phrase,expectedChecksum){
 if(!fields(file,['format','receipt','encrypted'])||file.format!=='farmi-sync-transfer-file-v1'||!fields(file.receipt,['exportId','actorId','checksum','bytes','createdAt'])||!uuid(file.receipt.exportId)||!uuid(file.receipt.actorId)||!Number.isSafeInteger(file.receipt.bytes)||file.receipt.bytes<1||file.receipt.bytes>max||!Number.isFinite(Date.parse(file.receipt.createdAt))||file.receipt.checksum!==expectedChecksum)throw Error('Transfer receipt mismatch');
 const result=await decryptEnvelope(file.encrypted,expectedChecksum,phrase);
 if(JSON.parse(result.envelope.payloadText).createdBy!==file.receipt.actorId)throw Error('Source actor receipt mismatch');
 if(Buffer.byteLength(result.envelope.payloadText)!==file.receipt.bytes)throw Error('Transfer byte count mismatch');
 return result;
}
export async function inspectTransferFile(file,phrase,expectedChecksum){
 return (await openTransferFile(file,phrase,expectedChecksum)).assessment;
}
// Import-specific preflight is intentionally stricter than a custody check.
// The independently obtained receipt identifies the exact export. A verified
// envelope alone does not authorize a restore or fiscal issuance.
async function prepareVerifiedRestore(file,phrase,receipt){
 if(!fields(receipt,['exportId','actorId','checksum','bytes','createdAt'])||!fields(file?.receipt,['exportId','actorId','checksum','bytes','createdAt'])||Object.keys(receipt).some(k=>receipt[k]!==file.receipt[k]))throw Error('Independent restore receipt mismatch');
 const {envelope,assessment}=await openTransferFile(file,phrase,receipt.checksum);
 if(assessment.reviewRequired)throw Error('Source records require reconciliation before restore');
 const p=JSON.parse(envelope.payloadText);
 const states=JSON.parse(p.tables['public.erp_state'].rowsText);
 if(states.some(w=>String(w.state?.settings?.billingInfo?.cai??'').trim()!==''))throw Error('Fiscal authorization requires review; local restore blocked');
 const identities=planLocalIdentities(JSON.parse(p.accounts.rowsText));
 const actorId=receipt.actorId;
 if(!identities.some(a=>a.id===actorId&&a.app_metadata.farmi_role==='Administrador'&&a.app_metadata.farmi_active))throw Error('Source export actor must be an active administrator');
 return {envelope,assessment,identities,actorId};
}
// Exposes no identities, record contents or passwords in the public preview.
export async function inspectRestoreReadiness(file,phrase,receipt){
 const {assessment,identities}=await prepareVerifiedRestore(file,phrase,receipt);
 return {...assessment,readyForIsolatedRestore:true,identityCount:identities.length,activeErpAccounts:identities.filter(a=>a.app_metadata.farmi_active).length};
}

// Trusted local importer callback. Does not print, save or send plaintext.
// Validation and identity planning finish before invoking the consumer.
export async function withVerifiedRestore(file,phrase,receipt,consume){
 if(typeof consume!=='function')throw Error('Restore consumer required');
 const checked=await prepareVerifiedRestore(file,phrase,receipt);
 return await consume(checked);
}
