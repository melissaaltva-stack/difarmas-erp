import type {Product} from '../domain/types';

export type CatalogField='code'|'presentation'|'category'|'laboratory'|'ingredients';
export type CatalogOptions={price:'none'|'retail'|'wholesale'|'both';laboratories:string[];category:string;presentation:string;stockOnly:boolean;photoOnly:boolean;photos:boolean;fields:CatalogField[];sort:'name'|'laboratory'|'category'};
export const defaultCatalogOptions:CatalogOptions={price:'none',laboratories:[],category:'',presentation:'',stockOnly:false,photoOnly:false,photos:true,fields:['presentation','category','laboratory','ingredients'],sort:'name'};
export const catalogFields:{key:CatalogField;label:string}[]=[{key:'code',label:'Código'},{key:'presentation',label:'Presentación'},{key:'category',label:'Categoría'},{key:'laboratory',label:'Laboratorio'},{key:'ingredients',label:'Principio activo'}];
const normalize=(value:string|undefined)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
export const catalogImageSource=(value?:string)=>value&&(/^(https?:\/\/)/i.test(value)||/^data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp);base64,[a-z0-9+/=\s]+$/i.test(value))?value:'';
export function catalogFilterValues(products:readonly Product[],field:'laboratory'|'category'|'presentation'):string[]{
 const values=new Map<string,string>();
 for(const product of products){
  const value=String(product[field]??'').trim();
  const key=normalize(value);
  if(key)values.set(key,value);
 }
 return [...values.values()].sort((a,b)=>a.localeCompare(b,'es-HN'));
}
export function selectCatalogProducts(products:readonly Product[],options:CatalogOptions,query:string){
 const labs=new Set(options.laboratories.map(normalize)),category=normalize(options.category),presentation=normalize(options.presentation),term=normalize(query);
 const result=products.filter(p=>(!labs.size||labs.has(normalize(p.laboratory)))&&(!category||normalize(p.category)===category)&&(!presentation||normalize(p.presentation)===presentation)&&(!options.stockOnly||p.stock>0)&&(!options.photoOnly||Boolean(catalogImageSource(p.imageUrl)))&&(!term||normalize([p.name,p.code,p.category,p.laboratory,p.presentation,...(p.activeIngredients??[])].join(' ')).includes(term)));
 const sortKey=options.sort;
 return result.sort((a,b)=>(sortKey==='name'?0:String(a[sortKey]??'').localeCompare(String(b[sortKey]??''),'es-HN'))||a.name.localeCompare(b.name,'es-HN')||a.id-b.id);
}
const fieldValue=(product:Product,key:CatalogField)=>key==='ingredients'?(product.activeIngredients??[]).join(', '):String(product[key]??'');
export function catalogDescription(product:Product,options:CatalogOptions){return catalogFields.filter(f=>options.fields.includes(f.key)).map(f=>fieldValue(product,f.key)).filter(Boolean).join(' · ');}
export function catalogPrices(product:Product,options:CatalogOptions){const result:{label:string;value:number}[]=[];if(options.price==='retail'||options.price==='both')result.push({label:'Minorista',value:product.retail});if(options.price==='wholesale'||options.price==='both')result.push({label:'Mayorista',value:product.wholesale});return result;}
export function catalogColumns(options:CatalogOptions){return ['Producto',...catalogFields.filter(f=>options.fields.includes(f.key)).map(f=>f.label),...(options.price==='retail'||options.price==='both'?['Precio minorista']:[]),...(options.price==='wholesale'||options.price==='both'?['Precio mayorista']:[])];}
export function catalogValues(product:Product,options:CatalogOptions){return [product.name,...catalogFields.filter(f=>options.fields.includes(f.key)).map(f=>fieldValue(product,f.key)),...catalogPrices(product,options).map(p=>String(p.value))];}

export type CatalogLaboratoryGroup={key:string;name:string;products:Product[]};
export function catalogLaboratoryGroups(products:readonly Product[]):CatalogLaboratoryGroup[]{
 const groups=new Map<string,CatalogLaboratoryGroup>();
 for(const product of products){
  const name=String(product.laboratory??'').trim();
  const key=normalize(name);
  let group=groups.get(key);
  if(!group){group={key,name:name||'Sin laboratorio registrado',products:[]};groups.set(key,group);}
  group.products.push(product);
 }
 return [...groups.values()].sort((a,b)=>a.key===''?1:b.key===''?-1:a.name.localeCompare(b.name,'es-HN')).map(group=>({...group,products:group.products.sort((a,b)=>a.name.localeCompare(b.name,'es-HN')||a.id-b.id)}));
}
export function catalogProductRows(products:readonly Product[]):Product[][]{
 const rows:Product[][]=[];
 for(let index=0;index<products.length;index+=3)rows.push(products.slice(index,index+3));
 return rows;
}
