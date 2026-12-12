import {describe,it,expect} from 'vitest';
import {matchesCommercialSegment,type CommercialCRMRow} from './commercialCRM';
const row={wholesale:true,inactive:false,opportunity:true,overdue:[{}],last:'2026-12-01'} as CommercialCRMRow;
describe('integrated directory commercial segments',()=>{
 it('keeps all customer records when no commercial segment is selected',()=>{expect(matchesCommercialSegment(undefined,'all')).toBe(true);expect(matchesCommercialSegment(undefined,'due')).toBe(false);});
 it('distinguishes purchase inactivity from registration status',()=>{expect(matchesCommercialSegment(row,'inactive')).toBe(false);expect(matchesCommercialSegment(row,'wholesale')).toBe(true);expect(matchesCommercialSegment(row,'opportunity')).toBe(true);expect(matchesCommercialSegment(row,'due')).toBe(true);});
 it('recognizes no identified purchase without labeling the customer inactive',()=>{expect(matchesCommercialSegment({...row,last:''},'new')).toBe(true);expect(matchesCommercialSegment(row,'new')).toBe(false);});
});
