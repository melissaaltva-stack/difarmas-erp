import {describe,it,expect} from 'vitest';
import {parseFiscalHistory} from './fiscalRegistryClient';
const row={id:'test',issuer_rtn:'00000000000000',cai:'ABCDEF-123456-ABCDEF-123456-ABCDEF-12',series:'001-001-01',range_start:'00000001',range_end:'00000100',recorded_day:'2026-12-01',expiry:'2026-12-31',status:'unverified',recorded_by:null};
describe('parseFiscalHistory',()=>{
 it('preserves leading zeros and unverified status',()=>expect(parseFiscalHistory([row])).toEqual([row]));
 it('fails closed on malformed or allegedly official data',()=>{
  expect(()=>parseFiscalHistory([{...row,status:'verified'}])).toThrow();
  expect(()=>parseFiscalHistory([{...row,range_start:'1'}])).toThrow();
  expect(()=>parseFiscalHistory([{...row,expiry:'2026-02-31'}])).toThrow();
  expect(()=>parseFiscalHistory(null)).toThrow();
 });
});
