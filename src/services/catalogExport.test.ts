import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {defaultCatalogOptions} from './productCatalog';
import {catalogExportSheets,catalogExportCsv} from './catalogExport';
const product=(id:number,laboratory:string):Product=>({id,name:'Producto '+id,code:String(id),laboratory,category:'Medicamentos',presentation:'Caja',cost:5,retail:10,wholesale:8,stock:2,minStock:1,lot:'',expiry:'',supplier:''});
describe('catalog download formats',()=>{
 it('generates separate laboratory sheets and numeric selected prices',()=>{
  const sheets=catalogExportSheets([product(1,'Finlay'),product(2,'Denk')],{...defaultCatalogOptions,sort:'laboratory',price:'wholesale'});
  expect(sheets.map(s=>s.name)).toEqual(['Denk','Finlay']);
  expect(sheets[0].rows[0]).not.toContain('Precio minorista');
  const row=sheets[0].rows[1];
  expect(row[row.length-1]).toBe(8);
 });
 it('keeps unique legal Excel sheet names',()=>{
  const sheets=catalogExportSheets([product(1,'Laboratorio A/B'),product(2,'Laboratorio A:B')],{...defaultCatalogOptions,sort:'laboratory'});
  expect(new Set(sheets.map(s=>s.name)).size).toBe(2);
  expect(sheets.every(s=>s.name.length<=31&&!s.name.includes('/')&&!s.name.includes(':'))).toBe(true);
 });
 it('preserves laboratory identity in CSV even if hidden in the product card',()=>{
  const csv=catalogExportCsv([product(1,'Finlay')],{...defaultCatalogOptions,sort:'laboratory',fields:[],price:'retail'});
  expect(csv).toContain('"Laboratorio";"Producto";"Precio minorista"');
  expect(csv).toContain('"Finlay";"Producto 1";"10"');
  expect(csv).not.toContain('Precio mayorista');
 });
});
