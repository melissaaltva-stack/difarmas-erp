import type { Product, UserAccess } from '../domain/types';
export const RETAIL_LEVEL='Precio de venta 1';
export const WHOLESALE_LEVEL='Precio de venta mayoreo';
export const builtInPriceLevels=[RETAIL_LEVEL,WHOLESALE_LEVEL];
export const normalizePriceLevel=(value:string)=>value.normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('es');
export type SellerChoice={id:string;name:string};
export const localSellerChoices=(users:UserAccess[]):SellerChoice[]=>users.filter(user=>user.active&&user.role==='Ventas'&&user.id&&user.name.trim()).map(({id,name})=>({id,name}));
export function catalogPriceLevels(products:Product[]):string[]{
 const choices=new Map(builtInPriceLevels.map(level=>[normalizePriceLevel(level),level]));
 for(const product of products){
  if(product.archivedAt)continue;
  for(const option of product.additionalPrices??[]){
   const label=option.name.trim().replace(/\s+/g,' ');const key=normalizePriceLevel(label);
   if(key&&Number.isFinite(option.price)&&option.price>0&&!choices.has(key))choices.set(key,label);
  }
 }
 return [...builtInPriceLevels,...[...choices.values()].filter(level=>!builtInPriceLevels.includes(level)).sort((a,b)=>a.localeCompare(b,'es'))];
}
export function additionalCatalogPrice(product:Product,level:string):number|null {
 if(builtInPriceLevels.includes(level))return null;
 const matches=(product.additionalPrices??[]).filter(option=>normalizePriceLevel(option.name)===normalizePriceLevel(level));
 if(matches.length!==1||!Number.isFinite(matches[0].price)||matches[0].price<=0)return null;
 return matches[0].price;
}
