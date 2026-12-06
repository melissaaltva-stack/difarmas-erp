import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {defaultCatalogOptions,selectCatalogProducts,catalogColumns,catalogValues,catalogPrices,catalogDescription} from './productCatalog';
const product=(id:number,name:string,laboratory:string,stock:number):Product=>({id,name,laboratory,stock,code:String(id),presentation:'Caja',category:'Medicamentos',cost:5,retail:10,wholesale:8,minStock:1,lot:'',expiry:'',supplier:''});
const products=[product(1,'Zeta','Finlay',0),product(2,'Ácido','Finlay',5),product(3,'Beta','Otros',2)];
describe('configurable product catalog',()=>{
 it('excludes retail price from wholesale output',()=>{const options={...defaultCatalogOptions,price:'wholesale' as const};expect(catalogPrices(products[0],options)).toEqual([{label:'Mayorista',value:8}]);expect(catalogColumns(options)).not.toContain('Precio minorista');expect(catalogValues(products[0],options)).not.toContain('10');});
 it('combines laboratory and stock filters',()=>{expect(selectCatalogProducts(products,{...defaultCatalogOptions,laboratories:['FINLAY'],stockOnly:true},'acido').map(p=>p.id)).toEqual([2]);});
 it('supports optional descriptions and no prices',()=>{const options={...defaultCatalogOptions,fields:[]};expect(catalogDescription(products[0],options)).toBe('');expect(catalogColumns(options)).toEqual(['Producto']);expect(catalogValues(products[0],options)).toEqual(['Zeta']);});
});
