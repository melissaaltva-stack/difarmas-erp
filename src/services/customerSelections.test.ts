import {describe,it,expect} from 'vitest';
import {catalogPriceLevelLabel,catalogPriceLevels,additionalCatalogPrice,localSellerChoices,WHOLESALE_LEVEL} from './customerSelections';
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

import {catalogPriceForLevel,RETAIL_LEVEL} from './customerSelections';
describe('configured sales levels',()=>{
 it('uses the catalog price only while additional level capability is enabled',()=>{
  const p={...product('Especial',25),retail:20,wholesale:15};
  expect(catalogPriceForLevel(p,'Especial',1,undefined,false)).toBeNull();
  expect(catalogPriceForLevel(p,'Especial',1,undefined,true)).toBe(25);
  expect(catalogPriceForLevel(p,RETAIL_LEVEL,1,undefined,false)).toBe(20);
 });
 it('requires an existing exact presentation and rejects missing and ambiguous levels',()=>{
  const p={...product('Especial',25),retail:20,unitInventoryEnabled:true,unitPresentations:[{id:'box',name:'Caja',unitsPerPresentation:3,retailPrice:59,wholesalePrice:42}]};
  expect(catalogPriceForLevel(p,'Especial',3,'Caja',true)).toBe(75);
  expect(catalogPriceForLevel(p,'Especial',2,'Caja',true)).toBeNull();
  expect(catalogPriceForLevel(p,'Otra',1,undefined,true)).toBeNull();
  expect(catalogPriceForLevel({...p,additionalPrices:[...p.additionalPrices!,{id:'dup',name:' especial ',price:24,marginPercent:0}]},'Especial',1,undefined,true)).toBeNull();
 });
});
import {customerPriceLevelMatches} from './customerSelections';
it('rejects a stale special price when client changes or becomes unregistered',()=>{
 expect(customerPriceLevelMatches({priceList:'Especial'},' especial ')).toBe(true);
 expect(customerPriceLevelMatches({priceList:'Mayorista'},'Especial')).toBe(false);
 expect(customerPriceLevelMatches(undefined,'Especial')).toBe(false);
 expect(customerPriceLevelMatches(undefined,RETAIL_LEVEL)).toBe(true);
});

it('shows the product form price level names while preserving sale identifiers',()=>{
 expect(catalogPriceLevelLabel(RETAIL_LEVEL)).toBe('Minorista');
 expect(catalogPriceLevelLabel(WHOLESALE_LEVEL)).toBe('Mayorista');
 expect(catalogPriceLevelLabel('Farmacia especial')).toBe('Farmacia especial');
 expect(catalogPriceLevels([product('Farmacia especial',25)])).toEqual([RETAIL_LEVEL,WHOLESALE_LEVEL,'Farmacia especial']);
});
