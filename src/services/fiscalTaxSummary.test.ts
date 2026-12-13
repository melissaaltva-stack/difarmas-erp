import {describe,it,expect} from 'vitest';
import {summarizeFiscalTax} from './fiscalTaxSummary';
describe('internal fiscal tax summary',()=>{
 it('groups recorded net amounts after discounts, separately from ISV',()=>{
  expect(summarizeFiscalTax([{taxPercent:0,netTotal:40,taxAmount:0,lineTotal:40},{taxPercent:15,netTotal:90,taxAmount:13.5,lineTotal:103.5},{taxPercent:18,netTotal:50,taxAmount:9,lineTotal:59}])).toEqual({baseZero:40,base15:90,base18:50,isv15:13.5,isv18:9,unclassifiedBase:0,unclassifiedTax:0,total:202.5,invalidLines:0});
 });
 it('does not silently classify unsupported tax as exempt',()=>{
  expect(summarizeFiscalTax([{taxPercent:12,netTotal:100,taxAmount:12,lineTotal:112}])).toMatchObject({baseZero:0,unclassifiedBase:100,unclassifiedTax:12,total:112,invalidLines:1});
 });
 it('flags mismatched tax, totals, negative and nonfinite values',()=>{
  expect(summarizeFiscalTax([{taxPercent:15,netTotal:100,taxAmount:0,lineTotal:100},{taxPercent:0,netTotal:10,taxAmount:0,lineTotal:9},{taxPercent:0,netTotal:-1,taxAmount:0,lineTotal:-1},{taxPercent:0,netTotal:NaN,taxAmount:0,lineTotal:0}])).toMatchObject({total:0,invalidLines:4});
 });
 it('does not round before aggregation',()=>{
  const result=summarizeFiscalTax([{taxPercent:15,netTotal:0.03,taxAmount:0.0045,lineTotal:0.0345},{taxPercent:15,netTotal:0.03,taxAmount:0.0045,lineTotal:0.0345}]);
  expect(result.isv15).toBeCloseTo(0.009,10);expect(result.invalidLines).toBe(0);
 });
});
