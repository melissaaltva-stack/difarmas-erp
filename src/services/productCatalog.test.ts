import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {defaultCatalogOptions,selectCatalogProducts,catalogColumns,catalogValues,catalogPrices,catalogDescription,catalogLaboratoryGroups,catalogProductRows,buildCatalogHtml} from './productCatalog';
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
