import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {compactCatalogCache} from './catalogCache';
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
