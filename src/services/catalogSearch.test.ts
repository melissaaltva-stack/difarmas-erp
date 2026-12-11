import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {buildCatalogSearchIndex,searchCatalog} from './catalogSearch';
const products=[{id:1,code:'A1',name:'Acetaminofén'},{id:2,code:'B2',name:'Acetaminofén 500'},{id:3,code:'C3',name:'Suero'}] as Product[];
const index=buildCatalogSearchIndex(products,p=>[p.code,p.name]);
describe('catalog search',()=>{
 it('preserves order and case-insensitive substring matching',()=>expect(searchCatalog(index,'ACETAMINOFÉN').map(p=>p.id)).toEqual([1,2]));
 it('limits results and supports exact codes',()=>{expect(searchCatalog(index,'',1)).toEqual([products[0]]);expect(searchCatalog(index,'c3')).toEqual([products[2]]);});
 it('preserves live product references and returns no unmatched results',()=>{expect(searchCatalog(index,'A1')[0]).toBe(products[0]);expect(searchCatalog(index,'xyz')).toEqual([]);});
});

it('excludes archived products from new catalog searches without removing their underlying record',()=>{
 const archived={...products[0],stock:12,archivedAt:'2026-12-05T00:00:00Z'};
 const source=[archived,products[1]];
 expect(searchCatalog(buildCatalogSearchIndex(source,p=>[p.code,p.name]),'')).toEqual([products[1]]);
 expect(source[0].stock).toBe(12);
});

it('includes inactive rows only in the inventory search, never in normal catalog search',()=>{
 const inactive:Product={...products[0],stock:12,archivedAt:'2026-12-11T00:00:00Z',archiveReason:'inactive'};
 const deleted:Product={...products[1],archivedAt:'2026-12-11T00:00:00Z'};
 const rows=[inactive,deleted,products[2]];
 expect(searchCatalog(buildCatalogSearchIndex(rows,p=>[p.code,p.name]),'')).toEqual([products[2]]);
 expect(searchCatalog(buildCatalogSearchIndex(rows,p=>[p.code,p.name],{includeInactive:true}),'')).toEqual([inactive,products[2]]);
 expect(searchCatalog(buildCatalogSearchIndex(rows,p=>[p.code,p.name],{includeInactive:true}),'A1')).toEqual([inactive]);
});
