import type {Product,ProductLocation} from '../domain/types';

const clean=(value:unknown)=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,80):'';
export const locationKey=(value:string)=>clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-HN');
export function normalizeProductLocations(value:unknown):ProductLocation[]{
 const result:ProductLocation[]=[];const seen=new Set<string>();
 if(!Array.isArray(value))return result;
 for(const entry of value){
  if(!entry||typeof entry!=='object')continue;
  const container=clean(entry.container),level=clean(entry.level),compartment=clean(entry.compartment);
  if(!container)continue;
  const key=JSON.stringify([container,level,compartment].map(locationKey));
  if(seen.has(key))continue;seen.add(key);result.push({container,level,compartment});
  if(result.length===20)break;
 }
 return result;
}
export function productLocationLabel(product:Pick<Product,'physicalLocations'>):string{
 return normalizeProductLocations(product.physicalLocations).map(l=>[l.container,l.level&&'Nivel '+l.level,l.compartment&&'Compartimento '+l.compartment].filter(Boolean).join(' · ')).join(' / ');
}
export function physicalContainerOptions(products:readonly Product[],registered:readonly string[]=[]):string[]{
 const entries=new Map<string,string>();
 for(const name of [...registered,...products.flatMap(p=>normalizeProductLocations(p.physicalLocations).map(l=>l.container))]){
  const value=clean(name),key=locationKey(value);if(key&&!entries.has(key))entries.set(key,value);
 }
 return [...entries.values()].sort((a,b)=>a.localeCompare(b,'es-HN',{numeric:true}));
}
export const matchesPhysicalContainer=(p:Product,container:string)=>!container||normalizeProductLocations(p.physicalLocations).some(l=>locationKey(l.container)===locationKey(container));

export function appendPhysicalLocation(products:readonly Product[],ids:readonly number[],value:ProductLocation):Product[]|null{
 const requested=new Set(ids),[location]=normalizeProductLocations([value]);
 if(!location||!requested.size||requested.size>500)return null;
 const eligible=products.filter(p=>requested.has(p.id)&&!p.archivedAt&&p.itemType!=='Servicio');
 if(eligible.length!==requested.size)return null;
 const changes=new Map<number,Product>();
 for(const p of eligible){
  const before=normalizeProductLocations(p.physicalLocations);
  const same=before.some(l=>[l.container,l.level,l.compartment].map(locationKey).join('\u0000')===[location.container,location.level,location.compartment].map(locationKey).join('\u0000'));
  if(same)continue;
  if(before.length>=20)return null;
  changes.set(p.id,{...p,physicalLocations:[...before,location]});
 }
 return products.map(p=>changes.get(p.id)??p);
}
