import type { Product, UserAccess } from '../domain/types';
export const RETAIL_LEVEL='Precio de venta 1';
export const WHOLESALE_LEVEL='Precio de venta mayoreo';
export const builtInPriceLevels=[RETAIL_LEVEL,WHOLESALE_LEVEL];
// Display the same names as Nuevo producto. Keep the historical identifiers
// as values for persistence, pricing validation and customer assignments.
export const catalogPriceLevelLabel=(level:string)=>level===RETAIL_LEVEL?'Minorista':level===WHOLESALE_LEVEL?'Mayorista':level;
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
 if(matches.length!==1||!Number.isFinite(matches[0].price)||matches[0].price<=0||((matches[0].units??1)!==1)|| (matches[0].taxRate!==undefined&&matches[0].taxRate!==(product.taxEnabled?product.taxRate??15:0)))return null;
 return matches[0].price;
}

/** Enable in Testing only after the matching server validator is installed and checked. */
export const additionalPricingEnabled=()=>import.meta.env.VITE_FARMI_ADDITIONAL_PRICING==='1';
export function catalogPriceForLevel(product:Product,level:string,units=1,unitName?:string,allowAdditional=additionalPricingEnabled()):number|null{
 if(!Number.isInteger(units)||units<1)return null;
 const presentation=units===1?undefined:(product.unitPresentations??[]).filter(option=>option.name===unitName&&option.unitsPerPresentation===units);
 if(units>1&&(!product.unitInventoryEnabled||presentation?.length!==1))return null;
 let price:number|null;
 if(level===RETAIL_LEVEL||level===WHOLESALE_LEVEL){
  const base=level===WHOLESALE_LEVEL?product.wholesale:product.retail;
  const configured=level===WHOLESALE_LEVEL?presentation?.[0].wholesalePrice:presentation?.[0].retailPrice;
  price=units===1?base:configured??null;
 }else{
  if(!allowAdditional)return null;
  const unit=additionalCatalogPrice(product,level);
  price=unit===null?null:unit*units;
 }
 return price!==null&&Number.isFinite(price)&&price>0?price:null;
}
export const isAdditionalPriceLevel=(level:string)=>!builtInPriceLevels.includes(level);

export function customerPriceLevelMatches(customer:Pick<import('../domain/types').Customer,'priceList'>|undefined|null,level:string):boolean{
 if(customer?.priceList)return normalizePriceLevel(customer.priceList)===normalizePriceLevel(level);
 // Without a client assigned to an extra level, it cannot remain active by accident.
 return !isAdditionalPriceLevel(level);
}
