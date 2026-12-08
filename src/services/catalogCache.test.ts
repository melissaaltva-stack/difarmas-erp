import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {compactCatalogCache,reconstructCatalogJson,parseVerifiedCatalog} from './catalogCache';
const product=(id:number,imageUrl?:string)=>({id,name:'Prueba',stock:4,imageUrl} as Product);
describe('shared catalog cache',()=>{
 it('removes embedded photographs from the cache without changing live products',()=>{
  const original=product(1,'data:image/jpeg;base64,abc');
  expect(compactCatalogCache([original])).toEqual([{id:1,name:'Prueba',stock:4}]);
  expect(original.imageUrl).toBe('data:image/jpeg;base64,abc');
 });
 it('retains external image URLs and products without photographs',()=>{
  const items=[product(1,'https://example.com/image.jpg'),product(2)];
  expect(compactCatalogCache(items)).toEqual(items);
 });
});

describe('PostgreSQL JSON candidate serialization',()=>{
 it('matches ordered UTF-8 keys, whitespace and nested values',()=>{
  const rows=[{stock:5,id:1,name:'Ácido',cost:2.5,nested:{'é':1,'a':false,'aa':[null,'A"B']}}];
  expect(reconstructCatalogJson(rows)).toBe('[{"id": 1, "cost": 2.5, "name": "Ácido", "stock": 5, "nested": {"a": false, "aa": [null, "A\\"B"], "é": 1}}]');
  expect(parseVerifiedCatalog(reconstructCatalogJson(rows))).toEqual(rows);
 });
 it('does not create reusable candidates for malformed or duplicate rows',()=>{
  expect(reconstructCatalogJson([{id:1},{id:1}])).toBeUndefined();
  expect(reconstructCatalogJson([{id:1,stock:Infinity}])).toBeUndefined();
 });
});
