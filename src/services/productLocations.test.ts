import {describe,it,expect} from 'vitest';
import type {Product} from '../domain/types';
import {normalizeProductLocations,productLocationLabel,physicalContainerOptions,matchesPhysicalContainer} from './productLocations';
describe('physical product locations',()=>{
 it('trims and deduplicates entries and ignores empty containers',()=>{
  expect(normalizeProductLocations([{container:' Estante  03 ',level:' 2 ',compartment:' B '},{container:'estante 03',level:'2',compartment:'b'},{container:' ',level:'1'},null])).toEqual([{container:'Estante 03',level:'2',compartment:'B'}]);
 });
 it('supports multiple locations and legacy products',()=>{
  const p={physicalLocations:[{container:'Vitrina 1',level:'',compartment:'A'},{container:'Estante 3',level:'2',compartment:''}]} as Product;
  expect(productLocationLabel(p)).toBe('Vitrina 1 · Compartimento A / Estante 3 · Nivel 2');
  expect(productLocationLabel({})).toBe('');
  expect(matchesPhysicalContainer(p,'ESTANTE 3')).toBe(true);
  expect(matchesPhysicalContainer(p,'Bodega')).toBe(false);
  expect(physicalContainerOptions([p],['vitrina 1','Bodega'])).toEqual(['Bodega','Estante 3','vitrina 1']);
 });
 it('limits field lengths and number of locations',()=>{
  expect(normalizeProductLocations(Array.from({length:25},(_,i)=>({container:i+'x'.repeat(100)})))).toHaveLength(20);
  expect(normalizeProductLocations([{container:'x'.repeat(100)}])[0].container).toHaveLength(80);
 });
});
