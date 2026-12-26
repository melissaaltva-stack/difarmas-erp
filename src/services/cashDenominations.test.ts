import {describe,it,expect} from 'vitest';
import {calculateCashDenominations,HNL_BANKNOTES} from './cashDenominations';
import {createCashClosure} from './financeService';
describe('Arqueo de efectivo por denominación',()=>{
 it('includes every listed banknote, zeroes and exact cents',()=>{
  const result=calculateCashDenominations({'1':'2','2':'1','200':'1'},'0.50')!;
  expect(Object.keys(result.count.bills).map(Number).sort((a,b)=>a-b)).toEqual([...HNL_BANKNOTES].sort((a,b)=>a-b));
  expect(result.billTotal).toBe(204);
  expect(result.total).toBe(204.5);
  const closure={...createCashClosure(200,0,0,0,0,200,result.total,'',new Date('2026-12-23T18:00Z')),cashCount:result.count};
  expect(closure.difference).toBe(4.5);
  expect(JSON.parse(JSON.stringify(closure)).cashCount).toEqual(result.count);
  expect(calculateCashDenominations({},'')?.total).toBe(0);
 });
 it.each(['-1','1.5','1e2','99999999999999999999'])('rejects noninteger, negative and unsafe counts %s',raw=>{
  expect(calculateCashDenominations({'20':raw},'')).toBeNull();
 });
 it.each(['-1','0.501','nan','1e3'])('rejects invalid coin amount %s',coins=>{
  expect(calculateCashDenominations({},coins)).toBeNull();
 });
 it('keeps legacy closures without invented denominations',()=>{
  const legacy=createCashClosure(200,0,0,0,0,200,199.95,'');
  expect(legacy.cashCount).toBeUndefined();
  expect(legacy.difference).toBe(-.05);
 });
});
