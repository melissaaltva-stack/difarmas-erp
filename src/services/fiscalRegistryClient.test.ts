import {describe,it,expect} from 'vitest';
import {parseFiscalHistory,parseInternalFiscalSnapshot} from './fiscalRegistryClient';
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

describe('historical fiscal snapshot response',()=>{
 const response={invoice_number:'001-001-0100000001',sequence:1,business_day:'2026-12-02',status:'internal-unverified',authorization:row};
 it('accepts explicit absence and preserves original authorization',()=>{
  expect(parseInternalFiscalSnapshot(null,response.invoice_number)).toBeNull();
  expect(parseInternalFiscalSnapshot(response,response.invoice_number)?.authorization.cai).toBe(row.cai);
 });
 it('rejects mismatched documents, dates and sequence',()=>{
  expect(()=>parseInternalFiscalSnapshot(response,'other')).toThrow();
  expect(()=>parseInternalFiscalSnapshot({...response,sequence:2},response.invoice_number)).toThrow();
  expect(()=>parseInternalFiscalSnapshot({...response,business_day:'2027-01-01'},response.invoice_number)).toThrow();
 });
});
