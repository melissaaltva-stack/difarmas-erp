import { describe,expect,it } from 'vitest';
import * as posCatalogClick from './posCatalogClick';

describe('POS catalog click policy',()=>{
 it('adds each click immediately during a search, even for product editors',()=>{
  for(const canEdit of [true,false])for(const detail of [0,1,2,3,4])expect(posCatalogClick.catalogClickAction(true,canEdit,detail)).toBe('add');
 });
 it('keeps authorized double-click editing outside an active search',()=>{
  expect(posCatalogClick.catalogClickAction(false,true,1)).toBe('schedule');
  expect(posCatalogClick.catalogClickAction(false,true,2)).toBe('ignore');
  expect(posCatalogClick.catalogClickAction(false,true,0)).toBe('add');
  expect(posCatalogClick.catalogClickAction(false,false,2)).toBe('add');
 });
});

describe('POS retained search keyboard confirmation',()=>{
 it('advances a retained selected result without adding a second item, only with shortcuts enabled',()=>{
  expect(posCatalogClick.catalogSearchEnterAction(true,true,false)).toBe('checkout');
  expect(posCatalogClick.catalogSearchEnterAction(true,false,false)).toBe('none');
  expect(posCatalogClick.catalogSearchEnterAction(true,true,true)).toBe('none');
 });
 it('still processes a newly typed or scanned query',()=>{
  expect(posCatalogClick.catalogSearchEnterAction(false,true,false)).toBe('scan');
  expect(posCatalogClick.catalogSearchEnterAction(false,false,false)).toBe('scan');
 });
});
