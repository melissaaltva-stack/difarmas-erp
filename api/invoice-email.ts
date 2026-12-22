import {createClient} from '@supabase/supabase-js';
import {createHash} from 'node:crypto';
import {billingRecipient,canSendInvoice,invoiceMail,validAddress} from '../src/services/invoiceMail.js';
import {invoicePdf} from '../src/services/invoicePdf.js';
import type {SaleRecord} from '../src/domain/types.js';

type Request={method?:string;headers:Record<string,string|string[]|undefined>;body?:unknown};
type Response={setHeader(name:string,value:string):void;status(n:number):Response;json(data:unknown):void};
export default async function handler(req:Request,res:Response){
 res.setHeader('Cache-Control','no-store');
 const fail=(status:number,error:string)=>res.status(status).json({error});
 const {RESEND_API_KEY:key,FARMI_INVOICE_FROM:from}=process.env;
 const configured=Boolean(key && from && validAddress(from));
 if(req.method==='GET')return res.status(200).json({configured});
 if(req.method!=='POST')return fail(405,'Método no permitido.');
 if(!configured)return fail(503,'El envío directo aún no está configurado.');
 const auth=req.headers.authorization;
 if(typeof auth!=='string'||!auth.startsWith('Bearer '))return fail(401,'Inicia sesión nuevamente.');
 const body=req.body as {id?:number;date?:string;recipient?:string;number?:string;total?:number};
 if(!body||!Number.isSafeInteger(body.id)||typeof body.date!=='string'||typeof body.recipient!=='string'||
    !validAddress(body.recipient)||typeof body.number!=='string'||!Number.isFinite(body.total))
  return fail(400,'Revisa la factura y el correo.');
 const url=process.env.VITE_SUPABASE_URL||process.env.SUPABASE_URL;
 const anon=process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY;
 if(!url||!anon)return fail(503,'Falta la configuración de sesión.');
 try{
  const db=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await db.auth.getUser(auth.slice(7));
  if(error||!user)return fail(401,'La sesión caducó.');
  if(!canSendInvoice(user.app_metadata))return fail(403,'Sin permiso de envío.');
  // Read only under the requesting account's JWT and its normal RLS policies.
  const result=process.env.VITE_FARMI_SHARED_INVENTORY==='true'
   ?await db.rpc('farmi_shared_inventory_read_compact')
   :await db.from('erp_state').select('state').eq('user_id',user.id).maybeSingle();
  const state=result.data?.state;
  if(result.error||!Array.isArray(state?.sales)||!Array.isArray(state.customers)||!state.settings)
   return fail(409,'No se pudo verificar la factura sincronizada.');
  const matches=state.sales.filter((s:SaleRecord)=>s.id===body.id && s.date===body.date &&
    (s.invoiceNumber||'V-'+s.id)===body.number && s.total===body.total &&
    ['minorista','mayorista','factura_estandar'].includes(s.type));
  if(matches.length!==1)return fail(409,'Actualiza el historial antes de enviar.');
  const sale:SaleRecord=matches[0];
  if(billingRecipient(sale,state.customers)!==body.recipient)
   return fail(409,'El correo no coincide con el cliente registrado. Actualiza sus datos.');
  const {subject,filename,text}=invoiceMail(sale);
  const content=await invoicePdf(sale,state.settings);
  const idempotency=createHash('sha256').update(JSON.stringify([user.id,sale.id,sale.date,body.recipient])).digest('hex');
  const sent=await fetch('https://api.resend.com/emails',{
   method:'POST',signal:AbortSignal.timeout(15000),
   headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':idempotency},
   body:JSON.stringify({from,to:[body.recipient],subject,text,attachments:[{filename,content}]})
  });
  if(!sent.ok)return fail(502,'El proveedor no aceptó el envío. Revisa la configuración del remitente.');
  const receipt=await sent.json();
  if(!receipt?.id)return fail(502,'No se recibió confirmación del proveedor.');
  return res.status(200).json({accepted:true});
 }catch{
  return fail(502,'No se pudo confirmar el envío. Verifica el estado antes de reenviar.');
 }
}
