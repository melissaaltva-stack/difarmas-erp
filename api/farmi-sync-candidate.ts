// CANDIDATE ONLY. Disabled by default; never enable until the complete
// bidirectional sync and operational/fiscal safety checks pass.
import {createPrivateKey} from 'node:crypto';
import {createSupabaseSyncGateway} from '../local/sync-candidate/gateway-supabase.mjs';
type Req={method?:string;headers:Record<string,string|string[]|undefined>;body?:unknown};
type Res={status(n:number):Res;setHeader(name:string,value:string):void;json(value:unknown):void};
const TESTING_URL='https://euqvcpoicbyzdhemzlwu.supabase.co';
function reply(res:Res,status:number,body:unknown){
 res.setHeader('Cache-Control','no-store');res.setHeader('Vary','Authorization');res.setHeader('X-Content-Type-Options','nosniff');
 return res.status(status).json(body);
}
export default async function handler(req:Req,res:Res){
 const url=process.env.SUPABASE_URL?.trim()??process.env.VITE_SUPABASE_URL?.trim();
 if(process.env.FARMI_SYNC_GATEWAY_CANDIDATE_ENABLED!=='true'||url!==TESTING_URL)return reply(res,404,{error:'Sincronización no habilitada.'});
 if(req.method!=='POST')return reply(res,405,{error:'Método no permitido.'});
 const contentType=req.headers['content-type'];
 if(typeof contentType!=='string'||!/^application\/json(?:\s*;|$)/i.test(contentType))return reply(res,400,{error:'Solicitud inválida.'});
 const length=req.headers['content-length'];
 if(typeof length==='string'&&Number(length)>2*1024*1024)return reply(res,413,{error:'Solicitud demasiado grande.'});
 try{
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY,privateDer=process.env.FARMI_SYNC_CLOUD_PRIVATE_KEY_PKCS8;
  if(!serviceKey||!privateDer||privateDer.length>256||!/^[A-Za-z0-9+/]+={0,2}$/.test(privateDer))return reply(res,503,{error:'Configuración de sincronización no disponible.'});
  const der=Buffer.from(privateDer,'base64');
  let cloudPrivateKey;
  try{cloudPrivateKey=createPrivateKey({key:der,format:'der',type:'pkcs8'});}finally{der.fill(0);}
  if(cloudPrivateKey.asymmetricKeyType!=='ed25519')return reply(res,503,{error:'Configuración de sincronización no disponible.'});
  const gateway=createSupabaseSyncGateway({apiUrl:url,serviceKey,cloudPrivateKey,invitationOrigin:process.env.FARMI_SYNC_INVITATION_ORIGIN?.trim()||undefined});
  const outcome=await gateway({method:req.method,authorization:typeof req.headers.authorization==='string'?req.headers.authorization:undefined,body:req.body});
  return reply(res,outcome.status,outcome.body);
 }catch{
  // Never log request bodies, signed grants, tokens, keys, or business rows.
  return reply(res,503,{error:'Servicio de sincronización temporalmente no disponible.'});
 }
}
