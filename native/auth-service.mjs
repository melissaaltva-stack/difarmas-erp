// Pilot-only loopback authentication endpoint. No arbitrary SQL or ERP RPC.
import { createServer } from 'node:http';
import { normalizeUsername,verifyPassword,newSession,tokenDigest } from './auth-core.mjs';
export const SERVICE_PORT=56433;
export const SERVICE_HOST='127.0.0.1';
const MAX_BODY=2048;
function reply(res,status,data){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer'});
 res.end(JSON.stringify(data));
}
async function body(req,maxBody=MAX_BODY){
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')throw Object.assign(new Error('JSON requerido'),{status:415});
 const declared=req.headers['content-length'];
 if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>maxBody))throw Object.assign(new Error('Solicitud demasiado grande'),{status:413});
 let size=0;const chunks=[];
 for await(const c of req){size+=c.length;if(size>maxBody)throw Object.assign(new Error('Solicitud demasiado grande'),{status:413});chunks.push(c);}
 try{const parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!parsed||Array.isArray(parsed)||typeof parsed!=='object')throw Error();return parsed;}catch{throw Object.assign(new Error('JSON inválido'),{status:400});}
}
function digest(req){
 const match=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization??'');
 return match?tokenDigest(match[1]):null;
}
export function createAuthService(store,{clock=Date.now,maxFailures=5,windowMs=60000,assets=null}={}){
 let failures=[],inflight=0;
 const server=createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
  const origin='http://'+SERVICE_HOST+':'+server.address().port;
  if(req.socket.remoteAddress!==SERVICE_HOST||req.headers.host!==origin.slice(7)||(req.headers.origin!==undefined&&req.headers.origin!==origin)||req.headers['sec-fetch-site']==='cross-site'){
   reply(res,403,{error:'Origen no autorizado'});return;
  }
  if(inflight>=4){reply(res,429,{error:'Servicio ocupado'});return;}
  inflight++;
  try{
   if(req.method==='GET'&&assets&&Object.hasOwn(assets,req.url)){
    const asset=assets[req.url];
    res.writeHead(200,{'Content-Type':asset.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'Referrer-Policy':'no-referrer'});
    res.end(asset.content);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase-offer/convert'&&typeof store.purchaseOfferConvert==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(typeof input.id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.id)||typeof input.personalRevision!=='string'||input.personalRevision.length>64||!Number.isFinite(Date.parse(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.purchaseOfferConvert(hash,input.id,input.personalRevision,input.fields);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Solicitud no encontrada'],['offerMissing',404,'Oferta no encontrada'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['supplierMissing',409,'Proveedor no disponible'],['productChanged',409,'El producto o su presentación cambió. Revisa la solicitud.'],['notEligible',409,'Solicitud no disponible para conversión'],['incomplete',400,'La oferta no cubre toda la solicitud'],['invalid',400,'Datos de conversión inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase-offer/history'&&typeof store.purchaseOfferHistory==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
    if(!uuid(input.id)||!uuid(input.offerId)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.purchaseOfferHistory(hash,input.id,input.offerId);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.missing||result.offerMissing){reply(res,404,{error:'Oferta no encontrada'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&['/erp/purchase-offer/compare','/erp/purchase-offer/add','/erp/purchase-offer/edit'].includes(req.url)&&typeof store.purchaseOfferCompare==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,req.url.endsWith('/compare')?MAX_BODY:8192);
    if(typeof input.id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.id)){reply(res,400,{error:'Solicitud inválida'});return;}
    let result;
    if(req.url.endsWith('/compare'))result=await store.purchaseOfferCompare(hash,input.id);
    else{
     if(typeof input.personalRevision!=='string'||input.personalRevision.length>64||!Number.isFinite(Date.parse(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
     if(req.url.endsWith('/edit')){
      if(typeof store.purchaseOfferEdit!=='function'){reply(res,404,{error:'Edición no disponible'});return;}
      result=await store.purchaseOfferEdit(hash,input.id,input.personalRevision,input.fields);
     }else result=await store.purchaseOfferAdd(hash,input.id,input.personalRevision,input.fields);
    }
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Solicitud no encontrada'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['supplierMissing',409,'Proveedor no disponible'],['notEligible',409,'Solicitud no disponible para ofertas'],['duplicateSupplier',409,'Ya existe una oferta del proveedor'],['offerMissing',404,'Oferta no encontrada'],['revisionLimit',400,'Máximo de diez revisiones por oferta'],['unchanged',400,'No hay cambios en la oferta'],['limit',400,'Máximo de veinte ofertas'],['duplicateLine',400,'Línea repetida'],['lineMismatch',400,'Las líneas no coinciden con la solicitud'],['invalid',400,'Datos de oferta inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&['/erp/purchase-request/page','/erp/purchase-request/detail','/erp/purchase-request/create','/erp/purchase-request/cancel','/erp/purchase-request/link'].includes(req.url)&&typeof store.purchaseRequestPage==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,req.url.endsWith('/create')?16384:MAX_BODY);
    const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
    const timestamp=x=>typeof x==='string'&&x.length<=64&&Number.isFinite(Date.parse(x));
    let result;
    if(req.url.endsWith('/page')){
     if(typeof input.query!=='string'||[...input.query].length>100||!['all','Solicitada','Cancelada'].includes(input.status)||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Filtro inválido'});return;}
     result=await store.purchaseRequestPage(hash,input.query.trim(),input.status,input.offset);
    }else if(req.url.endsWith('/detail')){
     if(!uuid(input.id)){reply(res,400,{error:'Solicitud inválida'});return;}
     result=await store.purchaseRequestDetail(hash,input.id);
    }else if(req.url.endsWith('/create')){
     if(!uuid(input.revision)||(input.personalRevision!==null&&!timestamp(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
     result=await store.purchaseRequestCreate(hash,input.revision,input.personalRevision,input.fields);
    }else if(req.url.endsWith('/link')){
     if(typeof store.purchaseRequestLink!=='function'||!uuid(input.id)||!uuid(input.lineId)||!uuid(input.revision)||!timestamp(input.personalRevision)||!Number.isSafeInteger(input.productId)||input.productId<1){reply(res,400,{error:'Datos de vinculación inválidos'});return;}
     result=await store.purchaseRequestLink(hash,input.id,input.lineId,input.productId,input.revision,input.personalRevision);
     if(result?.productChanged){reply(res,409,{error:'El producto no coincide con la descripción cotizada'});return;}
    }else{
     if(!uuid(input.id)||!timestamp(input.personalRevision)){reply(res,400,{error:'Datos inválidos'});return;}
     result=await store.purchaseRequestCancel(hash,input.id,input.personalRevision);
    }
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Registro no encontrado'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['supplierMissing',409,'Proveedor no disponible'],['notEligible',409,'Registro no compatible o no cancelable'],['duplicateProduct',400,'Producto repetido'],['invalid',400,'Datos de solicitud inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&['/erp/purchase-order/page','/erp/purchase-order/detail','/erp/purchase-order/create','/erp/purchase-order/cancel'].includes(req.url)&&typeof store.purchaseOrderPage==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,req.url.endsWith('/create')?8192:MAX_BODY);
    const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
    const timestamp=x=>typeof x==='string'&&x.length<=64&&Number.isFinite(Date.parse(x));
    let result;
    if(req.url.endsWith('/page')){
     if(typeof input.query!=='string'||[...input.query].length>100||!['all','Confirmada','Cancelada','Recepción parcial','Recibida','En tránsito','Incidencia'].includes(input.status)||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Filtro inválido'});return;}
     result=await store.purchaseOrderPage(hash,input.query.trim(),input.status,input.offset);
    }else if(req.url.endsWith('/detail')){
     if(!uuid(input.id)){reply(res,400,{error:'Orden inválida'});return;}
     result=await store.purchaseOrderDetail(hash,input.id);
    }else if(req.url.endsWith('/create')){
     if(!uuid(input.revision)||!timestamp(input.personalRevision)||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
     result=await store.purchaseOrderCreate(hash,input.revision,input.personalRevision,input.fields);
    }else{
     if(!uuid(input.id)||!timestamp(input.personalRevision)){reply(res,400,{error:'Datos inválidos'});return;}
     result=await store.purchaseOrderCancel(hash,input.id,input.personalRevision);
    }
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Registro no encontrado'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['supplierMissing',409,'Proveedor no disponible'],['notEligible',409,'Registro no compatible o no cancelable'],['duplicateProduct',400,'Producto repetido'],['invalid',400,'Datos de orden inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase/comparison'&&typeof store.supplierComparison==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!Number.isSafeInteger(input.id)||input.id<=0||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Filtro inválido'});return;}
    const result=await store.supplierComparison(hash,input.id,input.offset);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Filtro inválido'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/finance/debt-trial-history'&&typeof store.debtTrialHistory==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const id=v=>Number.isSafeInteger(v)&&v>0;
    if(!['receivable','payable'].includes(input.kind)||!id(input.id)||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0||(input.payment!==null&&!id(input.payment))){reply(res,400,{error:'Consulta de historial ficticio inválida'});return;}
    const result=await store.debtTrialHistory(hash,input.kind,input.id,input.offset,input.payment);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Consulta inválida'});return;}
    if(result.missing){reply(res,404,{error:'Abono ficticio no encontrado'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/finance/debt-trial-cash-link'&&typeof store.debtTrialCashLink==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const id=v=>Number.isSafeInteger(v)&&v>0;
    if(!['receivable','payable'].includes(input.kind)||!id(input.id)||!id(input.payment)){reply(res,400,{error:'Consulta de vínculo inválida'});return;}
    const result=await store.debtTrialCashLink(hash,input.kind,input.id,input.payment);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Consulta inválida'});return;}
    if(result.missing){reply(res,404,{error:'Abono ficticio no encontrado'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/finance/debt-trial-cash'&&typeof store.debtTrialCash==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
    if(input.synthetic!==true||input.method!=='Efectivo'||!['receivable','payable'].includes(input.kind)||!Number.isSafeInteger(input.id)||input.id<1||![input.operation,input.shift,input.shiftRevision].every(uuid)||typeof input.revision!=='string'||!/^[0-9a-f]{64}$/.test(input.revision)||typeof input.amount!=='number'||!Number.isFinite(input.amount)||input.amount<=0||input.amount>1000000||Math.abs(input.amount*100-Math.round(input.amount*100))>0.000001||typeof input.reference!=='string'||input.reference.trim().length>100){reply(res,400,{error:'Abono de caja ficticia inválido'});return;}
    const result=await store.debtTrialCash(hash,input.kind,input.id,input.operation,input.revision,input.amount,input.reference,input.shift,input.shiftRevision);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Abono ficticio inválido'});return;}
    if(result.missing||result.missingShift){reply(res,404,{error:result.missingShift?'Turno de caja no encontrado':'Cuenta no encontrada'});return;}
    if(result.closed||result.cashConflict||result.insufficient||result.limitExceeded||result.conflict||result.duplicateConflict||result.exceedsBalance||result.review||result.sourceChanged){reply(res,409,{error:result.closed?'Turno cerrado':result.insufficient?'Saldo ficticio de caja insuficiente':result.limitExceeded?'Límite de caja excedido':result.exceedsBalance?'Importe supera el saldo ficticio':result.review||result.sourceChanged?'Cuenta requiere revisión':result.duplicateConflict?'Operación duplicada con otros datos':'Actualiza el saldo y el turno de caja.'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/finance/debt-trial'&&typeof store.debtTrial==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
    const view=input.action==='view',pay=input.action==='pay';
    if(input.synthetic!==true||!['receivable','payable'].includes(input.kind)||!Number.isSafeInteger(input.id)||input.id<1||(!view&&!pay)||(view&&Object.keys(input).some(k=>!['action','synthetic','kind','id'].includes(k)))||(pay&&(!uuid(input.operation)||typeof input.revision!=='string'||!/^[0-9a-f]{64}$/.test(input.revision)||typeof input.amount!=='number'||!Number.isFinite(input.amount)||input.amount<=0||input.amount>1000000||Math.abs(input.amount*100-Math.round(input.amount*100))>0.000001||!['Efectivo','Transferencia'].includes(input.method)||typeof input.reference!=='string'||input.reference.trim().length>100||(input.method==='Transferencia'&&input.reference.trim().length<3)))){reply(res,400,{error:'Abono ficticio inválido'});return;}
    // Once linked cash is available, the legacy HTTP route cannot create unlinked cash payments.
    if(pay&&input.method==='Efectivo'&&typeof store.debtTrialCash==='function'){reply(res,409,{error:'El efectivo requiere el turno y la ruta de caja piloto.'});return;}
    const result=await store.debtTrial(hash,input.kind,input.id,view?null:input.operation,view?null:input.revision,view?null:input.amount,view?null:input.method,view?null:input.reference);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.missing){reply(res,404,{error:'Cuenta no encontrada'});return;}
    if(result.invalid){reply(res,400,{error:'Abono ficticio inválido'});return;}
    if(result.conflict||result.duplicateConflict||result.exceedsBalance||result.review||result.sourceChanged){reply(res,409,{error:result.review?'Cuenta requiere revisión':result.sourceChanged?'La cuenta original cambió; simulación bloqueada':result.exceedsBalance?'Importe supera el saldo ficticio':result.duplicateConflict?'Operación duplicada con otros datos':'Saldo ficticio cambió. Actualiza antes de continuar.'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/finance/debts'&&typeof store.debtAccounts==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const page=v=>Number.isInteger(v)&&v>=0&&v<=1000000&&v%50===0;
    if(!['receivable','payable'].includes(input.kind)||typeof input.query!=='string'||input.query.length>100||!['all','pending','overdue','settled','undated','review'].includes(input.status)||!page(input.offset)||!page(input.historyOffset)||(input.id!==null&&(!Number.isSafeInteger(input.id)||input.id<1))){reply(res,400,{error:'Consulta de cuentas inválida'});return;}
    const result=await store.debtAccounts(hash,input.kind,input.query,input.status,input.offset,input.id,input.historyOffset);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Consulta inválida'});return;}
    if(result.missing){reply(res,404,{error:'Cuenta no encontrada'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/cash/closures'&&typeof store.cashClosures==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Página inválida'});return;}
    const result=await store.cashClosures(hash,input.offset);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Página inválida'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/cash/close'&&typeof store.cashShiftClose==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
    if(input.synthetic!==true||![input.id,input.revision,input.operation].every(uuid)||typeof input.counted!=='number'||!Number.isFinite(input.counted)||input.counted<0||input.counted>1000000||Math.abs(input.counted*100-Math.round(input.counted*100))>0.000001||typeof input.reason!=='string'||input.reason.trim().length>240){reply(res,400,{error:'Arqueo ficticio inválido'});return;}
    const result=await store.cashShiftClose(hash,input.id,input.revision,input.operation,input.counted,input.reason);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.missing){reply(res,404,{error:'Turno no encontrado'});return;}
    if(result.invalid||result.reasonRequired){reply(res,400,{error:result.reasonRequired?'Indica el motivo de la diferencia':'Arqueo inválido'});return;}
    if(result.conflict||result.closed||result.duplicateConflict||result.ledgerMismatch){reply(res,409,{error:result.ledgerMismatch?'Historial de caja no conciliado':result.closed?'Turno cerrado':result.duplicateConflict?'Operación duplicada con otros datos':'La caja cambió. Actualiza antes de continuar.'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/cash/entries'&&typeof store.cashEntries==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
    if(!uuid(input.id)||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Consulta inválida'});return;}
    const result=await store.cashEntries(hash,input.id,input.offset);if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.missing){reply(res,404,{error:'Turno no encontrado'});return;}
    if(result.invalid){reply(res,400,{error:'Consulta inválida'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/cash/entry-add'&&typeof store.cashEntryAdd==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
    if(input.synthetic!==true||![input.id,input.revision,input.operation].every(uuid)||!['income','expense'].includes(input.kind)||typeof input.amount!=='number'||!Number.isFinite(input.amount)||input.amount<=0||input.amount>1000000||Math.abs(input.amount*100-Math.round(input.amount*100))>0.000001||typeof input.concept!=='string'||input.concept.trim().length<3||input.concept.trim().length>120){reply(res,400,{error:'Movimiento ficticio inválido'});return;}
    const result=await store.cashEntryAdd(hash,input.id,input.revision,input.operation,input.kind,input.amount,input.concept);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.missing){reply(res,404,{error:'Turno no encontrado'});return;}
    if(result.invalid){reply(res,400,{error:'Movimiento inválido'});return;}
    if(result.conflict||result.closed||result.duplicateConflict||result.insufficient||result.limitExceeded){reply(res,409,{error:result.insufficient?'Saldo ficticio insuficiente':result.limitExceeded?'Límite de saldo ficticio excedido':result.closed?'Turno cerrado':result.duplicateConflict?'Operación duplicada con otros datos':'La caja cambió. Actualiza antes de continuar.'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/cash/current'&&typeof store.cashShiftCurrent==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);if(Object.keys(input).length){reply(res,400,{error:'Solicitud inválida'});return;}
    const result=await store.cashShiftCurrent(hash);if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/cash/open'&&typeof store.cashShiftOpen==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(input.synthetic!==true||typeof input.operation!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.operation)||typeof input.amount!=='number'||!Number.isFinite(input.amount)||input.amount<0||input.amount>1000000||Math.abs(input.amount*100-Math.round(input.amount*100))>0.000001){reply(res,400,{error:'Apertura ficticia inválida'});return;}
    const result=await store.cashShiftOpen(hash,input.operation,input.amount);if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Importe inválido'});return;}
    if(result.duplicateConflict||result.alreadyOpen){reply(res,409,{error:result.alreadyOpen?'Ya existe una caja piloto abierta':'La operación ya se registró con otro importe'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/finance/overview'&&typeof store.financeOverview==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    const validDate=v=>typeof v==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
    if(!validDate(input.start)||!validDate(input.end)){reply(res,400,{error:'Fechas inválidas'});return;}
    const result=await store.financeOverview(hash,input.start,input.end);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Período inválido. Selecciona hasta 366 días sin fechas futuras.'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/fiscal/draft-audit'&&typeof store.fiscalDraftAudit==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Página inválida'});return;}
    const result=await store.fiscalDraftAudit(hash,input.offset);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Página inválida'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/fiscal/draft-read'&&typeof store.fiscalDraftRead==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);if(Object.keys(input).length){reply(res,400,{error:'Solicitud inválida'});return;}
    const result=await store.fiscalDraftRead(hash);if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/fiscal/draft-save'&&typeof store.fiscalDraftSave==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if((input.revision!==null&&(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Borrador inválido'});return;}
    const result=await store.fiscalDraftSave(hash,input.revision,input.fields);if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.syntheticOnly||result.invalid){reply(res,400,{error:result.syntheticOnly?'Solo se permiten identificadores ficticios de prueba':'Campo fiscal inválido',field:result.field});return;}
    if(result.conflict||result.expired||result.exhausted||result.sequenceConflict){reply(res,409,{error:result.conflict?'El borrador cambió. Vuelve a cargarlo.':result.expired?'Fecha límite vencida':result.exhausted?'Rango agotado':'Correlativo anterior al registro'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/fiscal/draft-check'&&typeof store.fiscalDraft==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Borrador inválido'});return;}
    const result=await store.fiscalDraft(hash,input.fields);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Campo fiscal inválido',field:result.field});return;}
    if(result.expired||result.exhausted||result.sequenceConflict){reply(res,409,{error:result.expired?'Fecha límite vencida':result.exhausted?'Rango agotado':'Correlativo ya utilizado o anterior al registro',minimumNext:result.minimumNext});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/pos/history'&&typeof store.salesHistory==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(typeof input.query!=='string'||[...input.query].length>100||!['all','minorista','mayorista','factura_estandar'].includes(input.kind)||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0||(input.id!==null&&(!Number.isSafeInteger(input.id)||input.id<1))){reply(res,400,{error:'Filtros inválidos'});return;}
    const result=await store.salesHistory(hash,input.query.trim(),input.kind,input.offset,input.id);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Filtros inválidos'});return;}
    if(result.missing){reply(res,404,{error:'Venta no encontrada'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/pos/preview'&&typeof store.posPreview==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,12288);
    if((input.revision!==null&&(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)))||!Array.isArray(input.items)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.posPreview(hash,input.revision,input.items);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid||result.duplicateProduct){reply(res,400,{error:'Carrito inválido o producto duplicado'});return;}
    if(result.missing){reply(res,404,{error:'Producto no encontrado'});return;}
    if(result.conflict||result.notEligible||result.insufficient){reply(res,409,{error:result.conflict?'El inventario cambió. Actualiza el carrito.':result.insufficient?'Existencia apta insuficiente':'Producto no elegible para venta',productId:result.productId,available:result.available});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase/suggestions'&&typeof store.purchaseSuggestions==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(![30,60,90].includes(input.days)||!Number.isInteger(input.coverDays)||input.coverDays<7||input.coverDays>90||typeof input.query!=='string'||[...input.query].length>100||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Filtros inválidos'});return;}
    const result=await store.purchaseSuggestions(hash,input.days,input.coverDays,input.query.trim(),input.offset);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Filtros inválidos'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase/history'&&typeof store.purchaseHistory==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!['purchases','costs'].includes(input.kind)||['supplier','product','invoice'].some(k=>typeof input[k]!=='string'||[...input[k]].length>100)||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Filtro inválido'});return;}
    const result=await store.purchaseHistory(hash,input.kind,input.supplier.trim(),input.product.trim(),input.invoice.trim(),input.offset);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.invalid){reply(res,400,{error:'Filtro inválido'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase/receive-initial'&&typeof store.purchaseReceiveInitial==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,8192);
    if(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)||typeof input.personalRevision!=='string'||input.personalRevision.length>64||!Number.isFinite(Date.parse(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.purchaseReceiveInitial(hash,input.revision,input.personalRevision,input.fields);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Producto no encontrado'],['supplierMissing',409,'Proveedor no disponible'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['duplicate',409,'La factura del proveedor ya existe'],['duplicateProduct',400,'Producto repetido en la factura'],['duplicateLot',400,'Lote duplicado en la recepción'],['notEligible',409,'Producto no compatible con esta recepción piloto'],['unreconciled',409,'El stock no coincide con los lotes'],['expired',400,'El lote está vencido'],['invalid',400,'Datos de compra inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase-order/progress'&&typeof store.purchaseOrderProgress==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(typeof input.id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.id)){reply(res,400,{error:'Orden inválida'});return;}
    const result=await store.purchaseOrderProgress(hash,input.id);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    if(result.denied){reply(res,403,{error:'Operación no autorizada'});return;}
    if(result.missing){reply(res,404,{error:'Orden no encontrada'});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase-order/receive-partial'&&typeof store.purchaseOrderReceivePartial==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,16384);
    if(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)||typeof input.personalRevision!=='string'||input.personalRevision.length>64||!Number.isFinite(Date.parse(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.purchaseOrderReceivePartial(hash,input.revision,input.personalRevision,input.fields);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Producto no encontrado'],['supplierMissing',409,'Proveedor no disponible'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['duplicate',409,'La factura del proveedor ya existe'],['invoiceMismatch',409,'La factura debe coincidir con la factura completa de la orden'],['duplicateDelivery',409,'La referencia de entrega ya está registrada'],['duplicateProduct',400,'Producto repetido en la factura'],['duplicateLot',400,'Lote duplicado en la recepción'],['notEligible',409,'Producto no compatible con esta recepción piloto'],['unreconciled',409,'El stock no coincide con los lotes'],['quantityMismatch',400,'La entrega supera las cantidades pendientes o contiene productos ajenos'],['shortExpiry',400,'La orden requiere lotes con al menos seis meses de vigencia'],['expired',400,'El lote está vencido'],['invalid',400,'Datos de compra inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase-order/receive'&&typeof store.purchaseOrderReceive==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,16384);
    if(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)||typeof input.personalRevision!=='string'||input.personalRevision.length>64||!Number.isFinite(Date.parse(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.purchaseOrderReceive(hash,input.revision,input.personalRevision,input.fields);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Producto no encontrado'],['supplierMissing',409,'Proveedor no disponible'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['duplicate',409,'La factura del proveedor ya existe'],['duplicateProduct',400,'Producto repetido en la factura'],['duplicateLot',400,'Lote duplicado en la recepción'],['notEligible',409,'Producto no compatible con esta recepción piloto'],['unreconciled',409,'El stock no coincide con los lotes'],['quantityMismatch',400,'La recepción debe coincidir con todas las cantidades de la orden'],['shortExpiry',400,'La orden requiere lotes con al menos seis meses de vigencia'],['expired',400,'El lote está vencido'],['invalid',400,'Datos de compra inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase/receive-priced'&&typeof store.purchaseReceivePriced==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,8192);
    if(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)||typeof input.personalRevision!=='string'||input.personalRevision.length>64||!Number.isFinite(Date.parse(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.purchaseReceivePriced(hash,input.revision,input.personalRevision,input.fields);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Producto no encontrado'],['supplierMissing',409,'Proveedor no disponible'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['duplicate',409,'La factura del proveedor ya existe'],['duplicateProduct',400,'Producto repetido en la factura'],['duplicateLot',400,'Lote duplicado en la recepción'],['notEligible',409,'Producto no compatible con esta recepción piloto'],['unreconciled',409,'El stock no coincide con los lotes'],['expired',400,'El lote está vencido'],['invalid',400,'Datos de compra inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase/receive-multi'&&typeof store.purchaseReceiveMulti==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req,8192);
    if(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)||typeof input.personalRevision!=='string'||input.personalRevision.length>64||!Number.isFinite(Date.parse(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.purchaseReceiveMulti(hash,input.revision,input.personalRevision,input.fields);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Producto no encontrado'],['supplierMissing',409,'Proveedor no disponible'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['duplicate',409,'La factura del proveedor ya existe'],['duplicateProduct',400,'Producto repetido en la factura'],['duplicateLot',400,'Lote duplicado en la recepción'],['notEligible',409,'Producto no compatible con esta recepción piloto'],['unreconciled',409,'El stock no coincide con los lotes'],['expired',400,'El lote está vencido'],['invalid',400,'Datos de compra inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/purchase/receive'&&typeof store.purchaseReceive==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!Number.isSafeInteger(input.id)||input.id<=0||typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)||typeof input.personalRevision!=='string'||input.personalRevision.length>64||!Number.isFinite(Date.parse(input.personalRevision))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
    const result=await store.purchaseReceive(hash,input.id,input.revision,input.personalRevision,input.fields);
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Producto no encontrado'],['supplierMissing',409,'Proveedor no disponible'],['conflict',409,'Los registros cambiaron. Actualiza la información.'],['duplicate',409,'La factura del proveedor ya existe'],['duplicateLot',400,'Lote duplicado en la recepción'],['notEligible',409,'Producto no compatible con esta recepción piloto'],['unreconciled',409,'El stock no coincide con los lotes'],['expired',400,'El lote está vencido'],['invalid',400,'Datos de compra inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&['/erp/directory/page','/erp/directory/save'].includes(req.url)&&typeof store.directoryPage==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!['customers','suppliers'].includes(input.kind)){reply(res,400,{error:'Registro inválido'});return;}
    let result;
    if(req.url.endsWith('/page')){
     if(typeof input.query!=='string'||[...input.query].length>100||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0){reply(res,400,{error:'Filtro inválido'});return;}
     result=await store.directoryPage(hash,input.kind,input.query.trim(),input.offset);
    }else{
     if((input.id!==null&&(!Number.isSafeInteger(input.id)||input.id<=0))||(input.revision!==null&&(typeof input.revision!=='string'||input.revision.length>64||!Number.isFinite(Date.parse(input.revision))))||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
     result=await store.directorySave(hash,input.kind,input.id,input.revision,input.fields);
    }
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Registro no encontrado'],['conflict',409,'El registro cambió. Actualiza la lista.'],['duplicate',409,'El código ya existe'],['invalid',400,'Datos de registro inválidos']])if(result[key]){reply(res,status,{error:message});return;}
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&['/erp/lot/detail','/erp/lot/open','/erp/lot/adjust'].includes(req.url)&&typeof store.lotDetail==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!Number.isSafeInteger(input.id)||input.id<=0){reply(res,400,{error:'Producto inválido'});return;}
    let result;
    if(req.url.endsWith('/detail'))result=await store.lotDetail(hash,input.id);
    else{
     if(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
     result=req.url.endsWith('/adjust')?await store.lotAdjust(hash,input.id,input.revision,input.fields):await store.lotOpen(hash,input.id,input.revision,input.fields);
    }
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Producto no encontrado'],['conflict',409,'El inventario cambió. Vuelve a abrir el producto.'],['notEligible',409,'El producto ya tiene existencias o historial. No se puede repetir la apertura.'],['expired',400,'El lote está vencido'],['insufficient',409,'La cantidad supera el saldo del lote'],['unreconciled',409,'El stock no coincide con los lotes'],['valuation',409,'El ajuste requiere revisión de costos'],['invalid',400,'Datos de lote inválidos']]){
     if(result[key]){reply(res,status,{error:message});return;}
    }
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&['/erp/catalog/detail','/erp/catalog/save'].includes(req.url)&&typeof store.catalogDetail==='function'){
    const hash=digest(req);if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(input.id!==null&&(!Number.isSafeInteger(input.id)||input.id<=0)){reply(res,400,{error:'Producto inválido'});return;}
    let result;
    if(req.url.endsWith('/detail'))result=await store.catalogDetail(hash,input.id);
    else{
     if(typeof input.revision!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision)||!input.fields||typeof input.fields!=='object'||Array.isArray(input.fields)){reply(res,400,{error:'Datos inválidos'});return;}
     result=await store.catalogSave(hash,input.id,input.revision,input.fields);
    }
    if(!result){reply(res,401,{error:'Sesión no válida'});return;}
    for(const [key,status,message] of [['denied',403,'Operación no autorizada'],['missing',404,'Producto no encontrado'],['conflict',409,'El inventario cambió. Vuelve a abrir el producto.'],['duplicate',409,'El código ya existe'],['stockCost',409,'El costo de un producto con existencias se actualiza mediante compras'],['invalid',400,'Datos de producto inválidos']]){
     if(result[key]){reply(res,status,{error:message});return;}
    }
    reply(res,200,result);return;
   }
   if(req.method==='POST'&&req.url==='/erp/inventory/search'&&typeof store.inventorySearch==='function'){
    const hash=digest(req);
    if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const input=await body(req);
    if(!Number.isInteger(input.offset)||input.offset<0||input.offset>1000000||input.offset%50!==0||typeof input.query!=='string'||[...input.query].length>100||!['all','available','low','zero','archived'].includes(input.stock)){reply(res,400,{error:'Filtro inválido'});return;}
    const page=await store.inventorySearch(hash,input.offset,input.query.trim(),input.stock);
    if(!page){reply(res,401,{error:'Sesión no válida'});return;}
    if(page.denied){reply(res,403,{error:'No tienes permiso para consultar inventario'});return;}
    reply(res,200,page);return;
   }
   if(req.method==='GET'&&typeof store.inventory==='function'&&/^\/erp\/inventory\?offset=(0|[1-9][0-9]{0,6})$/.test(req.url)){
    const hash=digest(req);
    if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    const offset=Number(req.url.split('=')[1]);
    if(offset>1000000||offset%50!==0){reply(res,400,{error:'Página inválida'});return;}
    const page=await store.inventory(hash,offset);
    if(!page){reply(res,401,{error:'Sesión no válida'});return;}
    if(page.denied){reply(res,403,{error:'No tienes permiso para consultar inventario'});return;}
    reply(res,200,page);return;
   }
   if(req.method==='GET'&&req.url==='/health'){reply(res,200,{status:'ok',mode:'farmi-native-pilot'});return;}
   if(req.method==='POST'&&req.url==='/auth/login'){
    failures=failures.filter(t=>t.time>clock()-windowMs);
    if(failures.length>=maxFailures){reply(res,429,{error:'Demasiados intentos. Intenta más tarde.'});return;}
    const input=await body(req);
    // Reserve a slot before any asynchronous KDF. Successful login removes it.
    if(failures.length>=maxFailures){reply(res,429,{error:'Demasiados intentos. Intenta más tarde.'});return;}
    const attempt={time:clock()};
    failures.push(attempt);
    let email;try{email=normalizeUsername(input.username);}catch{}
    const credential=email?await store.credential(email):null;
    const valid=await verifyPassword(input.password,credential?.password_hash);
    if(!valid||!credential){reply(res,401,{error:'Usuario o contraseña incorrectos'});return;}
    const {token,digest:hash}=newSession();
    const issued=await store.issue(credential.id,credential.password_hash,hash);
    const user=await store.user(hash);
    if(!issued||!user){await store.revoke(hash);reply(res,401,{error:'Usuario o contraseña incorrectos'});return;}
    const index=failures.indexOf(attempt);if(index>=0)failures.splice(index,1);
    reply(res,200,{access_token:token,user});return;
   }
   if((req.method==='GET'&&req.url==='/auth/session')||(req.method==='POST'&&req.url==='/auth/logout')){
    const hash=digest(req);
    if(!hash){reply(res,401,{error:'Sesión no válida'});return;}
    if(req.url==='/auth/logout'){await store.revoke(hash);reply(res,200,{ok:true});return;}
    const user=await store.user(hash);
    reply(res,user?200:401,user?{user}:{error:'Sesión no válida'});return;
   }
   reply(res,404,{error:'Ruta no disponible'});
  }catch(error){reply(res,error.status??503,{error:error.status?error.message:'Servicio local no disponible'});}
  finally{inflight--;}
 });
 server.maxConnections=16;
 return server;
}
