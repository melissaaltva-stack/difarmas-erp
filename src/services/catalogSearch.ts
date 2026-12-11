import type {Product} from '../domain/types';

export type CatalogSearchEntry={product:Product;text:string};
export function buildCatalogSearchIndex(products:readonly Product[],fields:(p:Product)=>readonly unknown[],options:{includeInactive?:boolean}={}):CatalogSearchEntry[]{
 return products.filter(product=>!product.archivedAt||(options.includeInactive===true&&product.archiveReason==='inactive')).map(product=>({product,text:fields(product).join(' ').toLowerCase()}));
}
/** Stop at the visible result limit; preserve source order and original substring matching. */
export function searchCatalog(index:readonly CatalogSearchEntry[],query:string,limit=Infinity):Product[]{
 if(limit<=0)return [];
 const term=query.toLowerCase(),out:Product[]=[];
 for(const entry of index){
  if(!entry.text.includes(term))continue;
  out.push(entry.product);
  if(out.length>=limit)break;
 }
 return out;
}
