import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {defaultCatalogOptions,selectCatalogProducts,catalogColumns,catalogValues,catalogPrices,catalogDescription,catalogLaboratoryGroups,catalogProductRows,buildCatalogHtml,configuredPresentations,catalogProductsWithConfiguredPresentations} from './productCatalog';
const product=(id:number,name:string,laboratory:string,stock:number):Product=>({id,name,laboratory,stock,code:String(id),presentation:'Caja',category:'Medicamentos',cost:5,retail:10,wholesale:8,minStock:1,lot:'',expiry:'',supplier:''});
const products=[product(1,'Zeta','Finlay',0),product(2,'Ácido','Finlay',5),product(3,'Beta','Otros',2)];
describe('configurable product catalog',()=>{
 it('excludes retail price from wholesale output',()=>{const options={...defaultCatalogOptions,price:'wholesale' as const};expect(catalogPrices(products[0],options)).toEqual([{label:'Mayorista',value:8}]);expect(catalogColumns(options)).not.toContain('Precio minorista');expect(catalogValues(products[0],options)).not.toContain('10');});
 it('combines laboratory and stock filters',()=>{expect(selectCatalogProducts(products,{...defaultCatalogOptions,laboratories:['FINLAY'],stockOnly:true},'acido').map(p=>p.id)).toEqual([2]);});
 it('supports optional descriptions and no prices',()=>{const options={...defaultCatalogOptions,fields:[]};expect(catalogDescription(products[0],options)).toBe('');expect(catalogColumns(options)).toEqual(['Producto']);expect(catalogValues(products[0],options)).toEqual(['Zeta']);});
});

describe('laboratory catalogue sections',()=>{
 it('groups matching laboratory names and alphabetizes their products',()=>{
  const groups=catalogLaboratoryGroups([...products,product(4,'Alfa',' finlay ',1),product(5,'Sin datos','',1)]);
  expect(groups.map(g=>g.name)).toEqual(['Finlay','Otros','Sin laboratorio registrado']);
  expect(groups[0].products.map(p=>p.id)).toEqual([2,4,1]);
 });
 it('keeps laboratories separate and preserves every product in printable rows',()=>{
  const source=Array.from({length:8},(_,i)=>product(i+10,'Producto '+i,i<7?'Finlay':'Otros',1));
  const groups=catalogLaboratoryGroups(source);
  expect(groups.map(g=>catalogProductRows(g.products).map(row=>row.length))).toEqual([[3,3,1],[1]]);
  expect(groups.flatMap(g=>g.products.map(p=>p.id))).toEqual(source.map(p=>p.id));
 });
});

describe('downloaded catalog document',()=>{
 it('generates distinct laboratory sheets and repeated print headers with no unselected price',()=>{
  const html=buildCatalogHtml(products,{...defaultCatalogOptions,sort:'laboratory',price:'wholesale'},'DIFARMÁS');
  expect(html.match(/<section class="laboratory-sheet">/g)).toHaveLength(2);
  expect(html.match(/<thead>/g)).toHaveLength(2);
  expect(html).toContain('<div class="laboratory-heading">Finlay</div>');
  expect(html).toContain('<div class="laboratory-heading">Otros</div>');
  expect(html).toContain('.laboratory-sheet+.laboratory-sheet{break-before:page;page-break-before:always}');
  expect(html).not.toContain('Minorista:');
  expect(html).toContain('Mayorista:');
 });
 it('keeps the normal catalog layout when ordering by name',()=>{
  const html=buildCatalogHtml(products,defaultCatalogOptions,'DIFARMÁS');
  expect(html).toContain('<section class="catalog-sheet">');
  expect(html).not.toContain('<section class="laboratory-sheet">');
 });
});

describe('inventory presentation registry',()=>{
 it('uses the configured presentation list, including unused options and explicit empty lists',()=>{
  expect(configuredPresentations({categories:[],laboratories:[],presentations:['Blíster','Caja x 100 tabletas','Ampolla']})).toEqual(['Blíster','Caja x 100 tabletas','Ampolla']);
  expect(configuredPresentations({categories:[],laboratories:[],presentations:[]})).toEqual([]);
 });
 it('uses the exact registered spelling in downloadable HTML and CSV without changing inventory',()=>{
  const original={...products[0],presentation:' blister '};
  const source=catalogProductsWithConfiguredPresentations([original],['Blíster','Caja']);
  const options={...defaultCatalogOptions,presentation:'Blíster'};
  const filtered=selectCatalogProducts(source,options,'');
  expect(filtered).toHaveLength(1);
  expect(buildCatalogHtml(filtered,options,'DIFARMÁS')).toContain('Blíster');
  expect(catalogValues(filtered[0],options)).toContain('Blíster');
  expect(original.presentation).toBe(' blister ');
 });
 it('does not silently alter pack sizes or ambiguous presentations',()=>{
  const historical={...products[0],presentation:'Caja x 100 tabletas'};
  expect(catalogProductsWithConfiguredPresentations([historical],['Caja'])[0]).toBe(historical);
 });
});

it('recognizes deferred photos in filters without embedding private references in documents',()=>{
 const p={...products[0],imageUrl:'farmi-image:v1:'+'a'.repeat(64)};
 expect(selectCatalogProducts([p],{...defaultCatalogOptions,photoOnly:true},'')).toEqual([p]);
 expect(()=>buildCatalogHtml([p],defaultCatalogOptions,'DIFARMÁS')).toThrow(/fotografías/);
 expect(buildCatalogHtml([p],{...defaultCatalogOptions,photos:false},'DIFARMÁS')).not.toContain('farmi-image:');
});
