import type {Product} from '../domain/types';
import {requireSupabase} from './supabaseClient';
import {isCatalogImageReference} from './catalogImageReference';
const pending=new Map<string,Promise<string>>();
/** Only coalesce concurrent reads for the same authenticated session; no disk
 * cache and no cross-account photo cache. Server checks the current reference. */
export async function resolveCatalogImage(productId:number,source:string):Promise<string>{
 if(!isCatalogImageReference(source))return source;
 if(!Number.isSafeInteger(productId)||productId<1)throw new Error('Producto inválido.');
 const client=requireSupabase();
 const session=await client.auth.getSession();
 const token=session.data.session?.access_token;
 if(session.error||!token)throw new Error('Inicia sesión para cargar la imagen.');
 const key=JSON.stringify([token,productId,source]);
 const active=pending.get(key);if(active)return active;
 const request=(async()=>{
  const {data,error}=await client.rpc('farmi_catalog_image_read',{p_product_id:productId,p_reference:source});
  if(error)throw new Error(error.message);
  if(typeof data!=='string'||!/^data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp);base64,[a-z0-9+/=\s]+$/i.test(data))throw new Error('La imagen cambió o no está disponible. Actualiza el catálogo.');
  const current=await client.auth.getSession();
  if(current.error||current.data.session?.access_token!==token)throw new Error('La sesión cambió.');
  return data;
 })();
 pending.set(key,request);
 try{return await request;}finally{if(pending.get(key)===request)pending.delete(key);}
}
/** Resolve the selected export only, in small batches; never mutate inventory.
 * Missing photos fail the export rather than silently dropping them. */
export async function resolveCatalogExportImages(products:readonly Product[]):Promise<Product[]>{
 const result=[...products];
 const indexes=result.map((p,i)=>isCatalogImageReference(p.imageUrl)?i:-1).filter(i=>i>=0);
 for(let offset=0;offset<indexes.length;offset+=4)await Promise.all(indexes.slice(offset,offset+4).map(async i=>{
  const product=result[i];result[i]={...product,imageUrl:await resolveCatalogImage(product.id,product.imageUrl!)};
 }));
 return result;
}
