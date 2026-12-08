import type {Product} from '../domain/types';

export const sharedCatalogCacheKey='farmi_shared_catalog_cache_v1';

/** Only the local, non-authoritative cache is compacted; never mutate product state. */
export function compactCatalogCache(products:readonly Product[]):Product[]{
 return products.map(product=>{
  if(typeof product.imageUrl!=='string'||!/^data:image\//i.test(product.imageUrl))return product;
  const {imageUrl:_imageUrl,...metadata}=product;
  return metadata;
 });
}

/** Cancel obsolete writes when products, sync status or account changes. */
export function scheduleCatalogCache(write:()=>void):()=>void{
 if(typeof window.requestIdleCallback==='function'&&typeof window.cancelIdleCallback==='function'){
  const id=window.requestIdleCallback(()=>write(),{timeout:2500});
  return ()=>window.cancelIdleCallback(id);
 }
 const id=window.setTimeout(write,250);
 return ()=>window.clearTimeout(id);
}

export const maxVerifiedCatalogBytes=1572864;
/** Never treat compacted or locally edited rows as authoritative without a server hash. */
export function parseVerifiedCatalog(raw:unknown):Product[]|undefined{
 if(typeof raw!=='string'||raw.length>maxVerifiedCatalogBytes)return undefined;
 try{
  const rows:unknown=JSON.parse(raw);
  if(!Array.isArray(rows))return undefined;
  const ids=new Set<number>();
  for(const p of rows){
   if(!p||typeof p!=='object'||Array.isArray(p)||typeof p.id!=='number'||!Number.isSafeInteger(p.id)||ids.has(p.id))return undefined;
   ids.add(p.id);
  }
  return rows as Product[];
 }catch{return undefined;}
}
export async function catalogDigest(raw:string):Promise<string|undefined>{
 if(!globalThis.crypto?.subtle||raw.length>maxVerifiedCatalogBytes)return undefined;
 try{
  const bytes=new TextEncoder().encode(raw);
  if(bytes.length>maxVerifiedCatalogBytes)return undefined;
  const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 }catch{return undefined;}
}
export function readExactCatalogCache(key:string):string|undefined{
 try{return localStorage.getItem(key)??undefined;}catch{return undefined;}
}
export function saveExactCatalogCache(key:string,raw:string):boolean{
 const rows=parseVerifiedCatalog(raw);
 if(!rows||rows.some(p=>typeof p.imageUrl==='string'&&/^data:image\//i.test(p.imageUrl)))return false;
 try{localStorage.setItem(key,raw);return true;}catch{return false;}
}
