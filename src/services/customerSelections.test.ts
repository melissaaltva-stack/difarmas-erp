import {describe,it,expect} from 'vitest';
import {catalogPriceLevels,additionalCatalogPrice,localSellerChoices} from './customerSelections';
import type {Product, UserAccess} from '../domain/types';
const product=(name:string,price:number)=>({additionalPrices:[{id:Math.random().toString(),name,price,marginPercent:0}]} as Product);
describe('customer directory selections',()=>{
 it('merges matching level labels across product-specific identifiers',()=>{
  expect(catalogPriceLevels([product('Especial',23),product(' especial ',35)])).toEqual(['Precio de venta 1','Precio de venta mayoreo','Especial']);
  expect(additionalCatalogPrice(product('Especial',23),'especial')).toBe(23);
  expect(additionalCatalogPrice(product('Especial',35),'especial')).toBe(35);
 });
 it('rejects missing, zero, and ambiguous matching price options',()=>{
  expect(additionalCatalogPrice(product('Especial',15),'Otra')).toBeNull();
  expect(additionalCatalogPrice(product('Especial',0),'especial')).toBeNull();
  const ambiguous=product('Especial',23);ambiguous.additionalPrices!.push({id:'other',name:' especial ',price:35,marginPercent:0});
  expect(additionalCatalogPrice(ambiguous,'Especial')).toBeNull();
 });
 it('keeps only active Ventas accounts and preserves distinct identifiers for equal names',()=>{
  const users=[{id:'a',name:'Ana',role:'Ventas',active:true},{id:'b',name:'Ana',role:'Ventas',active:true},{id:'c',name:'Luis',role:'Ventas',active:false},{id:'d',name:'Juana',role:'Administrador',active:true}] as UserAccess[];
  expect(localSellerChoices(users)).toEqual([{id:'a',name:'Ana'},{id:'b',name:'Ana'}]);
 });
});
