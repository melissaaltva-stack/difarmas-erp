import {createClient} from '@supabase/supabase-js';

type Req={method?:string};
type Res={status(code:number):Res;setHeader(name:string,value:string):void;json(body:unknown):void};
type RecordValue=Record<string,unknown>;
const asRecord=(value:unknown):RecordValue|null=>typeof value==='object'&&value!==null&&!Array.isArray(value)?value as RecordValue:null;
const safeText=(value:unknown,max=180)=>typeof value==='string'?value.trim().slice(0,max):'';
function publicCategory(value:unknown):string {
  const category=safeText(value,80).toLocaleLowerCase('es-HN');
  if(category.includes('higiene'))return 'Higiene';
  if(category.includes('personal')||category.includes('bebe')||category.includes('bebé'))return 'Cuidado personal';
  if(category.includes('vitamina')||category.includes('suplement'))return 'Vitaminas';
  if(category.includes('medic')||category.includes('farmac'))return 'Medicamentos';
  return 'Bienestar';
}
function legacyPublicProduct(value:unknown){
  const product=asRecord(value);
  if(!product)return null;
  const id=safeText(product.id,80),name=safeText(product.name);
  const price=product.price;
  if(!id||!name||typeof price!=='number'||!Number.isFinite(price)||price<0)return null;
  // Maintain the legacy DTO shape without taking private or unapproved data.
  // The current public storefront uses the separate authorized image RPC.
  return {id,code:'',name,category:publicCategory(product.category),description:safeText(product.description)||'Consulta disponibilidad en DIFARMÁS.',price,currency:'HNL',imageUrl:'',tag:'DIFARMÁS',mark:'D'};
}

/** Compatibility endpoint for old storefront clients. The single publication
 * authority is the public RPC; never read erp_state with a privileged key. */
export default async function handler(req:Req,res:Res){
  res.setHeader('Cache-Control','no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Vary','Accept');
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Método no permitido.'});}
  const url=process.env.VITE_SUPABASE_URL||process.env.SUPABASE_URL;
  const key=process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY;
  if(!url||!key)return res.status(503).json({configured:false,products:[]});
  const unavailable=()=>res.status(502).json({error:'No se pudo consultar el catálogo público autorizado.',products:[]});
  try{
    const client=createClient(url.replace(/\/+$/,''),key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
    const {data,error}=await client.rpc('farmi_public_store_catalog');
    const catalog=asRecord(data);
    if(error||!catalog||typeof catalog.enabled!=='boolean'||!Array.isArray(catalog.products))return unavailable();
    const products=catalog.enabled?catalog.products.map(legacyPublicProduct).filter((p):p is NonNullable<ReturnType<typeof legacyPublicProduct>>=>p!==null):[];
    return res.status(200).json({configured:true,updatedAt:null,products});
  }catch{return unavailable();}
}
