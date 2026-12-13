import { describe,it,expect } from 'vitest';
import { appendFiscalAuthorization,createInternalFiscalSnapshot } from './fiscalAuthorizationRegistry';
import type { FiscalBillingInfo } from '../domain/types';
const info:FiscalBillingInfo={cai:'ABCDEF-123456-ABCDEF-123456-ABCDEF-12',invoiceSeries:'001-001-01',authorizedRangeStart:'00002156',authorizedRangeEnd:'00003000',authorizationExpiry:'2026-12-31',isvRate:15,fiscalLegend:''};
const rtn='00000000000000',day='2026-12-01';
describe('internal fiscal authorization registry',()=>{
 it('records a detached unverified version, retaining the series components',()=>{
  const draft={...info};const versions=appendFiscalAuthorization([],'v1',draft,rtn,day);
  draft.cai='changed';
  expect(versions[0]).toMatchObject({cai:info.cai,establishment:'001',emissionPoint:'001',documentType:'01',status:'unverified'});
  expect(Object.isFrozen(versions[0])).toBe(true);
 });
 it('rejects invalid details, duplicate identifiers and overlapping ranges',()=>{
  const versions=appendFiscalAuthorization([],'v1',info,rtn,day);
  expect(()=>appendFiscalAuthorization(versions,'v1',info,rtn,day)).toThrow(/duplicado/);
  expect(()=>appendFiscalAuthorization(versions,'v2',{...info,cai:'111111-222222-333333-444444-555555-66'},rtn,day)).toThrow(/superpuesto/);
  expect(()=>appendFiscalAuthorization([],'v1',{...info,cai:''},rtn,day)).toThrow(/CAI/);
  expect(()=>appendFiscalAuthorization([],'v1',{...info,invoiceSeries:'001-001-02'},rtn,day)).toThrow(/únicamente facturas/);
 });
 it('keeps the original snapshot when a new range is registered',()=>{
  const first=appendFiscalAuthorization([],'v1',info,rtn,day);
  const snapshot=createInternalFiscalSnapshot(first[0],'001-001-0100002156',2156,day);
  const second=appendFiscalAuthorization(first,'v2',{...info,cai:'111111-222222-333333-444444-555555-66',authorizedRangeStart:'00003001',authorizedRangeEnd:'00004000',authorizationExpiry:'2027-01-31'},rtn,day);
  expect(second).toHaveLength(2);expect(first).toHaveLength(1);
  expect(snapshot.authorization).toEqual(first[0]);expect(snapshot.authorization).not.toBe(first[0]);
  expect(snapshot.status).toBe('internal-unverified');expect(Object.isFrozen(snapshot.authorization)).toBe(true);
 });
 it('rejects mismatched numbering, invalid dates and sequences',()=>{
  const v=appendFiscalAuthorization([],'v1',info,rtn,day)[0];
  expect(()=>createInternalFiscalSnapshot(v,'001-001-01-00002156',2156,day)).toThrow(/no coincide/);
  expect(()=>createInternalFiscalSnapshot(v,'001-001-0100003001',3001,day)).toThrow(/fuera del rango/);
  expect(()=>createInternalFiscalSnapshot(v,'001-001-0100002156',2156,'2027-01-01')).toThrow(/vigencia/);
  expect(()=>createInternalFiscalSnapshot(v,'001-001-0100002156',2156,'2026-11-30')).toThrow(/vigencia/);
 });
});
