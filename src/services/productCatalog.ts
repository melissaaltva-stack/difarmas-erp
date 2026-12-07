import {isCatalogImageReference} from './catalogImageReference';
import type {Product,ProductCatalogs} from '../domain/types';

export type CatalogField='code'|'presentation'|'category'|'laboratory'|'ingredients';
export type CatalogOptions={price:'none'|'retail'|'wholesale'|'both';laboratories:string[];category:string;presentation:string;stockOnly:boolean;photoOnly:boolean;photos:boolean;fields:CatalogField[];sort:'name'|'laboratory'|'category'};
export const defaultCatalogOptions:CatalogOptions={price:'none',laboratories:[],category:'',presentation:'',stockOnly:false,photoOnly:false,photos:true,fields:['presentation','category','laboratory','ingredients'],sort:'name'};
export const catalogFields:{key:CatalogField;label:string}[]=[{key:'code',label:'Código'},{key:'presentation',label:'Presentación'},{key:'category',label:'Categoría'},{key:'laboratory',label:'Laboratorio'},{key:'ingredients',label:'Principio activo'}];
const normalize=(value:string|undefined)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
/** Same presentation registry used by inventory and the commercial catalog. */
export function configuredPresentations(catalogs?:ProductCatalogs):string[]{
 return catalogs?.presentations??['Caja','Frasco','Ampolla','Blíster','Unidad'];
}
export function catalogProductsWithConfiguredPresentations(products:readonly Product[],presentations:readonly string[]):Product[]{
 const exact=new Set(presentations);
 const equivalents=new Map<string,string[]>();
 for(const name of presentations){
  const key=normalize(name);
  if(!key)continue;
  const matches=equivalents.get(key)??[];
  if(!matches.includes(name))matches.push(name);
  equivalents.set(key,matches);
 }
 return products.map(product=>{
  if(exact.has(product.presentation))return product;
  const matches=equivalents.get(normalize(product.presentation));
  // Do not infer pack size or replace unmatched historical presentations.
  return matches?.length===1?{...product,presentation:matches[0]}:product;
 });
}
export const catalogImageSource=(value?:string)=>value&&(isCatalogImageReference(value)||/^(https?:\/\/)/i.test(value)||/^data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp);base64,[a-z0-9+/=\s]+$/i.test(value))?value:'';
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
 const result=products.filter(p=>!p.archivedAt&&(!labs.size||labs.has(normalize(p.laboratory)))&&(!category||normalize(p.category)===category)&&(!presentation||normalize(p.presentation)===presentation)&&(!options.stockOnly||p.stock>0)&&(!options.photoOnly||Boolean(catalogImageSource(p.imageUrl)))&&(!term||normalize([p.name,p.code,p.category,p.laboratory,p.presentation,...(p.activeIngredients??[])].join(' ')).includes(term)));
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

const escapeCatalogHtml=(value:unknown)=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const catalogMoney=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'});
/** Standalone HTML uses real, visually separated laboratory sheets and a repeatable print table header. */
export function buildCatalogHtml(products:readonly Product[],options:CatalogOptions,businessName:string):string{
 if(options.photos&&products.some(p=>isCatalogImageReference(p.imageUrl)))throw new Error('Recupera las fotografías antes de generar el catálogo.');
 const esc=escapeCatalogHtml;
 const renderCard=(p:Product)=>{
  const description=catalogDescription(p,options),source=catalogImageSource(p.imageUrl);
  const photo=options.photos?'<div class="photo">'+(source?'<img src="'+esc(source)+'" alt="'+esc(p.name)+'">':'<span>Sin imagen</span>')+'</div>':'';
  const prices=catalogPrices(p,options).map(price=>'<div class="price">'+esc(price.label)+': '+esc(catalogMoney.format(price.value))+'</div>').join('');
  return '<article class="product">'+photo+'<h2>'+esc(p.name)+'</h2>'+(description?'<p>'+esc(description)+'</p>':'')+prices+'</article>';
 };
 const grouped=options.sort==='laboratory';
 const groups=grouped?catalogLaboratoryGroups(products):[];
 const content=grouped?groups.map(group=>'<section class="laboratory-sheet"><table class="laboratory-table"><thead><tr><th colspan="3"><div class="catalog-brand">'+esc(businessName)+'</div><div class="catalog-subtitle">Catálogo de productos</div><div class="laboratory-heading">'+esc(group.name)+'</div><div class="laboratory-count">'+group.products.length+' productos</div></th></tr></thead><tbody>'+catalogProductRows(group.products).map(row=>'<tr>'+row.map(p=>'<td>'+renderCard(p)+'</td>').join('')+'<td class="empty-cell"></td>'.repeat(3-row.length)+'</tr>').join('')+'</tbody></table></section>').join(''):'<section class="catalog-sheet"><header><h1>'+esc(businessName)+'</h1><p>Catálogo de productos · '+products.length+' productos</p></header><main class="grid">'+products.map(renderCard).join('')+'</main></section>';
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Catálogo '+(grouped?'por laboratorios · ':'de productos · ')+esc(businessName)+'</title><style>'+
 ' *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#243044;background:#edf2f0;margin:0;padding:24px}.catalog-sheet,.laboratory-sheet{max-width:920px;margin:0 auto 28px;background:#fff;padding:22px;border:1px solid #dce3e8;border-radius:8px;box-shadow:0 3px 14px #18372b15}.laboratory-sheet{min-height: min(85vh, 1050px)}header{text-align:center;border-bottom:2px solid #167c70;margin-bottom:18px;padding-bottom:12px}header h1{margin:0;color:#167c70}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.product{border:1px solid #dce3e8;border-radius:8px;padding:10px;break-inside:avoid;overflow-wrap:anywhere}.photo{height:150px;display:flex;align-items:center;justify-content:center;background:#fff}.photo img{max-width:100%;max-height:145px;object-fit:contain}.product h2{font-size:14px;margin:8px 0 5px}.product p{font-size:12px;line-height:1.4;margin:0}.price{font-size:12px;font-weight:bold;margin-top:8px;color:#167c70}.laboratory-table{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:8px}.laboratory-table th{text-align:center;padding:0 0 5px}.laboratory-table td{vertical-align:top;padding:0;overflow-wrap:anywhere}.catalog-brand{font-size:22px;font-weight:bold;color:#167c70}.catalog-subtitle{font-size:12px;margin:4px 0 10px}.laboratory-heading{padding:10px 12px;border:1px solid #167c70;border-radius:6px;background:#167c70;color:#fff;text-align:left;font-size:16px;font-weight:bold;overflow-wrap:anywhere}.laboratory-count{font-size:11px;color:#536b61;text-align:left;margin:6px 0}.laboratory-table tr{break-inside:avoid;page-break-inside:avoid}@media screen and (max-width:600px){body{padding:10px}.laboratory-sheet,.catalog-sheet{padding:10px}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.laboratory-table,.laboratory-table thead,.laboratory-table tbody,.laboratory-table th,.laboratory-table td{display:block}.laboratory-table thead tr{display:block}.laboratory-table tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0}.empty-cell{display:none!important}}@media print{@page{size:letter portrait;margin:12mm}body{background:#fff;margin:0;padding:0}.catalog-sheet,.laboratory-sheet{max-width:none;min-height:0;margin:0;padding:0;border:0;border-radius:0;box-shadow:none;break-inside:auto}.laboratory-sheet+.laboratory-sheet{break-before:page;page-break-before:always}.laboratory-table{border-spacing:5px}.laboratory-table thead{display:table-header-group;break-inside:avoid}.laboratory-table tbody{display:table-row-group}.laboratory-heading{print-color-adjust:exact;-webkit-print-color-adjust:exact}.photo{height:125px}.photo img{max-height:120px}.product{padding:8px}.product h2{font-size:13px}.product p,.price{font-size:11px}}'+
 '</style></head><body>'+content+(!products.length?'<p>No hay productos para los filtros seleccionados.</p>':'')+'</body></html>';
}
