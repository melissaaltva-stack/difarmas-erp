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
