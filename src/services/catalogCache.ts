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
